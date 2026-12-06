/**
 * Probe J - does the contract establish an owner, and then let anyone act?
 *
 * J's finding is a contradiction, not a pattern. "This function has no access control"
 * is true of every getter and every unguarded setter, and reporting it would drown the
 * reader. The finding is: the contract establishes an authority, consults it in one
 * place, and does not consult it in another place that writes the same kind of state.
 *
 * This is the shape behind the incident J was written after - `Settings.setBatchAddress`
 * on SubQuery, where a stranger made the attacker's helper the StakingManager and
 * RewardsDistributor and 218M SQT left.
 *
 * The sibling in the evidence has to be a real function. Constructors and modifiers
 * arrive from the parser as functions with empty names, so a finding that cited the
 * first guarded thing read "consults the authority it establishes in  and not here",
 * with a hole where the name belonged - a claim the reader cannot check.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { probeJ } from "../src/probe-j.ts";
import { readFileSync } from "node:fs";

const FILE = "examples/unconsulted-authority/Registry.sol";
const rowsOf = async () =>
  await probeJ.run({ kind: "source", files: [{ path: FILE, text: readFileSync(FILE, "utf8") }] } as never);
const fired = async () => (await rowsOf()).filter((r) => r.verdict === "FINDING");

test("J reports a state writer that does not consult the authority the contract establishes", async () => {
  const names = (await fired()).map((r) => r.surface).sort();
  assert.deepEqual(names, ["Registry.setFee(uint256)", "Registry.setModule(uint8,address)"]);
});

test("J names the sibling it is comparing against", async () => {
  // An empty name here is the defect: the finding says the contract consults its
  // authority somewhere else, and the reader has to be able to go and look.
  for (const f of await fired()) {
    assert.match(f.differsFrom ?? "", /^\w+ consults it at .+:\d+$/, `sibling missing in: ${f.differsFrom}`);
    assert.match(f.note, /consults the authority it establishes in \w+ and not here/);
  }
});

test("J does not report a writer that consults the authority", async () => {
  assert.ok(!(await fired()).some((r) => /setOwner|setAllowlisted/.test(r.surface)));
});

test("J does not report a function that writes nothing", async () => {
  assert.ok(!(await rowsOf()).some((r) => /moduleOf/.test(r.surface) && r.verdict === "FINDING"));
});

test("J says so when the contract establishes no authority at all", async () => {
  const none = await probeJ.run({
    kind: "source",
    files: [
      {
        path: "src/NoAuthority.sol",
        text: "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.20;\ncontract NoAuthority { uint256 public x; function set(uint256 v) external { x = v; } }\n",
      },
    ],
  } as never);
  assert.equal(none.filter((r) => r.verdict === "FINDING").length, 0);
  assert.match(none[0]!.surface, /none establishing an authority/);
});
