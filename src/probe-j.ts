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

/** A construct that establishes an owner, an admin or a role. */
const ESTABLISHES_AUTHORITY = /\b(Ownable|OwnableUpgradeable|AccessControl|AccessControlUpgradeable|Governable|Owned|__Ownable_init|_setupRole|__AccessControl_init)\b/;

/** A modifier that consults one. */
const AUTHORITY_MODIFIER = /^(only|requires?Auth|auth|admin|owner|restricted|permissioned)/i;

/** A guard that consults one. */
const AUTHORITY_GUARD = /\b(msg\.sender|_msgSender\(\))\s*==\s*\w*(owner|admin|governor|treasury|controller)|\bhasRole\s*\(|\bonlyOwner\b|\brequireOwner\b/i;

/**
 * A line that writes state, as opposed to declaring a local.
 *
 * The subscript is `[\w.\[\]]*` and not `\[[^\]]*\]`, which is the fix that made
 * this probe work at all: the function the real incident used writes
 * `contractAddresses[_sq[i]] = _address[i]`, and a pattern that stops at the first `]`
 * never reaches the `=` in a doubly-subscripted assignment. It found the singular
 * sibling and missed the batch one, which is the one the attacker called.
 */
const WRITES_STATE = /^\s*(?:this\.)?[A-Za-z_]\w*[\w.\[\]]*\s*=\s*[^=]/m;
const DECLARES_LOCAL = /^\s*(?:uint\d*|int\d*|bool|address|string|bytes\d*|mapping|var)\b/;

function writesState(body: string): string | null {
  for (const line of body.split("\n")) {
    if (DECLARES_LOCAL.test(line)) continue;
    if (WRITES_STATE.test(line) && !/^\s*\/\//.test(line)) return line.trim();
  }
  return null;
}

function isOpen(fn: SourceFunction): boolean {
  if (fn.visibility !== "external" && fn.visibility !== "public") return false;
  if (fn.modifiers?.some((m) => AUTHORITY_MODIFIER.test(m))) return false;
  if (fn.guards.some((g) => AUTHORITY_GUARD.test(g.expression))) return false;
  return true;
}

/**
 * The reader that answers what a setter wrote.
 *
 * The live half needs something to read after the call, or it has only "the call did
 * not revert", which is true of most functions and establishes nothing. A setter that
 * writes `contractAddresses[x] = y` is answered by the `view` function that returns
 * `contractAddresses[x]`.
 */
function readerFor(fns: SourceFunction[], setter: SourceFunction, line: string): SourceFunction | null {
  const target = /([A-Za-z_]\w*)\s*\[/.exec(line)?.[1];
  if (!target) return null;
  for (const other of fns) {
    if (other.name === setter.name) continue;
    // `visibility` is public/external/internal/private; `view` is state mutability and
    // is a different field. Asking `visibility === "view"` never matched anything, and
    // the reader is recognised by what it does instead: it answers and writes nothing.
    if (writesState(other.body)) continue;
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
      if (!establishes) continue;

      // Is the authority it established ever consulted?
      const guarded = contractFns.filter((f) => !isOpen(f));
      const guardsAnywhere = guarded.length > 0;

      for (const fn of contractFns) {
        if (!isOpen(fn)) continue;
        const write = writesState(fn.body);
        if (!write) continue;

        const reader = readerFor(contractFns, fn, write);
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
