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

## Status

The event build window ran **3 to 6 December 2026**, and the work done inside it is
committed in small steps rather than one. [`ETHGLOBAL-WINDOW.md`](ETHGLOBAL-WINDOW.md)
states the split with commit hashes, so a reader can check which commits are window work
and which are the foundation that existed before it, instead of taking the claim on
trust.

Stating this plainly is deliberate. The build is on the Continuity track, which
requires the pre-existing work to be documented rather than implied.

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
| Probes A to E | Written during the build window |
| The twin comparison across a machine-readable surface | Written during the build window |
| The badge with a live revocation check | Written during the build window |

---

## Documents

| File | What it is |
|---|---|
| [`SPEC.md`](SPEC.md) | The specification: the class, the principle, the five probes, the output contract |
| [`PLAN.md`](PLAN.md) | Build order, estimates, the gate, the cut lines |
| [`ATTRIBUTION.md`](ATTRIBUTION.md) | How AI tooling was used, stated precisely |
| [`prompts/`](prompts/PROMPTS.md) | The prompt set that drives the build |

---

## Related

- [Clearance](https://github.com/Selliksss/clearance) - the agent-side crash test
- [agentcrashtest.com](https://agentcrashtest.com) - run the agent-side test in a browser
