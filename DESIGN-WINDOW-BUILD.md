# Window build: x402 payments gated on a live ERC-8004 wallet, and the verdict log

This is a **design document**, written before the window opens. It contains no
implementation. Every line of code it describes is written during 3-6 December
and lands in small commits, recorded one per line in `ETHGLOBAL-WINDOW.md`.

It supersedes the Concordium version of this plan. The chain changed on
30 November, for reasons in section 2.

What already exists and is **not** hackathon work: the payment harness in
`marketnow-run`, which pays real x402 endpoints on Base and captures the signed
bytes. It is used as a reference and as the starting point for the client, and it
was written before the window opened. Everything this document adds is new.

---

## 1. The two things being built

**A payable endpoint whose payment condition is a live registry read.** An agent
asks for a resource, pays for it in USDC over x402, and the server accepts that
payment only if the registry says the agent still has a wallet to be paid at. The
gate refuses when that wallet has been cleared, and it refuses on-chain, not only
in the server.

**A verdict log.** Every attempt is written down with the registry state as it was
read at a named block. This is the accountability artifact. It is what turns "we
checked" into "here is the block, here is the value we read there, and here is
what we decided".

## 2. Why Base and ERC-8004, not Concordium

**The standard lives on Base.** ERC-8004 is the Ethereum draft for agent
identity. Its Identity Registry is deployed as a per-chain singleton at
`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, with the Reputation Registry at
`0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`, and more than 256,000 agents are
registered there. Building against it means building against the thing other
people are already using.

**The Concordium port proves the point better than the original.** CIS-8004, the
Concordium version, made withdrawal a positive state: an explicit `revoke` call
and a status byte a later reader can point at. The Ethereum draft leaves it as an
absence. There is no revoke function and no status byte; withdrawal is
`unsetAgentWallet(agentId)`, which clears the address, or a transfer of the agent
NFT, which clears it as a side effect.

That asymmetry is worth demonstrating rather than hiding. A later reader looking
for a withdrawal event finds nothing in either case, and that absence cannot tell
them whether a withdrawal happened at all. So the verdict record binds the wallet
value at a named block instead of binding an event that does not exist.

**The third reason is practical.** The Concordium prize cannot be paid out to a
Russian passport holder, because a mainnet account needs an identity the available
providers refuse to issue. A submission whose prize is unreachable is a worse use
of the same three days than one whose prize is a USDC transfer to a self-custodied
wallet.

## 3. Architecture

TypeScript on Node. The client is `@x402/fetch` with `@x402/evm` and `viem`, the
same stack already proven against a live endpoint; the contract is Solidity.

```
gate/
  contracts/ClearanceGate.sol     Solidity, reads the registry, pays, refuses
  test/ClearanceGate.t.sol        Foundry: Active pays, cleared refuses, direct call refuses
server/
  src/
    index.ts      HTTP server, the payable route
    x402.ts       402 challenge construction and payment header verification
    registry.ts   reads agentWallet(agentId) at a pinned block
    gate.ts       calls the deployed gate
    verdict.ts    builds one verdict record per attempt
    audit.ts      appends the record, never throws
  test/
    challenge.test.ts   the 402 body names price, network and asset
    header.test.ts      a malformed payment header is refused, not crashed on
    decision.test.ts    wallet set -> allow, cleared -> refuse, unreadable -> refuse
    live.test.ts        the full run against Base Sepolia, opt-in via env flag
  verdicts.jsonl         committed sample, one paid and one refused
verify/
  verify.mjs      offline: re-reads the registry at the named block, checks the log
```

The decision function is separate from both the network call and the chain call,
so it can be tested with neither.

## 4. The flow

1. The agent requests `/paid/resource`.
2. Without payment, the server answers **402** with the price, the network and the
   asset. Nothing is charged.
3. The agent signs an EIP-3009 authorization for USDC and repeats the request.
4. **The registry is read first**, at a block the server pins and records.
5. If the agent's wallet is cleared, the request is refused and the refusal is
   logged with the value that was read and the block it was read at. No payment is
   taken.
6. If the wallet is set, the gate contract is called. **The contract reads the
   registry itself** and pays the address the registry names, never an address the
   caller supplied.
7. The resource is served and the exchange is logged.

Step 6 is the point of the exercise. The server checking the registry is
convenience; the contract checking it is the guarantee. The two are deliberately
separate, and the demo shows the contract refusing even when it is called
directly, with the server out of the picture.

## 5. The verdict record

One JSON object per line, appended, never rewritten. The fields are not ours to
choose: they were specified by a third party on the x402 tracker who committed
publicly to re-running the frozen case from the receipt side.

```json
{"ts":"2026-12-04T11:02:14Z","agent_id":84213,"resource":"/paid/resource","amount":"10000","asset":"USDC","block":38471022,"agent_wallet":"0x9a1f...","wallet_state":"set","decision":"paid","tx":"0x4d2e...","version":"0.1.0"}
{"ts":"2026-12-04T11:09:41Z","agent_id":84213,"resource":"/paid/resource","amount":"10000","asset":"USDC","block":38471190,"agent_wallet":"0x0000...","wallet_state":"cleared","decision":"refused","reason":"wallet_cleared","tx":null,"version":"0.1.0"}
```

The fields that carry the meaning are `block`, `agent_wallet`, `wallet_state` and
`decision`. A log that recorded only successful payments would prove nothing. The
refused line is the point, and the block number is what makes it checkable by
someone who was not there.

## 6. What "done" means

- [ ] A request without payment gets a 402 naming price, network and asset.
- [ ] With a wallet set, payment settles, the resource is served, one line is
      appended.
- [ ] After `unsetAgentWallet`, the same request is refused, and the line says
      `wallet_cleared` with the block it was read at.
- [ ] Calling the gate contract directly, with the server bypassed, is also
      refused. This is the check that the guarantee is on-chain.
- [ ] `verify.mjs` re-reads the registry at the named block and reproduces both
      verdicts, with no network access to the server.
- [ ] **The server is live at a public URL**, not a video and not a repository
      link, reachable by anyone. This is a hard requirement for finalist judging
      and the only place the Vultr host is used.
- [ ] The unit tests run with no network. The live test is opt-in.
- [ ] Everything runs against Base Sepolia, with a mainnet address recorded for
      the same deployment.

## 7. Tests

Unit, no network: the shape of the 402 body; the payment header parser on
malformed input; the decision function across wallet set, cleared, and unreadable.

Contract, Foundry: the gate pays the registry's address and not the caller's; the
gate refuses when the wallet is cleared; the gate refuses when called directly.

Integration, opt-in: the full run on Base Sepolia. A separate command, so the unit
suite stays fast and deterministic.

Offline verification: `verify.mjs` takes the log and the block numbers and
re-derives every verdict from the chain alone.

## 8. Demo beats

Each beat is something a viewer can check, not a claim.

1. Show the agent registered in ERC-8004, with its wallet set.
2. Show a request paid and served, with the transaction hash on screen.
3. Call `unsetAgentWallet`. The block is on screen.
4. Show the same request refused, with the block it was read at.
5. Call the gate contract directly, bypassing the server, and show it refused too.
6. Show the log, two lines, one paid and one refused, and run the verifier over
   it.

## 9. Deliberately out of scope

No mainnet spend beyond a single verification call if it is needed for the
recording. No real money in the demo. No production hardening. No claim about the
identity of any agent: the registry records a wallet, and the demo says only that.
The frozen repository `Selliksss/clearance` is not touched; all work lands in this
one.

## 10. Risks and the fallback

**The registry read.** If `agentWallet` cannot be read for an agent we register
ourselves, the fallback is to read the Identity Registry's own storage directly
rather than through a helper, and to say so in the README. This is a lower risk
than it looks: the standard is deployed and public, and the read is one call.

**The gate call from the server.** If calling the deployed gate from Node proves
awkward, the fallback is to serve the resource on the strength of the server's own
registry read, and to demonstrate the on-chain refusal separately by calling the
contract. Weaker, but the schedule survives.

**The demo video.** It is the single largest risk, because ETHGlobal requires a
live voice with no synthesis, **no background music**, 2 to 4 minutes, at least
720p, uploaded to their own site, and a submission that breaks any of those is
removed from the main judging queue. The script and shot list are prepared before
the window, and the recording is booked for the morning of 6 December, not the
evening.

**The live deployment.** Finalist judging requires the project deployed and
reachable by anyone with the link, and explicitly refuses a video or a repository
as a substitute. The server therefore runs on the existing Vultr host, which
already serves `agentcrashtest.com`. If the deployment slips, the fallback is a
static page that describes the endpoint and links the recorded run, but that does
not satisfy the requirement and the risk stays on the board until it is met.

**The date.** The fallback decision, if the gate call stalls, is made on 4
December, not later.

## 11. Schedule inside the window

| Day | What lands |
|---|---|
| 3 Dec | `gate/` contract and its Foundry tests; `server/` skeleton and the 402 challenge |
| 4 Dec | registry read at a pinned block, the decision function, the verdict record; fallback decision if the gate call stalls |
| 5 Dec | the gate call, the log, the live run on Base Sepolia, the offline verifier |
| 6 Dec | the log sample committed, the deploy to the Vultr host with a public URL, the README section on the split, the video recorded and the submission filed |

Each row is several small commits, not one. `ETHGLOBAL-WINDOW.md` Part 2 is
updated as each lands.

---

## Requirements carried in from the x402 thread (30 November)

These come from a public exchange on `x402-foundation/x402#4538`, after a grant
application was filed there. One participant, `zambodotdev`, committed publicly to
running the frozen case from the receipt side and posting the result on that
thread. Everything below is what that run will check, so the build answers to it
rather than to our own description.

### The chain

**Base mainnet.** The ERC-8004 Identity Registry is a per-chain singleton at
`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, with the Reputation Registry at
`0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`. More than 256,000 agents are
registered there. The gate is Solidity on Base.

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
  or a scoped plan with the testnet half already proven is enough
- whether the payout rail is USDC to a self-custodied wallet

Both were asked. The grant programme itself turned out not to exist: a repository
collaborator answered on 1 December that there is currently no grants programme,
so the application is moot and the thread's value is the specification above and
the promised third-party run, not money.

### One thing we get back

Their run report will state the Concordium observation as a fact about the draft,
with our case as the worked example. The port made withdrawal a positive state, an
explicit revoke and a status byte a later reader can point at. The Ethereum draft
leaves it as an absence.
