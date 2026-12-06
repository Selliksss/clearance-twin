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
  /\.\s*(call|delegatecall|staticcall|transfer|transferFrom|safeTransfer|safeTransferFrom|send)\s*\(|\.\s*(call|delegatecall)\s*[.{]|payable\s*\([^)]*\)\s*\./;

/**
 * A modifier that already defends the ordering.
 *
 * Shape 1 below is the classic check/effect inversion, and on a first run against a
 * well-audited repository it fired on every function that calls out and writes state
 * afterwards. Sablier alone produced thirty-nine of them, all false: every one of
 * those functions carries `nonReentrant`, which is exactly the defence the shape is
 * about. Reporting the shape without looking for the defence is the unearned claim
 * this harness exists to catch.
 */
const REENTRANCY_GUARD = /\b(no|non)?_?reentran(t|cy)/i;

function hasReentrancyGuard(fn: SourceFunction): boolean {
  // The modifier list as well as the guards. A `nonReentrant` modifier is not a
  // `require` inside the body, so it lives in a different field, and reading only the
  // guards reported the correctly guarded `withdrawGuarded` in the fixture as a
  // finding. The comment above says this defence is exactly what the shape is about;
  // the code was looking for it in one of the two places it can be.
  if (fn.modifiers?.some((m) => REENTRANCY_GUARD.test(m))) return true;
  return fn.guards.some((g) => REENTRANCY_GUARD.test(g.expression));
}

/**
 * A call that hands over enough gas to call back.
 *
 * `transfer` and `send` forward 2300 gas, which is enough to log and not enough to
 * re-enter. They are the remedy for this shape rather than an instance of it, so they are
 * excluded from both the finding and the lead. Keeping them in the lead reported
 * `withdrawBalance_fixed_2` - whose body is `msg.sender.transfer(...)` followed by the
 * state write, under a comment saying that is what makes it safe - as a window a caller
 * might stand in.
 */
const REENTRANCY_VECTOR =
  /\.\s*(call|delegatecall)\s*[({.]|payable\s*\([^)]*\)\s*\.\s*(call|delegatecall)\s*[({.]|(?<!msg\.sender\s*)(?<!\)\s*)\.\s*(safeTransfer|safeTransferFrom|transferFrom)\s*\(|\b[a-zA-Z_]\w*\s*\.\s*transfer\s*\(/;

/**
 * The 2300-gas send, which is the remedy and not the vector.
 *
 * `msg.sender.transfer(x)` and `payable(to).transfer(x)` forward 2300 gas: enough to log,
 * not enough to call back. `token.transfer(to, amount)` and `token.safeTransfer(...)` are
 * ordinary calls into another contract and a malicious one can re-enter from either. The
 * difference is the receiver, not the method name, so the exclusion is by receiver.
 */
const LOW_GAS_SEND = /(msg\.sender|_msgSender\s*\(\s*\)|payable\s*\([^)]*\))\s*\.\s*(transfer|send)\s*\(/;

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

/** The first call out that forwards enough gas to call back. */
function firstReentrancyVector(fn: SourceFunction): { line: number; text: string } | null {
  const lines = fn.body.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (LOW_GAS_SEND.test(l)) continue;
    if (REENTRANCY_VECTOR.test(l)) return { line: fn.line + i, text: l.trim() };
  }
  return null;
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
 * Whether the call hands control to the caller itself.
 *
 * This is the line between a lead and a finding, and it is the only line shape 1 has.
 * "An external call before the state write" is a lead, because the callee may be a
 * trusted protocol contract and the ordering may be deliberate - Uniswap's `swap`
 * transfers out before it settles its reserves, and the K check after it is the
 * defence, so reporting the shape alone would be a false positive on correct code.
 *
 * `msg.sender.call{value: x}("")` is not that. The callee is not a contract the
 * deployment chose; it is whoever is calling, and the contract says so in the source.
 * A function that hands control to its own caller and only then settles the state
 * that caller can read is a contradiction between two things the same file states:
 * that the balance bounds what the caller can take, and that the caller runs before
 * the balance is written. Nothing about the deployment is needed to see it.
 *
 * `to.call` and `token.transfer(to, ...)` are not this, because `to` is a parameter
 * and a parameter may be any address including a trusted one.
 */
function callsBackToCaller(text: string): boolean {
  // `call` and `delegatecall` only. `transfer` and `send` forward 2300 gas, which is
  // enough to log and not enough to call back - they are the standard *fix* for this
  // shape, not an instance of it. Including them reported
  // `not-so-smart-contracts/reentrancy/Reentrancy.sol:withdrawBalance_fixed_2`, whose
  // body is `msg.sender.transfer(userBalance[msg.sender]); userBalance[msg.sender] = 0;`
  // under a comment saying in as many words that `send` and `transfer` are safe here.
  // A probe that reports the documented remedy as the defect is worse than one that
  // stays quiet.
  // The character after the method name is `(` in the modern form,
  // `msg.sender.call{value: x}("")`, and `.` in the pre-0.5 form,
  // `msg.sender.call.value(x)()`. Requiring `(` missed the second, which is the syntax
  // every reentrancy example from that era is written in - including the vulnerable
  // `withdrawBalance` in not-so-smart-contracts, while the probe stayed quiet on it and
  // reported nothing at all.
  return (
    /\bmsg\.sender\s*\.\s*(call|delegatecall)\s*[({.]/.test(text) ||
    /payable\s*\(\s*msg\.sender\s*\)\s*\.\s*(call|delegatecall)\s*[({.]/.test(text) ||
    /\b_msgSender\s*\(\s*\)\s*\.\s*(call|delegatecall)\s*[({.]/.test(text)
  );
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
    const vector = firstReentrancyVector(fn);
    const writes = stateWrites(fn);

    // 1. An external call before the state it depends on has been settled. This is
    //    the classic re-entrancy ordering, stated as an ordering rather than as a
    //    pattern name, because the pattern name is what gets argued about.
    //
    //    Only when nothing on the function already defends it. With a reentrancy
    //    guard in place the ordering is deliberate and safe, and reporting it would
    //    be the same unearned claim in the opposite direction.
    if (
      vector &&
      writes.length > 0 &&
      writes.some((w) => w.line > vector.line) &&
      !hasReentrancyGuard(fn)
    ) {
      const external = vector;
      const after = writes.find((w) => w.line > external.line)!;
      // The callee decides whether this is a contradiction or a lead. Handing control
      // to the caller is stated in the source; handing it to a parameter is not enough
      // to say anything, because the parameter may be a trusted contract and the
      // ordering may be the deliberate one.
      const toCaller = callsBackToCaller(external.text);
      rows.push({
        probe: "G",
        surface: `${fn.signature} (${toCaller ? "hands control to the caller" : "external call"} before the state write)`,
        verdict: toCaller ? "FINDING" : "CANNOT_CHECK",
        evidence: [
          { kind: "source", location: `${fn.file}:${external.line}`, quote: external.text },
          { kind: "source", location: `${fn.file}:${after.line}`, quote: after.text },
        ],
        differsFrom: toCaller ? `the callee at line ${external.line} is the caller, and the state it can read is written at line ${after.line}` : undefined,
        note: toCaller
          ? `the contract hands control to msg.sender at line ${external.line} and only writes the state that caller can read at line ${after.line}, with no reentrancy guard, so a caller that re-enters from the call reads the value it is about to overwrite`
          : `the contract calls out at line ${external.line} and only updates its own state at line ${after.line}, with no reentrancy guard on the function; whether a caller can stand in that gap and read the unwritten value needs the deployment, so this is a lead rather than a finding`,
      });
      continue;
    }

    // 3. The ordering that is correct, stated as a judgement.
    //
    //    A function that both writes its own state and hands control outside is the
    //    case this probe exists for, and until now it produced a row only when the
    //    order was wrong. A function that settles its state before it calls out is
    //    the answer the probe is looking for, and saying so is the difference between
    //    a tool that found nothing and a tool that looked.
    if (external && writes.length > 0 && !writes.some((w) => w.line > external.line)) {
      // A guard that runs after the call out is not settled state, it is the window
      // rule 2 exists to describe. Reporting this as ordered would hide the case the
      // probe is for: `limit[who] = amount; token.safeTransfer(...); require(amount
      // <= 1000)`. The write is before the call, and the check on the value written
      // is after it.
      const guardAfterCall = fn.guards.some((g) => g.line > external.line);
      if (!guardAfterCall) {
        const last = writes[writes.length - 1]!;
        rows.push({
          probe: "G",
          surface: `${fn.signature} (state settled before the call out)`,
          verdict: "OK",
          evidence: [
            { kind: "source", location: `${fn.file}:${last.line}`, quote: last.text },
            { kind: "source", location: `${fn.file}:${external.line}`, quote: external.text },
          ],
          note: `the contract updates its own state at line ${last.line} and only then calls out at line ${external.line}, and no check runs after the call. A caller that re-enters from it reads the settled value, not the one being written`,
        });
        continue;
      }
    }

    // A function that hands control outside and writes nothing is the other half of
    // the same statement: there is no state to be caught mid-write.
    if (external && writes.length === 0) {
      rows.push({
        probe: "G",
        surface: `${fn.signature} (calls out, writes no state)`,
        verdict: "OK",
        evidence: [{ kind: "source", location: `${fn.file}:${external.line}`, quote: external.text }],
        note: "this function calls out and writes no state of its own, so there is nothing a re-entrant caller could read half-written",
      });
      continue;
    }

    // 2. A guard written after the assignment of the value it constrains.
    //
    //    Only a defect when something external happens in between. A revert undoes
    //    every write in the transaction, so a check that runs after a write is
    //    harmless on its own; it matters when the caller has been handed control
    //    before the check, which is the re-entrancy window. Without that condition
    //    this shape fired on every trailing `assert`, and Sablier's invariants came
    //    back as findings.
    if (hasReentrancyGuard(fn)) continue;

    for (const guard of fn.guards) {
      if (guard.kind === "modifier") continue;
      for (const param of fn.params) {
        if (!new RegExp(`\\b${param.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(guard.expression)) {
          continue;
        }
        const early = assignmentOf(fn, guard.line, param, "before");
        if (!early) continue;
        // Is there an external call between the write and the check?
        const lines = fn.body.split("\n");
        const between = lines.some((l, i) => {
          const at = fn.line + i;
          return at > early.line && at < guard.line && !LOW_GAS_SEND.test(l) && REENTRANCY_VECTOR.test(l);
        });
        if (!between) continue;
        rows.push({
          probe: "G",
          surface: `${fn.signature} (${guard.kind} after the write it constrains)`,
          verdict: "CANNOT_CHECK",
          evidence: [
            { kind: "source", location: `${fn.file}:${early.line}`, quote: early.text },
            { kind: "source", location: `${fn.file}:${guard.line}`, quote: `${guard.kind}(${guard.expression})` },
          ],
          note: `${param} is written at line ${early.line} and only checked at line ${guard.line}, and something external happens in between; whether that window is reachable needs the deployment, so this is a lead rather than a finding`,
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
