/**
 * The rule this file exists for: no probe may stay silent.
 *
 * Across three public repositories the harness produced 198 rows and 165 of them
 * were CANNOT_CHECK. Four probes produced no judgement at all, and two produced no
 * row at all, which is indistinguishable from not being wired in. Every test here
 * pins one of the judgements that replaced that silence.
 *
 * The material each probe needed was in the source tree the whole time: NatSpec above
 * a function, an interface next to its implementation, a modifier's own checks, a
 * constant that states a unit. The probes were built for a target that ships a
 * specification and none of them read the one they were given.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import type { Target } from "../src/target.ts";
import { probeA } from "../src/probe-a.ts";
import { probeB } from "../src/probe-b.ts";
import { probeC } from "../src/probe-c.ts";
import { probeD } from "../src/probe-d.ts";
import { probeE } from "../src/probe-e.ts";
import { probeF } from "../src/probe-f.ts";
import { probeG } from "../src/probe-g.ts";
import { probeH } from "../src/probe-h.ts";
import { probeI } from "../src/probe-i.ts";
import { probeACode } from "../src/probe-a-code.ts";
import { extractFunctions } from "../src/source.ts";
import { applyContract } from "../src/report.ts";

const sol = (text: string): Target => ({ kind: "source", origin: "src/C.sol", files: [{ path: "src/C.sol", text }] });

// ------------------------------------------------- no probe stays silent

test("probe A says what it looked at when it finds no divergence", async () => {
  // Before this it printed nothing at all, so a clean run and a probe that never ran
  // produced the same output.
  const fns = extractFunctions(
    `contract C {
       function pay(address to) external { payable(to).transfer(1); }
     }`,
    "src/C.sol",
  );
  const rows = applyContract(probeACode(fns)).rows;
  assert.ok(rows.length > 0, "a clean comparison is still a row");
  assert.equal(rows.filter((r) => r.verdict === "FINDING").length, 0);
});

test("probe F says how many guards it examined when none can fail to fire", async () => {
  const rows = await probeF.run(
    sol(`contract C {
      function f(uint256 amount) external {
        require(amount > 0, "zero");
        payable(msg.sender).transfer(amount);
      }
    }`),
  );
  assert.ok(rows.length > 0, "a clean run is still a row");
  assert.equal(rows.filter((r) => r.verdict === "FINDING").length, 0);
  assert.match(rows[0]!.surface, /guard\(s\)/, "it names how much it looked at");
});

// ------------------------------------------------- the input was in the tree

test("C reads a rule from the message on a check, not only from the README", async () => {
  // No README anywhere in this target. The rule is stated in the require message.
  const rows = await probeC.run(
    sol(`contract C {
      function withdraw(address who) external {
        require(msg.sender == who, "Must be the account itself");
        payable(who).transfer(1);
      }
    }`),
  );
  const fromMessage = rows.find((r) => r.surface.startsWith("message:"));
  assert.ok(fromMessage, `expected a rule read from a message, got: ${rows.map((r) => r.surface).join(" | ")}`);
});

test("C reaches a verdict when the code states the rule and checks it", async () => {
  const rows = await probeC.run(
    sol(`contract C {
      /// @notice The caller may withdraw only its own balance
      function withdraw(address who) external {
        require(msg.sender == who, "Must be the account itself");
        payable(who).transfer(1);
      }
    }`),
  );
  assert.ok(
    rows.some((r) => r.verdict === "OK"),
    "a rule that is stated and checked is a judgement this probe can reach",
  );
});

test("D compares an interface against the contract that implements it", async () => {
  const rows = await probeD.run(
    sol(`interface IPair {
      function swap(address to, uint256 amount) external;
    }
    contract Pair is IPair {
      function swap(address to, uint256 amount) external {}
    }`),
  );
  const pair = rows.find((r) => r.surface.includes("Pair"));
  assert.ok(pair, `expected the pair to be compared, got: ${rows.map((r) => r.surface).join(" | ")}`);
  assert.equal(pair!.verdict, "OK", "the same parameter types is agreement");
});

test("D is not fooled by a parameter the interface left unnamed", async () => {
  // `setFeeTo(address)` against `setFeeTo(address _feeTo)` is the same function.
  // Comparing names reported the Uniswap factory as drifting from its own interface.
  const rows = await probeD.run(
    sol(`interface IFactory {
      function setFeeTo(address) external;
    }
    contract Factory is IFactory {
      function setFeeTo(address _feeTo) external {}
    }`),
  );
  assert.equal(
    rows.filter((r) => r.verdict === "FINDING").length,
    0,
    "an unnamed parameter is not a different parameter",
  );
});

test("D is not fooled by an overload beside the override", async () => {
  // `Safe.sol` declares `checkSignatures` twice: the override that satisfies the
  // interface and a separate overload. A last-wins map kept the overload and
  // reported the interface as drifting from a contract that matches it exactly.
  const rows = await probeD.run(
    sol(`interface ICheck {
      function check(address who, bytes32 hash, bytes memory sig) external;
    }
    contract Check is ICheck {
      function check(address who, bytes32 hash, bytes memory sig) external {}
      function check(bytes32 hash, bytes memory data, bytes memory sig) external {}
    }`),
  );
  assert.equal(
    rows.filter((r) => r.verdict === "FINDING").length,
    0,
    "a matching overload settles it",
  );
});

test("B does not call a property unverified when the contract verifies it elsewhere", async () => {
  // The guard is in a different function of the same contract. B looked only at the
  // function that declares the parameter, and on three real repositories that was 27
  // of its 28 rows, all saying the same thing.
  const rows = await probeB.run(
    sol(`contract C {
      address owner;
      function setOwner(address candidate) external {
        require(msg.sender == owner, "not the owner");
        owner = candidate;
      }
      function payTo(address owner, uint256 amount) external {
        payable(owner).transfer(amount);
      }
    }`),
  );
  const row = rows.find((r) => r.surface.includes("payTo"));
  assert.ok(row, "the parameter should be examined");
  assert.equal(row!.verdict, "OK", "the contract checks this property somewhere");
});

// ------------------------------------------------- the judgements are reachable

test("G states the ordering that is correct, not only the one that is wrong", async () => {
  const rows = await probeG.run(
    sol(`contract C {
      mapping(address => uint256) paid;
      function claim(address to, uint256 amount) external {
        paid[to] = amount;
        payable(to).transfer(amount);
      }
    }`),
  );
  assert.ok(
    rows.some((r) => r.verdict === "OK"),
    `expected the settled-before-the-call case to be stated, got: ${rows.map((r) => r.verdict + " " + r.surface).join(" | ")}`,
  );
});

test("H judges a comparison between two amounts that carry no literal scale", async () => {
  const rows = await probeH.run(
    sol(`contract C {
      function f(uint256 amount, uint256 limit) external {
        require(amount <= limit, "over");
      }
    }`),
  );
  assert.ok(
    rows.some((r) => r.verdict === "OK"),
    `expected the same-unit case to be stated, got: ${rows.map((r) => r.verdict + " " + r.surface).join(" | ")}`,
  );
});

test("I states a signature that is bound, not only one that is not", async () => {
  const rows = await probeI.run(
    sol(`contract C {
      mapping(bytes32 => bool) used;
      uint256 chainId;
      uint256 deadline;
      function executeSignature(bytes memory signature) external {
        address signer = ecrecover(keccak256(signature), 0, 0, 0);
        used[keccak256(signature)] = true;
        require(block.timestamp <= deadline, "late");
        require(chainId == 1, "wrong chain");
        payable(signer).transfer(1);
      }
    }`),
  );
  assert.ok(
    rows.some((r) => r.verdict === "OK" && r.surface.startsWith("signature bound to")),
    `expected the bound case to be stated, got: ${rows.map((r) => r.verdict + " " + r.surface).join(" | ")}`,
  );
});

// ------------------------------------------------- the report contract still holds

test("every row these probes produce survives the report contract", async () => {
  const targets = [
    sol(`contract C {
      /// @notice Pays the caller
      function f(address to, uint256 amount) external {
        require(msg.sender == to, "not you");
        require(amount <= 100, "too much");
        payable(to).transfer(amount);
      }
    }`),
  ];
  const t = targets[0]!;
  const all = [
    ...(await probeB.run(t)),
    ...(await probeC.run(t)),
    ...(await probeD.run(t)),
    ...(await probeE.run(t)),
    ...(await probeF.run(t)),
    ...(await probeG.run(t)),
    ...(await probeH.run(t)),
    ...(await probeI.run(t)),
  ];
  const { rows, dropped } = applyContract(all);
  assert.equal(dropped.length, 0, `dropped: ${dropped.map((d) => d.reason).join(", ")}`);
  assert.ok(rows.length > 0);
});

test("probe A over an OpenAPI target is unaffected by the source fallback", () => {
  // The fallback row is a source-target statement. It must not appear where the
  // probe did not run at all. `probeA` is the OpenAPI form and takes a surface.
  const rows = probeA({ fieldsByName: new Map(), operations: [] } as never);
  assert.equal(rows.filter((r) => r.verdict === "OK" && r.surface.startsWith("(")).length, 0);
});
