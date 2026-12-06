# The run against targets nobody had read

This is the second run the demo depends on, and the one that matters. The first run
is the reference pair in `examples/voicescape-pair/`, whose answer was known before
the harness was pointed at it. A tool that finds a thing you already know is there
is a demonstration. This is the test.

Three public repositories, none of them read beforehand, cloned at the time of the
run and left untouched. The traces are the raw JSON the CLI printed.

## What was run

| Target | Rows | FINDING | OK | CANNOT_CHECK |
|---|---|---|---|---|
| `Uniswap/v2-core` | 18 | 0 | 5 | 13 |
| `safe-global/safe-smart-account` | 61 | 1 | 12 | 48 |
| `coinbase/x402` | 119 | 0 | 15 | 104 |

Reproduce with:

```
node --experimental-strip-types src/cli.ts --json <path-to-clone>
```

## The first pass, and why it is kept in the record

The first pass of this run reported 16 findings on `safe-smart-account` and 6 on
`Uniswap/v2-core`. Almost none were real. Reading them instead of counting them
surfaced five defects, four in the probes and one in how Solidity was read at all.

**Probe E was reporting the definition of an event as a defect.** Fifteen of the
sixteen findings on Safe were ordinary events, `AddedOwner` and `ChangedThreshold`
among them, whose fields are parameters because that is what an event carries. E's
rule was "every field comes from the caller", and every event is authored by its
emitter. It returns CANNOT_CHECK now and names the half it cannot see: whether
anything reads the record as evidence. That is what made the Voicescape case real,
and it lives off-chain where a static read cannot reach.

**Probe A was pairing functions that shared a parameter name and nothing else.**
`UniswapV2ERC20.transfer` was reported as an unguarded sibling of
`UniswapV2Pair.swap` because both sit in `contracts/` and both take a `to`. Two
contracts, two jobs, one shared word.

**Probe A was not following internal calls.** `transfer` delegates to `_transfer`,
and the guard is inside `_transfer`. A thin wrapper over a guarded internal function
is not an unguarded function.

**Probe A was treating a destination check as an authority check.**
`UniswapV2Pair.swap` guards `to` with `to != _token0 && to != _token1`, which asks
whether the address is a sensible destination. `mint` needs no such check. The class
being hunted is the missing authority check, the one that asks who is allowed to
act, and the two are not the same question.

**Probe C was reading a lone source file as prose.** Pointed at a single `.sol`, it
presented that file's own `require(...)` lines as the project's published promises.
It read the code as the claim about the code.

## Solidity is parsed now, not read

Four of those five came from a reader working on shape. A reader cannot see which
contract a function belongs to, what it inherits, the declared type of a parameter,
or which modifiers were applied, and each of those gaps produced a false positive.
`src/solidity.ts` parses Solidity with `@solidity-parser/parser` and fills in the
contract, the bases, the parameter types, the visibility and the applied modifiers.

The one that changes what the harness can find at all is modifiers. A function
marked `onlyOwner` carries the checks written inside `onlyOwner`, and a reader that
does not resolve them sees a function with no guards at all. That was the largest
class of missed guards, and it is closed.

Rust, TypeScript, Move, Cairo and Vyper are still read rather than parsed. `SPEC.md`
says so instead of implying otherwise, and every probe is written to compare less
when it knows less, which is the only direction that cannot manufacture a finding.

## What survived

One finding, on `safe-smart-account`, from Probe I: a signature is recovered and
nothing in the target mentions a deadline. Safe allows deadline-free execution by
design. The row says what it saw and does not say it is wrong.

Nothing on `Uniswap/v2-core`. Nothing on `coinbase/x402`.

## What this changes about the claim

The submission cannot say the harness finds defects in unfamiliar code. On three
well-audited repositories it produced one finding, and that one is a lead rather
than an established defect. The honest count of defects found is zero.

What it can say is narrower and true. The harness reports what it can support and
says so when it cannot, and running it against unfamiliar code is what surfaced five
defects in the harness itself. A tool that had reported sixteen confident findings
on Safe and been believed would have been worth less than this trace.
