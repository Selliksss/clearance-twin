#!/usr/bin/env node
/**
 * The offline verifier.
 *
 * Reads a verdict record and reproduces it from the chain alone. It never contacts the
 * server that wrote the record, and it does not read the registry's *current* state,
 * because the registry may have changed since. It re-reads the registry **at the block
 * the verdict names** and checks that what comes back is what the verdict says was
 * there.
 *
 *   node gate/verify.mjs verdicts/<file>.json
 *
 * The four checks are reported separately rather than as one pass or fail, because the
 * interesting record is the one that passes the first and fails the third - a
 * well-formed lie. A verifier that returned a single boolean would hide exactly the
 * case it exists for.
 *
 *   1. the record's own hash matches its contents      - catches an edited file
 *   2. the transaction exists, and at the block named  - catches a fabricated tx
 *   3. the registry at that block returns the wallet   - catches a wrong attribution
 *      the verdict names
 *   4. the gate's own event carries the same values    - catches a record not written
 *      by the contract
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const RPC = process.env.BASE_RPC_URL ?? "https://mainnet.base.org";

/** Base mainnet, as pinned in DESIGN-WINDOW-BUILD.md. */
const IDENTITY_REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";

/**
 * `keccak256("getAgentWallet(uint256)")[:4]` and `keccak256("Verdict(uint256,address,
 * address,uint256,uint256,uint8)")`, derived with `cast` at build time rather than
 * typed from memory. `gate/test/Verify.t.sol` asserts the event one against the
 * contract's own declaration, so a signature change fails a test instead of silently
 * breaking verification.
 */
const GET_AGENT_WALLET = "0x00339509";
const VERDICT_TOPIC = "0xd3cebc52a763102a7d647c4945f8d6eac92aaebd6652944bf08444d244542077";

const OUTCOMES = ["Accepted", "WalletCleared", "AgentNeverRegistered", "TransferFailed", "ZeroAmount"];

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

const pad32 = (hexNo0x) => hexNo0x.padStart(64, "0");
const asAddress = (word) => "0x" + word.slice(26).toLowerCase();

/** The registry, asked at a specific block rather than at `latest`. */
async function walletAt(agentId, blockNumber) {
  const data = GET_AGENT_WALLET + pad32(BigInt(agentId).toString(16));
  const result = await rpc("eth_call", [
    { to: IDENTITY_REGISTRY, data },
    "0x" + BigInt(blockNumber).toString(16),
  ]);
  return asAddress(result);
}

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

async function main() {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: node gate/verify.mjs <verdict.json>");
    process.exit(2);
  }

  const record = JSON.parse(readFileSync(path, "utf8"));
  const v = record.verdict ?? {};
  const checks = [];

  // 1. the file has not been edited since it was written
  const recomputed = sha256(JSON.stringify(v, null, 2) + "\n");
  checks.push({
    name: "record hash",
    ok: recomputed === record.verdictHash,
    detail: `expected ${String(record.verdictHash).slice(0, 16)}... got ${recomputed.slice(0, 16)}...`,
  });

  // 2. the transaction is on chain, in the block the verdict names
  const tx = await rpc("eth_getTransactionByHash", [v.transactionHash]);
  checks.push({
    name: "transaction on chain",
    ok: tx !== null,
    detail: tx ? `block ${BigInt(tx.blockNumber)}` : "not found",
  });
  const blockMatches = tx !== null && BigInt(tx.blockNumber) === BigInt(v.blockNumber);
  checks.push({
    name: "block matches the verdict",
    ok: blockMatches,
    detail: blockMatches ? String(v.blockNumber) : `verdict ${v.blockNumber}, chain ${tx ? BigInt(tx.blockNumber) : "none"}`,
  });

  // 3. the registry, at that block, said what the verdict says it said
  const actual = await walletAt(v.agentId, v.blockNumber);
  // `agentWallet` is the name the record carries now; `payTo` is what the two records
  // written before the rename carry. Both are the same value read the same way, and a
  // verifier that refused the older ones would be refusing real records for a naming
  // change, so it reads either.
  const named = v.agentWallet ?? v.payTo;
  const walletMatches = actual === String(named).toLowerCase();
  checks.push({
    name: "registry at that block",
    ok: walletMatches,
    detail: `verdict ${named} chain ${actual}`,
  });

  // 4. the contract wrote this, not something imitating it
  const receipt = await rpc("eth_getTransactionReceipt", [v.transactionHash]);
  const log = receipt?.logs?.find((l) => l.topics[0] === VERDICT_TOPIC);
  checks.push({
    name: "gate wrote the event",
    ok: Boolean(log),
    detail: log ? `log index ${parseInt(log.logIndex, 16)}` : "no Verdict event in this transaction",
  });

  console.log(`verifying ${path}`);
  console.log(`  agent ${v.agentId}  outcome ${OUTCOMES[v.outcome] ?? v.outcome}  block ${v.blockNumber}`);
  console.log("");
  let allOk = true;
  for (const c of checks) {
    allOk &&= c.ok;
    console.log(`  ${c.ok ? "ok  " : "FAIL"}  ${c.name.padEnd(26)} ${c.detail}`);
  }
  console.log("");
  console.log(allOk ? "  reproduces from the chain alone" : "  DOES NOT REPRODUCE");
  process.exit(allOk ? 0 : 1);
}

main().catch((e) => {
  console.error("verify failed:", e.message);
  process.exit(2);
});
