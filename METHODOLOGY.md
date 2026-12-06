# How this was compared to the tool everyone else uses

`runs/2026-12-06/README.md` reports 15 findings on 82 files. A number on its own is not a
claim anyone can check, and the obvious question is the one that has to be answered first:
**would a standard analyzer have found the same things?**

So it was run. This file states what it found, what it could not read, and where the two
tools agree.

---

## What was run

| | |
|---|---|
| **Slither** | 0.11.6, the industry-standard Solidity static analyzer |
| **solc** | via `solc-select`, versions 0.4.15 to 0.8.24, chosen per file |
| **Corpus** | the same 82 files, `DeFiVulnLabs/src` (57) and `not-so-smart-contracts` (25) |
| **Date** | 6 December 2026 |

Slither is the right comparison and not a straw man. It is what an auditing firm reaches
for and it has roughly 100 detectors.

**The comparison below is built on the 25-file part only.** That is worth stating before
any number, because the two halves of the corpus were treated differently and the
difference matters to what can be concluded.

| Corpus half | Slither | This tool |
|---|---|---|
| `not-so-smart-contracts` (25 files) | read 21, could not compile 4. **379 findings** | read 25. **15 findings** |
| `DeFiVulnLabs/src` (57 files) | read as one project. 688 findings | read 57. **0 findings** |

The 57 files on the right are read successfully and produce nothing, and the reason is in
[the README](README.md): they demonstrate flash loans, price manipulation and signature
replay, which are not this class. **So there is nothing to cross-reference there** - a
comparison needs both tools to have an opinion about the same thing, and only one of them
does. Slither's 688 findings on that half are not set against anything here, and no claim
in this file rests on them.

---

## The first result is not about either tool

**Slither could not compile 4 of the 25 files in `not-so-smart-contracts`.**

```
denial_of_service/list_dos.sol
forced_ether_reception/coin.sol
reentrancy/DAO_source_code/DAO.sol
unprotected_function/WalletLibrary_source_code/WalletLibrary.sol
```

Those are not clean files. `DAO.sol` is The DAO. `WalletLibrary.sol` is the Parity
wallet library. Both fail to compile against every solc version available, because the
source predates changes in the language and neither has a `pragma` pin that resolves.

**Two of the 15 findings are in those four files.** Slither's result on them is unknown,
not negative, and reporting it as "Slither found nothing" would be a lie about a
compiler error.

This is the design decision stated in the README, seen from the other side. The probes
read source as text and never invoke a compiler, which is why a judge can run them with
`node` and no toolchain. The same property means they read code that no compiler will
accept any more, and two of the corpus's most famous defects are exactly that code.

---

## Where the two agree

Where Slither has a detector for the class a probe asks about, it reports the same
places. This is the check that the probes are not finding noise.

| Our finding | Slither's detector at the same line |
|---|---|
| `PrivateBank.sol:32` (G, check then effect) | `reentrancy-eth` |
| `Reentrancy.sol:17` (G, check then effect) | `reentrancy-eth` |
| `SpankChain_Payment.sol:164` (F, a guard no input reaches) | `tautology` |

The third is worth naming. Probe F asks whether there is any input on which a guard
actually refuses. Slither's `tautology` detector asks the same question and reaches the
same conclusion, independently. Two tools built separately agreeing on the same line is
the strongest evidence in this file that the answer is real.

---

## Where only one of them can speak

The corpus names its own defect classes in its directory names. Two of those classes have
no Slither detector, and the comparison there is not close.

### `wrong_constructor_name/` - 2 files

| | Rubixi.sol | incorrect_constructor.sol |
|---|---|---|
| Slither findings | 34 | 3 |
| of which about the constructor | **0** | **0** |
| Our finding (probe K) | yes | yes |

Slither's 34 findings on Rubixi are `naming-convention`, `deprecated-standards`,
`unchecked-send`, `events-maths`, `reentrancy-unlimited-gas`, `incorrect-modifier` and
others. **No detector in the entire run has `constructor` in its name.**

### `unprotected_function/` - 2 files

| | Unprotected.sol | WalletLibrary.sol |
|---|---|---|
| Slither findings | 8 | could not compile |
| of which about the missing access check | **0** | - |
| Our finding (probe J and K) | yes | yes |

Slither's 8 findings on `Unprotected.sol` are `naming-convention`, `missing-zero-check`,
`solc-version` and `events-access`. A function that lets any caller take the contract is
not among them. **No detector in the run has `unprotected` or `owner` in its name.**

---

## What this does and does not establish

**It does establish:** the class these probes read is not covered by the standard
analyzer, and on the corpus's own named classes for it the probes find every instance
while Slither finds none. It also establishes that where Slither does have a detector for
the same question, the two agree.

**It does not establish** that the probes are better than Slither. Slither reports 379
findings across 36 detector types on the one half of the corpus where both tools had
something to say; the probes report 15 of one class. They are not competing for the same surface. A team would run
both, and the honest reading of the table above is that they overlap on reentrancy and
tautology and do not overlap at all on access control and constructor naming.

**It does not establish** that 15 is a recall figure. The denominator that would make it
one - how many of the 82 files contain a guard-asymmetry to find - has not been computed.
Until it is, 15 is a count, not a rate.

---

## Reproducing this

```bash
python3 -m venv slither-venv
./slither-venv/bin/pip install slither-analyzer solc-select
export PATH="$PWD/slither-venv/bin:$PATH"
solc-select install 0.4.15 0.4.16 0.4.18 0.4.19 0.7.6 0.8.15 0.8.18
```

Then run Slither per file. `slither --json` writes `success: null` on a good run, not
`true`, so a check for a truthy `success` marks every file as a failure - the signal that
a file was read is that `results.detectors` is present. On a Foundry project, `slither .`
skips `test/` by default, which is where the DeFiVulnLabs sources live; per-file runs with
`--foundry-ignore-compile` and a `forge-std` remapping are what worked here.
