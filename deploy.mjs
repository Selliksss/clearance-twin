#!/usr/bin/env node
/**
 * Deploy the certificate contract to Hedera.
 *
 *   HEDERA_ACCOUNT=0.0.10969859 HEDERA_KEY=<operator key> node deploy.mjs --network testnet
 *
 * The key is read from the environment and never written anywhere. The operator
 * account pays for the deployment and becomes the issuer, so the same key that
 * signs certificates is the one that pays for the contract - which is why the
 * contract has a one-time handOverIssuer: the key can be moved off a laptop after
 * this runs without deploying again.
 *
 * Testnet first. The mainnet deployment is a deliberate second run of the same
 * script with --network mainnet, because a contract on mainnet cannot be taken
 * back.
 */
import {
  Client,
  ContractCreateFlow,
  ContractCallQuery,
  ContractFunctionParameters,
  PrivateKey,
  AccountId,
} from "@hashgraph/sdk";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const networkArg = args.includes("--network") ? args[args.indexOf("--network") + 1] : "testnet";
const network = networkArg === "mainnet" ? "mainnet" : "testnet";

const keyText = process.env.HEDERA_KEY ?? readWalletKey();
const accountText = process.env.HEDERA_ACCOUNT ?? readWalletAccount();

/**
 * Read the operator key from the wallet file the earlier run already used.
 *
 * The key is read into memory and never printed, echoed or written anywhere. It is
 * the same file `~/Projects/voicescape-run/auth.py` signs with, so there is one
 * place the key lives rather than two.
 */
function readWalletKey() {
  const path = join(process.env.HOME ?? "", ".config", "voicescape-run", "wallet.json");
  try {
    return JSON.parse(readFileSync(path, "utf8")).private_key.trim();
  } catch {
    return undefined;
  }
}

function readWalletAccount() {
  const path = join(process.env.HOME ?? "", ".config", "voicescape-run", "wallet.json");
  try {
    return JSON.parse(readFileSync(path, "utf8")).account_id.trim();
  } catch {
    return undefined;
  }
}

if (!keyText || !accountText) {
  console.error("No operator key. Either set HEDERA_ACCOUNT and HEDERA_KEY, or make sure");
  console.error("~/.config/voicescape-run/wallet.json exists with account_id and private_key.");
  process.exit(2);
}

const bytecode = readFileSync(join(here, "build", "ClearanceCertificates.bin"), "utf8").trim();
if (!bytecode) {
  console.error("build/ClearanceCertificates.bin is empty. Run `node compile.mjs` first.");
  process.exit(2);
}

const operatorKey = PrivateKey.fromStringECDSA(keyText);
const operatorId = AccountId.fromString(accountText);

const client = network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
client.setOperator(operatorId, operatorKey);

console.log(`network:  ${network}`);
console.log(`operator: ${operatorId.toString()}   (this account becomes the issuer)`);
console.log(`bytecode: ${bytecode.length / 2} bytes`);
console.log("");

console.log("creating the contract...");
const created = await new ContractCreateFlow().setBytecode(bytecode).setGas(1_500_000).execute(client);
const receipt = await created.getReceipt(client);
const contractId = receipt.contractId;

if (!contractId) {
  console.error("no contract id in the receipt - the deployment did not take");
  process.exit(1);
}

const record = await created.getRecord(client);

// Read the issuer back before writing anything down, so the record on disk never
// claims a state the chain does not have.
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
console.log("");
console.log(`  view it:     https://hashscan.io/${network}/contract/${contractId.toString()}`);

writeFileSync(
  join(here, `deployment.${network}.json`),
  JSON.stringify(
    {
      network,
      contractId: contractId.toString(),
      operator: operatorId.toString(),
      issuer,
      transactionId: created.transactionId.toString(),
      transactionHash: record.transactionHash.toString(),
      deployedAt: new Date().toISOString(),
    },
    null,
    2,
  ) + "\n",
);
console.log(`  written to:  deployment.${network}.json`);

await client.close();
