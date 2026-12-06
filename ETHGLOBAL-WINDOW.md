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
| `01c0263` | 2026-12-04 | Bring `hedera/` in with its commits intact |
| `e6dd2ca` | 2026-12-04 | Hedera: the badge belongs in this repository, not a second one |
| `8e615c2` | 2026-12-04 | Untrack the Finder metadata a stranger should not scroll past |
| `1f73e22` | 2026-12-04 | Hedera: reuse the bytecode file, and stop the ceiling from failing the deploy |
| `bdb5e0f` | 2026-12-04 | Hedera: one working directory, and the forge cache is build output |
| `916a2cd` | 2026-12-04 | Docs: nine probes, not five, and the spec says which five came before the window |
| `a700cde` | 2026-12-05 | Hedera mainnet: the badge is live on a real chain, and the address is published |
| `bcdf846` | 2026-12-05 | Untrack the Finder metadata in submission/ too |
| `5884586` | 2026-12-05 | Gate: pay the address the registry names, and refuse a wallet it has cleared |
| `69f71c3` | 2026-12-05 | Gate: the endpoint, the verifier, and a refusal that happened on mainnet |
| `261b9b7` | 2026-12-05 | Gate: the acceptance, live, and the verifier reproduces both outcomes |
| `4265f86` | 2026-12-05 | Freeze: register the fake-failure scenario before running it |
| `63b6933` | 2026-12-05 | Freeze: the fake-failure double payment, registered before it ran and reproducible |
| `79632b9` | 2026-12-05 | Freeze: the endpoint log as it stood when the servers stopped |
| `b45dc6f` | 2026-12-05 | Window: the second half of the build, and the part that is not submitted |
| `55a6216` | 2026-12-05 | Window: no running total, since bookkeeping moves it |

The last four are the Hedera half, written in a separate working repository during the
window and brought in under `hedera/` with their commits intact, so the dates above are
the dates they were written and not the date they were merged.

Forty-two commits are submitted as window work as of `55a6216`, none of them a single large
one, each a step that stands on its own. Three more are dated inside the window and are not
submitted: they are the freeze, named in the section below. That is forty-five commits with
a date inside the window at that point, and the three that do not count are named, so the
arithmetic can be checked rather than taken on faith. Commits after `55a6216` that touch
only this file are its own bookkeeping and are not counted among the forty-two.

Two of the forty-two are worth reading. The first is `d43227f`: the first real run against
three repositories produced a hundred and seven findings, and most of them were claims a
static read cannot support. That is the failure this harness exists to catch in other
people's code, so the probes were changed to report a lead as a lead. The second is
`261b9b7`: the gate's refusal and its acceptance are both reproduced from one chain by
`gate/verify.mjs`, reading the registry at the block the verdict names rather than at the
current one, which is the difference between a verdict and an opinion.

What the window work is, in one sentence: a set of probes that ask nine questions of a
target's own code and surfaces, a certificate on Hedera that records the answer in a form
nobody has to trust us for, and an x402 gate on Base that pays the address the registry
names rather than the address the caller supplies.

### Outside the submission, in the same repository

`freeze/` is a fourth body of work committed inside the window and **not submitted as
hackathon work.** It is the frozen reproduction promised in
[x402-foundation/x402#4538](https://github.com/x402-foundation/x402/issues/4538): the
fake-failure double payment, with the scenario registered before the run. It is named here
so that a judge reading the tree does not have to guess whether it counts. It does not.

Its three commits are `4265f86` (the scenario registered before it was run), `63b6933`
(the result, and the harness that reproduces it) and `79632b9` (the endpoint's own log as
it stood when the servers stopped). They are named individually because they are the three
commits inside the window that a reader would otherwise have to sort into a pile by hand.

### Still to land before the window closes

- The demo video, recorded inside the window, showing only window work.

Part 2 is current as of `55a6216`, and every commit dated inside the window up to it is
named above, including the three that are not submitted, so that nothing in the tree is
left for a reader to classify by hand. Commits after it that touch only this file are the
file keeping itself current, and are marked as such here rather than silently counted.


## How the window work is kept legible

- Small commits, one per meaningful step, each dated inside the window.
- No single large commit at the end.
- This file updated as the work lands, not afterwards.
- The demo video is recorded inside the window and shows only window work.
