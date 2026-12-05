# Clearance certificates on Hedera

The badge on a claimed blockpage reads this contract live and stops showing the
moment a certificate is revoked. That is the point: the badge is not an image
somebody uploaded, it is a read of state the holder can end in one transaction.

## Deployed, and checkable without trusting this file

| | Mainnet | Testnet |
|---|---|---|
| Contract | `0.0.10977417` | `0.0.11731576` |
| Issuer | `0x3ce1682d4b047619bed311998e6c83b00802dad3` | `0xc6a279d08c4e5f19c0e4bfed463812afb559c8c4` |
| Deployed | `2026-12-05` | `2026-12-04` |
| Record | `deployment.mainnet.json` | `deployment.testnet.json` |

The badge reads the public mirror node directly, so anyone can confirm these without an
account, a key, or this repository. On mainnet, `issuer()` returns the address above and
a certificate is live; on the mirror node the contract shows the bytecode file it was
created from, which is how the deployment can be traced rather than believed.

## What is here

- `contracts/ClearanceCertificates.sol` - issue, revoke, and the read a badge makes.
- `test/ClearanceCertificates.t.sol` - 17 tests, all on a real EVM.
- `compile.mjs` - compiles with solc and prints the interface.
- `deploy.mjs` - deploys, reads the issuer back, and writes down what it found.
- `deploy-from-file.mjs` - the same, from a bytecode file that already exists on chain.
  Written after a failed first attempt; see "Cost, measured" for why it exists.
- `issue.mjs` - issues or revokes. Reads the operator key from the environment, or
  from `~/.config/voicescape-run/wallet.json`, and never prints it.
- `badge.mjs` - the live read. Needs no key and no account, which is the whole point.

## The four decisions in the contract

- **Bound to an account, not a listing.** One agent, one binding proof: a second
  issuance replaces the first rather than accumulating, so a stale badge cannot be
  held next to a fresh one.
- **Revocation is an event and a state change, in that order.** A reader watching
  the topic sees it; a reader asking the contract sees the same answer.
- **The chain carries a commitment, not the finding.** keccak256 of the report plus
  the commit the probes ran against, so the evidence stays where it was written.
- **A revocation leaves a trace.** The record is kept, because a badge that
  vanishes with no trace is indistinguishable from one never issued.

## Running it

    npm install
    node compile.mjs

    export PATH="$HOME/.foundry/bin:$PATH"
    forge test

    node deploy.mjs --network mainnet      # or --network testnet
    node issue.mjs --network mainnet --account 0.0.10969859 --finding ./report.md --commit abc1234 --version 1 --level 2
    node badge.mjs --network mainnet --account 0.0.10969859
    node issue.mjs --network mainnet --account 0.0.10969859 --revoke "fixed in 0.4.1"

## Cost, measured

Measured on mainnet, and the first estimate here was wrong in a way worth writing down.

| Step | HBAR | Note |
|---|---|---|
| File create (bytecode, 2515 bytes) | 11.18 | done once; `deploy-from-file.mjs` reuses it |
| Contract create, from a new file | 24.34 | the real figure |
| Contract create, from an existing file | 24.34 | the file is not paid for twice |
| Issue one certificate | ~0.5 | |
| Badge read | 0 | public mirror node, no key |

**A contract create costs about 24 HBAR, and a failed one costs nearly as much.** Two
things follow, and both caught us:

- **Hedera checks the maximum fee against the balance, not the actual cost.** A
  transaction whose `setMaxTransactionFee` exceeds what the payer holds is refused
  outright. The first attempt used a 40 HBAR ceiling against a 24.8 HBAR balance and
  was rejected for `INSUFFICIENT_PAYER_BALANCE` while the gas cost 22.72 anyway.
- **A rejected transaction is still charged its gas.** The attempt is not free.

So the ceiling belongs just above the real cost, not far above it, and the wallet
should hold the ceiling plus a margin. `deploy-from-file.mjs` sets 25 HBAR for this
reason. Budget **30 HBAR**: 24 to deploy, the rest to survive a retry.
