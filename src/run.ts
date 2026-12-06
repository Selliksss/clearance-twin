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
import { probeC } from "./probe-c.ts";
import { probeD } from "./probe-d.ts";
import { probeE } from "./probe-e.ts";
import { probeF } from "./probe-f.ts";
import { probeG } from "./probe-g.ts";
import { probeH } from "./probe-h.ts";
import { probeI } from "./probe-i.ts";
import { probeJ } from "./probe-j.ts";
import { probeK } from "./probe-k.ts";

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

/**
 * Every probe that runs, in report order.
 *
 * Exported so a test can drive exactly this list rather than its own imports. A is two
 * entries and not one, because it reads two surfaces - a spec and a source tree - and
 * keeping the list in one place is what stops a test from checking eleven probes while
 * twelve run, or the reverse.
 */
export const ALL_PROBES: Probe[] = [
  probeAOverSpec,
  probeAOverSource,
  probeB,
  probeC,
  probeD,
  probeE,
  probeF,
  probeG,
  probeH,
  probeI,
  probeJ,
  probeK,
];

// Registration order is report order.
for (const p of ALL_PROBES) register(p);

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
  return runLoaded(target);
}

/** Run against an already-loaded target, for tests. */
export async function runLoaded(target: Target): Promise<RunResult> {
  const rows: Row[] = [];
  for (const probe of applicable(target)) {
    // Probes may be sync or async; a sync one returns its array directly and
    // awaiting it is a no-op.
    rows.push(...(await probe.run(target)));
  }
  return {
    origin: target.origin,
    kind: target.kind,
    rows,
    skipped: notApplicable(target).map((p) => ({ id: p.id, question: p.question })),
  };
}

export { PROBES };
export type { Probe };
