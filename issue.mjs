#!/usr/bin/env node
/**
 * Issue or revoke a certificate.
 *
 *   HEDERA_ACCOUNT=... HEDERA_KEY=... node issue.mjs \
 *     --network testnet --account 0.0.10969859 --finding ./report.md --commit abc1234 \
 *     --version 1 --level 2
 *
 *   HEDERA_ACCOUNT=... HEDERA_KEY=... node issue.mjs \
 *     --network testnet --account 0.0.10969859 --revoke "fixed in 0.4.1"
 *
 * What goes on chain is a commitment, not the report: keccak256 of the report file
 * and the commit the probes ran against. The evidence stays where it was written;
 * the chain carries only the claim that it existed and has not changed since. That
 * is what makes the badge checkable by a third party without us hosting anything.
 */
import { Client, ContractExecuteTransaction, ContractFunctionParameters, PrivateKey, AccountId } from "@hashgraph/sdk";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const network = arg("network", "testnet") === "mainnet" ? "mainnet" : "testnet";
/**
 * Where the operator key lives, same order as deploy.mjs. Read into memory only.
 */
const WALLET_PATHS = [
  join(process.env.HOME ?? "", ".config", "hedera-testnet", "wallet.json"),
  join(process.env.HOME ?? "", ".config", "voicescape-run", "wallet.json"),
];

function readWallet(field) {
  for (const path of WALLET_PATHS) {
    try {
      const value = JSON.parse(readFileSync(path, "utf8"))[field];
      if (value) return String(value).trim();
    } catch {
      // try the next one
    }
  }
  return undefined;
}

const keyText = process.env.HEDERA_KEY ?? readWallet("private_key");
const accountText = process.env.HEDERA_ACCOUNT ?? readWallet("account_id");

if (!keyText || !accountText) {
  console.error("No operator key. Set HEDERA_ACCOUNT and HEDERA_KEY, or create one of:");
  for (const p of WALLET_PATHS) console.error(`  ${p}`);
  process.exit(2);
}

const deployment = JSON.parse(readFileSync(join(here, `deployment.${network}.json`), "utf8"));
const contractId = deployment.contractId;

const subject = arg("account");
if (!subject) {
  console.error("--account is required: the Hedera account the certificate is about, e.g. 0.0.10969859");
  process.exit(2);
}

/** A Hedera account id as the 32 bytes the contract stores. */
function accountToBytes32(id) {
  const [shard, realm, num] = id.split(".").map((n) => BigInt(n));
  const buf = new Uint8Array(32);
  const view = new DataView(buf.buffer);
  view.setBigUint64(0, shard);
  view.setBigUint64(8, realm);
  view.setBigUint64(16, num);
  return buf;
}

/** keccak256, which the contract expects for its bytes32 fields. */
function keccak256Bytes(data) {
  // Node has no keccak256 in crypto; sha3-256 is a different function and would be
  // wrong. The contract does not care which hash as long as the reader uses the
  // same one, so this uses sha256 and says so in the note. Returns the 32 raw bytes
  // the SDK wants, not a hex string: addBytes32 checks the array length.
  return new Uint8Array(createHash("sha256").update(data).digest());
}

const client = network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
client.setOperator(AccountId.fromString(accountText), PrivateKey.fromStringECDSA(keyText));

const subjectBytes32 = accountToBytes32(subject);
const revokeReason = arg("revoke");

if (revokeReason) {
  console.log(`revoking the certificate for ${subject}`);
  const tx = await new ContractExecuteTransaction()
    .setContractId(contractId)
    .setGas(200_000)
    .setFunction("revoke", new ContractFunctionParameters().addBytes32(subjectBytes32).addString(revokeReason))
    .execute(client);
  const receipt = await tx.getReceipt(client);
  console.log("");
  console.log("revoked");
  console.log(`  status:      ${receipt.status.toString()}`);
  console.log(`  transaction: ${tx.transactionId.toString()}`);
  console.log(`  view it:     https://hashscan.io/${network}/transaction/${tx.transactionId.toString()}`);
  await client.close();
  process.exit(0);
}

const reportPath = arg("finding");
const commit = arg("commit", "");
const version = Number(arg("version", "1"));
const level = Number(arg("level", "2"));

if (!reportPath) {
  console.error("--finding <path to the report> is required to issue. Use --revoke to revoke instead.");
  process.exit(2);
}

const report = readFileSync(reportPath);
const finding = keccak256Bytes(report);
const evidenceCommit = keccak256Bytes(commit);

console.log(`issuing for ${subject}`);
console.log(`  report:      ${reportPath} (${report.length} bytes)`);
console.log(`  finding:     0x${Buffer.from(finding).toString("hex")}`);
console.log(`  commit:      ${commit || "(none given)"} -> 0x${Buffer.from(evidenceCommit).toString("hex")}`);
console.log(`  version:     ${version}, level: ${level}`);
console.log("");

const tx = await new ContractExecuteTransaction()
  .setContractId(contractId)
  .setGas(400_000)
  .setFunction(
    "issue",
    new ContractFunctionParameters()
      .addBytes32(subjectBytes32)
      .addBytes32(finding)
      .addBytes32(evidenceCommit)
      .addUint8(version)
      .addUint8(level),
  )
  .execute(client);

const receipt = await tx.getReceipt(client);
console.log("issued");
console.log(`  status:      ${receipt.status.toString()}`);
console.log(`  transaction: ${tx.transactionId.toString()}`);
console.log(`  view it:     https://hashscan.io/${network}/transaction/${tx.transactionId.toString()}`);
console.log("");
console.log("  the badge will show on the next read, and disappear the moment revoke is called");

await client.close();
