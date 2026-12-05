# What existed before the ETHGlobal window, and what did not

This file exists because the ETHGlobal Continuity rules judge **only the work
completed during the hackathon window**, while allowing a repository that already
existed to be brought in. The risk that follows is not carrying old code - it is
having old code mistaken for new. This file removes the ambiguity by stating the
split up front, with commit hashes, and by keeping the second half empty until the
window opens.

The window for Agentic Markets opens **3 December 2026, 20:00 MSK** and closes
**6 December 2026, 20:00 MSK**.

Rules this file answers to, quoted from the event:

> the work submitted for judging must include new features or functionality
> developed during the hackathon

> only the work you complete during the hackathon will be evaluated

> Submissions with large single commits or missing histories may be disqualified.

---

## Part 1 - Existed before the window opened

Written on 30 November 2026, before the window. **None of this is submitted as
hackathon work.** It is the base the window builds on.

| Commit | Date | What it is |
|---|---|---|
| `0fe1dab` | 2026-11-30 | Planning artifacts: specification, plan, prompt set, attribution |
| `329aea3` | 2026-11-30 | Attribution correction |
| `17de426` | 2026-11-30 | Concordium payment gate contract, deployed to testnet as `<13191,0>` |
| `a9b304b` | 2026-11-30 | Agent Card for the CIS-8004 registry |
| `6f05c95` | 2026-11-30 | Agent Card rebuilt to carry the real badge token address |
| `af9852a` | 2026-11-30 | Parameters of the testnet run |
| `441d166` | 2026-11-30 | This file, declaring the pre-window state |
| `cd15a22` | 2026-11-30 | Design document for the window build: x402 gating and the execution log |
| `fa976f8` | 2026-11-30 | This file, recording the design document as pre-window |
| `8937efa` | 2026-11-30 | README: name the category this defect belongs to |
| `c8a6e7d` | 2026-12-01 | Design: requirements carried in from the x402 thread |
| `28b92c3` | 2026-12-01 | This file, recording the x402 requirements commit |
| `63747e6` | 2026-12-01 | Design: rewrite the window plan for Base and ERC-8004 |
| `2d49b64` | 2026-12-01 | Design: the live deployment the finalist rules require |
| `aff5fc2` | 2026-12-01 | Video: script and shot list for the demo |
| `2de5fcc` | 2026-12-02 | Design: one plan, three parts, no hour budgets |

Verify with:

```
git log --date=iso --pretty='%h %ad %s' --reverse
```

Commits to this file after `28b92c3` are not listed one by one. The list covers
the work, not the bookkeeping.

Everything above carries a date before 3 December 2026 and is therefore outside
the window. The Concordium submission has a wider window (19 November to
9 December) and does count this work; the ETHGlobal submission does not, and this
file is here so that the difference is checkable rather than asserted.

## Part 2 - Built inside the window

The window opened 3 December 2026 at 20:00 MSK. Everything below is dated inside it.
Verify with:

```
git log --date=iso --pretty='%h %ad %s' --since="2026-12-03T17:00:00+00:00" --reverse
```

| Commit | Date | What it is |
|---|---|---|
| `db86af1` | 2026-12-04 | Probes: repository skeleton for the window build |
| `d02da5e` | 2026-12-04 | Probes: the vocabulary |
| `74a972a` | 2026-12-04 | Probes: read an OpenAPI document into fields with locators |
| `63bb745` | 2026-12-04 | Probes: Probe A over a spec |
| `542c859` | 2026-12-04 | Probes: read source code into functions and their guards |
| `9a14c3d` | 2026-12-04 | Probes: Probe A over source, the version that finds the class |
| `5db8773` | 2026-12-04 | Probes: the report contract, enforced rather than trusted |
| `9767d66` | 2026-12-04 | Probes: fixtures and eleven tests |
| `c00fbdc` | 2026-12-04 | Attribution: record the window work separately from what came before |
| `305a1da` | 2026-12-04 | Harness: decide what the target is before probing it |
| `cf878b4` | 2026-12-04 | Harness: a probe declares what it needs and what it asks |
| `ae315c0` | 2026-12-04 | Probe B: is the property checked, or merely declared? |
| `0bfc59d` | 2026-12-04 | Probe D: two surfaces, one fact |
| `a15d989` | 2026-12-04 | Probe E: records the caller can author |
| `647beb7` | 2026-12-04 | Harness: the runner, and the CLI on top of it |
| `a754440` | 2026-12-04 | Fixtures: the shapes from the real findings, including the safe ones |
| `78a4ad3` | 2026-12-04 | Tests: twenty-four, including the negatives |
| `e6313e0` | 2026-12-04 | Probes: noise is not a finding, and the real run taught it |
| `4428758` | 2026-12-04 | Probe C: the rule a project publishes, against the code it ships |
| `2d31461` | 2026-12-04 | Probe C: read only the documents where a project states what it is |
| `5ad868b` | 2026-12-04 | Probe F: the check that cannot fire |
| `f79e938` | 2026-12-04 | Probes G, H and I: order, scale, and what the caller signed |
| `33870c2` | 2026-12-04 | Probe G: a write is a write from either side |
| `d43227f` | 2026-12-04 | Stop calling a lead a finding: B, C and G were the noise |
| `5eaa75f` | 2026-12-04 | Window: fill in what was built inside it, one line per commit |
| `8e74f08` | 2026-12-04 | Certificates on Hedera: the badge reads state, not an image |
| `aa7202b` | 2026-12-04 | Key handling: one place on disk, never in the shell history |
| `115c11a` | 2026-12-04 | Testnet: the whole cycle runs, and the badge needs no key |
| `f661232` | 2026-12-04 | Deployment: publish the testnet address so the contract is checkable |

The last four are the Hedera half, written in a separate working repository during the
window and brought in under `hedera/` with their commits intact, so the dates above are
the dates they were written and not the date they were merged.

Twenty-nine commits, none of them a single large one, each a step that stands on its
own. The last one is the one worth reading: the first real run against three
repositories produced a hundred and seven findings, and most of them were claims a
static read cannot support. That is the failure this harness exists to catch in other
people's code, so the probes were changed to report a lead as a lead.

What the window work is, in one sentence: a set of probes that ask nine questions of
a target's own code and surfaces, and a report contract that refuses to print a row
that is not backed by the evidence it names.

### Still to land before the window closes

- The demo video, recorded inside the window, showing only window work.
- Part 2 of this file updated as the remaining commits land, not afterwards.


## How the window work is kept legible

- Small commits, one per meaningful step, each dated inside the window.
- No single large commit at the end.
- This file updated as the work lands, not afterwards.
- The demo video is recorded inside the window and shows only window work.
