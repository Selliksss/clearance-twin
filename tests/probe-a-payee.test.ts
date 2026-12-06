/**
 * Probe A, the second relation: payee provenance.
 *
 * The guard-shaped relation asks whether a twin carries the check its sibling
 * carries. The reference case in SPEC.md section 3 has no check on either side:
 * `tipPage` resolves the payee from the registry and `buyListing` takes it from the
 * caller. Comparing guards alone sees nothing there, which is why this relation
 * exists and why these tests are here.
 *
 * The negatives matter as much as the positive. The failure mode of this harness is
 * an unearned finding, so each way of *not* being the same operation gets a test.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { probeACodeFromFiles } from "../src/probe-a-code.ts";
import { applyContract } from "../src/report.ts";

/** The reference pair, reduced to the two functions the report quotes. */
const REFERENCE = `
contract Voicescape {
  IVoicescapeRegistry public registry;

  function tipPage(string calldata username) external payable {
    (address pageOwner, , , , ) = registry.resolvePage(username);
    payable(pageOwner).transfer(msg.value);
  }

  function buyListing(address seller, string calldata listingRef) external payable {
    if (seller == address(0)) revert InvalidSeller();
    payable(seller).transfer(msg.value);
  }
}`;

function findings(src: string) {
  return applyContract(probeACodeFromFiles([{ path: "c.sol", text: src }])).rows.filter(
    (r) => r.verdict === "FINDING",
  );
}

test("a resolved payee against a caller-supplied one is a FINDING", () => {
  const rows = findings(REFERENCE);
  const f = rows.find((r) => r.surface.includes("buyListing"));
  assert.ok(f, "the caller-supplied side is the surface");
  assert.match(f.surface, /payee seller/, "and it names the address it pays");
  assert.ok(f.differsFrom, "it names the twin");
  assert.match(f.differsFrom!, /tipPage/, "and the twin is the resolving one");
  assert.equal(f.evidence.length, 2, "both sides are quoted");
  const quotes = f.evidence.map((e) => (e.kind === "source" ? e.quote : ""));
  assert.ok(quotes.some((q) => q.includes("resolvePage")), "the resolution is quoted");
  assert.ok(quotes.some((q) => q.includes("caller supplies")), "and so is the trust");
});

test("the finding is not reported twice when a guard relation also fires", () => {
  const src = `
contract C {
  function resolved(uint256 id) external {
    address to = lookup(id);
    payable(to).transfer(1);
  }
  function taken(uint256 id, address to) external {
    require(id > 0, "zero");
    payable(to).transfer(1);
  }
}`;
  const rows = findings(src);
  const aboutTaken = rows.filter((r) => r.surface.includes("taken"));
  assert.equal(aboutTaken.length, 1, "one function, one row");
});

test("a resolver that reads global state is not the same operation", () => {
  const src = `
contract C {
  address public treasury;
  function defaultOwner() internal view returns (address) { return treasury; }
  function claimDefault() external {
    address owner = defaultOwner();
    payable(owner).transfer(1);
  }
  function withdrawTo(address to) external {
    payable(to).transfer(address(this).balance);
  }
}`;
  assert.equal(findings(src).length, 0, "the resolver was given no argument to resolve");
});

test("a payee read from storage is not a caller-supplied payee", () => {
  const src = `
contract C {
  mapping(uint256 => address) public owners;
  function claimFor(uint256 id) external {
    address owner = owners[id];
    payable(owner).transfer(1);
  }
  function withdrawTo(address to) external {
    payable(to).transfer(address(this).balance);
  }
}`;
  assert.equal(findings(src).length, 0, "storage is the contract's own bookkeeping");
});

test("two caller-supplied payees are not a mismatch", () => {
  const src = `
contract C {
  function a(address to) external { payable(to).transfer(1); }
  function b(address recipient) external { payable(recipient).transfer(1); }
}`;
  assert.equal(findings(src).length, 0, "neither side resolves anything");
});

test("a test file is still not product code", () => {
  const src = `
contract C {
  function resolved(uint256 id) external {
    address to = lookup(id);
    payable(to).transfer(1);
  }
  function taken(address to) external { payable(to).transfer(1); }
}`;
  const rows = applyContract(
    probeACodeFromFiles([{ path: "test/C.t.sol", text: src }]),
  ).rows.filter((r) => r.verdict === "FINDING");
  assert.equal(rows.length, 0, "the exclusion the first real run earned still holds");
});
