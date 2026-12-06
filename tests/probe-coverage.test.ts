/**
 * Every probe is either a detector or a reporter, and says which.
 *
 * A probe that returns rows and can never return a FINDING is indistinguishable, from
 * the outside, from a probe that works and finds nothing. That is the same trap as a
 * loader that cannot reach the shape a probe was written for, and it is why this file
 * exists: the split is asserted here rather than left to be inferred from a run.
 *
 * Nine probes detect. Each is run against the fixtures and has to fire on at least one
 * of them. Two report, because their questions need the deployment:
 *
 *   - C asks whether an invariant the platform calls its own can be broken by a lawful
 *     action. The rule is stated in the target's own prose and the check is in its own
 *     code; whether the check fires on every path needs a running target. Its rows name
 *     the promise and where it is stated.
 *   - E asks which records that reputation leans on can be authored from outside. Every
 *     event is authored by whoever emits it - that is what an event is - so the source
 *     cannot make it a defect. What made the Voicescape case real was off-chain: the
 *     platform's trust score read that record as evidence, and nothing in the source says
 *     which records are read.
 *
 * The list under test is `ALL_PROBES`, which is the list that runs. A is two entries in
 * it and not one, because it reads a spec and a source tree, and a test with its own
 * imports would have checked eleven probes while twelve ran.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTarget, type Target } from "../src/target.ts";
import { ALL_PROBES } from "../src/run.ts";

const FIXTURES = [
  "examples/voicescape-pair",
  "examples/divergent-api",
  "examples/agent-registry",
  "examples/check-then-effect",
  "examples/unconsulted-authority",
  "examples/guard-reachable",
  "examples/dao-refund",
  "examples/wrong-constructor",
];

const targets: Target[] = [];
for (const f of FIXTURES) targets.push(await loadTarget(f));

/** Every row a probe produces across every fixture. */
async function rowsOf(id: string): Promise<Array<{ verdict: string; surface: string }>> {
  const out: Array<{ verdict: string; surface: string }> = [];
  for (const probe of ALL_PROBES.filter((p) => p.id === id)) {
    for (const t of targets) {
      if (!probe.applies(t)) continue;
      out.push(...((await probe.run(t)) as Array<{ verdict: string; surface: string }>));
    }
  }
  return out;
}

const DETECTORS = ["A", "B", "D", "F", "G", "H", "I", "J", "K"];
const REPORTERS = ["C", "E"];

test("the fixture list reaches every registered probe", () => {
  // A probe that no fixture is applicable to produces no row, and would pass both of the
  // tests below for the wrong reason.
  for (const id of [...DETECTORS, ...REPORTERS]) {
    const applies = ALL_PROBES.filter((p) => p.id === id).some((p) => targets.some((t) => p.applies(t)));
    assert.ok(applies, `no fixture is applicable to probe ${id}`);
  }
});

for (const id of DETECTORS) {
  test(`${id} fires on the shape it was written for`, async () => {
    const rows = await rowsOf(id);
    const fired = rows.filter((r) => r.verdict === "FINDING");
    assert.ok(
      fired.length > 0,
      `${id} is listed as a detector and produced no finding on any fixture; rows were: ${rows.map((r) => `${r.verdict} ${r.surface}`).join(" | ")}`,
    );
  });
}

for (const id of REPORTERS) {
  test(`${id} reports rather than detects, and still speaks`, async () => {
    const rows = await rowsOf(id);
    assert.equal(
      rows.filter((r) => r.verdict === "FINDING").length,
      0,
      `${id} has no finding condition; if it gained one, move it to DETECTORS`,
    );
    assert.ok(rows.length > 0, `${id} produced no row at all, which is indistinguishable from not being wired in`);
  });
}
