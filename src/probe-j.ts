/**
 * Probe J - does the contract establish an owner, and then let anyone act?
 *
 * The question this exists for, in the words of the incident it was written after:
 * "the attacker used the unprotected `Settings.setBatchAddress()` function to make the
 * attack helper the StakingManager and RewardsDistributor". 218M SQT left. The
 * contract is nine lines long, it inherits `OwnableUpgradeable`, its `initialize()`
 * calls `__Ownable_init()`, and not one of its functions consults the owner it just
 * installed.
 *
 * The nine probes that came before this one missed it, and the reason is structural.
 * Probe A compares a function against its twin and needs a twin: `setBatchAddress` has
 * one (`setContractAddress`), and it is equally unguarded, so there is no asymmetry to
 * find. Probes B through I look for a contradiction between two surfaces of the target.
 * This is a contradiction between what the contract *set up* and what it *enforces* -
 * the code saying "there is an owner" in one place and "anyone may act" in another -
 * and none of them was asking that question.
 *
 * Access control is the largest class of real loss in this space and it was the one
 * class with no probe. This is that probe.
 *
 * The verdict is deliberately the weak one when the contract guards nothing anywhere.
 * A contract may inherit ownership for something this read cannot see, and a rule that
 * reports every open function in every contract that mentions `Ownable` would be the
 * noise this whole harness exists to refuse. So the static half states the suspicion
 * precisely and the live half settles it: call it as a stranger and read back what
 * changed. That is what `live` below is for.
 */
import type { Row, LiveQuestion } from "./types.ts";
import type { SourceFile, Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { extractFunctions, type SourceFunction } from "./source.ts";

/**
 * A construct that establishes an owner, an admin or a role.
 *
 * The list is not only the OpenZeppelin names. Safe never mentions `Ownable` and
 * declares `modifier authorized` and `modifier onlySelf`, which is an authority by any
 * other name, and a first version of this that looked only for the library names
 * reported seventy Safe contracts as having no authority at all. That row was worse
 * than silence: it was a false statement about a target the probe had not understood.
 */
const ESTABLISHES_AUTHORITY =
  /\b(Ownable|OwnableUpgradeable|AccessControl|AccessControlUpgradeable|Governable|Owned|SelfAuthorized|__Ownable_init|_setupRole|__AccessControl_init)\b|\bmodifier\s+(only\w+|authorized|authorised|auth\w*|restricted)\b/;

/** A modifier that consults one. */
const AUTHORITY_MODIFIER = /^(only|requires?Auth|auth|admin|owner|restricted|permissioned)/i;

/** A guard that consults one. */
const AUTHORITY_GUARD = /\b(msg\.sender|_msgSender\(\))\s*==\s*\w*(owner|admin|governor|treasury|controller)|\bhasRole\s*\(|\bonlyOwner\b|\brequireOwner\b/i;

/**
 * A line that writes state.
 *
 * Two shapes count, and both were arrived at by being wrong first.
 *
 * The subscript is `[\w.\[\]]*` rather than `\[[^\]]*\]`: the function the real
 * incident used writes `contractAddresses[_sq[i]] = _address[i]`, and a pattern that
 * stops at the first `]` never reaches the `=` in a doubly-subscripted assignment. It
 * found the singular sibling and missed the batch one, which is the one the attacker
 * called.
 *
 * And a bare name counts only when it is declared at the contract's own level. Without
 * that check a local reassignment - `next = modules[index];` in a loop - reads as a
 * state write, and widening what counts as an authority construct then produced four
 * findings on Safe, every one of them a view function.
 */
const WRITES_SUBSCRIPT = /^\s*(?:this\.)?([A-Za-z_]\w*)[\w.]*\[[^\n]*\]\s*(?:[+\-*/]?=)\s*[^=]/m;
const WRITES_PLAIN = /^\s*(?:this\.)?([A-Za-z_]\w*)\s*(?:[+\-*/]?=)\s*[^=]/m;
const DECLARES_LOCAL = /^\s*(?:uint\d*|int\d*|bool|address|string|bytes\d*|mapping|var)\b/;

/** The names a contract declares at its own level, which is where state lives. */
function stateNames(text: string): Set<string> {
  const names = new Set<string>();
  const re = /^\s{4}(?:mapping\s*\([^;]*?\)|[A-Za-z_]\w*(?:\[[^\]]*\])?)\s+(?:(?:public|private|internal|constant|immutable|override)\s+)*([A-Za-z_]\w*)\s*(?:=|;)/gm;
  for (const m of text.matchAll(re)) names.add(m[1]!);
  return names;
}

function writesState(body: string, state: Set<string>): string | null {
  for (const line of body.split("\n")) {
    if (DECLARES_LOCAL.test(line) || /^\s*\/\//.test(line)) continue;
    // Both shapes have to name something the contract declares at its own level. A
    // subscript alone is not enough: `array[index] = currentOwner;` writes a local
    // memory array, and it put two findings on Safe's read-only getters.
    const sub = WRITES_SUBSCRIPT.exec(line);
    if (sub && state.has(sub[1]!)) return line.trim();
    const plain = WRITES_PLAIN.exec(line);
    if (plain && state.has(plain[1]!)) return line.trim();
  }
  return null;
}

function isOpen(fn: SourceFunction): boolean {
  // A constructor is not callable by anyone, and before Solidity 0.5 the way to write
  // one was a function named after its contract. Without this, `function TokenERC20(...)`
  // inside `contract TokenERC20` - and `function owned()` inside `contract owned` - came
  // back as state writers any caller could reach. Modifiers arrive with an empty name.
  if (fn.name === "" || fn.name === fn.contract) return false;
  if (fn.visibility !== "external" && fn.visibility !== "public") return false;
  if (fn.modifiers?.some((m) => AUTHORITY_MODIFIER.test(m))) return false;
  if (fn.guards.some((g) => AUTHORITY_GUARD.test(g.expression))) return false;
  return true;
}

/**
 * Whether this function consults an authority before it writes.
 *
 * The sibling in a finding has to be a function that *checks*, and the first version of
 * this filter said "anything that is not externally callable". An `internal` helper is
 * not externally callable and is not guarded either - it is simply unreachable - so
 * every contract with an internal helper and one open setter produced findings, and
 * `coin.sol` returned five of them naming `approve`, `transferFrom` and `buy` as defects
 * with `_transfer` cited as the sibling that consults the owner. `_transfer` consults
 * nothing; it is internal.
 */
function consultsAuthority(fn: SourceFunction): boolean {
  if (fn.modifiers?.some((m) => AUTHORITY_MODIFIER.test(m))) return true;
  return fn.guards.some((g) => AUTHORITY_GUARD.test(g.expression));
}

/**
 * The reader that answers what a setter wrote.
 *
 * The live half needs something to read after the call, or it has only "the call did
 * not revert", which is true of most functions and establishes nothing. A setter that
 * writes `contractAddresses[x] = y` is answered by the `view` function that returns
 * `contractAddresses[x]`.
 */
function readerFor(fns: SourceFunction[], setter: SourceFunction, line: string, state: Set<string>): SourceFunction | null {
  const target = /([A-Za-z_]\w*)\s*\[/.exec(line)?.[1];
  if (!target) return null;
  for (const other of fns) {
    if (other.name === setter.name) continue;
    // `visibility` is public/external/internal/private; `view` is state mutability and
    // is a different field. Asking `visibility === "view"` never matched anything, and
    // the reader is recognised by what it does instead: it answers and writes nothing.
    if (writesState(other.body, state)) continue;
    if (!/\breturn\b/.test(other.body)) continue;
    if (!new RegExp(`\\b${target}\\s*\\[`).test(other.body)) continue;
    return other;
  }
  return null;
}

/**
 * A signature the ABI understands.
 *
 * Solidity writes an enum as its own name and the ABI has no such type: it is a
 * `uint8`, and `cast` refuses `setBatchAddress(SQContracts[],address[])` outright. The
 * probe knows which names are enums, so it is the probe's job to say so.
 */
function abiSignature(signature: string, enums: Set<string>): string {
  let out = signature;
  for (const e of enums) out = out.replace(new RegExp(`\\b${e}\\b`, "g"), "uint8");
  return out;
}

/** The enums a file declares. Their ABI type is a small unsigned integer. */
function enumsIn(text: string): Set<string> {
  const found = new Set<string>();
  for (const m of text.matchAll(/\benum\s+([A-Za-z_]\w*)\s*\{/g)) found.add(m[1]!);
  return found;
}

export function probeJOverFiles(files: SourceFile[]): Row[] {
  const rows: Row[] = [];
  // A probe that returns no row at all is indistinguishable from a probe that was never
  // wired in, and on an unfamiliar target "no rows" and "clean target" print the same
  // thing. So the counts are kept and a target with nothing to report says so.
  let examined = 0;
  let established = 0;
  let firstContract = "";

  // The enums of the whole target, not of one file: the type a batch setter takes is
  // declared in the interface, and reading it per file left the question unbuildable
  // on the very contract this probe was written for.
  const enums = new Set<string>();
  for (const f of files) for (const e of enumsIn(f.text)) enums.add(e);

  for (const file of files) {
    if (!file.path.endsWith(".sol")) continue;
    if (/(^|\/)(test|tests|mocks?)\//i.test(file.path)) continue;

    let fns: SourceFunction[];
    try {
      fns = extractFunctions(file.text, file.path);
    } catch {
      continue;
    }

    const state = stateNames(file.text);
    const byContract = new Map<string, SourceFunction[]>();
    for (const fn of fns) {
      const key = fn.contract ?? "";
      const list = byContract.get(key);
      if (list) list.push(fn);
      else byContract.set(key, [fn]);
    }

    for (const [contract, contractFns] of byContract) {
      if (!contract) continue;
      // Does this contract establish an authority at all? Read from the declaration
      // and from every body, because the initializer is often in a base.
      const declaration = new RegExp(`contract\\s+${contract}\\b[^{]*\\{`).exec(file.text)?.[0] ?? "";
      const establishes =
        ESTABLISHES_AUTHORITY.test(declaration) ||
        contractFns.some((f) => ESTABLISHES_AUTHORITY.test(f.body)) ||
        ESTABLISHES_AUTHORITY.test(file.text.slice(0, 4000));
      examined += 1;
      if (!establishes) continue;
      established += 1;
      if (!firstContract) firstContract = contract;

      // Is the authority it established ever consulted?
      //
      // Constructors and modifiers are not functions here even though the parser hands
      // them over as ones: a constructor runs once at deployment and a modifier is not
      // callable at all. Both carry an empty name, so a finding that cited `guarded[0]`
      // read "consults the authority it establishes in  and not here" with a hole where
      // the sibling's name should be - a finding the reader cannot check. The sibling
      // also has to be one that writes state, because that is the comparison being made:
      // this contract guards a write here, and does not guard the same kind of write
      // there.
      const guarded = contractFns.filter(
        (f) => f.name !== "" && f.name !== contract && consultsAuthority(f) && writesState(f.body, state) !== null,
      );
      const guardsAnywhere = guarded.length > 0;

      for (const fn of contractFns) {
        if (!isOpen(fn)) continue;
        const write = writesState(fn.body, state);
        if (!write) continue;

        const reader = readerFor(contractFns, fn, write, state);
        const location = `${fn.file}:${fn.line}`;

        if (!guardsAnywhere) {
          rows.push({
            probe: "J",
            surface: `${contract}.${fn.signature}`,
            verdict: "CANNOT_CHECK",
            evidence: [{ kind: "source", location, quote: write }],
            note: `${contract} establishes an authority and consults it in no function, while ${fn.name} writes state for any caller; whether that authority was meant to guard this needs the live target`,
            live: reader ? liveQuestionFor(fn, reader, contract, location, enums) : undefined,
          });
          continue;
        }

        rows.push({
          probe: "J",
          surface: `${contract}.${fn.signature}`,
          verdict: "FINDING",
          evidence: [{ kind: "source", location, quote: write }],
          differsFrom: `${guarded[0]!.name} consults it at ${guarded[0]!.file}:${guarded[0]!.line}`,
          note: `${contract} consults the authority it establishes in ${guarded[0]!.name} and not here, and ${fn.name} writes state`,
        });
      }
    }
  }

  // A probe that returns no row at all is indistinguishable from a probe that was never
  // wired in. So a target with nothing to report says so, and says which of the two
  // things it found: no authority anywhere, or an authority that every writer consults.
  if (rows.length === 0) {
    rows.push({
      probe: "J",
      surface: established === 0 ? `(${examined} contract(s), none establishing an authority)` : `(${established} contract(s), every writer consults the authority)`,
      verdict: "OK",
      evidence: [
        {
          kind: "source",
          location: files[0]?.path ?? ".",
          quote:
            established === 0
              ? `${examined} contract(s) examined, none declaring an owner, an admin or a role`
              : `${established} of ${examined} contract(s) establish an authority, and no state-writing function of theirs is open`,
        },
      ],
      note:
        examined === 0
          ? "no Solidity contract was found to examine"
          : established === 0
            ? `every one of ${examined} contract(s) was read for an ownership construct and none declares one, so there is no authority for a function to fail to consult${firstContract ? `; the first examined was ${firstContract}` : ""}`
            : `${established} of ${examined} contract(s) establish an owner, an admin or a role, and every function of theirs that writes state consults it; nothing here is open to a stranger${firstContract ? `; the first examined was ${firstContract}` : ""}`,
    });
  }

  return rows;
}

/**
 * Phrase the question a run can settle.
 *
 * The call supplies the stranger's own address where the setter takes one, and the
 * read asks for the same slot back. `{stranger}` is substituted by the live half.
 */
function liveQuestionFor(
  setter: SourceFunction,
  reader: SourceFunction,
  contract: string,
  location: string,
  enums: Set<string>,
): LiveQuestion | undefined {
  if (!setter.paramTypes || !setter.paramTypes[setter.params[0] ?? ""]) return undefined;
  const slot = "0";

  // Arrays are what a batch setter takes; a single-value setter takes the value.
  const args = setter.params.map((p) => {
    const t = setter.paramTypes![p] ?? "";
    if (/\[\]$/.test(t)) {
      const inner = t.replace(/\[\]$/, "");
      if (inner === "address") return `[{stranger}]`;
      if (/^u?int/.test(inner) || enums.has(inner)) return `[${slot}]`;
      return null;
    }
    if (t === "address") return "{stranger}";
    if (/^u?int/.test(t) || enums.has(t)) return slot;
    return null;
  });
  if (args.some((a) => a === null)) return undefined;

  const readerArgs = reader.params.map((p) => {
    const t = reader.paramTypes?.[p] ?? "";
    if (/^u?int/.test(t) || enums.has(t)) return slot;
    return null;
  });
  if (readerArgs.some((a) => a === null)) return undefined;

  return {
    file: location.split(":")[0]!,
    contract: "",
    claim: `any address can rewrite what ${contract} points at, without being the owner it installed`,
    call: { signature: abiSignature(setter.signature, enums), args: args as string[] },
    observe: { signature: abiSignature(reader.signature, enums), args: readerArgs as string[] },
    expected: "{stranger}",
    value: {
      fundWei: "0",
      fork: { rpc: "", block: 0, address: "" },
    },
  };
}

export const probeJ: Probe = {
  id: "J",
  question: "does the contract establish an owner, and then let anyone act?",
  applies: (t: Target) => t.kind === "source",
  run: (t: Target) => (t.kind === "source" ? probeJOverFiles(t.files) : []),
};
