# The run against targets nobody had read

This is the second run the demo depends on, and the one that matters. The first run
is the reference pair in `examples/voicescape-pair/`, whose answer was known before
the harness was pointed at it. A tool that finds a thing you already know is there
is a demonstration. This is the test.

Three public repositories, none of them read beforehand, cloned at the time of the
run and left untouched. The traces are the raw JSON the CLI printed.

## What was run

| Target | Rows | FINDING | OK | CANNOT_CHECK | silence |
|---|---|---|---|---|---|
| `Uniswap/v2-core` | 48 | 0 | 23 | 25 | 52% |
| `safe-global/safe-smart-account` | 191 | 1 | 55 | 135 | 70% |
| `coinbase/x402` | 127 | 0 | 49 | 78 | 61% |
| **all three** | **366** | **1** | **127** | **238** | **65%** |

**The row count fell from 1126 to 366 and the silence column rose from 21% to 65%, and
neither of those is a change in what the harness knows.** Two probes were emitting an
inventory rather than a claim: H produced one row per function that compares two
amounts, so x402 alone contributed 332 rows of which 331 said the same thing, and C
produced one row per sentence a repository writes about itself, 307 of them NatSpec
comments on Safe. Those rows are now one claim each, carrying the count and the first
case by name.

That makes the silence column read worse while the tool got more honest, because the
column divides by rows and the denominator is what changed. The number that still means
what it meant is this one: **every probe reaches a verdict on every target**, and the
first row of each is what it examined. A percentage over rows stops being a measure of
silence the moment a probe is allowed to answer a yes/no question once instead of once
per instance.

Reproduce with:

```
node --experimental-strip-types src/cli.ts --json <path-to-clone>
```

## The same probes against code that is known to be broken

One finding on three heavily audited repositories is the honest number and it is also a
number that cannot distinguish a working tool from a broken one. So the probes were run
against 82 contracts that are known to be vulnerable - `SunWeb3Sec/DeFiVulnLabs` and
`crytic/not-so-smart-contracts` - and produced **eight findings, every one of them a real
defect**:

| Probe | What it found |
|---|---|
| K | `WalletLibrary.initMultiowned` - the Parity wallet library, about $150M |
| K | `Rubixi.DynamicPyramid` and `Missing.IamMissing` - both instances of the wrong-constructor-name bug |
| K | `RaceCondition.buy`, `Unprotected.changeOwner`, `Overflow.add` |
| G | The DAO's `refund` - the reentrancy that drained about $60M and split Ethereum |
| G | `Reentrancy.sol:withdrawBalance`, `PrivateBank.CashOut` |
| A | `SpankChain` `consensusCloseChannel` and `byzantineCloseChannel` |
| J | `KingOfTheEtherThrone.claimThrone`, `Unprotected.changeOwner` |
| F | `SpankChain.substring` |

Fifteen findings, and the second run of the corpus is where most of them came from. The
first run missed the Parity wallet library and Rubixi because `guardsIn` read `require`,
`assert` and `revert` and nothing else - and the pre-0.5 corpus writes its guards as
conditionals, `if (msg.sender != owner) throw;` and
`modifier onlyowner { if (msg.sender == creator) _; }`. Every contract in that style
looked unguarded from end to end, which is why two probes whose question was exactly about
that class stayed silent on the two most famous instances of it.

Zero findings on the three clean targets, eight on the broken ones. That gap is the thing
the first table could not show.

Two of the eight were invisible before this run, and both for the same reason - the probe
could not see the spelling it was looking at. G required `(` or `{` after `call`, so
`msg.sender.call.value(x)()`, the pre-0.5 form that every reentrancy example of that era is
written in, matched nothing: the probe reported the *fixed* functions standing beside the
vulnerable one and stayed quiet on the vulnerable one. And the corpus is what exposed J
reporting `approve`, `transferFrom` and two constructors from `coin.sol` as defects, with
an `internal` helper cited as the function that consults the owner.

## Which probes detect, and which report

Nine of the eleven can return a finding, and each one is run against a fixture holding the
shape it was written for and has to fire on it. Two cannot, and that is a property of the
question rather than of the code:

- **C** asks whether an invariant the platform calls its own can be broken by a lawful
  action. The rule is stated in the target's prose and the check is in its own code, and
  whether the check fires on every path needs a running target. Its rows name the promise
  and where it is stated.
- **E** asks which records that reputation leans on can be authored from outside. Every
  event is authored by whoever emits it - that is what an event is - so the source cannot
  make it a defect. What made the Voicescape case real was off-chain: the platform's trust
  score read that record as evidence, and nothing in the source says which records are read.

This is written down because a probe that returns rows and can never return a finding is
indistinguishable, from the outside, from a probe that works and finds nothing. Two of
them were in that state for the wrong reason: B and D read a spec, their fixture is a
directory holding one `openapi.json`, and the loader refused a directory with no source
files in it - so the two probes that need a spec target most had no reachable fixture at
all. Both were right the whole time. A loader that cannot reach the shape a probe was
written for looks exactly like a probe that finds nothing, and `tests/probe-coverage.test.ts`
is where both halves of that get noticed.

The first run of this table was 198 rows, 165 of them CANNOT_CHECK. Four probes
produced no judgement at all and two produced no row at all. The silence column is
the thing to read: it went from 83% to 21%, and every one of the nine probes now
reaches a verdict on every target.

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

## No probe may stay silent

The parse fixed the false positives. It did not fix the other half of the problem,
which was larger: 83% of every row said CANNOT_CHECK, and four probes never reached
a judgement at all.

The cause was the same in each. Every probe was built for a target that ships a
specification - a README that promises something, an OpenAPI document, a second
surface about the same fact - and pointed at a bare source tree they found nothing to
compare against. The material was in the tree the whole time:

| Probe | What it could not read | What it reads now |
|---|---|---|
| C | promises in the README | NatSpec above a function, and the message on a `require` |
| D | a second surface about one fact | the interface and the contract that implements it |
| B | a check in the function that takes the parameter | a check anywhere in the contract, and a recovered signature |
| G | the ordering that is wrong | the ordering that is right, stated |
| H | a scale written into the source | a comparison between two amounts that carry no literal |
| I | a missing binding | a binding that is present, and a signed structure whose fields are the ones executed |
| A, F | nothing at all | a row saying what was examined |

`src/declarations.ts` is the reader that made most of this possible: contracts,
interfaces, NatSpec, events, structs, constants and public state variables, which a
public variable being a getter included.

Four false positives came out of the work itself and are pinned by tests:

- **Parameter names are not part of an interface.** `setFeeTo(address)` against
  `setFeeTo(address _feeTo)` is one function. Comparing names reported the Uniswap
  factory as drifting from its own interface.
- **A user-defined type is not its node kind.** Reading the parse's `name` returned
  `UserDefinedTypeName` for anything the file declares, which made `Enum.Operation`
  differ from itself and reported twelve Safe guards as drifting.
- **An overload beside an override.** `Safe.sol` declares `checkSignatures` twice.
  A last-wins map kept the overload and reported the interface as drifting from a
  contract that matches it exactly.
- **Unnamed parameters collide.** A Solidity override may leave seven parameters
  unnamed; every one wrote to the same key in a name-keyed map and the last won.
  Types are compared by position now.

## Does any of it work?

Silence going down is not evidence that a probe works. A probe that prints a
confident `OK` where the defect is present is worse than one that says nothing,
because the silence is at least honest.

`tools/mutation-test.py` is the answer to that. Each case takes a real file from a
real target, breaks exactly one thing the probe hunts, verifies the mutation landed,
and asks whether the probe noticed.

| Probe | Mutation | Result |
|---|---|---|
| A | `swap` given a caller check on `to` that `mint` does not have | **fires** |
| D | an implementation's parameter type changed | **fires** |
| I | every mention of a nonce renamed away | **fires** |
| C | a check removed, its stated rule with it | **fires** |
| G | the lock removed and a call out placed above the state it depends on | **fires** |
| F | a check moved below a transfer, in Solidity | **fires**, by staying quiet, which is correct |
| H | a `1e18` scale written into a comparison | **missed** |

Six of seven. The one that is missed is recorded rather than papered over.

**Two of the seven found bugs in the probes themselves, and both were bugs that
produced false findings on clean code.**

**H's rule was too broad and the obvious fix was worse.** The miss is that `\bbalance\b`
does not match `balance0Adjusted`, so a scale added to that comparison is invisible.
Allowing an identifier suffix fixed the miss and made the probe report unmutated
Uniswap, where `1000**2` in the constant-product check is the fee scale rather than a
token's decimals. A literal alone cannot tell those apart. The change was reverted and
the miss stands.

**F had a rule that was wrong about the EVM.** It reported a `require` written below a
`transfer`, on the reasoning that the money has already moved. In Solidity a revert
unwinds every effect in the transaction, so the check protects exactly what it would
have protected above it. Nothing showed this until the mutation test made
`_safeTransfer` visible, at which point F produced three findings on unmutated
Uniswap, whose `swap` transfers optimistically and then checks the invariant. The rule
is scoped to languages without rollback now, where a payment that has been sent cannot
be unsent, and that case is pinned by a test.

A third was found and thrown away: adding `sendTransaction` to the value-moving calls
made F report `createFacilitator` in x402, where the "transfer" was
`sendTransaction: (args) => ...`, an object property being defined, and the guard was
two hundred lines away in another function. The TypeScript reader finds a function by
regex and its boundary was wrong. The rule was right and the input was not.

## The other half: a lead becomes a transaction

Every probe ends some rows with "needs the live target". There are thirteen of those
sentences in `src/`, and until now nothing answered any of them. The vocabulary has
had room for an evidence kind `tx` since the first commit and no probe had ever
produced one, because a probe reads files.

`src/live.ts` is the other end of that sentence. It is not a fuzzer - a fuzzer
searches an input space, and this makes the one call the static read already
identified as worth making. The static half supplies the contract, the call, the
arguments and the read that settles it; the run supplies the answer.

```
B   registerAgent(bool,string) (human)   FINDING
    tx:0x763754a2ee26054b8f590cd8e94fbf1f320b2e6fc91b3cba6b522d22f7175c63
    (deployed at 0x5FbDB2315678afecb367f032d93F642f64180aa3,
     called by 0x70997970C51812dc3A010C7d01b50e0d17dc79C8)
```

The account that makes the call is anvil's second account: it holds nothing and the
contract has never seen it. That is the whole point. Calling as the deployer would
prove nothing, because the deployer is the one account the contract is entitled to
trust, and a harness that did it would report every access-controlled function as a
finding.

Three rules, and they are the static half's three rules:

- a target that does not build is `CANNOT_CHECK`, not a finding, and it cites nothing
  because nothing ran
- a call that reverts is `CANNOT_CHECK`: the contract refused, which is an answer
- a `FINDING` means the target's own surface returned the value a stranger supplied,
  and it carries the transaction hash it happened in

**The negative control is the test that matters.** `examples/live-negative` declares
the same self-descriptive boolean and reads back the very field it was written to, so
the static read cannot tell it from the fixture and Probe B asks the same question
about both. Its reader then combines the declared value with something the contract
observed for itself, and an account with no code answers `false` however it declared
itself. The run comes back `OK`. Without that case a live half that always reported a
finding would pass every other test in the file.

**What it cannot do yet.** Only a boolean marker, because the run compares what the
contract answered against what it was given and `1` appears inside `10`, `100` and
`0x1` - a marker of `1` would report a finding wherever the read happened to contain
the digit, which is the false-positive class the whole harness exists to refuse. Only
Solidity, because only Solidity has a parser and a compiler here. Only a target that
builds, which is most of them and not all. And only a contract with a no-argument
constructor.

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
says so when it cannot; running it against unfamiliar code surfaced five defects in
the harness itself; and six of seven injected defects are found, which is the first
evidence that any of it works at all. A tool that had reported sixteen confident
findings on Safe and been believed would have been worth less than this trace.

Three well-funded repositories are also the wrong place to look. Their first fix
after an audit is the class this harness hunts, so finding nothing there is what a
correct tool does, and it is not evidence of one. The evidence is the mutation table,
where the defect is known to be present because it was put there.
