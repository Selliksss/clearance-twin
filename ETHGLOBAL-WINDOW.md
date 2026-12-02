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

**Empty as of 30 November 2026.** This section is filled in during 3-6 December
as the work happens, one line per commit, so the history itself carries the
evidence.

| Commit | Date | What it is |
|---|---|---|
| _(nothing yet - the window has not opened)_ | | |

## How the window work is kept legible

- Small commits, one per meaningful step, each dated inside the window.
- No single large commit at the end.
- This file updated as the work lands, not afterwards.
- The demo video is recorded inside the window and shows only window work.
