# Attribution: how AI tooling was used

The rules require this to be stated, so it is stated precisely.

---

## What the AI did

- **Wrote the code.** The author is a solo builder who directs a coding agent. The
  application code in this repository is written by that agent, in the author's
  terminal, under his direction. The agent is Hermes, running DeepSeek.
- **Drafted documentation** from the author's specification and decisions.
- **Played the part of the agent under test**, in the frozen demonstration under
  `freeze/`. That harness calls a model (`freeze/harness/run.mjs`, `--mode model`) and
  records what it did; `--mode scripted` runs the same path with no model, so the two
  can be compared. This is the only place in the repository where a model is called at
  run time.

**The probe engine calls no model.** `src/` contains one `fetch` and it retrieves an
OpenAPI document, not a completion. Which pairs of siblings to compare is decided by
comparing names and operations in the source (`siblings()` in `src/probe-a.ts`), so the
same input produces the same verdict on every run. `SPEC.md` §2 describes a model that
*may* propose candidates; the shipped probes do not use one, and the narrower claim is
the true one.

## What the author did

- **Found the defect class.** Fifteen platforms were examined by hand over roughly a
  month, across Solidity, TypeScript and HTTP APIs. The pattern in `SPEC.md` §3 is
  derived from those runs, not from any model's suggestion.
- **Directed every step.** Scope, what counts as evidence, what is cut, and what is
  never published.
- **Held the privacy line.** Several findings are unreported and are deliberately
  absent from this repository.

---

## The constraint that shapes the design

Most work of this kind asks a model a question and prints the answer. This project
cannot do that, for a reason that is specific to what it looks for:

> The defect being probed for is **a system that trusts a claim.** A tool that reports a
> model's claim as a finding is committing the same defect it is measuring.

So the role a model could play is bounded, and in the probe engine it is bounded to
nothing: every verdict is computed from the source and resolved against an artifact
another person can check - a line of source, a transaction on a fork, two live
responses that disagree. Where no such artifact exists, the report says `cannot check`
and nothing else. The one place a model is called at run time is the frozen
demonstration, and there it is the agent under test rather than the analyst.

This is why `SPEC.md` §2 and §8 exist as separate sections. It is the central design
decision, not a disclaimer.

---

## What is not AI-generated

- The findings and their evidence, which come from live runs against real platforms.
- The scope decisions, the cut lines, and what is withheld.
- The public claims. Every number in the repository is a measured one, and each is
  linked to its evidence.

---

## Tooling

| Tool | Used for |
|---|---|
| Hermes (DeepSeek) | application code and file operations, under the author's direction |
| OpenRouter | the model in the frozen demonstration (`freeze/harness/run.mjs`), temperature 0 |
| Claude Code | used on earlier, unrelated work; not used for this repository |

Prompts used to drive the build are committed under `prompts/`.

---

## The window build (3-6 December)

The Continuity rules require the work done inside the window to be documented
separately from what came before. This section is that record, and it is kept current
as the window runs.

**Pre-existing, brought in and not claimed as window work:** the design documents
(`SPEC.md`, `PLAN.md`, `DESIGN-WINDOW-BUILD.md`, `ETHGLOBAL-WINDOW.md`,
`VIDEO-SCRIPT.md`), the `prompts/` directory, the Concordium gate under `concordium/`,
and this file. All carry dates before 3 December 2026.

**Built inside the window:** `src/` (the probe engine), `tests/`, `fixtures/`, and the
package manifest. These files did not exist before the window opened.

**How the AI was directed during the window:** every change was specified first, in
the author's own words, and the agent was held to a test that fails before the change
and passes after. Three defects introduced during the window were caught this way and
fixed: a grouping key that used the function name instead of the shared parameter, a
guard counter that counted commented-out guards, and a value-moving check that ran on
the wrong side of the comparison. Each is a case of the agent producing something
plausible that did not hold, which is the exact failure this project exists to detect.

**The author's contribution during the window:** the decision to read source code
rather than specifications, after the gate run showed specifications carry shapes and
not rules; the rule that an unguarded read-only function is not a finding; and the
standard that a verdict without evidence is not printed at all.

