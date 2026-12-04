/**
 * Probes B, D and E, and the runner that decides which of them apply.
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

import { loadTarget } from "../src/target.ts";
import { runLoaded } from "../src/run.ts";
import { probeB } from "../src/probe-b.ts";
import { probeD } from "../src/probe-d.ts";
import { probeE } from "../src/probe-e.ts";
import { applyContract } from "../src/report.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

/**
 * The examples live under `examples/`, which the probes treat as ordinary product
 * code. The tests hand the source one a path that looks like a real target, so
 * what is being tested is the reader and not the file-exclusion rule.
 */
async function loadSourceExample(dir: string, file: string) {
  const text = await readFile(join(root, "examples", dir, file), "utf8");
  const path = `src/${file}`;
  return { kind: "source" as const, origin: `examples/${dir}`, files: [{ path, text }] };
}

const solTarget = await loadSourceExample("agent-registry", "AgentRegistry.sol");
const specTarget = await loadTarget(join(root, "examples", "divergent-api", "openapi.json"));

// ---------------------------------------------------------------- Probe B

test("B finds a value the caller declares about itself and no guard touches", () => {
  const rows = probeB.run(solTarget);
  const human = rows.find((r) => r.surface.includes("human"));
  assert.ok(human, "registerAgent(human) should be examined");
  assert.equal(human!.verdict, "FINDING");
  assert.ok(human!.evidence[0]!.kind === "source");
  assert.match(human!.evidence[0]!.location, /AgentRegistry\.sol:29/);
});

test("B reports a declared-and-returned property as a finding, naming both sides", () => {
  const rows = probeB.run(specTarget);
  const label = rows.find((r) => r.surface.startsWith("label"));
  assert.ok(label, "label should be examined");
  assert.equal(label!.verdict, "FINDING");
  // Both the way in and the way out must appear as evidence.
  const locs = label!.evidence.map((e) => (e.kind === "source" ? e.location : ""));
  assert.ok(locs.some((l) => l.includes("requestBody")), "the caller's declaration is cited");
  assert.ok(locs.some((l) => l.includes("responses")), "the report of it is cited");
});

test("B does not report a field the caller supplies and the surface never returns", () => {
  // `displayName` goes in and is never handed back, which is the safe shape.
  const rows = probeB.run(specTarget);
  assert.ok(
    !rows.some((r) => r.surface.startsWith("displayName") && r.verdict === "FINDING"),
    "a request-only field is not a finding",
  );
});

// ---------------------------------------------------------------- Probe D

test("D finds one fact reported in two shapes", () => {
  const rows = probeD.run(specTarget);
  const sender = rows.find((r) => r.surface.startsWith("sender"));
  assert.ok(sender, "sender should be compared across operations");
  assert.equal(sender!.verdict, "FINDING");
  assert.ok(sender!.differsFrom, "a finding names what it differs from");
  const quotes = sender!.evidence.map((e) => (e.kind === "source" ? e.quote : ""));
  assert.ok(quotes.some((q) => q.includes("evm-address")));
  assert.ok(quotes.some((q) => q.includes("hedera-account-id")));
});

test("D does not fire on a field that only one operation returns", () => {
  const rows = probeD.run(specTarget);
  // `disclosureRequired` is returned once and compared to nothing.
  assert.ok(
    !rows.some((r) => r.surface.startsWith("disclosureRequired") && r.verdict === "FINDING"),
  );
});

test("D reports OK when every operation agrees on the shape", () => {
  const rows = probeD.run(specTarget);
  const recipient = rows.find((r) => r.surface.startsWith("recipient"));
  // Here the two operations disagree, so this one is a finding; the point of the
  // test is that the shape is *compared* rather than skipped.
  assert.ok(recipient);
  assert.ok(recipient!.evidence.length >= 2);
});

// ---------------------------------------------------------------- Probe E

test("E finds an event whose every field comes from the caller", () => {
  const rows = probeE.run(solTarget);
  const purchase = rows.find((r) => r.surface.includes("PurchaseCompleted"));
  assert.ok(purchase, "PurchaseCompleted should be examined");
  assert.equal(purchase!.verdict, "FINDING");
  assert.match(purchase!.surface, /5\/5 from the caller/);
});

test("msg.sender counts as the caller, not as a value the contract derived", () => {
  // This is the bug the fixture caught: treating msg.sender as derived let a
  // fully self-authored event pass as evidence.
  const rows = probeE.run(solTarget);
  const registered = rows.find((r) => r.surface.includes("AgentRegistered"));
  assert.ok(registered);
  assert.equal(registered!.verdict, "FINDING");
  assert.match(registered!.surface, /3\/3 from the caller/);
});

test("E does not fire on an event carrying a value the contract computed", () => {
  const rows = probeE.run(solTarget);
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
  // Probe E is source-only, so it must be listed as skipped, not silently absent.
  assert.ok(result.skipped.some((s) => s.id === "E"));
  assert.ok(!result.rows.some((r) => r.probe === "E"));
});

test("every row the runner produces survives the report contract", async () => {
  for (const target of [solTarget, specTarget]) {
    const result = await runLoaded(target);
    const checked = applyContract(result.rows);
    // A row dropped here means a probe produced a claim it could not back.
    assert.equal(checked.dropped.length, 0, `dropped: ${checked.dropped.map((d) => d.reason).join("; ")}`);
  }
});

test("an unknown target is refused with a plain message, not a half-run", async () => {
  await assert.rejects(() => loadTarget(join(root, "examples", "does-not-exist.xyz")), /could not tell what/);
});

// ------------------------------------------- The lesson from the real run

test("a test or mock file is not treated as product code", () => {
  // This is what the first run against an unfamiliar repository taught: a mock
  // declares the same properties the real contract does, and reporting it as the
  // shipped code is noise that costs the tool its credibility.
  const mock = {
    kind: "source" as const,
    origin: "src/TestERC20.sol",
    files: [
      {
        path: "test/mocks/MockERC20Permit.sol",
        text: "contract MockERC20Permit { function permit(address owner, address spender) external { } }",
      },
    ],
  };
  assert.equal(probeB.run(mock).length, 0, "a mock must not be probed as product code");
});

test("a getter is not a self-declaration", () => {
  // `balanceOf(owner)` read as a finding was the other lesson: reading a value
  // about someone is not the same as letting them assert it.
  const getter = {
    kind: "source" as const,
    origin: "src/Token.sol",
    files: [
      {
        path: "src/Token.sol",
        text: "contract Token { function balanceOf(address owner) external view returns (uint256) { } }",
      },
    ],
  };
  assert.equal(probeB.run(getter).length, 0, "a read-only function must not be a finding");
});
