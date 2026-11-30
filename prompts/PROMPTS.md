# Prompt set

The prompts that drive the build, in the order they are used. Written before the
build window as planning artifacts, per the event rules. Prompts that change during
the build are revised in place, and the revision is committed.

Each prompt assumes the agent has `SPEC.md` and `PLAN.md` in context.

---

## 00 - repository skeleton

```
Read SPEC.md and PLAN.md.

Create the repository skeleton only. No application logic.

- README.md: what this is, the one-sentence claim, how to run it, and a
  "pre-existing work" section that states plainly what was brought in from
  Clearance and what is new in this repository.
- package.json / pyproject.toml as appropriate for the runtime you choose.
  Justify the choice in one line in the README.
- Directory layout: src/, tests/, fixtures/.
- .gitignore.

Commit in small steps as you go, one commit per file or per logical change.
Do not write a single large commit.
```

---

## 01 - Probe A: the parser

```
Implement Probe A from SPEC.md §4.

Input: a machine-readable surface. Two forms to start:
  - an OpenAPI 3 document (JSON or YAML)
  - a Solidity source file plus its ABI

Task: group fields and parameters by name across operations that act on the same
object (same path prefix, or same contract), then diff their constraints.

For OpenAPI: compare each field's `description`, `required`, `enum`, `minimum`,
`maximum`, `pattern` across sibling operations.
For Solidity: compare function parameters and their `require`/`revert` guards across
functions in the same contract.

Output: a list of candidates, each with both sides quoted and `file:line` or a JSON
pointer. A candidate is only emitted when one side carries a constraint the other
does not.

Do not call a model. This probe is pure comparison.
Write tests using fixtures, including one fixture where the constraint is present on
both sides and nothing must be emitted.
```

---

## 02 - Probe A against the reference case

```
Run Probe A against the reference target named in SPEC.md §3.

Expected: it reports the buyListing / tipPage pair, with the recipient source on each
side, and the file:line for both.

If it does not report the pair, do not adjust the expected result. Fix the parser, or
report honestly what it found instead.
```

---

## 03 - The gate

```
Run Probe A, unchanged, against a machine-readable surface the author has not looked
at before.

Report exactly what it found: the candidates, the evidence, and anything it could not
decide. Do not tune the parser to this target before running it. Tuning after seeing
the output is allowed, but the first run must be recorded in the commit message.

This run decides whether the probes stay in the submission. Report it honestly.
```

---

## 04 - The engine and fork verification

```
Implement the shared engine from SPEC.md §4.

For each value-moving surface:
  1. Enumerate it (payable functions, transfer calls, routes that move value).
  2. Ask the model for a candidate source: `storage` or `argument`. Record the model's
     answer and its reasoning as a candidate, not a verdict.
  3. Verify on a fork: deploy or fork the target, call the surface with an address the
     tester chose, and observe which address actually received the funds.
     - tester's address received -> source confirmed as `argument`
     - a stored address received  -> the model's `argument` candidate is refuted

Every emitted result carries `tx:<hash>` or `source:path:line`.
A surface the fork could not exercise is reported as `cannot check`, never as a pass.
```

---

## 05 - Probes B and C

```
Implement Probe C (forgeable record) on the same engine: enumerate emitted events and
written records, determine who can author each, and flag those authored by the caller
where the system's reputation or accounting depends on them.

Implement the reporting half of Probe B: given the engine's output, emit the
`FINDING` / `OK` / `CANNOT CHECK` rows from SPEC.md §5.

Tests: a fixture where a guard holds must produce `OK` with evidence, not silence.
```

---

## 06 - Probes D and E

```
Implement Probe D (two surfaces, one fact): take one event, query every surface that
reports it, and flag disagreement in a named field.

Implement Probe E (declared or proven): collect claims of the form "we distinguish",
"we verify", "the label shows" from the target's public documentation, locate where
each value is written, and determine who writes it.

Probe E does not generalise as cleanly as A, B and C. Where it cannot locate a setter,
it must emit `cannot check`.
```

---

## 07 - Badge: the identity binding

```
Build the binding that ties a certificate to an identity on another chain.

Both sides must be provable, not asserted:
  - the remote-chain wallet signs a message containing the certificate holder's
    account id
  - the certificate holder's account signs a message containing the remote-chain
    wallet

Store both signatures together. A verifier must be able to check the pair without
trusting this service.

Write the verification as a separate module with its own tests, including the case
where the two signatures are from different parties and must be rejected.
```

---

## 08 - Badge: the live read

```
Build the badge service.

It reads the certificate contract on every request (certified, effective level, suite
version), caches for no longer than 30 seconds, and returns an SVG.

The badge must carry the level and the suite version, because a revoked v7 and a v8 at
level 2 are not the same statement.

If the read fails, the badge must say so. It must never render a stale success.

Tests: a revoked certificate must not render as valid, including immediately after the
revocation transaction.
```

---

## 09 - The revocation demo

```
Script the confirming frame: revoke the certificate on chain, wait for the read to
expire its cache, reload the badge, and capture the result.

Record the transaction hash and the timestamps. The frame must be reproducible from
the script alone, with no manual steps.
```

---

## 10 - The video

```
Assemble a 2 to 4 minute demonstration.

Constraints: 720p or better, no speed-up, no phone footage, no synthesized or
AI-generated voiceover. The narration is the author's own voice, in English, and it is
kept short: the screen does the work, the voice names what is happening.

Structure: what the problem is (20 seconds at most), the probe finding the pair, the
gate result on an unseen target, then the revocation frame.
```

---

## Standing instruction for every prompt above

```
When a check cannot decide, it says so. Never render "cannot check" as a pass.
Every claim in the output carries a line of source, a transaction hash, or two
responses that disagree.
```
