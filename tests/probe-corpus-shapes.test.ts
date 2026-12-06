/**
 * The two shapes that matter most, pinned.
 *
 * Both were invisible to the probes until the corpus of known-vulnerable contracts was
 * run against them, and both are the reason that run was worth doing: on Uniswap, Safe and
 * x402 the harness produced one finding, because those three are heavily audited. Run
 * against 82 contracts that are known to be broken it produced eight, and every one of
 * them is a real defect - because a probe that only ever sees clean code cannot be told
 * apart from a probe that does not work.
 *
 * The DAO's `refund` is the shape Probe G exists for, written in the spelling that was
 * invisible to it: `msg.sender.call.value(x)()` puts a dot where the modern form puts a
 * brace, and requiring `(` or `{` after the method name matched neither this nor the
 * vulnerable `withdrawBalance` in not-so-smart-contracts. The probe reported the fixed
 * versions standing beside them and stayed quiet on both real ones.
 *
 * `IamMissing` is the wrong-constructor-name bug. Before Solidity 0.5 a constructor was a
 * function named after its contract, so spelling the name differently turns it into a
 * public function - and when it is the one that sets the owner, whoever calls it takes the
 * contract. The contract is `Missing`; the function is `IamMissing`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTarget } from "../src/target.ts";
import { probeG } from "../src/probe-g.ts";
import { probeK } from "../src/probe-k.ts";

test("G reports The DAO's refund, in the pre-0.5 spelling", async () => {
  const target = await loadTarget("examples/dao-refund");
  const fired = ((await probeG.run(target)) as Array<{ verdict: string; surface: string; evidence: Array<{ quote: string }> }>).filter(
    (r) => r.verdict === "FINDING",
  );
  assert.equal(fired.length, 1, `expected one finding, got: ${fired.map((r) => r.surface).join(" | ")}`);
  assert.match(fired[0]!.surface, /refund\(\)/);
  assert.match(fired[0]!.evidence[0]!.quote, /msg\.sender\.call\.value\(/);
});

test("K reports a constructor whose name does not match its contract", async () => {
  const target = await loadTarget("examples/wrong-constructor");
  assert.equal(target.kind, "source");
  const rows = (await probeK.run(target)) as Array<{ verdict: string; surface: string }>;
  const fired = rows.filter((r) => r.verdict === "FINDING");
  assert.equal(fired.length, 1, `expected one finding, got: ${fired.map((r) => r.surface).join(" | ")}`);
  assert.match(fired[0]!.surface, /IamMissing/);
});
