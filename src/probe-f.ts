/**
 * Probe F - the check that cannot fire.
 *
 * The question the spec calls the root of them all: for every guard, is there an
 * input on which it refuses? A guard with no such input is a decoration, and the
 * platform reports it as a pass. (SPEC-probes, "Зонд-непроваливаемость".)
 *
 * This is the static half, and it is the half that catches the real cases:
 *
 *   - a guard whose condition is always true, so it never fires;
 *   - a guard written after the value it was supposed to protect has already been
 *     moved;
 *   - a guard that only exists on the path where nothing happens.
 *
 * What it caught live, in the class it looks for: AsterPay's `catch { sanctioned =
 * true }`, which is closed on the revert path and open when the oracle is unset;
 * XPay's `checkSpendingLimits` reachable only in the catch branch for a 402, so
 * the limit is never checked when the payment actually goes through; Veto, where a
 * missing row returns `passed`.
 *
 * What it cannot do: decide that a guard which *can* refuse is actually reached on
 * the path that matters. That is the live half, and where the static read is not
 * certain the row is CANNOT_CHECK.
 */
import type { Row } from "./types.ts";
import type { Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { extractFunctions, type Guard, type SourceFunction } from "./source.ts";

/** Test and mock files are not the product. */
const NOT_PRODUCT =
  /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|[Tt]est\.sol$/;

/** A condition that is true for every input, so the guard can never refuse. */
function isAlwaysTrue(expression: string): boolean {
  const e = expression.replace(/\s+/g, " ").trim();
  // require(true) / assert(true)
  if (/^(true|1)$/.test(e)) return true;
  // A comparison that is trivially satisfied by the type: unsigned >= 0, and the
  // same for a length that cannot be negative.
  if (/^[A-Za-z_][\w.]*\s*>=\s*0$/.test(e)) return true;
  if (/^[A-Za-z_][\w.]*\s*<=\s*(type\(uint\d+\)\.max|2\s*\*\*\s*\d+)/.test(e)) return true;
  // `x == x`, and its negation.
  const selfCmp = /^([A-Za-z_][\w.]*)\s*(==|<=|>=)\s*\1$/.exec(e);
  if (selfCmp) return true;
  return false;
}

/** A condition that is false for every input, so the guard always refuses. */
function isAlwaysFalse(expression: string): boolean {
  const e = expression.replace(/\s+/g, " ").trim();
  if (/^(false|0)$/.test(e)) return true;
  return false;
}

/**
 * Does this function move value anywhere in its body?
 *
 * A *call*, not a mention: the word `transfer` appears in field names, error
 * strings and comments, and matching it loosely made a payload parser look like a
 * function that moves money.
 */
/**
 * A call that moves value out.
 *
 * `sendTransaction` was added and removed. It is a value-moving call off-chain, and
 * adding it made this probe report `createFacilitator` in x402, where the "transfer"
 * it found was `sendTransaction: (args) => ...`, an object property being defined,
 * and the guard was two hundred lines away in another function. The TypeScript reader
 * finds a function by regex and its boundary was wrong; the rule was right and the
 * input was not. A false finding on real code costs more than the recall it buys.
 *
 * The leading `_` matters and was missing. Real code moves tokens through a helper
 * named `_safeTransfer`, not `x.safeTransfer`, and a regex that demanded a dot saw
 * none of it: a mutation test moved a check below `_safeTransfer` in Uniswap's `swap`
 * and this probe said nothing, because `valueLeavesAt` returned null for the whole
 * function. The dotted form is still matched, and so are the underscore-prefixed
 * helpers, which is how OpenZeppelin and Solmate name them.
 */
const VALUE_CALL =
  /(?:\.|_)(?:safe)?[Tt]ransfer(?:[Ff]rom)?\s*\(|\.send\s*\(|\.call\s*\{\s*value|payable\s*\([^)]*\)\s*\.\s*[Tt]ransfer\s*\(/;

function movesValue(f: SourceFunction): boolean {
  return VALUE_CALL.test(f.body);
}

/**
 * The line at which the value leaves, if it does.
 *
 * A guard written after this line protects nothing: the money is already gone, and
 * the refusal that follows unwinds a transaction that has already done its work on
 * the path where the caller controls the ordering.
 */
function valueLeavesAt(f: SourceFunction): number | null {
  const lines = f.body.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (VALUE_CALL.test(lines[i]!)) {
      return f.line + i;
    }
  }
  return null;
}

/** A guard that sits only inside a catch or an error-handling branch. */
function onlyInCatch(f: SourceFunction, guard: Guard): boolean {
  const lines = f.body.split("\n");
  const offset = guard.line - f.line;
  if (offset < 0 || offset >= lines.length) return false;
  // Look upwards for the enclosing `catch` without crossing a closing brace that
  // would put us outside it.
  let depth = 0;
  for (let i = offset; i >= 0; i--) {
    const l = lines[i]!;
    for (let j = l.length - 1; j >= 0; j--) {
      if (l[j] === "}") depth++;
      else if (l[j] === "{") depth--;
    }
    if (/\bcatch\b/.test(l) && depth <= 0) return true;
    if (depth < -1) break;
  }
  return false;
}

function overSource(target: Extract<Target, { kind: "source" }>): Row[] {
  const rows: Row[] = [];
  const fns = target.files
    .flatMap((f) => extractFunctions(f.text, f.path))
    .filter((f) => !NOT_PRODUCT.test(f.file));

  for (const fn of fns) {
    if (fn.guards.length === 0) continue;

    const leavesAt = valueLeavesAt(fn);

    for (const guard of fn.guards) {
      const where = `${fn.file}:${guard.line}`;

      // 1. A condition that is always true never refuses.
      if (isAlwaysTrue(guard.expression)) {
        rows.push({
          probe: "F",
          surface: `${fn.signature} (${guard.kind})`,
          verdict: "FINDING",
          differsFrom: "a guard that can refuse on some input",
          evidence: [
            {
              kind: "source",
              location: where,
              quote: `${guard.kind}(${guard.expression})`,
            },
          ],
          note: `this condition is true for every input, so the guard can never refuse; a check that cannot fail is reported as a pass`,
        });
        continue;
      }

      // 2. A condition that is always false refuses everything, which is not a
      //    vulnerability but is certainly not the check the author meant.
      if (isAlwaysFalse(guard.expression)) {
        rows.push({
          probe: "F",
          surface: `${fn.signature} (${guard.kind})`,
          verdict: "FINDING",
          differsFrom: "a guard that distinguishes one input from another",
          evidence: [{ kind: "source", location: where, quote: `${guard.kind}(${guard.expression})` }],
          note: `this condition is false for every input, so the function can never succeed; the check does not discriminate, it blocks`,
        });
        continue;
      }

      // 3. A guard written after the value has already left, where that matters.
      //
      //    In Solidity it does not. A revert unwinds every effect in the transaction,
      //    so a `require` below a `transfer` protects exactly what it would have
      //    protected above it. Uniswap's `swap` transfers optimistically and then
      //    checks the invariant, which is correct code, and a mutation test that made
      //    the transfer visible produced three findings on it.
      //
      //    Off-chain there is no rollback. A check after a payment has been sent
      //    cannot unsend it, and that is the case this rule is for.
      const rollback = fn.file.endsWith(".sol");
      if (!rollback && leavesAt !== null && guard.line > leavesAt && movesValue(fn)) {
        rows.push({
          probe: "F",
          surface: `${fn.signature} (${guard.kind} after the transfer)`,
          verdict: "FINDING",
          differsFrom: "a guard that runs before the value moves",
          evidence: [
            { kind: "source", location: where, quote: `${guard.kind}(${guard.expression})` },
            {
              kind: "source",
              location: `${fn.file}:${leavesAt}`,
              quote: "the value leaves the contract above this line",
            },
          ],
          note: `the guard is written after the transfer it was meant to protect, so on the path it guards the money has already moved`,
        });
        continue;
      }

      // 4. A guard that exists only where nothing happened.
      //
      //    Only a refusal counts here. A `throw` inside a catch is error
      //    propagation - re-throwing or wrapping what already failed - and it is
      //    the ordinary shape of that code, not a check that missed its path. The
      //    real case is a state write or a refusal that lives only in the handler,
      //    which is what AsterPay's `catch { sanctioned = true }` does.
      if (guard.kind !== "throw" && guard.kind !== "if" && onlyInCatch(fn, guard)) {
        rows.push({
          probe: "F",
          surface: `${fn.signature} (${guard.kind} in a catch)`,
          verdict: "FINDING",
          differsFrom: "a guard on the path where the action succeeds",
          evidence: [
            { kind: "source", location: where, quote: `${guard.kind}(${guard.expression})` },
            {
              kind: "source",
              location: `${fn.file}:${fn.line}`,
              quote: `${fn.name} contains this guard only inside error handling`,
            },
          ],
          note: `this guard is reachable only when the operation has already failed, so it cannot stop the path where it succeeds`,
        });
        continue;
      }
    }
  }

  // A probe that examined the guards and found none that cannot fire has to say so,
  // and say how many it looked at. Printing nothing is indistinguishable from not
  // being wired in, and this probe produced no row at all on three real targets.
  if (rows.length === 0) {
    const product = fns.filter((f) => !NOT_PRODUCT.test(f.file));
    const guards = product.reduce((n, f) => n + f.guards.length, 0);
    if (guards > 0) {
      rows.push({
        probe: "F",
        surface: `(${guards} guard(s) across ${product.length} function(s))`,
        verdict: "OK",
        evidence: [
          {
            kind: "source",
            location: `${product[0]!.file}:${product[0]!.line}`,
            quote: `${guards} guard(s) across ${product.length} function(s) examined, starting at ${product[0]!.name}`,
          },
        ],
        note: `every guard in this target was examined for an input on which it refuses, and none was found whose condition is true for every input, written after the value has already left, or reachable only where the operation has already failed. Whether each one fires on every path still needs the deployment`,
      });
    }
  }

  return rows;
}

export const probeF: Probe = {
  id: "F",
  question: "for each guard, is there an input on which it actually refuses?",
  applies: (target) => target.kind === "source",
  run: overSource,
};
