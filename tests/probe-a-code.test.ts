/**
 * Probe A over source code.
 *
 * The OpenAPI version of Probe A found nothing on live specs, because specs state
 * shapes and not rules. This one reads code, where the rules are. The fixture has
 * the exact shape: the same parameter, guarded on one value-moving path and not on
 * the other.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { extractFunctions } from "../src/source.ts";
import { probeACodeFromFiles } from "../src/probe-a-code.ts";
import { applyContract } from "../src/report.ts";

const here = dirname(fileURLToPath(import.meta.url));
const escrow = await readFile(join(here, "..", "fixtures", "escrow.sol"), "utf8");

test("the reader finds functions, parameters and guards", () => {
  const fns = extractFunctions(escrow, "escrow.sol");
  const names = fns.map((f) => f.name).sort();
  assert.deepEqual(names, ["balanceOf", "preview", "refund", "release"]);

  const release = fns.find((f) => f.name === "release")!;
  assert.deepEqual(release.params, ["id", "payer"]);
  assert.ok(release.guards.length >= 2, "release has guards");
  assert.ok(
    release.guards.some((g) => g.expression.includes("payer")),
    "one of them tests payer"
  );
  assert.equal(release.line > 0, true, "the declaration line is recorded");
});

test("a guard on one sibling and not the other is a FINDING that names the sibling", () => {
  const rows = applyContract(probeACodeFromFiles([{ path: "escrow.sol", text: escrow }])).rows;
  const finding = rows.find((r) => r.verdict === "FINDING");
  assert.ok(finding, "the fixture should produce a finding");
  assert.match(finding.surface, /refund/, "the unguarded function is the surface");
  assert.ok(finding.differsFrom, "it names the sibling");
  assert.match(finding.differsFrom!, /release/, "and the sibling is the guarded one");
  assert.equal(finding.evidence.length, 2, "both sides are quoted");
  assert.match(finding.evidence[0]!.kind === "source" ? finding.evidence[0]!.location : "", /escrow\.sol:\d+/, "with a file and line");
});

test("a missing guard on a read-only function is not reported as a finding", () => {
  const rows = applyContract(probeACodeFromFiles([{ path: "escrow.sol", text: escrow }])).rows;
  const findings = rows.filter((r) => r.verdict === "FINDING");
  for (const f of findings) {
    assert.doesNotMatch(f.surface, /preview|balanceOf/, "getters are not findings");
  }
});

test("a commented-out guard is not counted as a guard", () => {
  const src = `
contract C {
  function a(uint256 id, address who) external { require(msg.sender == who, "x"); payable(who).transfer(1); }
  function b(uint256 id, address who) external { /* require(msg.sender == who); */ payable(who).transfer(1); }
}`;
  const fns = extractFunctions(src, "c.sol");
  const b = fns.find((f) => f.name === "b")!;
  assert.equal(b.guards.filter((g) => g.expression.includes("who")).length, 0, "the commented guard is not counted");
  const rows = applyContract(probeACodeFromFiles([{ path: "c.sol", text: src }])).rows;
  assert.ok(rows.some((r) => r.verdict === "FINDING"), "so b is reported as unguarded");
});

test("two functions with no shared parameter are not siblings", () => {
  const src = `
contract C {
  function a(uint256 id, address who) external { require(msg.sender == who, "x"); payable(who).transfer(1); }
  function b(uint256 other, address someone) external { payable(someone).transfer(1); }
}`;
  const rows = applyContract(probeACodeFromFiles([{ path: "c.sol", text: src }])).rows;
  assert.equal(rows.filter((r) => r.verdict === "FINDING").length, 0, "nothing links a and b");
});
