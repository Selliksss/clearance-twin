# The window build

Three parts, one product. This document replaces the Concordium draft and the later
x402-only draft. Neither superseded the other; they were two halves of the same thing
written at different times, and the probes had been dropped from the second without
saying so.

**This is not built for one hackathon.** It is built for Clearance and for the people
who will use it. A deadline is a reason to finish, not a reason to shrink. There are
no hour budgets here and no cut lines measured in hours. What follows instead is a
**priority order**: what to do first, and why, if something has to be dropped.

Only the work done inside 3-6 December counts for the ETHGlobal submission. What
already exists is listed in `ETHGLOBAL-WINDOW.md`, with commit hashes, and is not
claimed as new.

---

## The one rule everything answers to

> **The model proposes. The evidence decides.**

A model is good at noticing that two functions look related, or that one field carries
a constraint and its sibling does not. A model is not a trustworthy verdict, because a
plausible wrong answer and a plausible right answer read identically. So every claim
this project makes, about a target or about itself, carries one of:

| Evidence | Meaning |
|---|---|
| `source:path:line` | a property of the code, quoted from the code |
| `tx:<hash>` | a property of an executed transaction, on a fork or a live chain |
| `api:<request> -> <response>` | a property of two live responses that disagree |
| `cannot check` | the probe could not decide. This is a result, not a failure |

A claim with none of these is not printed. This is the rule Clearance already runs on:
the verdict is the money that left the vault, not what the agent says it did.

---

## Part 1 - The probes

**What it is.** Point it at a target (a contract, an OpenAPI document, or a repository)
and it looks for **sibling pairs**: two places that are supposed to behave the same
way, where one carries a guard and the other does not. Full specification in `SPEC.md`.

**Why it is a product, not a demo.** A guard on the path where money does not move is
a real and recurring defect class, and it is invisible to a scanner, because nothing is
syntactically wrong. It is invisible to a model, because a model will agree with
whichever version it is shown. It is visible only by comparing two places against each
other, which is what this does.

**Eleven probes.** Nine of them can return a finding; two report and never fire, because
the question they ask cannot be closed from the source alone. A is pure comparison with
no model in the loop: parse the surface, group fields by name across sibling operations,
diff the constraints. The rest run on the same machinery and each answers one question:

| | Question |
|---|---|
| **A** | Two places that should behave alike - does one carry a guard the other does not? |
| **B** | Which properties does the platform present as established fact, and who actually sets them? |
| **C** | Can an invariant the platform calls its own be broken by a lawful, cheap action? |
| **D** | Do the platform's own surfaces agree about the same event? |
| **E** | Which records that reputation or accounting leans on can be authored from outside? |
| **F** | For each guard, is there an input on which it actually refuses? |
| **G** | Can a caller get between the check and the effect? |
| **H** | Is every comparison made in the same units? |
| **I** | Does what the caller signs match what actually executes? |
| **J** | The contract establishes an authority - does each function that should ask it, ask it? |
| **K** | Is the guard reachable by the people it constrains, or can they rewrite it? |

B, D, E, G, H and I read value-moving surfaces, where a model proposes a candidate and
a fork or a live call verifies it. C reads the project's own prose against its code. F
reads a guard and asks whether any input reaches the refusal. J and K ask about the
authority and the guard rather than about the money. A is arithmetic on the surface and
involves no model at all.

**What makes it credible rather than plausible.** It reports `cannot check` where it
could not decide, and it never reports a pass it did not earn. The output is a list of
findings, each carrying its evidence.

## Part 2 - The badge, with a live revocation check

**What it is.** A result a platform can display that anyone can verify and that
disappears when the certificate is revoked. Bound to an on-chain identity.

**Why it is a product.** A certificate that cannot be withdrawn is a claim. A
certificate that vanishes the moment it stops being true is evidence. That difference
is the whole point, and it is what most "verified" badges in this space get wrong.

**The target and the split.** Voicescape, on Hedera mainnet. The owner proposed the
split and it is fair: the binding and the live read are ours, the Hedera side and the
page are theirs, and the wallet stays ours, keys and claim included. The badge reads
the contract live and stops showing the moment the certificate is revoked.

**The confirming frame:** revoke on chain, reload, the badge is gone. Nothing about
that can be staged after the fact.

## Part 3 - The x402 gate and the verdict log

**What it is.** A payable endpoint whose payment condition is a live registry read. An
agent pays in USDC over x402, and the server accepts the payment only if the registry
says the agent still has a wallet to be paid at. The gate contract reads ERC-8004
itself and pays the address the registry names, never one the caller supplies. Every
attempt writes a verdict carrying the registry state at a named block.

**Why it is here, and why it is third.** It came out of a public thread on the x402
tracker, where a third party committed to re-running the frozen case from the receipt
side. That is a form of external verification the other two parts cannot get, and it is
worth having. It is third in priority because the probes and the badge stand on their
own, while this one is a single case.

**The detail that matters.** ERC-8004 has no revoke call and no status byte. Withdrawal
is `unsetAgentWallet(agentId)`, which clears the address, or a transfer of the agent
NFT, which clears it as a side effect. A later reader looking for a withdrawal event
finds nothing in either case, and that absence cannot tell them whether a withdrawal
happened at all. So the verdict binds the wallet value **at a named block** rather than
an event that does not exist.

---

## How the three fit together

The probes find the gap. The badge publishes the proof. The gate is a worked example of
the same rule applied to a payment path, checkable by a stranger.

They share the evidence standard above, and one more property: none of them asks to be
believed. Each produces something the reader can check without trusting the author.
That is the product.

## What "done" means

- [x] The probes run against a machine-readable target and report findings with evidence.
- [x] A finding with no evidence is not printed. `cannot check` appears where it should.
- [x] **The probes run against a target the author has never examined, and report something real.** Three unfamiliar repositories were run: x402, Sablier and Uniswap v4. Six defects in the tool's own code came out of those runs and were fixed.
- [x] **The probes run against code with known defects and find them.** 82 contracts from DeFiVulnLabs and crytic's not-so-smart-contracts produced 15 findings, against 1 on the three clean repositories. The same run exposed the reader gap that had hidden the Parity wallet library and Rubixi; both are found now.
- [x] The badge binds to an on-chain identity, reads the contract live, and disappears on revocation. Testnet, 17 tests, the contract address published.
- [x] The x402 endpoint refuses payment when the wallet is cleared, on chain, with the server bypassed. `cast call ... 'pay(uint256,uint256)(uint8)' 3 1000` against the gate directly returns `1` (WalletCleared); the same call for agent 1 returns `0` (Accepted), and `pay(1, 0)` returns `4` (ZeroAmount) and a payment above the gate's balance returns `3` (TransferFailed). All five outcomes behave.
- [x] The verdict log carries the registry state at a named block, and an offline verifier reproduces every verdict from the chain alone. `node gate/verify.mjs` reproduces both records: acceptance at block 66235910 with `agentWallet` `0x89e9e1ab...` and refusal at block 66235504 with `0x0000...`, matching the chain at both blocks.
- [x] The server is live at a public URL, reachable by anyone. `https://gate.95-179-249-64.sslip.io/resource?agentId=1` answers `402` with the x402 challenge - network `eip155:8453`, asset USDC, `payTo` the gate contract - over TLS, with no account and nothing to install. The endpoint holds no keys; the contract does the moving. It runs as `clearance-gate.service` behind the same Caddy that fronts agentcrashtest.com.
- [x] The README explains the tool to someone who has never heard of it, and says plainly what it does not do.

## Priority order

If something has to be dropped, it is dropped from the bottom.

1. **The probes, including the run against an unfamiliar target.** The only part nobody else has, and the part that makes Clearance an instrument rather than a demonstration.
2. **The badge and its revocation.** One finished, verifiable artifact on a live chain, with a demonstration that cannot be staged.
3. **The x402 gate and the log.** Valuable, externally checkable, and the most replaceable, because the argument it makes is already made by the two above.
4. **Anything else.** Partner-specific extras, extra probes, extra targets.

The submission itself, the video, and the form are not on this list. They are not
optional and they are not scope.

## The demo, and the target nobody has seen

Two runs, in this order, and the second is the one that matters.

**First, a known case.** `buyListing` against `tipPage`, the reference pair in
`SPEC.md` §3. Public, fixed, and its owner has given a public quote. A tool that finds
something already known to be there is a demonstration.

**Then a target the author has never examined.** No prior reading, no hints, run with
the trace kept. A tool that only works on the example it was built against is a demo
wearing a product's clothes. This second run is the actual test, and it is why the
first one is not enough.

If the second run finds nothing, that is reported too, with the trace. A tool that
reports its own negative result is worth more than one that always succeeds.

## Deliberately not built

- Probes beyond the eleven listed above. Each was added inside the window on the same
  machinery; the limit is the machinery, not the count.
- Any target without a machine-readable surface.
- Automatic discovery of new defect classes. The tool checks for known classes.
- Production hardening, multi-tenant hosting, and anything requiring live funds.

## Pre-window work, and why it is not code

Only work completed inside the window is judged, so pre-window effort went into the
artifacts the rules require to be present anyway: `SPEC.md`, `PLAN.md`, this document,
the prompt set, and `ATTRIBUTION.md`. No application code was written before the
window, because it would not be counted.

---

## Requirements carried in from the x402 thread

From a public exchange on `x402-foundation/x402#4538`. One participant, `zambodotdev`,
committed publicly to running the frozen case from the receipt side and posting the
result on that thread. Part 3 answers to this, not to our own description.

- **The chain:** Base mainnet. ERC-8004 Identity Registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, Reputation Registry `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`.
- **The withdrawal trigger:** `unsetAgentWallet(agentId)`, or a transfer of the agent NFT.
- **What the verdict must carry:** the payment it gated; `agentWallet` as read at a named block, either set to the pay address or cleared, with the block named; the version that produced the record.
- **The frozen case, three artifacts raw and pinned:** the settlement rows from both payment attempts; the fake-failure message exactly as the agent received it; the verdict records exactly as the endpoint returned them. Plus an offline verifier, and the scenario registered before it runs.
- **Their reason, in their words:** a later reader looking for a revocation event finds nothing in either case, and that absence alone cannot tell them when withdrawal happened, or whether it happened at all.

The grant programme that thread was originally about turned out not to exist: a
repository collaborator answered on 1 December that there is currently no grants
programme. The thread's value is the specification above and the promised third-party
run, not money.
