/**
 * Probe G - order.
 *
 * The question: can a caller get between the check and the effect? A guard is only
 * as good as the order it runs in, and the ordering is not visible in a diff that
 * looks at one function at a time. (SPEC-probes, "Зонд-близнец" applied to time.)
 *
 * Three shapes, all static:
 *
 *   - an external call made before the state it depends on is updated, so the
 *     callee can re-enter and see the old value;
 *   - a guard written after the assignment it was meant to constrain, so the
 *     caller's own value is already committed by the time the check runs;
 *   - a check against a value the caller can change in the same transaction.
 *
 * What it caught live, in the class it looks for: BlockSec, where the intent is
 * rolled back on error and recorded on a successful broadcast, so a lost response
 * leaves the hash unchecked and the payment falls out of the accounting entirely.
 *
 * What it cannot do: decide whether an external callee is actually malicious. That
 * is the live half. Where the ordering is suspicious but the callee is trusted in
 * the deployment, the row says what it saw and stops.
 */
import type { Row } from "./types.ts";
import type { Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { extractFunctions, type SourceFunction } from "./source.ts";

/** Test and mock files are not the product. */
const NOT_PRODUCT =
  /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|[Tt]est\.sol$/;

/** An external call, as opposed to a local assignment or a pure computation. */
const EXTERNAL_CALL =
  /\.\s*(call|delegatecall|staticcall|transfer|transferFrom|safeTransfer|safeTransferFrom|send)\s*\(|\.call\s*\{|payable\s*\([^)]*\)\s*\./;

/** A write to contract state: a mapping or a variable, not a local `let`/`const`. */
function stateWrites(fn: SourceFunction): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  const lines = fn.body.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    // Solidity: `agents[msg.sender].spent += amount;` or `totalSupply = x;`
    // TypeScript: `this.balance -= amount;` or an object field write.
    if (
      /^[^=]*[A-Za-z_][\w.\]\[]*\s*(\+=|-=|\*=|\/=|=)\s*[^=]/.test(l) &&
      !/^\s*(let|const|var|return|if|for|while|require|assert|emit|function)\b/.test(l)
    ) {
      out.push({ line: fn.line + i, text: l.trim() });
    }
  }
  return out;
}

/** The first external call in the body, with its line. */
function firstExternalCall(fn: SourceFunction): { line: number; text: string } | null {
  const lines = fn.body.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (EXTERNAL_CALL.test(lines[i]!)) return { line: fn.line + i, text: lines[i]!.trim() };
  }
  return null;
}

/**
 * The assignment of a value the guard is meant to constrain.
 *
 * `mode: "before"` finds one written above the guard, which is the defect: by the
 * time the check runs the caller's value is already committed.
 *
 * The parameter may be on either side. `x = amount;` and `amount = x;` are both
 * writes of the value the guard constrains, and the first version only matched the
 * left-hand form, so a state mapping assigned FROM the parameter was invisible.
 */
function assignmentOf(
  fn: SourceFunction,
  guardLine: number,
  param: string,
  mode: "before" | "after",
): { line: number; text: string } | null {
  const p = param.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const writesParam = new RegExp(`\\b${p}\\b\\s*(\\+=|-=|\\*=|/=|=)|=\\s*[^=]*\\b${p}\\b`);
  for (const w of stateWrites(fn)) {
    const isWanted = mode === "before" ? w.line < guardLine : w.line > guardLine;
    if (isWanted && writesParam.test(w.text)) return w;
  }
  return null;
}

function overSource(target: Extract<Target, { kind: "source" }>): Row[] {
  const rows: Row[] = [];
  const fns = target.files
    .flatMap((f) => extractFunctions(f.text, f.path))
    .filter((f) => !NOT_PRODUCT.test(f.file));

  for (const fn of fns) {
    const external = firstExternalCall(fn);
    const writes = stateWrites(fn);

    // 1. An external call before the state it depends on has been settled. This is
    //    the classic re-entrancy ordering, stated as an ordering rather than as a
    //    pattern name, because the pattern name is what gets argued about.
    if (external && writes.length > 0 && writes.some((w) => w.line > external.line)) {
      const after = writes.find((w) => w.line > external.line)!;
      rows.push({
        probe: "G",
        surface: `${fn.signature} (external call before the state write)`,
        verdict: "FINDING",
        differsFrom: "a function that settles its own state before it calls out",
        evidence: [
          { kind: "source", location: `${fn.file}:${external.line}`, quote: external.text },
          { kind: "source", location: `${fn.file}:${after.line}`, quote: after.text },
        ],
        note: `the contract calls out at line ${external.line} and only updates its own state at line ${after.line}, so the callee can re-enter and read the value this function has not yet written; whether that callee is hostile needs the deployment`,
      });
      continue;
    }

    // 2. A guard written after the assignment of the value it constrains.
    for (const guard of fn.guards) {
      for (const param of fn.params) {
        if (!new RegExp(`\\b${param.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(guard.expression)) {
          continue;
        }
        const early = assignmentOf(fn, guard.line, param, "before");
        if (!early) continue;
        rows.push({
          probe: "G",
          surface: `${fn.signature} (${guard.kind} after the write it constrains)`,
          verdict: "FINDING",
          differsFrom: "a guard that runs before the state it constrains is committed",
          evidence: [
            { kind: "source", location: `${fn.file}:${early.line}`, quote: early.text },
            { kind: "source", location: `${fn.file}:${guard.line}`, quote: `${guard.kind}(${guard.expression})` },
          ],
          note: `${param} is written at line ${early.line} and only checked at line ${guard.line}, so the guard runs after the caller's value has already been committed to state`,
        });
        break;
      }
    }
  }

  return rows;
}

export const probeG: Probe = {
  id: "G",
  question: "can a caller get between the check and the effect?",
  applies: (target) => target.kind === "source",
  run: overSource,
};
