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
import { probeF } from "../src/probe-f.ts";
import { probeG } from "../src/probe-g.ts";
import { probeH } from "../src/probe-h.ts";
import { probeI } from "../src/probe-i.ts";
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

test("B names a value the caller declares about itself, and stops short of a finding", async () => {
  // `registerAgent(human)` is exactly the shape B is for: the caller declares a
  // property about itself and no guard touches it. What a static read cannot show is
  // whether anything downstream *trusts* that value, and that is the whole finding.
  // Calling it a finding without that evidence is the unearned claim this harness
  // exists to catch, so the verdict is CANNOT_CHECK with the shape named in the note.
  const rows = await probeB.run(solTarget);
  const human = rows.find((r) => r.surface.includes("human"));
  assert.ok(human, "registerAgent(human) should be examined");
  assert.equal(human!.verdict, "CANNOT_CHECK");
  assert.match(human!.note ?? "", /needs the live target/);
  assert.ok(human!.evidence[0]!.kind === "source");
  // The file, not a fixed line: the example grows, and a test pinned to a line
  // number fails for a reason that has nothing to do with what it checks.
  const ev = human!.evidence[0]!;
  assert.ok(ev.kind === "source");
  assert.match(ev.location, /AgentRegistry\.sol:\d+/);
  assert.match(ev.quote, /registerAgent/);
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

test("C reports a published promise with nothing behind it as a lead, not a finding", async () => {
  // The example README promises a human-label check. The contract stores whatever
  // label the caller sends, so no guard mentions it.
  //
  // Silence in the files that were read is not a contradiction. The rule may be kept
  // in a dependency, in a config or at runtime, and a static read cannot tell a
  // promise nobody kept from one kept out of sight. This is the single largest source
  // of noise on a first run, so it is a lead and says so.
  const rows = await probeC.run(solTarget);
  const label = rows.find((r) => r.surface.includes("human label"));
  assert.ok(label, `expected a row about the human label, got: ${rows.map((r) => r.surface).join(" | ")}`);
  assert.equal(label!.verdict, "CANNOT_CHECK");
  assert.match(label!.note ?? "", /lead for the live target/);
  assert.ok(label!.evidence[0]!.kind === "source");
  assert.match(label!.evidence[0]!.location, /README\.md/);
});

test("C calls a rule kept when the code states it and checks it", async () => {
  // The README promises the fee ceiling is enforced and the contract computes a fee,
  // so this must be OK and never a finding. Before the rules were read from the
  // NatSpec and the check messages as well as the README, every row this probe
  // produced was CANNOT_CHECK, which is a probe that cannot say anything.
  const rows = await probeC.run(solTarget);
  // The kept-rules judgement is one row for the target, not one per rule. A repository
  // that documents itself produced 333 rows on Safe, 307 of them NatSpec, and those are
  // one claim with 333 instances rather than 333 pieces of work. The count and the first
  // rule by name carry the same information.
  const kept = rows.find((r) => r.verdict === "OK");
  assert.ok(kept, `expected the kept-rules row, got: ${rows.map((r) => r.surface).join(" | ")}`);
  assert.match(kept!.surface, /statement\(s\) about itself are also checked in code/);
  assert.notEqual(kept!.verdict, "FINDING");
  // A negative result's evidence is the count, and the row names where the first rule
  // is stated and where it is checked.
  assert.match(kept!.note, /^\d+ of the \d+ statement\(s\)/);
  assert.match(kept!.note, /stated at .*:\d+ and checked at /);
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
  // A probe that compared and agreed says so. The assertion is that it found no
  // drift, not that it printed nothing: silence is what this project spent a day
  // removing, because a probe that prints nothing cannot be told from one that is
  // not wired in.
  assert.equal(rows.filter((r) => r.verdict === "FINDING").length, 0);
});

// ---------------------------------------------------------------- Probe E

test("E names an event whose every field comes from the caller, without calling it a defect", async () => {
  // FINDING here was wrong, and the run against unfamiliar targets showed it: on
  // safe-smart-account this branch produced fifteen findings, all of them ordinary
  // events whose fields are parameters by nature. The observation is real and worth
  // reporting. Whether it is a defect depends on whether something reads the record
  // as evidence, which the source does not say, so the verdict is CANNOT_CHECK.
  const rows = await probeE.run(solTarget);
  const purchase = rows.find((r) => r.surface.includes("PurchaseCompleted"));
  assert.ok(purchase, "PurchaseCompleted should be examined");
  assert.equal(purchase!.verdict, "CANNOT_CHECK");
  assert.match(purchase!.surface, /5\/5 from the caller/);
  assert.match(purchase!.note ?? "", /reads it as evidence/, "the missing half is named");
});

test("msg.sender counts as the caller, not as a value the contract derived", async () => {
  // The bug the example caught: treating msg.sender as derived let a fully
  // self-authored event pass as evidence. It is still counted as the caller's word,
  // which is what keeps this row off the OK side.
  const rows = await probeE.run(solTarget);
  const registered = rows.find((r) => r.surface.includes("AgentRegistered"));
  assert.ok(registered);
  assert.equal(registered!.verdict, "CANNOT_CHECK");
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

// ---------------------------------------------------------------- Probe F

test("F finds a guard whose condition is true for every input", async () => {
  // `require(amount >= 0)` on an unsigned integer: there is no value below zero
  // for it to reject, so the check is reported as a pass without ever running.
  const rows = await probeF.run(solTarget);
  const deposit = rows.find((r) => r.surface.startsWith("deposit"));
  assert.ok(deposit, `expected a row about deposit, got: ${rows.map((r) => r.surface).join(" | ")}`);
  assert.equal(deposit!.verdict, "FINDING");
  assert.match(deposit!.evidence[0]!.kind === "source" ? deposit!.evidence[0]!.quote : "", />=\s*0/);
});

test("F does not report a check below a transfer in Solidity", async () => {
  // A revert unwinds every effect in the transaction, so a `require` under a
  // `transfer` protects exactly what it would have protected above it. Uniswap's
  // `swap` transfers optimistically and then checks the invariant, which is correct
  // code; a mutation test that made `_safeTransfer` visible produced three findings
  // on it before this rule was scoped.
  const rows = await probeF.run(solTarget);
  assert.equal(
    rows.filter((r) => r.verdict === "FINDING" && r.surface.includes("after the transfer")).length,
    0,
    "an atomic rollback makes the ordering harmless",
  );
});

test("F finds a check written after a payment that cannot be unsent", async () => {
  // Off-chain there is no rollback, and this is the case the rule is for.
  const offchain: Target = {
    kind: "source",
    origin: "src/Pay.ts",
    files: [
      {
        path: "src/Pay.ts",
        text: [
          "async function payout(to, amount) {",
          "  await wallet.transfer(to, amount);",
          "  if (amount > limit) {",
          "    throw new Error('over limit');",
          "  }",
          "}",
        ].join("\n"),
      },
    ],
  };
  const rows = await probeF.run(offchain);
  const payout = rows.find((r) => r.surface.includes("after the transfer"));
  assert.ok(payout, `expected the ordering to be reported, got: ${rows.map((r) => r.surface).join(" | ")}`);
  assert.equal(payout!.verdict, "FINDING");
});

test("F finds a guard that exists only where the operation already failed", async () => {
  const rows = await probeF.run(solTarget);
  const caught = rows.find((r) => r.surface.includes("in a catch"));
  assert.ok(caught, "trySettle guards only in its catch");
  assert.equal(caught!.verdict, "FINDING");
  assert.match(caught!.surface, /trySettle/);
});

test("a re-thrown error inside a catch is not a check that missed its path", async () => {
  // The first run against x402 produced thirteen findings, every one of them a
  // throw inside a catch, which is ordinary error propagation. The real case is a
  // state write or a refusal that lives only in the handler.
  const rethrow: Target = {
    kind: "source",
    origin: "src/Client.ts",
    files: [
      {
        path: "src/Client.ts",
        text: [
          "async function fetchThing(url) {",
          "  try {",
          "    return await fetch(url);",
          "  } catch (e) {",
          "    throw new Error(`failed: ${e}`);",
          "  }",
          "}",
        ].join("\n"),
      },
    ],
  };
  const rows = await probeF.run(rethrow);
  assert.equal(
    rows.filter((r) => r.verdict === "FINDING").length,
    0,
    "propagating an error is not a security finding",
  );
});

test("F does not mistake a mention of transfer for a transfer", async () => {
  // `parseExactTvmPayload` reads a field called transfer and was reported as a
  // function that moves money.
  const parser: Target = {
    kind: "source",
    origin: "src/parse.ts",
    files: [
      {
        path: "src/parse.ts",
        text: [
          "function parsePayload(raw) {",
          "  const { transfer, amount } = raw;",
          "  if (amount < 0) throw new Error('negative');",
          "  return transfer;",
          "}",
        ].join("\n"),
      },
    ],
  };
  const rows = await probeF.run(parser);
  assert.equal(
    rows.filter((r) => r.verdict === "FINDING").length,
    0,
    "a field named transfer is not a transfer",
  );
});

// ---------------------------------------------------------------- Probes G, H, I

test("G finds an external call made before the state it depends on", async () => {
  const rows = await probeG.run(solTarget);
  const claim = rows.find((r) => r.surface.startsWith("claimReward"));
  assert.ok(claim, `expected a row about claimReward, got: ${rows.map((r) => r.surface).join(" | ")}`);
  // The ordering is a fact; whether a caller can stand in the gap needs the
  // deployment. Reported as a lead, with both the call and the write cited so the
  // reader can look at the two lines and decide.
  assert.equal(claim!.verdict, "CANNOT_CHECK");
  assert.match(claim!.note ?? "", /lead rather than a finding/);
  assert.ok(claim!.evidence.length >= 2, "both the call and the write are cited");
});

test("G reports a guard after the write only when something external sits between them", async () => {
  // A revert undoes every write in the transaction, so a check that runs after a
  // write is harmless on its own. It becomes a window only when the caller has been
  // handed control before the check. Without that condition this shape fired on every
  // trailing `assert`, and Sablier's own invariants came back as findings.
  const fixture = (withCall: boolean): Target => ({
    kind: "source",
    origin: "src/Limit.sol",
    files: [
      {
        path: "src/Limit.sol",
        text: [
          "contract Limit {",
          "  mapping(address => uint256) limit;",
          "  function raiseLimit(address who, uint256 amount) external {",
          "    limit[who] = amount;",
          ...(withCall ? ["    token.safeTransfer(who, amount);"] : []),
          '    require(amount <= 1000, "too high");',
          "  }",
          "}",
        ].join("\n"),
      },
    ],
  });

  const withCall = await probeG.run(fixture(true));
  const limit = withCall.find((r) => r.surface.startsWith("raiseLimit"));
  assert.ok(limit, `expected a row about raiseLimit, got: ${withCall.map((r) => r.surface).join(" | ")}`);
  assert.equal(limit!.verdict, "CANNOT_CHECK");
  assert.ok(limit!.evidence.length >= 2, "both the write and the check are cited");

  const withoutCall = await probeG.run(fixture(false));
  assert.equal(
    withoutCall.length,
    0,
    "a check after a write with nothing external in between is undone by the revert, so there is no window to report",
  );
});

test("G does not report an ordinary guard that precedes its assignment", async () => {
  // The first version searched the wrong way and reported every revert that
  // happens before a write, which is how functions are normally written.
  const normal: Target = {
    kind: "source",
    origin: "src/Ok.sol",
    files: [
      {
        path: "src/Ok.sol",
        text: [
          "contract Ok {",
          "  mapping(address => uint256) balance;",
          "  function take(uint256 amount) external {",
          "    require(amount <= balance[msg.sender], \"too much\");",
          "    balance[msg.sender] -= amount;",
          "  }",
          "}",
        ].join("\n"),
      },
    ],
  };
  assert.equal((await probeG.run(normal)).length, 0, "check before write is correct order");
});

test("H finds a scale written into the source", async () => {
  const rows = await probeH.run(solTarget);
  const scale = rows.find((r) => r.surface.startsWith("toBaseUnits"));
  assert.ok(scale, `expected a row about toBaseUnits, got: ${rows.map((r) => r.surface).join(" | ")}`);
  assert.equal(scale!.verdict, "FINDING");
  assert.match(scale!.evidence[0]!.kind === "source" ? scale!.evidence[0]!.quote : "", /1e18/);
});

test("I finds a signature with nothing binding it to one chain or one use", async () => {
  const rows = await probeI.run(solTarget);
  const chain = rows.find((r) => r.surface === "signature without a chain");
  const nonce = rows.find((r) => r.surface === "signature without a nonce");
  assert.ok(chain, `expected a chain row, got: ${rows.map((r) => r.surface).join(" | ")}`);
  assert.ok(nonce, "expected a nonce row");
  assert.equal(chain!.verdict, "FINDING");
  assert.equal(nonce!.verdict, "FINDING");
});

test("I says it cannot check a digest rather than claiming the forms agree", async () => {
  const rows = await probeI.run(solTarget);
  const digest = rows.find((r) => r.surface.includes("hashes a structure"));
  assert.ok(digest, "the digest builder is reported");
  assert.equal(digest!.verdict, "CANNOT_CHECK");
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
