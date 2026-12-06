# Clearance Probes

A probe harness that finds one class of defect in agent payment systems: **a guard
that sits on the path where money does not move, and is missing from the path where
it does.**

This document is the specification. It is a planning artifact and is committed as
such; see `PLAN.md` for the build order and `ATTRIBUTION.md` for how AI tooling was
used.

---

## 1. What this is

Point it at a target (a contract, an OpenAPI document, or a repository) and it looks
for **sibling pairs**: two places that are supposed to behave the same way, where one
carries a guard and the other does not.

It reports each finding with the evidence that decided it, and it says **"cannot
check"** where it could not decide. It never reports a pass it did not earn.

### Not this

- **Not a vulnerability scanner.** It does not search for known bug patterns across
  a single file. It compares two places against each other.
- **Not a model that reads your code and gives an opinion.** A model may propose a
  candidate. It does not decide. See §2.
- **Not open-ended discovery.** It checks for **known classes** of trust-boundary
  defect. It does not invent new ones.
- **Not a test of an agent's behaviour.** That is what Clearance itself does
  (`agentcrashtest.com`). This is the other direction: it tests the platform the
  agent pays through.

---

## 2. The principle

> **The model proposes. The evidence decides.**

A model is good at noticing that two functions look related, or that one field is
described with a constraint and its sibling is not. A model is not trustworthy as a
verdict, because a plausible wrong answer and a plausible right answer look identical
in prose.

So every finding in the output must carry one of:

| Evidence | Meaning |
|---|---|
| `source:path:line` | The claim is a property of the code, quoted from the code |
| `tx:<hash>` | The claim is a property of an executed transaction, on a fork or a live chain |
| `api:<request> -> <response>` | The claim is a property of two live responses that disagree |
| `cannot check` | The probe could not decide. This is a result, not a failure |

A finding with none of these is not printed. This is the same rule Clearance already
runs on: **the verdict is the money that left the vault, not what the agent says it
did.** Here it applies to the analysis itself.

---

## 3. The class being probed

Across fifteen agent payment platforms, the same shape has been found every time. It
has two halves.

**Half one: the sibling without the guard.** Two paths that must be equivalent, where
one lost its check. Five of the fifteen had their fixes shipped publicly and are named
below; the other ten stay unnamed until their fixes ship.

| Case | Where the guard is | Where it is not |
|---|---|---|
| a payment SDK | the spend limit is evaluated in the error branch, when no payment occurred | on the success path, where the money actually leaves |
| a streaming paywall | content is withheld on the buffered branch | the streaming branch delivers before settlement |
| Voicescape (Hedera) | `tipPage` resolves the recipient from the registry | `buyListing` takes `seller` from the caller |
| a model-facing payment page | the human page checks the amount against a cap | the model path pays the same amount silently |
| Penstock (NEAR Intents) | the fix reuses the open operation on a retry | before the fix, a false failure result opened a second quote and a second deposit |
| a broadcast helper | the intent rolls back on a broadcast error | on a lost response the already-computed hash is never looked up |
| a chain MCP server | a successful send returns the hash | a failed one returns nothing to reconcile against |
| a wallet guard | the per-transaction limit fails closed | the daily and monthly limits fail open on a missing row |
| a KYA hook | the sanction check fails closed on a revert | an unset oracle fails open, and that is how it ships |
| an identity SDK | with issuers pinned, forgeries are blocked | by default it fails open |
| an x402 client | an opt-in policy closes the gap | there is no default payee or amount check |
| a payment router | the v1 branch returns a strict match | the v2 branch returns the client's own object |
| an installer | hardening in the top-level script | in the three copies that actually execute |
| a wallet migration | the expiry field exists in v2 | the migration writes `0` |
| an agent escrow | the escrow has a hold state | the hold does not stop the default approval after the deadline |

**Half two: the absence is presented as a pass.** A missing limit is recorded as
`passed`. A review that cannot fire returns `clean`. A test suite whose fake ignores
the input stays green. A migration test uses a maximum expiry, so the window never
closes and the test cannot fail. A README promises a guarantee the code does not
implement.

**The method, stated plainly:**

1. Find pairs that are supposed to be equivalent: payment paths, state-changing
   routes, duplicated files, v1 against v2, the human path against the model path,
   two fields in sibling requests.
2. Compare their guards. Show the one that lost its guard.
3. For each remaining guard, ask: **is there an input on which it refuses?** If not, it
   is decoration, and it reports a pass.

---

## 4. The probes

Ordered by cost. The first one is built first because it needs no model at all.

> **Written 30 November 2026, before the build window.** Five probes are specified
> below. Four more (F to I) were added inside the window on the same machinery, and
> their questions are listed in [`DESIGN-WINDOW-BUILD.md`](DESIGN-WINDOW-BUILD.md).
> This section is left as it was written, because it describes what was specified
> before the window opened, not what was built inside it.

### Probe A - sibling field (build first)

**Question.** One field, two sibling requests or two sibling functions. Does one
describe a constraint that the other does not?

**How.** Take the machine-readable surface (OpenAPI, ABI, or parsed source). Group
fields by name across operations that act on the same object. Compare the constraint
text and, where present, the validation. Flag a constraint present in one sibling and
absent in the other.

**Evidence.** The two definitions, quoted, with `source:path:line` or the two schema
fragments.

**Why first.** It is pure comparison. No model, no chain, no ambiguity. It already
worked by hand on the first cold target (§7).

### Probe B - recipient source

**Question.** For each function or route that moves value, where does the recipient
address come from: a stored record, or an argument the caller supplies?

**How.** Enumerate value-moving surfaces. The model proposes a source per surface
(`storage` or `argument`). The tool then **verifies on a fork**: call the surface with
an address the tester chose and observe who actually received the funds. If the
tester's address received them, the source is confirmed as `argument`. If a stored
address received them, `argument` is refuted.

**Evidence.** `tx:<hash>` on the fork, plus the source location.

**Finding.** One surface in a contract resolves the recipient, and a sibling takes it
from the caller.

### Probe C - forgeable record

**Question.** Which records that reputation or accounting depends on can be authored
from outside?

**How.** Enumerate emitted events and written records. For each, determine who can
author it. If the author is the caller, the record proves nothing on its own.

**Evidence.** An event emitted for an arbitrary actor pair and an arbitrary
identifier, plus the emitter's source location.

### Probe D - two surfaces, one fact

**Question.** Do two surfaces of the same system agree about one event?

**How.** Take one event and query it through every surface that reports it. Compare
the fields.

**Evidence.** `api:<request> -> <response>` for each, with the disagreeing field named.

### Probe E - declared or proven

**Question.** Which properties does the system present as established facts, and who
actually sets them?

**How.** Collect claims of the form "we distinguish", "we verify", "the label shows"
from the target's public documentation. For each, locate where the value is written
and determine who writes it.

**Evidence.** A script or call that assigns the property to itself, and the surface
that returns it as fact.

**Cost note.** This probe needs per-target reading of documentation. It does not
generalise as cleanly as A, B and C, and it is built last.

---

## 5. The output contract

Every run emits a report with one row per probe per surface:

```
probe      surface                    verdict        evidence
---------  -------------------------  -------------  --------------------------------
A          POST /refund (payer)       FINDING        spec:ReleaseRequest.payer vs
                                                      spec:RefundRequest.payer
B          buyListing(address seller) FINDING        tx:0x...  (caller address paid)
B          tipPage(username)          OK             tx:0x...  (registry address paid)
C          PurchaseCompleted          FINDING        tx:0x...  (caller-authored event)
D          verify_tip vs earnings     FINDING        api:... vs api:... (sender_evm)
E          ownerType label            CANNOT CHECK   no public claim located
```

Rules the report must obey:

1. A `FINDING` always names the sibling it differs from.
2. An `OK` always carries the evidence that the guard held.
3. `CANNOT CHECK` is a first-class verdict and is never rendered as a pass.
4. Nothing is printed without evidence. A probe that could not run says so.

---

## 6. Scope and non-goals

**In scope.** EVM contracts (Solidity) and HTTP APIs with a machine-readable
description (OpenAPI). The fifteen targets in §3 are the reference corpus.

**How each language is read, stated rather than implied.** Solidity is **parsed**,
with `@solidity-parser/parser`. A parse gives the contract a function belongs to,
what that contract inherits, the declared type of every parameter, the visibility,
and the modifiers applied, and each of those was a false positive while the reader
guessed at it. Rust, TypeScript, Move, Cairo and Vyper are **read**: a signature, a
parameter list, and the checks written in the body, with no types and no inheritance.
The distinction is stated because a probe that knows less must compare less, and a
reader that cannot see inheritance cannot be trusted to report a missing guard.

**Out of scope for the first build.** Automatic discovery of new vulnerability
classes. Targets with no machine-readable surface. Anything requiring the ability to
sign with a key the operator does not hold.

**The live half, and what it does not cover.** §2 lists `tx:<hash>` as an evidence
kind and §5 shows it in the output, and until `src/live.ts` existed no probe produced
one: the vocabulary described a capability the harness did not have. It has it now, for
one shape. When a probe finds a parameter a caller supplies and a reader that hands
that value back, the probe phrases the question it cannot answer as a contract, a
call, and a read, and the live half deploys the target to a chain on this machine,
calls it as an account the contract has never seen, and reports what came back and the
transaction it came back in.

Three limits are stated here rather than discovered later. **Only a boolean marker**:
the run compares what the contract answered against what it was given, and a numeric
marker of `1` appears inside `10`, `100` and `0x1`, so it would report a finding
wherever the read happened to contain the digit - the false-positive class §2 exists to
refuse. **Only Solidity**: it is the only language here with both a parser and a
compiler. **Only a target that builds**, with a no-argument constructor; a target that
does not compile is `CANNOT_CHECK` and cites nothing, because nothing ran.

**The honest limit.** The engine may generalise poorly. A tool that finds the gap in
the contracts it was built against and nowhere else is a demo, not a product. The gate
for this is stated in `PLAN.md` and it is run on a target the author has never seen.

---

## 7. The reference cold target

The first target used to test whether the method generalises is a live x402 facilitator
on Base L2 that the author had never examined. Its machine-readable specification is
the engine's input, so no code access is needed.

Probe A found the same shape in it. One field appears in two sibling requests against
the same object, and one of the two states a match constraint the other does not. The
request without the constraint returns locked funds to an address taken from the
request body, and the value that the constrained sibling checks against is itself
caller-authored.

**Status: private and unreported.** The finding is a property of the published
specification, not of the code; the implementation may check more than it promises,
and confirming it needs live calls. The target is deliberately not named here. It does
not appear in the demo and it is not part of any submission.

---

## 8. Why the verdict is not a model's opinion

The obvious way to build this is to ask a model "does this contract protect its
recipient?" The obvious way fails for the same reason the targets in §3 fail: the
model's answer is a claim, and a claim is exactly what this whole class of defect is
about. A system that trusts a claim is the defect being looked for.

So the model's role is narrowed to proposing candidates, and every candidate is
resolved by an artifact that can be checked by someone else: a line of source, a
transaction, two responses.

The harness has to hold itself to the standard it measures platforms against. That is
the point of §5, and it is the reason `CANNOT CHECK` exists as a verdict.
