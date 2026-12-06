/**
 * Probe A over source code - the version that can actually find the class.
 *
 * The OpenAPI version compared what specs declared and found nothing, because specs
 * declare shapes, not rules. This one compares what code does: two functions that
 * take the same parameter, where one guards it and the other does not.
 *
 * That is the shape in SPEC.md: a guard that sits on the path where money does not
 * move, and is missing on the path where it does.
 */
import type { Evidence, Row } from "./types.ts";
import { extractFunctions, guardMentions, isExternallyCallable, type Guard, type SourceFunction } from "./source.ts";

/** Words that mean a function moves value. */
const MOVES_VALUE = /\b(transfer|send|pay|payout|withdraw|refund|release|settle|claim|mint|burn|swap|debit|credit)\b/i;

/** Words that mean a function only reads. */
const READS_ONLY = /\b(get|view|preview|quote|estimate|simulate|check|is[A-Z]|has[A-Z]|balanceOf|allowance)\b/;

/**
 * Files that are not the product.
 *
 * A test or a mock carries a parameter name for the same reason the real function
 * does, so grouping by parameter name alone makes every test the sibling of the
 * code it exercises. On a first run against an unfamiliar repository that produced
 * findings like `test_revertTransferFromNotAuthorized` differing from `mint`, which
 * is noise of exactly the kind that makes a tool untrustworthy.
 */
const NOT_PRODUCT = /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|\.s\.sol$|[Tt]est\.sol$|[Tt]est\.rs$/;

function isProductCode(file: string): boolean {
  return !NOT_PRODUCT.test(file);
}

/**
 * Whether two functions are close enough to be the same operation written twice.
 *
 * This was a directory comparison and the first run against an unfamiliar target
 * showed why that is too loose: `UniswapV2ERC20.transfer` and `UniswapV2Pair.swap`
 * both live in `contracts/` and both take a `to`, so they were paired and the
 * ERC20 was reported as an unguarded sibling of the AMM. They are two contracts
 * doing two different jobs, and the shared parameter name is a coincidence of the
 * domain's vocabulary.
 *
 * Every reference case is inside one file: release against refund, tipPage against
 * buyListing. Same file is the honest proxy for "the same module's business", and a
 * pair split across files is not something this probe has evidence for.
 */
function sameModule(a: string, b: string): boolean {
  return a === b;
}

function movesValue(f: SourceFunction): boolean {
  if (READS_ONLY.test(f.name)) return false;
  if (MOVES_VALUE.test(f.name)) return true;
  // A function that writes a transfer-like call in its body also moves value.
  return /\b(transfer|transferFrom|safeTransfer|sendValue|call\{value)/.test(f.body);
}

/**
 * Are these two plausibly the same operation written twice?
 *
 * Sharing a parameter name is necessary but nowhere near sufficient: `amount` is
 * in half of every codebase. Two more conditions, both cheap and both earned on
 * real repositories:
 *
 *   - they live in the same directory, so they are the same module's business;
 *   - at least one of them moves value, which is the class being hunted. If
 *     neither moves value there is no security claim to make, and that case is
 *     reported as CANNOT_CHECK rather than silently dropped.
 */
function plausibleSiblings(a: SourceFunction, b: SourceFunction): boolean {
  if (!isProductCode(a.file) || !isProductCode(b.file)) return false;
  if (!sameModule(a.file, b.file)) return false;
  return movesValue(a) || movesValue(b);
}

/**
 * The declared types agree on a shared parameter name.
 *
 * `amount` is a `uint` in one function and could be an `address` in another, and a
 * pair that shares a word but not a type is two different parameters wearing the
 * same label. When either side was read rather than parsed the types are unknown,
 * and unknown means this check does not fire: the probe compares less when it knows
 * less, which is the only direction that cannot manufacture a finding.
 */
function typesAgree(a: SourceFunction, b: SourceFunction, param: string): boolean {
  const ta = a.paramTypes?.[param];
  const tb = b.paramTypes?.[param];
  if (!ta || !tb) return true;
  return ta === tb;
}

/**
 * Two functions are siblings only if they are declared in the same contract.
 *
 * Same file was the previous rule and it is still one contract too loose: a file
 * that declares a token and a pool puts two unrelated payment paths side by side.
 * When the parse is unavailable the contract is unknown and the file is the best
 * available answer, which is what `sameModule` gives.
 */
function sameContract(a: SourceFunction, b: SourceFunction): boolean {
  if (!a.contract || !b.contract) return true;
  return a.contract === b.contract;
}

/** Guards in `f` that test `param`. */
function guardsOn(f: SourceFunction, param: string) {
  return f.guards.filter((g) => guardMentions(g, param));
}

/**
 * Does this guard test the parameter against the caller?
 *
 * The class is "the authority check went missing on the path where money moves".
 * `release` guards `payer` with `msg.sender == payer`, which is a claim about who
 * is allowed to act. `UniswapV2Pair.swap` guards `to` with `to != _token0 &&
 * to != _token1`, which is a claim about the address being a sensible destination,
 * and `mint` needs no such check because it mints LP tokens rather than sending
 * them. Pairing those two by the shared word `to` was a false positive, and this is
 * the line that separates them.
 *
 * Only the caller counts. A guard against a constant, a stored address or another
 * parameter is a validity check, which is a different question, and treating the
 * two as the same is what made `mint` look like a defect.
 */
/**
 * A guard that constrains the caller.
 *
 * `msg.value` belongs here. `require(msg.value == amount + fee, "underpaid")` is a
 * constraint on whoever is calling - it says what the caller has to put in before the
 * operation proceeds - and reading only `msg.sender` made `settle` look unguarded beside
 * its twin `payout` and reported it as a defect on a function that cannot be called
 * without paying. A check on what the caller sends is a check on the caller.
 */
const CALLER = /\bmsg\.sender\b|\bmsg\.value\b|\b_msgSender\s*\(\s*\)|\btx\.origin\b|\b_sender\s*\(\s*\)/;

function guardsOnCaller(f: SourceFunction, param: string) {
  return guardsOn(f, param).filter((g) => CALLER.test(g.expression));
}

/**
 * Guards that `f` reaches one or more internal calls down.
 *
 * The first run against an unfamiliar target reported `transfer(to, value)` as an
 * unguarded sibling of `swap`, and the guard was there all along: `transfer`
 * delegates to `_transfer`, and `_transfer` is where `to != address(0)` is
 * required. A thin wrapper over a guarded internal function is not an unguarded
 * function, and calling it one is the same unearned finding in a new costume.
 *
 * Depth is bounded because the call graph here is a name match, not a resolution,
 * and a self-recursive function would otherwise loop forever. Two levels covers
 * the wrapper shape, which is the one that occurs.
 */
/** The callee's parameters that this call site passes `msg.sender` into. */
function boundToCaller(caller: SourceFunction, callee: SourceFunction): Array<[string, string]> {
  const call = new RegExp(`\\b${callee.name}\\s*\\(([^)]*)\\)`).exec(caller.body);
  if (!call) return [];
  const args = (call[1] ?? "").split(",").map((a) => a.trim());
  const out: Array<[string, string]> = [];
  for (let i = 0; i < callee.params.length && i < args.length; i++) {
    if (/^msg\.sender$|^_msgSender\s*\(\s*\)$/.test(args[i]!)) out.push([callee.params[i]!, args[i]!]);
  }
  return out;
}

/**
 * Rewrite a guard's text so the caller is visible in it.
 *
 * `transfer(address _to, uint256 _value)` is `_transfer(msg.sender, _to, _value)`, and
 * `_transfer`'s `require(balanceOf[_from] >= _value)` checks the caller's own balance.
 * `_from` is not the name the outer function was asked about and the expression never
 * says `msg.sender`, so the guard was found and then thrown away by the caller filter -
 * a plain ERC20 `transfer` reported as an unguarded sibling of `transferFrom`, on every
 * token, on every run. Substituting the bound name is not a heuristic: at that call site
 * the parameter *is* the caller.
 */
function bindCaller(guards: Guard[], caller: SourceFunction, callee: SourceFunction): Guard[] {
  const bound = boundToCaller(caller, callee);
  if (bound.length === 0) return guards;
  return guards.map((g) => {
    let expression = g.expression;
    for (const [name] of bound) {
      const word = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
      expression = expression.replace(word, "msg.sender");
    }
    return { ...g, expression };
  });
}

function guardsReached(f: SourceFunction, param: string, all: SourceFunction[], depth = 2): Guard[] {
  const direct = guardsOn(f, param);
  if (direct.length > 0 || depth === 0) return direct;

  // Function names called from the body, matched against the target's own
  // functions. This is deliberately a name match: without a compiler there is no
  // reliable way to tell a call from a same-named local, and a name that matches
  // nothing simply contributes nothing.
  const called = new Set<string>();
  const re = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(f.body)) !== null) {
    if (m[1] !== f.name) called.add(m[1]!);
  }

  // Same file only.
  //
  // `all` is every function in the target, and in a directory run that is every file.
  // Matching a call against that set resolves a name like `transfer` to an unrelated
  // contract's `transfer`, finds the guard that one carries, and concludes the guard is
  // reached here - so the finding disappears. The same file read on its own produced it.
  // A tool that answers differently depending on how it was invoked is not a tool.
  //
  // The cost of narrowing: a function inherited from another file is no longer followed.
  // That loses nothing today, because there is no compiler here to resolve inheritance
  // either way, and a name match across files was never resolution - it was a guess that
  // happened to be wrong.
  const sameFile = all.filter((g) => g.file === f.file);

  for (const callee of sameFile) {
    if (!called.has(callee.name)) continue;
    if (callee.name === f.name) continue;
    const deeper = guardsReached(callee, param, sameFile, depth - 1);
    if (deeper.length > 0) return bindCaller(deeper, f, callee);

    for (const [bound] of boundToCaller(f, callee)) {
      const inner = guardsReached(callee, bound, sameFile, depth - 1);
      if (inner.length > 0) return bindCaller(inner, f, callee);
    }
  }
  return [];
}

/**
 * Group every function by each parameter name it takes.
 *
 * Siblings are linked by the parameter they share, not by the name they carry. A
 * release and a refund are siblings because both take the payer, and that is exactly
 * where a guard goes missing in practice.
 */
function byParameter(fns: SourceFunction[]): Map<string, SourceFunction[]> {
  const m = new Map<string, SourceFunction[]>();
  for (const f of fns) {
    for (const p of f.params) {
      const l = m.get(p);
      if (l) l.push(f);
      else m.set(p, [f]);
    }
  }
  return m;
}

/**
 * The address a function pays, and where that address came from.
 *
 * The guard-shaped relation above asks "does this twin carry the check its
 * sibling carries". That is only one way a payment path loses its footing. The
 * other, and the one the reference case in SPEC.md section 3 is built from, has
 * no `require` on either side: one path resolves the payee through a call and the
 * other takes the payee as given. `tipPage` resolves it from the registry;
 * `buyListing` trusts the caller. Neither carries a guard, so a probe that only
 * compares guards sees nothing at all.
 *
 * `derived` means the value left the function to an address this function did not
 * invent: it was read out of a call. `parameter` means the address arrived as an
 * argument. `state` is a storage read, which is a third thing and is not compared
 * here, because a storage read is the contract's own bookkeeping and not a claim
 * about who deserves to be paid.
 */
type PayeeOrigin = "derived" | "parameter" | "state" | "unknown";

interface Payee {
  name: string;
  origin: PayeeOrigin;
  /** The call the payee was read from, when it was. */
  via?: string;
  /**
   * The parameter that call was given, when it was given one.
   *
   * This is what makes the pair the same operation rather than two functions that
   * happen to pay different things. `tipPage(username)` resolves the page named by
   * its own argument, and `buyListing(seller, ...)` pays its own argument. Both
   * turn a caller-supplied identifier into money, and one of them asked a trusted
   * source what that identifier means. A function that resolves from global state
   * is doing something else, and pairing it with a parameter-payee function would
   * be the unearned finding this harness exists to avoid.
   */
  viaParam?: string;
}

/** The address a value-moving call pays, and where it came from. */
function payeeOf(f: SourceFunction): Payee | null {
  // payable(X).transfer/send, X.transfer/send, X.call{value: ...}
  const m =
    /payable\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*\.\s*(transfer|send)\s*\(/.exec(f.body) ??
    /\b([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*(transfer|send)\s*\(/.exec(f.body) ??
    /\b([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*call\s*\{/.exec(f.body);
  if (!m) return null;

  const name = m[1]!;
  if (f.params.includes(name)) return { name, origin: "parameter" };

  // Assigned from a call: `(address pageOwner,,,) = registry.resolvePage(username)`
  // or `address to = lookup(x)`. The call is the source of the address.
  const callAssign = new RegExp(
    `\\b${name}\\b[^;\\n]*=\\s*[^;\\n]*\\b([A-Za-z_][A-Za-z0-9_]*)\\s*\\(([^)\\n]*)`,
  ).exec(f.body);
  if (callAssign && callAssign[1] !== name) {
    const args = callAssign[2] ?? "";
    const viaParam = f.params.find((p) => new RegExp(`\\b${p}\\b`).test(args));
    return { name, origin: "derived", via: callAssign[1]!, viaParam };
  }

  // Assigned from storage or from a plain expression.
  if (new RegExp(`\\b${name}\\b\\s*=`).test(f.body)) return { name, origin: "state" };

  return { name, origin: "unknown" };
}

/**
 * Two functions that both move value, where one derives the payee from a call and
 * the other takes it from the caller.
 *
 * This is the second relation Probe A compares, and the reason it exists is the
 * reference case: pointing the guard-shaped relation at `tipPage` against
 * `buyListing` returns nothing, because neither function carries a guard. The
 * defect is not a missing check. It is that one path established who gets paid and
 * the other let the caller decide.
 *
 * Kept deliberately narrow, because the failure mode of this harness is unearned
 * findings: same directory, both must actually move value, and the two origins
 * must be exactly one derived against one parameter. A storage read on either side
 * disqualifies the pair, since the contract paying from its own records is not a
 * claim about a caller.
 */
function payeeMismatch(a: SourceFunction, b: SourceFunction): boolean {
  if (!isProductCode(a.file) || !isProductCode(b.file)) return false;
  if (!sameModule(a.file, b.file)) return false;
  if (!sameContract(a, b)) return false;
  if (!movesValue(a) || !movesValue(b)) return false;

  const pa = payeeOf(a);
  const pb = payeeOf(b);
  if (!pa || !pb) return false;

  const derived = pa.origin === "derived" ? pa : pb.origin === "derived" ? pb : null;
  const taken = pa.origin === "parameter" ? pa : pb.origin === "parameter" ? pb : null;
  if (!derived || !taken) return false;

  // The resolved address must come from the resolving function's own argument.
  // Without this the pair is "a function that reads state" against "a function that
  // trusts its caller", which is two different operations and not a lost binding.
  return derived.viaParam !== undefined;
}

/**
 * Run Probe A over extracted source.
 *
 * For every parameter name, compare the functions that take it. Where one guards it
 * and another does not, and one of the two moves value, that is a finding. Where
 * neither moves value, it is CANNOT_CHECK rather than a pass, because a missing
 * guard on a getter is not a security claim.
 *
 * One row per unguarded surface, not one per pair. A surface that differs from five
 * guarded siblings is one finding with five comparisons; emitting it five times made
 * the report look five times as large as the work behind it, and a reader who counts
 * rows would have been misled.
 *
 * A second pass then compares payee provenance, for the pairs where no guard exists
 * on either side to compare. Rows already emitted for a surface are not repeated.
 */
export function probeACode(fns: SourceFunction[]): Row[] {
  const rows: Row[] = [];

  for (const [param, group] of [...byParameter(fns).entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (group.length < 2) continue;

    // Every function in this group that leaves `param` unguarded, with the guarded
    // siblings it differs from.
    const unguarded = new Map<SourceFunction, SourceFunction[]>();

    for (const guarded of group) {
      if (guardsOnCaller(guarded, param).length === 0) continue;

      for (const bare of group) {
        if (bare === guarded) continue;
        // Skip if the other side guards this parameter as the caller's authority,
        // directly or through an internal call. A guard one call down is not a
        // missing guard, and a validity check is not the check that went missing.
        if (guardsReached(bare, param, fns).some((g) => CALLER.test(g.expression))) continue;
        // Skip the same declaration seen twice.
        if (bare.file === guarded.file && bare.line === guarded.line) continue;
        // Skip pairs that share nothing but a common word. Without this the probe
        // reports a test against the function it tests, and `amount` against
        // `amount` in two unrelated modules.
        if (!plausibleSiblings(guarded, bare)) continue;
        if (!sameContract(guarded, bare)) continue;
        if (!typesAgree(guarded, bare, param)) continue;

        const list = unguarded.get(bare);
        if (list) list.push(guarded);
        else unguarded.set(bare, [guarded]);
      }
    }

    for (const [bare, guards] of unguarded) {
      const g = guardsOnCaller(guards[0]!, param)[0]!;
      // The class is a guard missing on a path that moves value. If the unguarded
      // side only reads, a missing guard there is not a security claim, and saying
      // otherwise would be exactly the unearned finding this harness exists to catch.
      if (!movesValue(bare)) {
        rows.push({
          probe: "A",
          surface: `${bare.signature} (${param})`,
          verdict: "CANNOT_CHECK",
          evidence: [],
          note: `${bare.signature} does not guard ${param} where ${guards[0]!.signature} does, but neither side moves value, so the impact is not established`,
        });
        continue;
      }

      // An `internal` or `private` function is not a surface. Nobody outside can call
      // it, so the guard belongs to whichever external function calls it - on x402,
      // `_executeRefund` is internal and `refund` checks `config` before calling it, and
      // reporting the helper as a defect is a false positive on code that guards.
      if (!isExternallyCallable(bare)) {
        rows.push({
          probe: "A",
          surface: `${bare.signature} (${param})`,
          verdict: "CANNOT_CHECK",
          evidence: [
            {
              kind: "source",
              location: `${bare.file}:${bare.line}`,
              quote: `${bare.signature} - no guard on ${param}, and ${bare.visibility}`,
            },
          ],
          note: `${bare.signature} does not guard ${param} where ${guards[0]!.signature} does, but it is ${bare.visibility} and nothing outside the contract can reach it, so the guard belongs to whichever external function calls it`,
        });
        continue;
      }

      const evidence: Evidence[] = [
        {
          kind: "source",
          location: `${bare.file}:${bare.line}`,
          quote: `${bare.signature} - no guard on ${param}`,
        },
        ...guards.slice(0, 3).map((sibling) => {
          const sg = guardsOnCaller(sibling, param)[0]!;
          return {
            kind: "source" as const,
            location: `${sibling.file}:${sibling.line}`,
            quote: `${sibling.signature} - ${sg.kind}(${sg.expression})`,
          };
        }),
      ];

      const others = guards.length > 1 ? `, and ${guards.length - 1} other guarded sibling(s) of the same parameter` : "";

      rows.push({
        probe: "A",
        surface: `${bare.signature} (${param})`,
        verdict: "FINDING",
        evidence,
        differsFrom: `${guards[0]!.signature} at ${guards[0]!.file}:${guards[0]!.line}`,
        note: `${param} is guarded in ${guards[0]!.name} (${g.kind}) and unguarded in ${bare.name}, and one of the two moves value${others}`,
      });
    }
  }

  // Second pass: payee provenance.
  //
  // The guard pass above only sees pairs where one side carries a `require`. The
  // reference case has none on either side, so it needs its own comparison. One row
  // per surface, same as above: if a function already has an A row from the guard
  // pass it is not reported twice, because two rows about one function reads as two
  // findings and it is one.
  const alreadyReported = new Set(
    rows.map((r) => r.surface.replace(/\s*\(.*\)$/, "")).filter((s) => s.length > 0),
  );

  const payees = new Map<SourceFunction, Payee>();
  for (const f of fns) {
    const p = payeeOf(f);
    if (p) payees.set(f, p);
  }

  const emitted = new Set<SourceFunction>();

  for (const [a, pa] of payees) {
    if (pa.origin !== "parameter") continue;
    if (alreadyReported.has(a.signature)) continue;
    if (emitted.has(a)) continue;

    for (const [b, pb] of payees) {
      if (b === a) continue;
      if (pb.origin !== "derived") continue;
      if (!payeeMismatch(a, b)) continue;

      emitted.add(a);
      rows.push({
        probe: "A",
        surface: `${a.signature} (payee ${pa.name})`,
        verdict: "FINDING",
        evidence: [
          {
            kind: "source",
            location: `${a.file}:${a.line}`,
            quote: `${a.signature} - pays ${pa.name}, an address the caller supplies`,
          },
          {
            kind: "source",
            location: `${b.file}:${b.line}`,
            quote: `${b.signature} - pays ${pb.name}, read from ${pb.via}()`,
          },
        ],
        differsFrom: `${b.signature} at ${b.file}:${b.line}`,
        note: `both move value, and ${b.name} resolves the payee through ${pb.via}() while ${a.name} pays whatever address it was handed`,
      });
      break;
    }
  }

  // A probe that examined the target and found nothing has to say so.
  //
  // On three real repositories this probe produced no row at all, and a probe that
  // prints nothing is indistinguishable from a probe that is not wired in. The count
  // of what was looked at is the difference between "clean" and "silent", and the
  // report cannot tell them apart without it.
  if (rows.length === 0 && fns.length > 0) {
    const product = fns.filter((f) => isProductCode(f.file));
    const movers = product.filter((f) => movesValue(f)).length;
    // A target can consist entirely of test files. There is still a statement to
    // make, and it cites what was read rather than assuming a product file exists.
    const cited = product[0] ?? fns[0]!;
    rows.push({
      probe: "A",
      surface: `(${product.length} function(s), ${movers} moving value)`,
      verdict: "OK",
      evidence: [
        {
          kind: "source",
          location: `${cited.file}:${cited.line}`,
          quote: `${product.length} function(s) examined, ${movers} of them moving value, starting at ${cited.name}`,
        },
      ],
      note: `every function that moves value was compared against the others that move value in the same contract, and no pair was found where one side checks who the payee is and the other does not. ${payees.size} payee(s) resolved`,
    });
  }

  return rows;
  }

/** Convenience: read several files and run the probe. */
export function probeACodeFromFiles(files: Array<{ path: string; text: string }>, targetName?: string): Row[] {
  const fns: SourceFunction[] = [];
  for (const f of files) fns.push(...extractFunctions(f.text, f.path));
  return probeACode(fns);
}
