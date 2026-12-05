#!/usr/bin/env node
/**
 * Deploy the certificate contract from a bytecode file that already exists on the
 * network.
 *
 * Why this exists. The first mainnet attempt created the bytecode file (11.18 HBAR)
 * and then failed the contract create, which had a 40 HBAR ceiling the payer could
 * not cover - Hedera refuses a transaction whose maximum fee exceeds the balance,
 * and it charges the gas of the attempt anyway. Reusing the file skips that 11.18
 * and the ceiling below is set so the balance covers it.
 *
 *   HEDERA_ACCOUNT=0.0.10969859 HEDERA_KEY=<key> node deploy-from-file.mjs \
 *     --network mainnet --file 0.0.10977404
 *
 * The key is read from the environment or from the wallet files, never printed.
 */
import {
  Client,
  ContractCreateTransaction,
  ContractCallQuery,
  ContractFunctionParameters,
  PrivateKey,
  AccountId,
  Hbar,
} from "@hashgraph/sdk";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const argOf = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const network = argOf("--network", "testnet") === "mainnet" ? "mainnet" : "testnet";
const bytecodeFileId = argOf("--file", "");

if (!bytecodeFileId) {
  console.error("--file <hedera file id> is required; this script reuses an existing bytecode file.");
  process.exit(2);
}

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
  console.error("No operator key. Set HEDERA_ACCOUNT and HEDERA_KEY.");
  process.exit(2);
}

const operatorKey = PrivateKey.fromStringECDSA(keyText);
const operatorId = AccountId.fromString(accountText);

const client = network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
client.setOperator(operatorId, operatorKey);

console.log(`network:  ${network}`);
console.log(`operator: ${operatorId.toString()}   (this account becomes the issuer)`);
console.log(`bytecode: existing file ${bytecodeFileId}`);
console.log("");

console.log("creating the contract from the existing file...");

// 25 HBAR, not 40. The previous attempt died because the payer could not cover a
// 40 HBAR ceiling; the gas actually consumed was 22.72. A ceiling is a maximum, so
// this one is set just above what the work costs rather than far above it.
const created = await new ContractCreateTransaction()
  .setBytecodeFileId(bytecodeFileId)
  .setGas(1_500_000)
  .setMaxTransactionFee(new Hbar(25))
  .execute(client);

const receipt = await created.getReceipt(client);
const contractId = receipt.contractId;

if (!contractId) {
  console.error("no contract id in the receipt - the deployment did not take");
  process.exit(1);
}

const record = await created.getRecord(client);

let evmAddress = null;
try {
  const res = await fetch(
    `https://${network === "mainnet" ? "mainnet-public" : "testnet"}.mirrornode.hedera.com/api/v1/contracts/${contractId.toString()}`,
  );
  if (res.ok) evmAddress = (await res.json()).evm_address ?? null;
} catch {
  // not fatal
}

const issuerAnswer = await new ContractCallQuery()
  .setContractId(contractId)
  .setGas(100_000)
  .setFunction("issuer", new ContractFunctionParameters())
  .execute(client);
const issuer = issuerAnswer.getAddress(0);

console.log("");
console.log("deployed");
console.log(`  contract:    ${contractId.toString()}`);
console.log(`  transaction: ${created.transactionId.toString()}`);
console.log(`  hash:        ${record.transactionHash.toString()}`);
console.log(`  issuer():    ${issuer}`);
console.log(`  evm address: ${evmAddress}`);
console.log("");

writeFileSync(
  join(here, `deployment.${network}.json`),
  JSON.stringify(
    {
      network,
      contractId: contractId.toString(),
      operator: operatorId.toString(),
      issuer,
      evmAddress,
      transactionId: created.transactionId.toString(),
      bytecodeFileId,
      deployedAt: new Date().toISOString(),
    },
    null,
    2,
  ) + "\n",
);

console.log(`recorded in deployment.${network}.json`);
