#!/usr/bin/env node
/**
 * The gated endpoint.
 *
 * Serves a resource that costs money, where the payment condition is a live read of the
 * ERC-8004 identity registry. The order matters and is the whole design:
 *
 *   1. an unpaid request is answered `402` with the price and the agent id it is for
 *   2. the payer pays through ClearanceGate, which reads the registry itself and pays
 *      whatever address it names - the payer never supplies a recipient
 *   3. the payer retries carrying the transaction hash
 *   4. the server re-reads the registry **at the block the payment landed in** and
 *      serves the resource only if that block still showed a wallet
 *
 * Step 4 is the point. A server that checked the registry *now* would serve a resource
 * to an agent that withdrew between paying and collecting, and a server that trusted the
 * payer's word would serve anyone. Checking at the payment's own block is what makes the
 * refusal attributable to registry state rather than to a policy.
 *
 * Every attempt writes a verdict, refusals included, and the verdict is returned inside
 * the response so the payer keeps it. `gate/verify.mjs` reproduces any of them from the
 * chain alone, months later, without this server.
 *
 *   node gate/server.mjs --port 8402 --contract 0x... --treasury 0x...
 *
 * What this does not do, said plainly: it does not run a facilitator and it does not
 * sign settlements. The gate contract does the moving. It is not hardened for
 * multi-tenant hosting, and it holds no keys.
 */
import { createServer } from "node:http";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const arg = (name, fallback = null) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};

const PORT = Number(arg("port", "8402"));
const RPC = process.env.BASE_RPC_URL ?? "https://mainnet.base.org";
const CONTRACT = arg("contract", process.env.GATE_CONTRACT ?? "");
const PRICE_USDC = Number(arg("price", "0.01"));
const VERDICT_DIR = join(here, "verdicts");

const IDENTITY_REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const GET_AGENT_WALLET = "0x00339509";
const VERDICT_TOPIC = "0xd3cebc52a763102a7d647c4945f8d6eac92aaebd6652944bf08444d244542077";
const OUTCOMES = ["Accepted", "WalletCleared", "AgentNeverRegistered", "TransferFailed", "ZeroAmount"];

const sha256 = (t) => createHash("sha256").update(t).digest("hex");
const pad32 = (h) => h.padStart(64, "0");
const asAddress = (w) => "0x" + w.slice(26).toLowerCase();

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

async function walletAt(agentId, blockNumber) {
  const data = GET_AGENT_WALLET + pad32(BigInt(agentId).toString(16));
  const result = await rpc("eth_call", [
    { to: IDENTITY_REGISTRY, data },
    "0x" + BigInt(blockNumber).toString(16),
  ]);
  return asAddress(result);
}

async function blockNumber() {
  return BigInt(await rpc("eth_blockNumber", [])).toString();
}

/**
 * Write the verdict and return it. The hash covers the record exactly as it is
 * serialised, so `verify.mjs` can tell an edited file from a changed chain.
 */
function record(verdict) {
  mkdirSync(VERDICT_DIR, { recursive: true });
  const verdictHash = sha256(JSON.stringify(verdict, null, 2) + "\n");
  const entry = { verdictHash, verdict };
  const name = `${verdict.transactionHash ?? "unpaid"}-${verdict.agentId}-${verdict.blockNumber}.json`;
  writeFileSync(join(VERDICT_DIR, name), JSON.stringify(entry, null, 2) + "\n");
  return entry;
}

function pay402(agentId, reason) {
  return {
    x402Version: 1,
    error: reason,
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: CONTRACT,
        maxAmountRequired: String(Math.round(PRICE_USDC * 1e6)),
        resource: "/resource",
        description: "Gated by a live read of the ERC-8004 identity registry",
        extra: { agentId: String(agentId), gate: CONTRACT },
      },
    ],
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const send = (code, body, type = "application/json") => {
    res.writeHead(code, { "content-type": type });
    res.end(typeof body === "string" ? body : JSON.stringify(body, null, 2));
  };

  try {
    if (url.pathname === "/health") {
      return send(200, { ok: true, contract: CONTRACT, registry: IDENTITY_REGISTRY });
    }

    if (url.pathname !== "/resource") {
      return send(404, { error: "not found" });
    }

    const agentId = url.searchParams.get("agentId");
    if (!agentId) {
      return send(400, { error: "agentId is required: the gate pays whoever the registry names for that id" });
    }

    const payment = req.headers["x-payment"];

    // Unpaid: quote the price. The registry is not consulted yet, because there is
    // nothing to attribute a refusal to before a payment exists.
    if (!payment) {
      return send(402, pay402(agentId, "payment required"));
    }

    // Paid: the header carries the transaction the payer made.
    let txHash;
    try {
      txHash = JSON.parse(payment).transactionHash;
    } catch {
      return send(400, { error: "X-PAYMENT is not valid JSON" });
    }
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash ?? "")) {
      return send(400, { error: "X-PAYMENT.transactionHash is not a transaction hash" });
    }

    const receipt = await rpc("eth_getTransactionReceipt", [txHash]);
    if (!receipt) {
      return send(402, pay402(agentId, "that transaction is not on chain"));
    }

    // The block the payment landed in, not the current one. This is the difference
    // between attributing the decision to registry state and asserting a policy.
    const atBlock = BigInt(receipt.blockNumber).toString();
    const wallet = await walletAt(agentId, atBlock);

    const log = receipt.logs?.find((l) => l.topics[0] === VERDICT_TOPIC);
    const outcomeFromChain = log ? Number(BigInt(log.data.slice(-64)) % 8n) : null;

    const base = {
      agentId: Number(agentId),
      // The registry's answer for this agent at this block: the address it is paid at, or
      // zero once withdrawn. Named `agentWallet` because that is the name this was
      // promised under, and the promise is what a stranger reads the record against.
      // `payTo` said the same thing in the language of the gate rather than of the
      // registry, which is the one the reader re-checks against.
      agentWallet: wallet,
      blockNumber: atBlock,
      transactionHash: txHash,
      gate: CONTRACT,
      price: PRICE_USDC,
      outcome: log ? outcomeFromChain : 3,
      outcomeName: log ? OUTCOMES[outcomeFromChain] : "TransferFailed",
      readAt: new Date().toISOString(),
      // What produced this record, as addresses and bytes rather than as a version
      // string. `0.1.0` was the label out of package.json, which names nothing a reader
      // can check out: two different builds share it. The gate and the registry are
      // addresses and cannot drift; the server is pinned by the hash of its own source,
      // which is what a reader would need to run the same code.
      versions: {
        gate: CONTRACT,
        registry: IDENTITY_REGISTRY,
        server: createHash("sha256").update(readFileSync(fileURLToPath(import.meta.url))).digest("hex").slice(0, 12),
      },
    };

    // The registry at the payment's block. A zero here is the withdrawal case, and it
    // is checked after the fact so a withdrawal between payment and collection is
    // caught rather than missed.
    if (wallet === "0x0000000000000000000000000000000000000000") {
      const entry = record(base);
      return send(403, {
        error: "the registry named no wallet for this agent at the block the payment landed in",
        verdict: entry.verdict,
        verdictHash: entry.verdictHash,
      });
    }

    if (outcomeFromChain !== 0) {
      const entry = record(base);
      return send(403, {
        error: `the gate refused this payment: ${OUTCOMES[outcomeFromChain]}`,
        verdict: entry.verdict,
        verdictHash: entry.verdictHash,
      });
    }

    const entry = record(base);
    return send(200, {
      resource: {
        note: "The gated resource. Replace this with whatever the endpoint actually sells.",
        checked: `the registry named ${wallet} at block ${atBlock}`,
      },
      verdict: entry.verdict,
      verdictHash: entry.verdictHash,
    });
  } catch (e) {
    return send(500, { error: String(e.message) });
  }
});

server.listen(PORT, () => {
  console.log(`gated endpoint on http://127.0.0.1:${PORT}`);
  console.log(`  registry: ${IDENTITY_REGISTRY}`);
  console.log(`  gate:     ${CONTRACT || "(not set - pass --contract)"}`);
  console.log(`  price:    ${PRICE_USDC} USDC on Base`);
  console.log(`  verdicts: ${VERDICT_DIR}`);
  if (!existsSync(VERDICT_DIR)) mkdirSync(VERDICT_DIR, { recursive: true });
});
