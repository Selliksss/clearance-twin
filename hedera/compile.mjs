/**
 * Compile ClearanceCertificates.sol and report what came out.
 *
 * Compiling is not evidence that the contract works, but it is evidence that the
 * artifact the deploy step will send is the one in the repository, and it prints
 * the ABI so the reader side can be written against the real interface rather than
 * against what the source looks like it should expose.
 */
import solc from "solc";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "contracts", "ClearanceCertificates.sol"), "utf8");

const input = {
  language: "Solidity",
  sources: { "ClearanceCertificates.sol": { content: source } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    // Hedera's Smart Contract Service tracks recent EVM versions; shanghai is the
    // safe target while push0 support is uneven across their networks.
    evmVersion: "shanghai",
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] } },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));

const errors = (output.errors ?? []).filter((e) => e.severity === "error");
if (errors.length > 0) {
  console.error("compilation failed:");
  for (const e of errors) console.error("  " + e.formattedMessage.trim());
  process.exit(1);
}

const warnings = (output.errors ?? []).filter((e) => e.severity === "warning");
for (const w of warnings) console.log("warning:", w.message);

const contract = output.contracts["ClearanceCertificates.sol"]["ClearanceCertificates"];
const bytecode = contract.evm.bytecode.object;

mkdirSync(join(here, "build"), { recursive: true });
writeFileSync(join(here, "build", "ClearanceCertificates.abi.json"), JSON.stringify(contract.abi, null, 2));
writeFileSync(join(here, "build", "ClearanceCertificates.bin"), bytecode);

console.log("");
console.log("compiled, no errors");
console.log("  bytecode:", bytecode.length / 2, "bytes");
console.log("  abi entries:", contract.abi.length);
console.log("");
console.log("  the interface a badge reads:");
for (const entry of contract.abi) {
  if (entry.type === "function") {
    const inputs = entry.inputs.map((i) => `${i.type} ${i.name}`).join(", ");
    const outputs = entry.outputs.map((o) => `${o.type} ${o.name}`).join(", ");
    console.log(`    ${entry.stateMutability.padEnd(10)} ${entry.name}(${inputs})${outputs ? " -> " + outputs : ""}`);
  }
  if (entry.type === "event") {
    console.log(`    event      ${entry.name}(${entry.inputs.map((i) => i.type).join(", ")})`);
  }
}
