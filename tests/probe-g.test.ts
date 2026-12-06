/**
 * Probe G - can a caller get between the check and the effect?
 *
 * G had no finding condition at all until this: both of its shapes produced
 * CANNOT_CHECK, because "an external call before the state write" is a lead - the
 * callee may be a trusted protocol contract and the ordering may be deliberate. That
 * is true of `token.transfer(to, amount)`, where `to` is a parameter.
 *
 * `msg.sender.call{value: x}("")` is not that. The callee is not a contract the
 * deployment chose; the source says it is whoever is calling. A function that hands
 * control to its own caller and only then settles the state that caller can read is a
 * contradiction between two things the same file states, and no deployment fact is
 * needed to see it.
 *
 * The negative that matters most is `withdrawGuarded`: identical ordering, protected
 * by a `nonReentrant` modifier. It came back as a finding until the defence was
 * looked for in the modifier list and not only among the `require`s in the body.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { probeG } from "../src/probe-g.ts";
import { readFileSync } from "node:fs";

const FILE = "examples/check-then-effect/Vault.sol";
const rows = await probeG.run({ kind: "source", files: [{ path: FILE, text: readFileSync(FILE, "utf8") }] } as never);

const findings = rows.filter((r) => r.verdict === "FINDING");

test("G reports a call back to the caller made before the state it can read", () => {
  assert.equal(findings.length, 1, `expected one finding, got: ${findings.map((r) => r.surface).join(" | ")}`);
  assert.match(findings[0]!.surface, /withdraw\(uint256\)/);
  assert.equal(findings[0]!.evidence.length, 2, "both the call and the write it precedes are cited");
  assert.match(findings[0]!.differsFrom ?? "", /callee at line \d+ is the caller/);
});

test("G does not report the same ordering behind a reentrancy modifier", () => {
  assert.ok(!findings.some((r) => /withdrawGuarded/.test(r.surface)), "nonReentrant closes the window");
});

test("G does not report a call to a parameter as a finding", () => {
  // `payOut(address to, ...)` calls `payable(to)`, and `to` may be a trusted contract.
  // The ordering is worth saying and is not worth calling a defect.
  const toParam = rows.find((r) => /payOut/.test(r.surface));
  assert.ok(toParam, "the parameter case should still be reported");
  assert.equal(toParam!.verdict, "CANNOT_CHECK");
});

test("G does not report a function that settles its state before it calls out", () => {
  assert.ok(!rows.some((r) => /withdrawOrdered/.test(r.surface) && r.verdict === "FINDING"));
});

test("G reports nothing as a finding on a target with none of these shapes", async () => {
  const clean = await probeG.run({
    kind: "source",
    files: [
      {
        path: "src/Clean.sol",
        text: "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.20;\ncontract Clean { uint256 public x; function set(uint256 v) external { x = v; } }\n",
      },
    ],
  } as never);
  assert.equal(clean.filter((r) => r.verdict === "FINDING").length, 0);
});
