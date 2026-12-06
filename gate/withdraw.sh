#!/bin/bash
# Withdraw an agent's wallet from the ERC-8004 identity registry, reproducibly.
#
#   bash gate/withdraw.sh [agentId] [forkBlock]
#
# The case turns on one transition: the registry names an address an agent is paid at, and
# later it names zero. The refusal verdict records that second state. What was missing was
# the step in between - the withdrawal was done by hand once, so a reader could check the
# outcome but not reproduce the transition that produced it.
#
# This runs it on a fork of Base, so it needs no key and no funds. It impersonates the
# agent's owner on the local fork and calls unsetAgentWallet, which is the only withdrawal
# the registry has: there is no revoke call, and no status byte. The wallet simply stops
# naming an address, and that absence is the whole of the state change.
#
# Nothing here touches mainnet. The fork is local and dies with the script.

set -euo pipefail

AGENT="${1:-1}"
FORK_BLOCK="${2:-}"
RPC="http://127.0.0.1:8546"
REGISTRY="0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"
BASE_RPC="${BASE_RPC_URL:-https://mainnet.base.org}"

command -v anvil >/dev/null || { echo "anvil not on PATH" >&2; exit 1; }

cleanup() { [ -n "${ANVIL_PID:-}" ] && kill "$ANVIL_PID" 2>/dev/null || true; }
trap cleanup EXIT

echo "forking Base${FORK_BLOCK:+ at block $FORK_BLOCK}..."
if [ -n "$FORK_BLOCK" ]; then
  anvil --fork-url "$BASE_RPC" --fork-block-number "$FORK_BLOCK" --port 8546 --silent &
else
  anvil --fork-url "$BASE_RPC" --port 8546 --silent &
fi
ANVIL_PID=$!
for _ in $(seq 1 60); do cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 && break; sleep 0.5; done

CHAIN=$(cast chain-id --rpc-url "$RPC")
[ "$CHAIN" = "8453" ] || { echo "expected chain 8453, got $CHAIN" >&2; exit 1; }

OWNER=$(cast call --rpc-url "$RPC" "$REGISTRY" 'ownerOf(uint256)(address)' "$AGENT")
BEFORE=$(cast call --rpc-url "$RPC" "$REGISTRY" 'getAgentWallet(uint256)(address)' "$AGENT")

echo "chain:     $CHAIN"
echo "registry:  $REGISTRY"
echo "agent:     $AGENT"
echo "owner:     $OWNER"
echo "wallet:    $BEFORE"

if [ "$(echo "$BEFORE" | tr 'A-Z' 'a-z')" = "0x0000000000000000000000000000000000000000" ]; then
  echo
  echo "the wallet is already cleared at this block; nothing to withdraw."
  echo "pick a fork block before the withdrawal, or another agent."
  exit 0
fi

# The owner's signature is not needed on a local fork: impersonating the account is the
# point of forking, and it is what lets a reader run this without holding anything.
cast rpc --rpc-url "$RPC" anvil_impersonateAccount "$OWNER" >/dev/null
cast rpc --rpc-url "$RPC" anvil_setBalance "$OWNER" 0xDE0B6B3A7640000 >/dev/null

echo
echo "calling unsetAgentWallet($AGENT) as the owner..."
TX=$(cast send --rpc-url "$RPC" --unlocked --from "$OWNER" "$REGISTRY" \
  'unsetAgentWallet(uint256)' "$AGENT" --json | python3 -c "import json,sys; print(json.load(sys.stdin)['transactionHash'])")

AFTER=$(cast call --rpc-url "$RPC" "$REGISTRY" 'getAgentWallet(uint256)(address)' "$AGENT")

echo
echo "transaction: $TX"
echo "wallet:      $BEFORE"
echo "         ->  $AFTER"

if [ "$(echo "$AFTER" | tr 'A-Z' 'a-z')" = "0x0000000000000000000000000000000000000000" ]; then
  echo
  echo "withdrawn. The registry names no address for this agent any more, and that absence"
  echo "is the state a refusal verdict binds: the wallet value at the block it read."
else
  echo
  echo "the wallet did not clear; the call did not do what this script claims." >&2
  exit 1
fi
