#!/usr/bin/env node
/**
 * The live read - what a badge actually does.
 *
 *   node badge.mjs --network testnet --account 0.0.11719379
 *
 * No key, no account, no operator, and no SDK. That was the whole point, and it is why
 * this does not use ContractCallQuery: a contract call query on Hedera is a paid query
 * and the SDK refuses to run one without an operator, so the badge would have needed a
 * funded account to check somebody else's certificate. A badge only its issuer can read
 * is not a badge.
 *
 * The mirror node is a public read-only REST API over the same state, callable with
 * curl by anyone. That is exactly the property being claimed, so the read uses it.
 *
 * Absence must not read as a pass: `live` is false both when a certificate was revoked
 * and when none was ever issued, and the two are told apart by whether issuedAt is zero.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256 } from "@ethersproject/keccak256";
import { toUtf8Bytes } from "@ethersproject/strings";

const here = dirname(fileURLToPath(import.meta.url));

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const network = arg("network", "testnet") === "mainnet" ? "mainnet" : "testnet";
const subject = arg("account");

if (!subject) {
  console.error("--account is required, e.g. --account 0.0.11719379");
  process.exit(2);
}

const deployment = JSON.parse(readFileSync(join(here, `deployment.${network}.json`), "utf8"));
const contractId = deployment.contractId;

const MIRROR =
  network === "mainnet"
    ? "https://mainnet-public.mirrornode.hedera.com"
    : "https://testnet.mirrornode.hedera.com";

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

// read(bytes32): the selector, then the 32-byte argument. Built by hand so this file
// carries no ABI library and no SDK. The point is that the reader is ordinary HTTP.
//
// The selector is computed from the signature rather than written down. The first
// version hardcoded 0x3ce5c3c1 from memory, the contract reverted on it, and the real
// value is 0x61da1439. A guessed constant in a verifier is exactly the kind of unearned
// claim this project exists to catch, so it is derived here.
const selector = keccak256(toUtf8Bytes("read(bytes32)")).slice(0, 10);
const calldata = selector + Buffer.from(accountToBytes32(subject)).toString("hex");

// `to` has to be the contract's EVM address, not its Hedera id: the mirror node answers
// "to field invalid hexadecimal string" for the latter.
const to = deployment.evmAddress;
const url = `${MIRROR}/api/v1/contracts/call`;

if (!to) {
  console.error(`deployment.${network}.json has no evmAddress, so the mirror node cannot be asked.`);
  console.error("Re-run deploy.mjs, which now records it.");
  process.exit(2);
}

let result;
try {
  // The mirror node takes this as a POST with a JSON body. A GET answers 405, which is
  // how this was found.
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to, data: calldata, estimate: false }),
  });
  if (!res.ok) throw new Error(`mirror node answered ${res.status}`);
  const body = await res.json();
  result = body.result ?? body;
} catch (e) {
  console.error(`could not read the contract: ${e.message}`);
  console.error(`  POST ${url}  to=${to}`);
  process.exit(1);
}

// read returns (bool live, bytes32 finding, bytes32 evidenceCommit, uint8 version,
// uint8 level, uint64 issuedAt) as one word per field.
const hex = String(result).replace(/^0x/, "");
const word = (i) => hex.slice(i * 64, (i + 1) * 64);
const asUint = (i) => BigInt("0x" + (word(i) || "0"));

const live = asUint(0) === 1n;
const finding = "0x" + word(1);
const evidenceCommit = "0x" + word(2);
const version = Number(asUint(3) & 0xffn);
const level = Number(asUint(4) & 0xffn);
const issuedAt = asUint(5);

const LEVELS = { 1: "low", 2: "medium", 3: "high" };

console.log("");
console.log(`certificate for ${subject} on ${network}`);
console.log(`  contract: ${contractId}`);
console.log(`  read via: ${MIRROR}`);
console.log(`            (public, no key, no account)`);
console.log("");

if (!live) {
  const everIssued = issuedAt !== 0n;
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
process.exit(live ? 0 : 1);
