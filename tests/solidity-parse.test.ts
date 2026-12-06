/**
 * What the parser added, and what each addition is for.
 *
 * Every test here comes from a false positive or a missed guard found by running the
 * harness against repositories nobody had read. They are pinned because each one is
 * a thing the regex reader could not see, and the submission claims the parser sees
 * it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { extractFunctions } from "../src/source.ts";
import { probeACodeFromFiles } from "../src/probe-a-code.ts";
import { applyContract } from "../src/report.ts";

function findings(src: string) {
  return applyContract(probeACodeFromFiles([{ path: "c.sol", text: src }])).rows.filter(
    (r) => r.verdict === "FINDING",
  );
}

test("the parse reports the contract, the types and the modifiers", () => {
  const src = `
contract Vault {
  address owner;
  modifier onlyOwner() { require(msg.sender == owner, "not owner"); _; }
  function drain(address to) external onlyOwner { payable(to).transfer(1); }
}`;
  const fns = extractFunctions(src, "v.sol");
  const drain = fns.find((f) => f.name === "drain")!;
  assert.equal(drain.contract, "Vault", "the contract is known");
  assert.equal(drain.paramTypes?.to, "address", "the type is known");
  assert.equal(drain.visibility, "external", "the visibility is known");
  assert.deepEqual(drain.modifiers, ["onlyOwner"], "the modifier is known");
});

test("a guard inside an applied modifier counts as a guard", () => {
  // The largest class of missed guards a parse can close: a function marked
  // onlyOwner carries the checks in onlyOwner, and a reader that does not resolve
  // them sees a function with no guards at all.
  const src = `
contract Vault {
  address owner;
  modifier onlyOwner() { require(msg.sender == owner, "not owner"); _; }
  function drain(address to) external onlyOwner { payable(to).transfer(1); }
}`;
  const drain = extractFunctions(src, "v.sol").find((f) => f.name === "drain")!;
  assert.ok(
    drain.guards.some((g) => g.kind === "modifier:onlyOwner" && g.expression.includes("owner")),
    "the modifier's own guard is carried",
  );
});

test("a validity check is not the authority check that went missing", () => {
  // UniswapV2Pair.swap guards `to` against being a token address. mint takes a `to`
  // and needs no such check. Pairing them by the shared word was a false positive.
  const src = `
contract Pair {
  address _token0;
  address _token1;
  function swap(uint256 amount0, uint256 amount1, address to) external {
    require(to != _token0 && to != _token1, "INVALID_TO");
    payable(to).transfer(amount0 + amount1);
  }
  function mint(address to) external {
    payable(to).transfer(1);
  }
}`;
  assert.equal(findings(src).length, 0, "a destination check is not an authority check");
});

test("an authority check on one path and not the other is still a FINDING", () => {
  const src = `
contract Escrow {
  mapping(uint256 => uint256) amountOf;
  function release(uint256 id, address payer) external {
    require(msg.sender == payer, "not the payer");
    payable(payer).transfer(amountOf[id]);
  }
  function refund(uint256 id, address payer) external {
    payable(payer).transfer(amountOf[id]);
  }
}`;
  const rows = findings(src);
  assert.equal(rows.length, 1, "one finding");
  assert.match(rows[0]!.surface, /refund/, "on the unguarded path");
});

test("parameters of different declared types are not the same parameter", () => {
  const src = `
contract C {
  function a(address to, uint256 amount) external {
    require(msg.sender == to, "not you");
    payable(to).transfer(amount);
  }
  function b(uint256 to, uint256 amount) external {
    payable(msg.sender).transfer(to + amount);
  }
}`;
  assert.equal(findings(src).length, 0, "an address to and a uint to are two parameters");
});

test("functions in different contracts of one file are not siblings", () => {
  const src = `
contract Token {
  function transfer(address to, uint256 value) external {
    payable(to).transfer(value);
  }
}
contract Pool {
  function swap(uint256 amount, address to) external {
    require(msg.sender == to, "self");
    payable(to).transfer(amount);
  }
}`;
  assert.equal(findings(src).length, 0, "two contracts, two jobs");
});
