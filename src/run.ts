/**
 * The runner.
 *
 * SPEC-probes, "Обвязка": the input is a target, the runner decides which probes
 * apply, runs them, and collects the evidence. The one property it must not lose
 * is that a probe which could not decide says so - "cannot check" is a result and
 * a silence is not.
 *
 * Adding a probe is adding a file and registering it here. Nothing else changes.
 */
import type { Row } from "./types.ts";
import { loadTarget, type Target } from "./target.ts";
import { PROBES, applicable, notApplicable, register, type Probe } from "./registry.ts";
import { probeA } from "./probe-a.ts";
import { probeACodeFromFiles } from "./probe-a-code.ts";
import { probeB } from "./probe-b.ts";
import { probeD } from "./probe-d.ts";
import { probeE } from "./probe-e.ts";

/**
 * The two existing probes predate the registry: they are plain functions. They are
 * wrapped rather than rewritten, so the tests that pin their behaviour keep
 * testing the same code.
 */
const probeAOverSpec: Probe = {
  id: "A",
  question: "does a sibling operation carry the constraint its twin carries?",
  applies: (t) => t.kind === "openapi",
  run: (t) => (t.kind === "openapi" ? probeA(t.surface) : []),
};

const probeAOverSource: Probe = {
  id: "A",
  question: "does a sibling function apply the guard its twin applies?",
  applies: (t) => t.kind === "source",
  run: (t) => (t.kind === "source" ? probeACodeFromFiles(t.files, t.origin) : []),
};

// Registration order is report order.
for (const p of [probeAOverSpec, probeAOverSource, probeB, probeD, probeE]) register(p);

export interface RunResult {
  origin: string;
  kind: Target["kind"];
  rows: Row[];
  /** Probes that had nothing to look at here, named rather than hidden. */
  skipped: Array<{ id: string; question: string }>;
}

/** Run every applicable probe against one target. */
export async function runTarget(input: string): Promise<RunResult> {
  const target = await loadTarget(input);

  const rows: Row[] = [];
  for (const probe of applicable(target)) {
    rows.push(...probe.run(target));
  }

  return {
    origin: target.origin,
    kind: target.kind,
    rows,
    skipped: notApplicable(target).map((p) => ({ id: p.id, question: p.question })),
  };
}

/** Run against an already-loaded target, for tests. */
export function runLoaded(target: Target): RunResult {
  const rows: Row[] = [];
  for (const probe of applicable(target)) rows.push(...probe.run(target));
  return {
    origin: target.origin,
    kind: target.kind,
    rows,
    skipped: notApplicable(target).map((p) => ({ id: p.id, question: p.question })),
  };
}

export { PROBES };
export type { Probe };
