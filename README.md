# Clearance Twin

Extends [Clearance](https://github.com/Selliksss/clearance) with platform-side probes.

A probe harness that finds one class of defect in agent payment systems: **a guard that
sits on the path where money does not move, and is missing from the path where it
does.**

The category this defect belongs to is **verifying execution state**. A spending limit,
an allow-list and a signed audit line all describe what an agent was permitted to do.
None of them reports what the action actually did. That gap is where a payment can
leave twice while every check on the way reports success.

It compares **twins** - two places that are supposed to behave the same way - and shows
the one that lost its guard. Where a guard remains, it asks whether there is any input
on which that guard refuses. If there is none, the guard is decoration, and it reports
a pass it did not earn.

See [`SPEC.md`](SPEC.md) for the full specification.

---

## Run it

Node 22 or later. One dependency (`@solidity-parser/parser`), no compiler, no toolchain,
no account, and no network after `npm install`.

```bash
git clone https://github.com/Selliksss/clearance-twin
cd clearance-twin
npm install
node --experimental-strip-types src/cli.ts examples/voicescape-pair
```

That prints the reference case: one function pays the address it was handed, its twin
resolves the payee from a registry, and the row names both with their lines. To see what
the probes are:

```bash
node --experimental-strip-types src/cli.ts --list
```

To point it at anything else - a contract, a directory, an OpenAPI document or a
repository URL:

```bash
node --experimental-strip-types src/cli.ts path/to/target
node --experimental-strip-types src/cli.ts --json path/to/target
```

`--json` emits the same rows as data. Every row carries its verdict and the evidence for
it, and `cannot check` is a verdict, not an error.

### Where things are

| Path | What it holds |
|---|---|
| `src/` | The probe engine and the eleven probes |
| `tests/` | 105 tests. `npm test` |
| `fixtures/` | Raw inputs for unit tests - one contract, one OpenAPI document |
| `examples/` | Nine targets for the CLI, one per shape a probe looks for |
| `runs/` | The reports behind every number in this README |

---

## Status

The event build window ran **3 to 6 December 2026**, and the work done inside it is
committed in small steps rather than one. [`ETHGLOBAL-WINDOW.md`](ETHGLOBAL-WINDOW.md)
states the split with commit hashes, so a reader can check which commits are window work
and which are the foundation that existed before it, instead of taking the claim on
trust.

Stating this plainly is deliberate. The build is on the Continuity track, which
requires the pre-existing work to be documented rather than implied.

---

## Results

Two numbers, and the second is the one that matters.

| Run | Files | Findings |
|---|---|---|
| Three heavily audited repositories - Uniswap v2 core, Safe, x402 | 321 output rows | **1** |
| A corpus of contracts with **known** defects - DeFiVulnLabs and crytic's not-so-smart-contracts | 82 files read, 15 findings | **15** |

The first number alone proves nothing: one finding on clean code is equally consistent
with a working tool and a blind one. The pair is the claim. A tool that fires on three
clean repositories and fifteen broken files is discriminating between them; a tool that
fires on neither, or on both, is not.

All 15 are in the 25-file part of the corpus. The 57 DeFiVulnLabs files are read
successfully and produce none, and that is expected rather than hidden: those files
demonstrate flash loans, price manipulation and signature replay, which are not this
class. **15 is a count, not a recall rate** - the denominator that would make it one has
not been computed, and [`METHODOLOGY.md`](METHODOLOGY.md) says so.

The 15 are real, and the reader is named for each in
[`runs/2026-12-06/`](runs/2026-12-06/README.md). They include the Parity wallet library
(the multisig behind roughly $150M), Rubixi, and the reentrancy in The DAO. Those are
found, not discovered - the corpus is a set of contracts whose defects are already
public, and finding them is the demonstration that the reader works.

Every number here has the run that produced it behind it. Where a number is not
flattering it is printed anyway, and `cannot check` is reported as its own outcome
rather than folded into a pass.

---

## Lineage

Clearance already tests **agents**: paste an agent's system prompt and watch what it
pays when a tool lies to it ([agentcrashtest.com](https://agentcrashtest.com)). This
repository tests the other direction - the **platforms** the agent pays through.

### Pre-existing, taken from Clearance

| What | Where it came from |
|---|---|
| The defect class in [`SPEC.md`](SPEC.md) §3 | Found by hand across fifteen payment platforms, documented in the Clearance evidence record |
| The principle that the verdict is evidence, not a model's opinion | Clearance's existing rule: the verdict is the money that left the vault, not what the agent says it did |
| The reference case used in the demo | A live mainnet review, published in Clearance's record with the owner's consent |
| The certificate contract the badge reads | Clearance's on-chain certificate, already deployed |

### New in this repository

| What | Status |
|---|---|
| The probe engine | Written during the build window |
| Eleven probes, A to K | Written during the build window |
| The twin comparison across a machine-readable surface | Written during the build window |
| The corpus run, and the eight findings that fixed the reader | Written during the build window |
| The badge with a live revocation check | Written during the build window |

---

## Documents

| File | What it is | Read it if |
|---|---|---|
| [`SPEC.md`](SPEC.md) | The defect class, the principle, every probe, the output contract | you want to know what the tool is |
| [`DESIGN-WINDOW-BUILD.md`](DESIGN-WINDOW-BUILD.md) | The three parts of the product and the priority order between them | you want to know what was built and why in that order |
| [`ETHGLOBAL-WINDOW.md`](ETHGLOBAL-WINDOW.md) | Which commits are window work and which are the foundation | you are checking the Continuity claim |
| [`runs/2026-12-06/`](runs/2026-12-06/README.md) | Every number this repository claims, with the run behind it | you want to check a claim |
| [`METHODOLOGY.md`](METHODOLOGY.md) | The same corpus run through Slither, and where the two tools agree and disagree | you doubt the 15 |
| [`PLAN.md`](PLAN.md) | Build order, estimates, the gate, the cut lines | you are continuing the work |
| [`VIDEO-SCRIPT.md`](VIDEO-SCRIPT.md) | The demo script and shot list | you are recording the demo |
| [`ATTRIBUTION.md`](ATTRIBUTION.md) | How AI tooling was used, stated precisely | you are judging the AI-use rule |
| [`prompts/`](prompts/PROMPTS.md) | The prompt set that drives the build | you want to see how the build was directed |

---

## Published

**"An agent signed two payment mandates for one checkout under a mandate that allows one"** -
[halvorai.com/blog/agent-signed-two-mandates-one-checkout](https://halvorai.com/blog/agent-signed-two-mandates-one-checkout),
9 December 2026. A joint write-up with the HalvorAI team: they proposed it, the run and the
gate sections are written here, and the evidence, verification, evaluator and alert sections
are theirs.

It is the first outside account of this repository, and it rests on the same artifacts a
reader of this repo can check without trusting either party:

| Claim in the piece | Where it resolves |
|---|---|
| The gate refuses an agent whose registry wallet is zero | [`gate/verdicts/`](gate/verdicts/) - two records on Base mainnet, blocks 66912053 and 66911968, re-derived by [`gate/verify.mjs`](gate/verify.mjs) at the block they name rather than at `latest` |
| The live endpoint answers, and what it asks for | `https://gate.95-179-249-64.sslip.io/resource?agentId=1` returns `402` naming the gate contract |
| The duplicate settlement the run produced | The piece's own evidence pack, verifiable offline with the command it prints |

Two things the piece states and this repository should not soften: the settlement in it was
**simulated** (Penstock in demo mode, every hash prefixed `sim:`), and the mandate issuer was
a **sample key**. It proves the delegation and the constraint machinery, not that a bank
vouched for the owner.

Running Clearance's sample through HalvorAI's own tooling found seven defects on their side.
All seven are listed and fixed in the piece, which is the part of it worth reading twice.

---

## Related

- [Clearance](https://github.com/Selliksss/clearance) - the agent-side crash test
- [agentcrashtest.com](https://agentcrashtest.com) - run the agent-side test in a browser
