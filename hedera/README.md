# Clearance certificates on Hedera

The badge on a claimed blockpage reads this contract live and stops showing the
moment a certificate is revoked. That is the point: the badge is not an image
somebody uploaded, it is a read of state the holder can end in one transaction.

## What is here

- `contracts/ClearanceCertificates.sol` - issue, revoke, and the read a badge makes.
- `test/ClearanceCertificates.t.sol` - 17 tests, all on a real EVM.
- `compile.mjs` - compiles with solc and prints the interface.
- `deploy.mjs` - deploys, reads the issuer back, and writes down what it found.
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

A contract creation on Hedera mainnet needs more than the 3.63 HBAR that was in the
wallet: the first attempt came back `INSUFFICIENT_PAYER_BALANCE`. Budget roughly
25-30 HBAR, which is storage as well as gas.
