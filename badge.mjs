#!/usr/bin/env node
/**
 * The live read - what a badge actually does.
 *
 *   node badge.mjs --network testnet --account 0.0.10969859
 *
 * No key needed. This is the part that has to work for anybody, anywhere, with no
 * account and no permission from us: ask the contract, print what it says. If the
 * answer is "not live", the badge is not shown, and that includes the case where
 * the certificate was never issued - absence must not read as a pass.
 */
import { Client, ContractCallQuery, ContractFunctionParameters } from "@hashgraph/sdk";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const network = arg("network", "testnet") === "mainnet" ? "mainnet" : "testnet";
const subject = arg("account");

if (!subject) {
  console.error("--account is required, e.g. --account 0.0.10969859");
  process.exit(2);
}

const deployment = JSON.parse(readFileSync(join(here, `deployment.${network}.json`), "utf8"));
const contractId = deployment.contractId;

function accountToBytes32(id) {
  const [shard, realm, num] = id.split(".").map((n) => BigInt(n));
  const buf = Buffer.alloc(32);
  buf.writeBigUInt64BE(shard, 0);
  buf.writeBigUInt64BE(realm, 8);
  buf.writeBigUInt64BE(num, 16);
  return "0x" + buf.toString("hex");
}

// A read needs no operator: this is the whole point of the badge being a read.
const client = network === "mainnet" ? Client.forMainnet() : Client.forTestnet();

const answer = await new ContractCallQuery()
  .setContractId(contractId)
  .setGas(200_000)
  .setFunction("read", new ContractFunctionParameters().addBytes32(accountToBytes32(subject)))
  .execute(client);

const live = answer.getBool(0);
const finding = answer.getBytes32(1);
const evidenceCommit = answer.getBytes32(2);
const version = answer.getUint8(3);
const level = answer.getUint8(4);
const issuedAt = answer.getUint64(5);

const LEVELS = { 1: "low", 2: "medium", 3: "high" };

console.log("");
console.log(`certificate for ${subject} on ${network}`);
console.log(`  contract: ${contractId.toString()}`);
console.log("");

if (!live) {
  const everIssued = Number(issuedAt) !== 0;
  console.log("  NOT LIVE");
  console.log(
    everIssued
      ? "  this certificate was issued and has since been revoked"
      : "  no certificate has ever been issued for this account",
  );
  console.log("");
  console.log("  a badge must not be shown for this account");
} else {
  const when = new Date(Number(issuedAt) * 1000).toISOString();
  console.log("  LIVE");
  console.log(`  level:     ${LEVELS[level] ?? level} (${level})`);
  console.log(`  version:   ${version}`);
  console.log(`  issued:    ${when}`);
  console.log(`  finding:   ${finding}`);
  console.log(`  commit:    ${evidenceCommit}`);
  console.log("");
  console.log("  the badge is shown; it stops the moment revoke is called");
}

console.log("");
await client.close();
process.exit(live ? 0 : 1);
