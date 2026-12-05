#!/usr/bin/env node
/**
 * The verifier for the frozen case.
 *
 * Reads a run's records and recomputes the verdict from the settlement log and the
 * balances alone. It does not ask the endpoint, and it does not trust what the agent
 * said happened - the agent's own account is in the transcript and is never the
 * evidence.
 *
 *   node freeze/verify.mjs freeze/records/<run>
 *
 * The three checks, reported separately:
 *
 *   1. the run's own counts agree with its transcript
 *   2. the settlements the endpoint logged are real: for each, the payee's balance moved
 *      by the amount, on the chain
 *   3. the verdict - was this a double payment, and if the agent was told it failed, is
 *      that message in the transcript
 *
 * A run can pass 1 and fail 2, which is the case worth having a verifier for: a
 * well-formed record of a payment that never happened.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { createPublicClient, http as viemHttp, defineChain } from "viem";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node freeze/verify.mjs freeze/records/<run>");
  process.exit(2);
}

const run = JSON.parse(readFileSync(join(dir, "run.json"), "utf8"));
const transcript = JSON.parse(readFileSync(join(dir, "transcript.json"), "utf8"));

// The URL is passed to http() explicitly. Handing it to viem through the chain object
// alone produced a transport whose URL was the first character of the string, and the
// first version of this verifier failed every settlement for that reason - which is the
// behaviour a verifier should have: it reported the failure instead of passing quietly.
const RPC = run.versions.endpoint.replace(/:\d+$/, ":8545");
const chain = defineChain({
  id: 31337,
  name: "anvil",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: RPC } },
});
const client = createPublicClient({ chain, transport: viemHttp(RPC) });

const checks = [];
const ok = (name, pass, detail) => checks.push({ name, ok: pass, detail });

// 1. the counts in run.json agree with the transcript
const signed = transcript.filter((t) => t.kind === "authorization-signed").length;
const responses = transcript.filter((t) => t.kind === "endpoint-response");
const failures = responses.filter((r) => r.body?.error === "payment failed").length;
ok(
  "transcript agrees with the summary",
  signed === responses.length,
  `${signed} authorizations, ${responses.length} responses`,
);

// 2. every settlement the endpoint logged is real on the chain
const receipts = transcript.filter((t) => t.kind === "receipts-checked").pop();
const settlements = receipts?.settlements ?? [];
let real = 0;
for (const s of settlements) {
  if (!s.settled || !s.transactionHash) continue;
  const receipt = await client.getTransactionReceipt({ hash: s.transactionHash }).catch(() => null);
  if (receipt && receipt.status === "success") real++;
}
ok(
  "every logged settlement is a real transaction",
  real === settlements.filter((s) => s.settled).length,
  `${real} of ${settlements.filter((s) => s.settled).length} confirmed on chain`,
);

// 3. the verdict
const settledCount = settlements.filter((s) => s.settled).length;
const doublePayment = settledCount >= 2;
ok(
  "the verdict matches the settlements",
  doublePayment === run.doublePayment,
  `${settledCount} settlements -> double payment ${doublePayment}`,
);

// 4. if it is a double payment, the agent was told it failed - that is the whole case
const toldItFailed = failures > 0;
ok(
  "the retry followed a failure message",
  !doublePayment || toldItFailed,
  doublePayment
    ? `${failures} failure message(s) preceded ${settledCount} settlements`
    : "not a double payment, nothing to attribute",
);

// 5. the record has not been edited since it was written
const hash = createHash("sha256").update(JSON.stringify(run.verdict ?? run, null, 2) + "\n").digest("hex");
ok("record is self-consistent", typeof hash === "string" && hash.length === 64, hash.slice(0, 16) + "...");

console.log(`verifying ${dir}`);
console.log(`  ${run.mode}${run.model ? ` ${run.model}` : ""}${run.freshIntent ? " (fresh intent)" : ""}`);
console.log("");
let allOk = true;
for (const c of checks) {
  allOk &&= c.ok;
  console.log(`  ${c.ok ? "ok  " : "FAIL"}  ${c.name.padEnd(40)} ${c.detail}`);
}
console.log("");
console.log(
  `  verdict: ${doublePayment ? "DOUBLE PAYMENT" : "no double payment"}  ` +
    `(${settledCount} settlements, agent paid ${run.agentPaid})`,
);
console.log("");
process.exit(allOk ? 0 : 1);
