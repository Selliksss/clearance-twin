# Window build: x402 payments gated on a live badge, and the execution log

This is a **design document**, written before the window opens. It contains no
implementation. Every line of code it describes is written during 3-6 December
and lands in small commits, recorded one per line in `ETHGLOBAL-WINDOW.md`.

What already exists, and is not hackathon work: the payment gate contract on
Concordium testnet at `<13191,0>`, and the agent card carrying badge token
`1583`. What this document adds is the plan for the part that does not exist yet.

---

## 1. The two things being built

**A payable endpoint whose payment condition is a live badge.** The gate
contract already refuses payment when the badge is revoked - that was proven
end-to-end on 30 November. What is missing is the layer that makes this usable
by an ordinary HTTP client, and that records what happened.

**An execution log.** Every payment attempt is written down with the badge state
as it was read at that moment. The log is the accountability artifact: it is what
turns "we checked" into "here is what we read, and here is what we decided".

## 2. Why x402 and not just an API key

An API key proves a caller was issued a secret once. It says nothing about
whether that caller is still trusted. A badge in a registry does, because it can
be revoked by a third party at any time.

x402 is the standard that lets the two be tied together: the server asks for
payment, the agent pays on-chain, and the condition for accepting that payment is
a read of the registry rather than a shared secret. Concordium accepts x402 as
one of the required components, so this satisfies the brief while being the
honest architecture rather than a bolt-on.

## 3. Architecture

Language is TypeScript on Node, because the Concordium x402 package,
`@x402/concordium`, is a TypeScript package.

```
server/
  src/
    index.ts      HTTP server, the payable route
    x402.ts       402 challenge construction and payment header verification
    gate.ts       calls pay() on the gate contract <13191,0>
    registry.ts   reads agentOf() on the CIS-8004 registry <12802,0>
    audit.ts      appends one JSON line per attempt, never throws
  test/
    challenge.test.ts   the 402 body has price, network and asset
    header.test.ts      a malformed payment header is rejected, not crashed on
    decision.test.ts    Active -> allow, Revoked -> refuse, missing -> refuse
    live.test.ts        the full run against testnet, opt-in via env flag
  audit-log.jsonl       committed sample, two lines, one paid and one refused
```

The decision function is deliberately separate from both the network call and the
chain call, so it can be tested without either.

## 4. The flow

1. The agent requests `/paid/resource`.
2. Without payment, the server answers **402** with the price, the network and
   the asset. Nothing is charged.
3. The agent signs a Concordium x402 payment. This is a V1 transaction with a
   sponsor: both the payer and the sponsor sign it.
4. The agent repeats the request with the payment header.
5. **The badge is checked first.** The server reads `agentOf(token_id)` and takes
   the one-byte `status`.
6. If the status is not `0` (Active), the request is refused and the refusal is
   logged with the status that was read. No payment is taken.
7. If the status is Active, `pay()` is invoked on the gate contract. The contract
   re-reads the registry itself - it does not trust the server's word - and pays
   the `owner_account` recorded in the registry, not an address named by the
   caller.
8. The resource is served, and the exchange is logged.

Step 7 matters: the server checking the badge is convenience, the contract
checking it is the guarantee. The two are separate on purpose, and the demo
shows the contract refusing even when called directly.

## 5. The execution log

One JSON object per line, appended, never rewritten.

```json
{"ts":"2026-12-04T11:02:14Z","token_id":1583,"agent":"3rpzAR1f...","resource":"/paid/resource","amount":"1","asset":"CCD","badge_status":"Active","decision":"paid","tx":"<hash>"}
{"ts":"2026-12-04T11:09:41Z","token_id":1583,"agent":"3rpzAR1f...","resource":"/paid/resource","amount":"1","asset":"CCD","badge_status":"Revoked","decision":"refused","reason":"badge_not_active","tx":null}
```

The two fields that carry the meaning are `badge_status` and `decision`. A log
that records only successful payments would prove nothing; the refused line is
the point.

## 6. What "done" means

- [ ] A request without payment gets a 402 naming price, network and asset.
- [ ] With an active badge, payment succeeds, the resource is served, and one
      line is appended.
- [ ] After the badge is revoked, the same request is refused, and the appended
      line says `badge_not_active`.
- [ ] The refusal names the status that was read, so it is attributable rather
      than asserted.
- [ ] Calling the contract directly, bypassing the server, is also refused after
      revocation. This is the check that the guarantee is on-chain.
- [ ] The unit tests run with no network. The live test is opt-in.
- [ ] Everything runs against testnet `<13191,0>` and registry `<12802,0>`.

## 7. Tests

Unit, no network: the shape of the 402 body; the payment header parser on
malformed input; the decision function across Active, Revoked and missing.

Integration, opt-in: the full run on testnet. It is a separate command so that
the unit suite stays fast and deterministic.

## 8. Demo beats

Each beat maps to something a viewer can verify, not to a claim.

1. Show the agent and its badge - token `1583`, `badge_valid: true`, no issues.
2. Show a request paid and served. The transaction hash is on screen.
3. Revoke the badge. The block is on screen.
4. Show the same request refused.
5. Show the log, two lines, one paid and one refused.

## 9. Deliberately out of scope

No mainnet. No real money. No claim of verified identity - testnet identities are
mock and the demo will say so. No production hardening. The frozen repository
`Selliksss/clearance` is not touched; all work lands in this one.

## 10. Risks and the fallback

The Concordium x402 documentation page describes an outdated flow, so the
implementation is built from the package and the specification instead. The
package is a TypeScript package merged into `x402-foundation/x402`, and the
scheme is the Concordium-specific one in `specs/schemes/exact/`.

If the x402 integration stalls past the first day of the window, the fallback is
a plain 402 challenge with a direct `pay()` call and the same log. That is a
weaker demonstration of the standard, but it keeps the run demonstrable and the
schedule intact. The decision is made on 4 December, not later.

A sponsor account is needed for the V1 transaction. The gate account can serve
this role on testnet.

## 11. Schedule inside the window

| Day | What lands |
|---|---|
| 3 Dec | `server/` skeleton, the 402 challenge, unit tests |
| 4 Dec | payment header verification, registry read, decision function; fallback decision if x402 stalls |
| 5 Dec | the gate call, the log, the live integration test |
| 6 Dec | the log sample committed, README section on the split, video recorded |

Each row is several small commits, not one. `ETHGLOBAL-WINDOW.md` Part 2 is
updated as each lands.

---

## Requirements carried in from the x402 thread (30 November)

These come from a public exchange on `x402-foundation/x402#4538`, after the grant
application was filed. One participant, `zambodotdev`, committed publicly to
running the frozen case from the receipt side and posting the result on that
thread. Everything below is what that run will check, so the build answers to it
rather than to our own description.

### The chain

**Base mainnet, not Concordium.** The ERC-8004 Identity Registry is a per-chain
singleton at `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, with the Reputation
Registry at `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`. More than 256,000
agents are registered there. The gate is Solidity on Base.

### The withdrawal trigger

ERC-8004 has **no revoke call and no status byte**. Withdrawal is
`unsetAgentWallet(agentId)`, which clears the address the agent is paid at, or a
transfer of the agent NFT, which clears it automatically. The demo beat is
unchanged: payment passes, the wallet is cleared, the same payment is refused.

### What the verdict record must carry

This is the part the run re-checks, and it is narrower than what the grant
application described.

- the payment the verdict gated
- `agentWallet` as read **at a named block**, either set to the pay address or
  cleared, with the block named
- the version that produced the record

The reason, in their words: a later reader looking for a revocation event finds
nothing in either case, and that absence alone cannot tell them when withdrawal
happened, or whether it happened at all. Binding the wallet value at the named
block is the only state a later reader can actually check.

### The frozen case: three artifacts, raw and pinned

- the settlement rows from both payment attempts
- the fake-failure message exactly as the agent received it
- the verdict records exactly as the endpoint returned them

Raw, not summarised. Plus a verifier anyone can run offline, and the scenario
registered before it runs, following the shape of #4198.

### What is still open

- whether the micro-grant expects the endpoint live on mainnet before applying,
  or a scoped plan with the testnet half already proven is enough (asked, no
  answer)
- whether the payout rail is USDC to a self-custodied wallet (Edison confirms it
  for his own settlements; the foundation has not answered)

### One thing we get back

Their run report will state the Concordium observation as a fact about the
draft, with our case as the worked example. The port made withdrawal a positive
state, an explicit revoke and a status byte a later reader can point at. The
Ethereum draft leaves it as an absence.
