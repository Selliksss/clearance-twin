# Build plan

Companion to `SPEC.md`. This is the order of work, the estimates, and the points at
which scope is cut rather than overrun.

---

## What is being built

Two things, one story:

> **The probes find the gap. The certificate publishes the proof.**

1. **Clearance Probes** - the harness in `SPEC.md`. Probe A first (sibling field, pure
   comparison, no model), then the engine and probes B, C, D, E on the same machinery.
2. **A Clearance badge with a live revocation check**, bound to an on-chain identity,
   so a platform can show a result that anyone can verify and that disappears when the
   certificate is revoked.

They belong together: the first finds out whether a platform is protected, the second
gives the platform a way to say so.

---

## Estimates

Estimates are stated twice: the first pass, and the number after dividing it by 2.5,
which is the author's measured rate against these estimates.

| Piece | First pass | After /2.5 |
|---|---|---|
| Engine + probes A-E | 40-50 h | 16-20 h |

> Written before the window. Four further probes were added inside it on the same
> machinery; the current count and their questions are in `DESIGN-WINDOW-BUILD.md`.
| Badge: binding, live read, SVG | 15-20 h | 6-8 h |
| Repo, documents, video | 12-16 h | 5-7 h |
| **Total** | | **27-35 h** |

The window is 72 hours. The remainder is buffer, and the buffer will be consumed.

**Probe A is not counted separately.** It is the cheapest probe and it is the first
thing built, but it shares the parser with the engine, so it is not a separate job.

---

## The real risk

Not the hours. This:

> **The engine may only work on the targets it was built against.**

A tool that finds the gap in the reference cases and nowhere else is a demo, not a
product. The gate for this is a single run, and it is scheduled early enough to fail
usefully.

---

## Order

| Hours | Work |
|---|---|
| 0-4 | repository skeleton: README, SPEC, PLAN, ATTRIBUTION, prompts. The commit history starts here, in small commits. |
| 4-8 | Probe A on a machine-readable surface: parse, group fields by name across sibling operations, diff constraints. |
| 8-12 | Probe A against the demo target. It must report the known pair. |
| **12-14** | **GATE: run the engine on a target the author has never examined.** |
| 14-20 | The engine: value-moving surfaces, the model proposes a source, the fork verifies it. Probes B and C on top. |
| 20-24 | Probes D and E. |
| 24-30 | Badge: identity binding, live revocation read, SVG. |
| 30-34 | Revocation demo: revoke on chain, reload, the badge is gone. |
| 34-42 | Video, 2-4 minutes, live voice. |
| 42-52 | Submission form, partner prize selection, final read of the repository. |
| 52-72 | Buffer. |

---

## Two cut lines

Both protect the fact of the submission, not its quality.

**Hour 14 - the probe gate.** If the engine does not report the known pair on a target
the author has never examined, the probes are cut from the submission and the badge is
submitted alone. One finished thing beats two unfinished ones, and the badge stands on
its own: it closes the identity-and-revocation story and it is a product by itself.

**Hour 30 - the badge line.** If the badge is not working by then, the probes are
submitted alone. After hour 30 the video and the form still have to happen, and without
those nothing is submitted at all.

---

## The demo

**Target:** the reference case in `SPEC.md` §3, `buyListing` against `tipPage`. It is
public, its fixes have shipped, its owner has given a public quote, and it is on a
network that a partner prize covers.

**Why this target and not a new one.** The engine must be shown finding something that
is already known to be there. A tool that finds a known thing is a demonstration; a
tool that promises to find unknown things is a claim. The second kind of tool is
exactly what this project exists to distrust.

**The confirming frame:** revoke the certificate on chain, reload, and the badge is
gone. Nothing about that can be staged after the fact.

---

## What is deliberately not built

- Probes beyond the five in `SPEC.md`. Four more were added in the window anyway, on the
  same machinery, because the machinery made them nearly free.
- Any target without a machine-readable surface.
- Automatic discovery of new defect classes. The tool checks for known classes.

---

## Pre-window work, and why it is not code

Only the work completed inside the window is judged, so pre-window effort goes into
artifacts the rules require to be present anyway: this plan, `SPEC.md`, the prompt set
in `prompts/`, and `ATTRIBUTION.md`. The rules explicitly permit spec-driven
development and require the planning artifacts to be committed.

**No application code is written before the window.** It would not be counted.
