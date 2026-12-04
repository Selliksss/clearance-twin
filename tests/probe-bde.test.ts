/**
 * Probes B, C, D and E, and the runner that decides which of them apply.
 *
 * The tests pin behaviour, including the negative cases: the shapes that must NOT
 * be reported as findings, because a tool that cries wolf is worth less than one
 * that stays quiet.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { loadTarget, type Target } from "../src/target.ts";
import { runLoaded } from "../src/run.ts";
import { probeB } from "../src/probe-b.ts";
import { probeC } from "../src/probe-c.ts";
import { probeD } from "../src/probe-d.ts";
import { probeE } from "../src/probe-e.ts";
import { extractClaims } from "../src/claims.ts";
import { applyContract } from "../src/report.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const examples = join(root, "examples");

/**
 * The examples live under `examples/`, which the probes treat as ordinary product
 * code. The source one is loaded with a path that looks like a real target, so
 * what is tested is the reader and not the file-exclusion rule.
 */
async function sourceTarget(dir: string, file: string): Promise<Target> {
  const text = await readFile(join(examples, dir, file), "utf8");
  return { kind: "source", origin: join(examples, dir), files: [{ path: `src/${file}`, text }] };
}

const solTarget = await sourceTarget("agent-registry", "AgentRegistry.sol");
const specTarget = await loadTarget(join(examples, "divergent-api", "openapi.json"));

// ---------------------------------------------------------------- Probe B

test("B finds a value the caller declares about itself and no guard touches", async () => {
  const rows = await probeB.run(solTarget);
  const human = rows.find((r) => r.surface.includes("human"));
  assert.ok(human, "registerAgent(human) should be examined");
  assert.equal(human!.verdict, "FINDING");
  assert.ok(human!.evidence[0]!.kind === "source");
  assert.match(human!.evidence[0]!.location, /AgentRegistry\.sol:29/);
});

test("B reports a declared-and-returned property as a finding, naming both sides", async () => {
  const rows = await probeB.run(specTarget);
  const label = rows.find((r) => r.surface.startsWith("label"));
  assert.ok(label, "label should be examined");
  assert.equal(label!.verdict, "FINDING");
  const locs = label!.evidence.map((e) => (e.kind === "source" ? e.location : ""));
  assert.ok(locs.some((l) => l.includes("requestBody")), "the caller's declaration is cited");
  assert.ok(locs.some((l) => l.includes("responses")), "the report of it is cited");
});

test("B does not report a field the caller supplies and the surface never returns", async () => {
  const rows = await probeB.run(specTarget);
  assert.ok(
    !rows.some((r) => r.surface.startsWith("displayName") && r.verdict === "FINDING"),
    "a request-only field is not a finding",
  );
});

// ---------------------------------------------------------------- Probe C

test("the claim reader finds a promise and the subject it is about", () => {
  const claims = extractClaims(
    "The registry validates the seller on every listing purchase, so a buyer is safe.",
    "README.md",
  );
  assert.equal(claims.length, 1);
  assert.equal(claims[0]!.verb, "validates");
  assert.match(claims[0]!.subject, /seller/);
});

test("the claim reader ignores headings, badges and tables", () => {
  const claims = extractClaims(
    ["# The registry validates sellers", "| validates | seller |", "![build](x.svg)"].join("\n"),
    "README.md",
  );
  assert.equal(claims.length, 0);
});

test("C finds a published promise with nothing behind it", async () => {
  // The example README promises a human-label check. The contract stores whatever
  // label the caller sends, so no guard mentions it.
  const rows = await probeC.run(solTarget);
  const label = rows.find((r) => r.surface.includes("human label"));
  assert.ok(label, `expected a row about the human label, got: ${rows.map((r) => r.surface).join(" | ")}`);
  assert.equal(label!.verdict, "FINDING");
  assert.ok(label!.evidence[0]!.kind === "source");
  assert.match(label!.evidence[0]!.location, /README\.md/);
});

test("C does not call a promise broken when the code mentions its subject", async () => {
  // The README promises the fee ceiling is enforced; the contract does compute a
  // fee, so this must be CANNOT_CHECK and never a finding.
  const rows = await probeC.run(solTarget);
  const fee = rows.find((r) => r.surface.includes("fee"));
  assert.ok(fee, "the fee promise should be examined");
  assert.equal(fee!.verdict, "CANNOT_CHECK");
});

// ---------------------------------------------------------------- Probe D

test("D finds one fact reported in two shapes", async () => {
  const rows = await probeD.run(specTarget);
  const sender = rows.find((r) => r.surface.startsWith("sender"));
  assert.ok(sender, "sender should be compared across operations");
  assert.equal(sender!.verdict, "FINDING");
  assert.ok(sender!.differsFrom, "a finding names what it differs from");
  const quotes = sender!.evidence.map((e) => (e.kind === "source" ? e.quote : ""));
  assert.ok(quotes.some((q) => q.includes("evm-address")));
  assert.ok(quotes.some((q) => q.includes("hedera-account-id")));
});

test("D does not fire on a field that only one operation returns", async () => {
  const rows = await probeD.run(specTarget);
  assert.ok(
    !rows.some((r) => r.surface.startsWith("disclosureRequired") && r.verdict === "FINDING"),
  );
});

test("D reports nothing over source when every signature agrees", async () => {
  // The example defines each function once, so there is no overload drift. An
  // earlier version emitted a row per overload, which on a real repository was
  // eighty rows of noise around one finding.
  const rows = await probeD.run(solTarget);
  assert.equal(rows.length, 0);
});

// ---------------------------------------------------------------- Probe E

test("E finds an event whose every field comes from the caller", async () => {
  const rows = await probeE.run(solTarget);
  const purchase = rows.find((r) => r.surface.includes("PurchaseCompleted"));
  assert.ok(purchase, "PurchaseCompleted should be examined");
  assert.equal(purchase!.verdict, "FINDING");
  assert.match(purchase!.surface, /5\/5 from the caller/);
});

test("msg.sender counts as the caller, not as a value the contract derived", async () => {
  // The bug the example caught: treating msg.sender as derived let a fully
  // self-authored event pass as evidence.
  const rows = await probeE.run(solTarget);
  const registered = rows.find((r) => r.surface.includes("AgentRegistered"));
  assert.ok(registered);
  assert.equal(registered!.verdict, "FINDING");
  assert.match(registered!.surface, /3\/3 from the caller/);
});

test("E does not fire on an event carrying a value the contract computed", async () => {
  const rows = await probeE.run(solTarget);
  const settled = rows.find((r) => r.surface.includes("Settled"));
  assert.ok(settled, "Settled should be examined");
  assert.equal(settled!.verdict, "OK");
  assert.match(settled!.surface, /3\/4 from the caller/);
});

test("E does not apply to an OpenAPI target and says so by not running", () => {
  assert.equal(probeE.applies(specTarget), false);
});

// ---------------------------------------------------------------- The runner

test("the runner picks the probes that apply and names the ones that do not", async () => {
  const result = await runLoaded(specTarget);
  assert.equal(result.kind, "openapi");
  // Probes C and E are source-only, so they must be listed as skipped, not absent.
  assert.ok(result.skipped.some((s) => s.id === "E"));
  assert.ok(result.skipped.some((s) => s.id === "C"));
  assert.ok(!result.rows.some((r) => r.probe === "E"));
});

test("every row the runner produces survives the report contract", async () => {
  for (const target of [solTarget, specTarget]) {
    const result = await runLoaded(target);
    const checked = applyContract(result.rows);
    assert.equal(checked.dropped.length, 0, `dropped: ${checked.dropped.map((d) => d.reason).join("; ")}`);
  }
});

test("an unknown target is refused with a plain message, not a half-run", async () => {
  await assert.rejects(() => loadTarget(join(examples, "does-not-exist.xyz")), /could not tell what/);
});

// ------------------------------------------- The lesson from the real run

test("a test or mock file is not treated as product code", async () => {
  const mock: Target = {
    kind: "source",
    origin: "src/TestERC20.sol",
    files: [
      {
        path: "test/mocks/MockERC20Permit.sol",
        text: "contract MockERC20Permit { function permit(address owner, address spender) external { } }",
      },
    ],
  };
  assert.equal((await probeB.run(mock)).length, 0, "a mock must not be probed as product code");
});

test("a getter is not a self-declaration", async () => {
  // `balanceOf(owner)` read as a finding was the other lesson: reading a value
  // about someone is not the same as letting them assert it.
  const getter: Target = {
    kind: "source",
    origin: "src/Token.sol",
    files: [
      {
        path: "src/Token.sol",
        text: "contract Token { function balanceOf(address owner) external view returns (uint256) { } }",
      },
    ],
  };
  assert.equal((await probeB.run(getter)).length, 0, "a read-only function must not be a finding");
});
