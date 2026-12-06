/**
 * Probes B and D, on a spec target.
 *
 * Neither of these two probes was ever wrong. Their fixture was unreachable.
 * `examples/divergent-api` is a directory holding one `openapi.json`, and the loader
 * classified a directory with no source files as source and then refused it - "no
 * readable source files were found". B and D are the two probes that read a spec, so the
 * two probes that need a spec target most had no fixture at all, and a run over the
 * examples directory reported that as an unreadable input rather than as missing
 * coverage. A loader that cannot reach the shape a probe was written for looks exactly
 * like a probe that finds nothing.
 *
 * B's finding is the shape it was written after: Voicescape B1, where the human/agent
 * label was self-declared and the platform handed it back as a fact.
 *
 * D's finding is two of the platform's own surfaces disagreeing about one fact, with no
 * rule anywhere saying which is right.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTarget } from "../src/target.ts";
import { probeB } from "../src/probe-b.ts";
import { probeD } from "../src/probe-d.ts";

const DIR = "examples/divergent-api";

test("the loader reaches a spec sitting alone in a directory", async () => {
  const target = await loadTarget(DIR);
  assert.equal(target.kind, "openapi", "a directory whose only document is a spec is a spec target");
});

test("B reports a caller-supplied field handed back as a fact", async () => {
  const target = await loadTarget(DIR);
  const rows = await probeB.run(target);
  const fired = rows.filter((r) => r.verdict === "FINDING");
  assert.equal(fired.length, 1, `expected one finding, got: ${fired.map((r) => r.surface).join(" | ")}`);
  assert.match(fired[0]!.surface, /label/);
  assert.equal(fired[0]!.evidence.length, 2, "both the declaration in and the report out are cited");
  assert.match(fired[0]!.differsFrom ?? "", /treats it as a property of the entity/);
});

test("D reports two surfaces disagreeing about one fact", async () => {
  const target = await loadTarget(DIR);
  const rows = await probeD.run(target);
  const fired = rows.filter((r) => r.verdict === "FINDING");
  const facts = fired.map((r) => r.surface.split(" ")[0]).sort();
  assert.deepEqual(facts, ["recipient", "sender"], `got: ${fired.map((r) => r.surface).join(" | ")}`);
  for (const f of fired) assert.match(f.note, /cannot reconcile them without a rule that is nowhere written/);
});

test("D does not report a fact whose shape agrees everywhere", async () => {
  // A is the probe that reads a single surface, and on this spec it is OK for both
  // facts - so D's finding is about the disagreement, not about the field existing.
  const target = await loadTarget(DIR);
  const d = await probeD.run(target);
  assert.ok(!d.some((r) => /^label /.test(r.surface) && r.verdict === "FINDING"));
});
