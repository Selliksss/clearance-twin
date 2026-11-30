# Attribution: how AI tooling was used

The rules require this to be stated, so it is stated precisely.

---

## What the AI did

- **Wrote the code.** The author is a solo builder who directs a coding agent. The
  application code in this repository is written by that agent, in the author's
  terminal, under his direction. The agent is Hermes, running DeepSeek.
- **Proposed candidates during analysis.** Inside the probe engine, a model proposes
  which sibling pairs to compare and where a value comes from. See the constraint
  below; the model never decides.
- **Drafted documentation** from the author's specification and decisions.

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

So the model's role is bounded. It proposes. Everything it proposes is resolved against
an artifact another person can check: a line of source, a transaction on a fork, two
live responses that disagree. Where no such artifact exists, the report says
`cannot check` and nothing else.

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
| NEAR AI Cloud | model access for the analysis passes |
| Claude Code | used on earlier, unrelated work; not used for this repository |

Prompts used to drive the build are committed under `prompts/`.
