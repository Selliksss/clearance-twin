# The gate

A payable endpoint whose payment condition is a live read of the [ERC-8004](https://github.com/erc-8004/erc-8004-contracts)
identity registry, and whose payee is whatever that registry names.

Part 3 of the window build. The design is in [`../DESIGN-WINDOW-BUILD.md`](../DESIGN-WINDOW-BUILD.md).

## The problem it closes

ERC-8004 has **no revoke call and no status byte.** An agent leaves the registry in one
of two ways: `unsetAgentWallet(agentId)`, which clears its wallet to zero, or a transfer
of the agent NFT, which clears it as a side effect. Neither leaves an event a later
reader can look for. An endpoint that pays a cached address, or an event, or the
caller's own claim, keeps paying an agent that has already withdrawn - and when someone
asks months later what the registry said at the moment of payment, there is nothing to
point at.

## What it does about it

- **The caller cannot choose the payee.** `pay(uint256 agentId, uint256 amount)` takes no
  address. The gate reads `getAgentWallet(agentId)` itself and pays what comes back.
- **A cleared wallet is refused**, and the refusal is a verdict rather than a revert, so
  the attempt is on the record either way.
- **Every verdict carries the value read and the block it was read at.** Not the
  conclusion, the fact.
- **An offline verifier reproduces any verdict from the chain alone**, re-reading the
  registry *at the block the verdict names* rather than at `latest`. A registry that has
  changed since does not change what it said then.

## Deployed

| | |
|---|---|
| Gate, Base mainnet | `0x06504d0C215027876f9B87468e7F1CE34389a419` |
| Live endpoint | `https://gate.95-179-249-64.sslip.io` |

The verdict record a caller gets back carries `agentWallet`: the registry's answer for that
agent **at the block the payment landed in**, either the address it is paid at or zero once
withdrawn, alongside the payment it gated (`transactionHash`, `price`) and the block it was
read at (`blockNumber`). That is the whole point of returning it - a payer re-checks that
moment later without trusting this server and without re-reading a registry that has since
changed. `verify.mjs` does exactly that re-check, offline.

Both records in `verdicts/` carry `agentWallet` and name the server that wrote them by the
hash of its source, so the code that produced a verdict can be checked out rather than
guessed at. `verify.mjs` also reads a `payTo` field, because two earlier records carried
that name and refusing a real record over a naming change would be refusing evidence.

### The withdrawal

```sh
bash gate/withdraw.sh 1        # or another agent id, or a fork block
```

The case turns on one transition: the registry names an address, and later it names zero.
The refusal verdict records the second state. This runs the step in between - the one that
was done by hand once - on a fork of Base, impersonating the agent's owner, so it needs no
key and no funds. It calls `unsetAgentWallet`, which is the only withdrawal the registry
has: no revoke call, no status byte, just an address that stops being named.
| Registry it reads | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` |
| Asset | USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| Deployed | 2026-12-05 |

The wiring is immutable and readable, so none of the above has to be taken on trust:

```sh
cast call --rpc-url https://mainnet.base.org 0x06504d0C215027876f9B87468e7F1CE34389a419 'registry()(address)'
cast call --rpc-url https://mainnet.base.org 0x06504d0C215027876f9B87468e7F1CE34389a419 'walletOf(uint256)(address)' 3
```

## The two live records, on mainnet

```
acceptance  0xd2ed977092d114dc5b02a7db44ac660a3f457ecbe8e299c6397cbe9e611f1d98
            block 66911968   agent 1   Accepted
refusal     0x64180e98aa43efcb643aeca17a9cb2dc451457d250ea3b58d869eaad81b33441
            block 66912053   agent 3   WalletCleared
```

Reproduce either:

```sh
node gate/verify.mjs gate/verdicts/0xd2ed977092d114dc5b02a7db44ac660a3f457ecbe8e299c6397cbe9e611f1d98-1-66911968.json
node gate/verify.mjs gate/verdicts/0x64180e98aa43efcb643aeca17a9cb2dc451457d250ea3b58d869eaad81b33441-3-66912053.json
```

The verifier contacts the chain and nothing else. It checks the record's hash, the
transaction, the block, the registry **at that block**, and the gate's own event, and
reports the five separately - because the record worth having a verifier for is the one
that passes the first and fails the third.

## Running it

```sh
forge test                                    # 14 tests, 3 against the live Base registry
forge test --match-contract GateOnBaseFork    # with BASE_RPC_URL set

node gate/server.mjs --port 8402 --contract 0x06504d0C215027876f9B87468e7F1CE34389a419
curl 'http://127.0.0.1:8402/resource?agentId=1'      # 402, with the price
```

Or against the deployed one, which is the same code:

```sh
curl 'https://gate.95-179-249-64.sslip.io/resource?agentId=1'   # 402
```

The endpoint is public and unauthenticated on purpose: the payment condition is a live
read of a registry anyone can read, so there is nothing to log in to. It holds no keys
and does not sign settlements - the gate contract does the moving.

## What this does not do

- **It does not run a facilitator** and does not sign settlements. The gate contract does
  the moving.
- **It is not hardened for multi-tenant hosting**, holds no keys, and has no database.
- **It checks one condition.** The registry naming a wallet is necessary, not sufficient:
  it says nothing about whether the agent will do what it is paid for.
- **The `pay` path requires the gate to hold the asset.** It is funded first and paid out
  second, so a transfer cannot fail halfway through a payment the verdict already
  announced as accepted.

## Files

| | |
|---|---|
| `src/ClearanceGate.sol` | the contract |
| `test/ClearanceGate.t.sol` | 9 tests against a registry the test controls |
| `test/GateOnBase.fork.t.sol` | 3 tests against the registry actually deployed on Base |
| `test/Verify.t.sol` | 2 tests pinning the verifier's constants to the contract |
| `server.mjs` | the gated endpoint |
| `verify.mjs` | the offline verifier |
| `deploy.sh` | deploy, reading the key without printing it |
| `set-wallet.sh` | put the key on disk once, echo off |
