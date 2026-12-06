/**
 * The live half.
 *
 * The static probes end rows with "needs the live target" and this is what answers
 * them. Three things have to hold, and the third is the one that matters:
 *
 *   1. a target that stores what a caller declared produces a finding, with a hash
 *   2. a target that does not repeat the value back produces no finding
 *   3. a target that does not build produces neither, and says so
 *
 * The second is the negative control. Without it a live half that always reported a
 * finding would pass every test in this file, and the whole reason the static half
 * refuses to guess is that a reader who cannot trust one row cannot use any row.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ask } from "../src/live.ts";
import { runTarget } from "../src/run.ts";
import type { LiveQuestion } from "../src/types.ts";

/** The question the fixture raises, taken from the harness rather than written out. */
async function questionFrom(root: string): Promise<LiveQuestion> {
  const result = await runTarget(root);
  const row = result.rows.find((r) => r.live);
  assert.ok(row, `expected a live question from ${root}, got: ${result.rows.map((r) => r.surface).join(" | ")}`);
  return row!.live!;
}

test("probe B phrases a question a run can answer", async () => {
  const q = await questionFrom("examples/agent-registry");
  assert.equal(q.contract, "AgentRegistry");
  assert.equal(q.call.signature, "registerAgent(bool,string)");
  assert.deepEqual(q.call.args, ["true", ""]);
  assert.equal(q.observe?.signature, "isHuman(address)");
  assert.equal(q.expected, "true");
  // The stranger has to be the one calling, or the run proves nothing.
  assert.ok(q.observe?.args.some((a) => a.includes("{stranger}")));
});

test("a stranger makes the target report what it declared", async () => {
  const q = await questionFrom("examples/agent-registry");
  const answer = await ask(q, "examples/agent-registry");
  assert.equal(answer.verdict, "FINDING", answer.note);

  const tx = answer.evidence.find((e) => e.kind === "tx");
  assert.ok(tx, "a finding from a run carries the transaction it happened in");
  assert.match(tx!.hash, /^0x[0-9a-f]{64}$/, "and the hash is a hash, not a placeholder");
});

test("the same shape is not a finding when the reader answers with something else", async () => {
  // `Ignored.isHuman` reads the very field `declare` wrote, so the static read cannot
  // tell it from the fixture, and Probe B asks the same question about both. The run
  // separates them, which is the whole claim the live half makes.
  const q = await questionFrom("examples/live-negative");
  const answer = await ask(q, "examples/live-negative");
  assert.equal(answer.verdict, "OK", answer.note);
  assert.ok(
    answer.evidence.some((e) => e.kind === "tx"),
    "it still ran, and still says what it ran",
  );
});

test("a target that does not build is cannot-check, not a finding", async () => {
  const dir = mkdtempSync(join(tmpdir(), "clearance-broken-"));
  try {
    writeFileSync(
      join(dir, "Broken.sol"),
      "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.20;\ncontract Broken { function f() external { this.nothing(); } }\n",
    );
    const answer = await ask(
      {
        file: join(dir, "Broken.sol"),
        contract: "Broken",
        claim: "nothing, because it will not build",
        call: { signature: "f()", args: [] },
        observe: { signature: "f()", args: [] },
        expected: "true",
      },
      dir,
    );
    assert.equal(answer.verdict, "CANNOT_CHECK");
    assert.match(answer.note, /does not compile/);
    assert.equal(answer.evidence.length, 0, "a run that never happened cites nothing");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("no question is asked when the shape is not whole", async () => {
  // A self-declared parameter with no reader that hands it back is a lead and not a
  // question: there is nothing to run, and a run would answer about something else.
  const dir = mkdtempSync(join(tmpdir(), "clearance-noreader-"));
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(
      join(dir, "src", "Only.sol"),
      [
        "// SPDX-License-Identifier: MIT",
        "pragma solidity ^0.8.20;",
        "contract Only {",
        "    mapping(address => bool) public declared;",
        "    function declare(bool human) external { declared[msg.sender] = human; }",
        "}",
        "",
      ].join("\n"),
    );
    const result = await runTarget(join(dir, "src"));
    const asked = result.rows.filter((r) => r.live);
    assert.equal(asked.length, 0, `expected no question, got: ${asked.map((r) => JSON.stringify(r.live)).join(" | ")}`);
    // And the row is still there as a lead, rather than gone.
    assert.ok(result.rows.some((r) => r.probe === "B" && r.surface.includes("declare")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
