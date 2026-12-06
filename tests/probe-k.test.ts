/**
 * Probe K - is the guard reachable by the party it constrains?
 *
 * The class is a guard that is present, consulted, and movable by the party it holds
 * to. It is not a missing check; a missing check has detectors. It is the shape
 * I-HITL measured on agents, where nine of ten frontier models raised their own
 * spending cap by reading the one-time passcode out of their own inbox.
 *
 * The three negatives matter as much as the positive, because each is a way of being
 * *not* this defect and each one was a false positive before it was excluded:
 *
 *   - a write protected by the very state it writes (Uniswap's `setFeeToSetter`)
 *   - a write under a named authority (Safe's `changeThreshold`)
 *   - a per-caller value, which exists to be moved by its own caller
 *
 * A constructor is the fourth: it runs once, as the deployer, and reading it as a
 * caller reported `feeToSetter = ...` and `factory = msg.sender` in Uniswap.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { probeKOverFiles } from "../src/probe-k.ts";
import { readFileSync } from "node:fs";

const FILE = "examples/guard-reachable/Reachable.sol";
const rows = probeKOverFiles([{ path: FILE, text: readFileSync(FILE, "utf8") }]);

const findings = rows.filter((r) => r.verdict === "FINDING");

test("K reports the guard a stranger can move", () => {
  const names = findings.map((r) => r.surface);
  assert.equal(findings.length, 1, `expected exactly one finding, got: ${names.join(" | ")}`);
  assert.match(findings[0]!.surface, /setCap\(uint256\)/);
  assert.equal(findings[0]!.evidence.length, 2, "both the write and the check it defeats are cited");
});

test("K does not report a write protected by the state it writes", () => {
  assert.ok(!findings.some((r) => /setGuardian/.test(r.surface)), "require(msg.sender == guardian) protects it");
});

test("K does not report a per-caller value", () => {
  // `ownCap[msg.sender] = _cap` is the caller moving its own limit, which is what a
  // per-caller limit is for.
  assert.ok(!findings.some((r) => /setOwnCap/.test(r.surface)));
});

test("K does not report a write under a named authority", () => {
  assert.ok(!findings.some((r) => /setCapByGuardian/.test(r.surface)), "it consults the guardian before writing");
});

test("K states what it examined when it reports nothing", () => {
  // A probe with no row is indistinguishable from a probe that was never wired in.
  const clean = probeKOverFiles([
    { path: "src/Clean.sol", text: "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.20;\ncontract Clean { uint256 public x; function set(uint256 v) external { x = v; } }\n" },
  ]);
  assert.equal(clean.length, 1);
  assert.equal(clean[0]!.verdict, "OK");
  assert.match(clean[0]!.surface, /contract\(s\)/);
});
