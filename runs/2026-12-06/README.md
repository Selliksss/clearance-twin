# The run against targets nobody had read

This is the second run the demo depends on, and the one that matters. The first run
is the reference pair in `examples/voicescape-pair/`, whose answer was known before
the harness was pointed at it. A tool that finds a thing you already know is there
is a demonstration. This is the test.

Three public repositories, none of them read beforehand, all cloned at the time of
the run and left untouched. The traces are the raw JSON the CLI printed, kept as
they came out.

## What was run

| Target | Rows | FINDING | OK | CANNOT_CHECK |
|---|---|---|---|---|
| `Uniswap/v2-core` | 25 | 2 | 5 | 18 |
| `safe-global/safe-smart-account` | 55 | 1 | 10 | 44 |
| `coinbase/x402` | 98 | 0 | 10 | 88 |

Reproduce with:

```
node --experimental-strip-types src/cli.ts --json <path-to-clone>
```

## The result that matters is not the finding count

The first pass of this run reported 16 findings on `safe-smart-account` and 6 on
`Uniswap/v2-core`. Almost none of them were real, and the way each was wrong is
the useful part. Four separate defects in the probes came out of reading the
findings instead of counting them.

**Probe E was reporting the definition of an event as a defect.** Fifteen of the
sixteen findings on Safe were ordinary events, `AddedOwner` and `ChangedThreshold`
among them, whose fields are parameters because that is what an event carries.
E's rule was "every field comes from the caller", and every event is authored by
its emitter. It now returns CANNOT_CHECK with the observation and names the half
it cannot see: whether anything reads the record as evidence. That is what made
the Voicescape case real, and it lives off-chain where a static read cannot reach.

**Probe A was pairing functions that shared a parameter name and nothing else.**
`UniswapV2ERC20.transfer` was reported as an unguarded sibling of
`UniswapV2Pair.swap` because both sit in `contracts/` and both take a `to`. Two
contracts, two jobs, one shared word. Sibling pairs must now be in the same file,
which is what every reference case is.

**Probe A was not following internal calls.** `transfer` delegates to `_transfer`,
and the guard is inside `_transfer`. A thin wrapper over a guarded internal
function is not an unguarded function. Guards are now followed two calls down.

**Probe C was reading a lone source file as prose.** Pointed at a single `.sol`,
it presented that file's own `require(...)` lines as the project's published
promises. It read the code as the claim about the code. The single-file branch of
`readProse` now checks the extension, which the directory walk already did.

## What survived

Two findings on `Uniswap/v2-core`, on `mint(to)` and `burn(to)`: neither validates
`to`, where `swap` in the same file does. Whether that is a defect is arguable,
since the router is expected to do the checking, and the harness does not claim it
is one. It is a lead with its evidence attached, which is the shape this project
exists to produce.

One finding on `safe-smart-account`, from Probe I: a signature is recovered and
nothing in the target mentions a deadline. Safe allows deadline-free execution by
design. The row says what it saw and does not say it is wrong.

Nothing on `coinbase/x402`.

## What this changes about the claim

The submission cannot say the harness finds defects in unfamiliar code. On three
well-audited repositories it produced three findings, none of them established as
a defect, and the honest count of defects found is zero.

What it can say is narrower and true: the harness reports what it can support and
says so when it cannot, and running it against unfamiliar code is what surfaced
four defects in the probes themselves. A tool that had reported sixteen confident
findings on Safe and been believed would have been worth less than this trace.
