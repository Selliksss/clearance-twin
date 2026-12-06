/**
 * Probe K - is the guard reachable by the party it constrains?
 *
 * Probe J asks whether a contract that *declares* an authority consults it. That
 * question needs the contract to name an authority: `Ownable`, `AccessControl`,
 * `modifier authorized`. Most guards name nothing. A spending cap, an allowlist, a
 * threshold and a registry are all guards, and none of them is an ownership library.
 *
 * This probe works from the constraint instead of from the declaration. It finds a
 * piece of state that is read inside a check, and then asks whether the check it
 * enforces can be rewritten by someone the check applies to. That is the shape the
 * field's own research says costs the most and has no detector:
 *
 *   "When an agent has access to the resources that are used to enforce its
 *    guardrails, those guardrails can't be relied on." - I-HITL, arXiv 2610.35835
 *
 * Nine of ten frontier models raised their own spending cap by reading the one-time
 * passcode out of their own inbox. The cap was not absent. It was present, and it was
 * reachable.
 *
 * The discriminator, arrived at by checking it against real code rather than by
 * reasoning:
 *
 *   - Uniswap's `setFeeToSetter` writes the global `feeToSetter`, and guards itself
 *     with `require(msg.sender == feeToSetter)`. Excluded: the write is protected by
 *     the very state it writes.
 *   - Safe's `changeThreshold` writes the global `threshold`, and carries the
 *     `authorized` modifier. Excluded: the authority is named, and probe J's list
 *     recognises it.
 *   - A per-caller cap - `limits[msg.sender] = newLimit` - is the caller moving its
 *     own limit, which is the point of a per-caller cap. Excluded: the write is keyed
 *     by the caller.
 *
 * What is left is a guard state that is not the caller's own, written by a function
 * that names no authority and consults nothing. That is a guard a stranger can move.
 */
import type { Row } from "./types.ts";
import type { SourceFile, Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { extractFunctions, type SourceFunction } from "./source.ts";
import { readDeclarations } from "./declarations.ts";

/** A modifier that consults an authority. */
const AUTHORITY_MODIFIER = /^(only|requires?Auth|auth|admin|owner|restricted|permissioned)/i;

/**
 * A guard that consults the caller.
 *
 * This was a list of authority names - owner, admin, governor, controller, treasury -
 * and the list is the bug: `require(msg.sender == guardian, "not the guardian")` is an
 * authority check and `guardian` was not on it, so the fixture's correctly guarded
 * setter came back as a finding. The shape is the thing, not the name: comparing the
 * caller against anything is a check on who may act.
 */
const AUTHORITY_GUARD = /\b(msg\.sender|_msgSender\(\))\s*(==|!=)|hasRole\s*\(|\bonlyOwner\b|requireOwner/i;

const DECLARES_LOCAL = /^\s*(?:uint\d*|int\d*|bool|address|string|bytes\d*|mapping|var)\b/;

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The line on which a function writes `name`, or null.
 *
 * `name[msg.sender] = ...` returns null: that is the caller moving its own value, and
 * a per-caller cap exists to be moved by its own caller. Anything else - a global, or
 * a subscript that is not the caller - is a write to a constraint that is not the
 * writer's to change.
 */
function writeOf(fn: SourceFunction, name: string, isMapping: boolean): string | null {
  const bare = new RegExp(`^\\s*(?:this\\.)?${esc(name)}\\s*(?:[+\\-*/]?=)\\s*[^=]`);
  const sub = new RegExp(`^\\s*(?:this\\.)?${esc(name)}\\s*\\[([^\\]]*)\\]\\s*(?:[+\\-*/]?=)\\s*[^=]`);
  for (const line of fn.body.split("\n")) {
    if (DECLARES_LOCAL.test(line) || /^\s*\/\//.test(line)) continue;
    const m = sub.exec(line);
    if (m) {
      // The caller writing its own entry is not a defect.
      if (/^\s*msg\.sender\s*$/.test(m[1] ?? "")) return null;
      if (isMapping) return line.trim();
      continue;
    }
    if (bare.test(line)) return line.trim();
  }
  return null;
}

/** Whether any guard of this function reads `name`. */
function readsInGuard(fn: SourceFunction, name: string): { line: number; expression: string } | null {
  const word = new RegExp(`\\b${esc(name)}\\b`);
  for (const g of fn.guards) if (word.test(g.expression)) return { line: g.line, expression: g.expression };
  return null;
}

export function probeKOverFiles(files: SourceFile[]): Row[] {
  const rows: Row[] = [];
  let examined = 0;
  let guardsSeen = 0;

  for (const file of files) {
    if (!file.path.endsWith(".sol")) continue;
    if (/(^|\/)(test|tests|mocks?)\//i.test(file.path)) continue;

    let fns: SourceFunction[];
    let decls: ReturnType<typeof readDeclarations>;
    try {
      fns = extractFunctions(file.text, file.path);
      decls = readDeclarations(file.text, file.path);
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
      examined += 1;

      const state = decls.filter((d) => d.kind === "stateVariable" && d.contract === contract && !d.isConstant);

      for (const v of state) {
        // 1. Is this variable read inside a check? If nothing checks against it, it
        //    constrains nothing and there is no guard to be reachable.
        const enforcer = contractFns.find((f) => readsInGuard(f, v.name));
        if (!enforcer) continue;
        const guard = readsInGuard(enforcer, v.name)!;
        guardsSeen += 1;

        const isMapping = /mapping/.test(v.text);

        for (const fn of contractFns) {
          if (fn.name === enforcer.name) continue;
          // A constructor runs once, at deployment, as the deployer. It is not a
          // caller, and reading it as one reported Uniswap's `feeToSetter = ...` at
          // line 15 and `factory = msg.sender` at line 61 - both constructors, both
          // correct code. The parser gives a constructor an empty name.
          if (fn.name === "" || fn.name === contract) continue;
          if (fn.visibility !== "external" && fn.visibility !== "public") continue;
          if (fn.modifiers?.some((m) => AUTHORITY_MODIFIER.test(m))) continue;
          if (fn.guards.some((g) => AUTHORITY_GUARD.test(g.expression))) continue;
          // A write protected by the state it writes is protected.
          if (fn.guards.some((g) => new RegExp(`\\b${esc(v.name)}\\b`).test(g.expression))) continue;

          const write = writeOf(fn, v.name, isMapping);
          if (!write) continue;

          rows.push({
            probe: "K",
            surface: `${contract}.${fn.signature} writes ${v.name}`,
            verdict: "FINDING",
            evidence: [
              { kind: "source", location: `${fn.file}:${fn.line}`, quote: write },
              { kind: "source", location: `${enforcer.file}:${guard.line}`, quote: guard.expression },
            ],
            differsFrom: `${v.name} is checked in ${enforcer.name} and written here by a function that names no authority`,
            note: `${v.name} is read in a check at ${enforcer.file}:${guard.line}, and ${fn.name} rewrites it for any caller, so the limit it enforces is one the caller can move`,
          });
        }
      }
    }
  }

  if (rows.length === 0) {
    rows.push({
      probe: "K",
      surface: `(${examined} contract(s), ${guardsSeen} guard value(s) checked)`,
      verdict: "OK",
      evidence: [
        {
          kind: "source",
          location: files[0]?.path ?? ".",
          quote: `${examined} contract(s) examined, ${guardsSeen} piece(s) of state read inside a check`,
        },
      ],
      note:
        guardsSeen === 0
          ? `${examined} contract(s) were read for state that a check consults, and none was found, so there is no guard here to be reachable`
          : `${guardsSeen} guard value(s) were found across ${examined} contract(s) and every write to one is either protected by the state it writes, guarded by a named authority, or the caller's own entry`,
    });
  }

  return rows;
}

export const probeK: Probe = {
  id: "K",
  question: "is the guard reachable by the party it constrains?",
  applies: (t: Target) => t.kind === "source",
  run: (t: Target) => (t.kind === "source" ? probeKOverFiles(t.files) : []),
};
