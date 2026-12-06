#!/usr/bin/env bash
#
# Bring up the frozen case: a chain, the token, and the reference endpoint.
#
#   bash freeze/setup.sh            # local anvil, a test token
#   bash freeze/setup.sh --base     # a fork of Base mainnet, real USDC, the real registry
#
# The local mode is the default because it needs nothing and holds nothing. The Base mode
# exists because the case is about the ERC-8004 registry on Base, and a case that cannot be
# run on the chain it is about is a case the other side cannot check.
#
# Neither mode touches a public network in a way that spends anything: the fork reads
# Base and writes only to the local node. No account, no key with value, no real funds.
#
# Leaves running: anvil on 8545, the endpoint on 8500. Writes freeze/records/setup.json
# with the addresses and, in Base mode, the block the fork was pinned to - without that
# block the fork cannot be recreated and the settlements cannot be re-checked.
set -euo pipefail
cd "$(dirname "$0")"

MODE="local"
[ "${1:-}" = "--base" ] && MODE="base"

RPC=http://127.0.0.1:8545
# anvil's first two accounts. Printed in every anvil banner, funded with nothing of value.
OPERATOR_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
OPERATOR=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
AGENT=0x70997970C51812dc3A010C7d01b50e0d17dc79C8

# Base mainnet, and the two addresses the standard actually lives at.
BASE_RPC="${BASE_RPC:-https://mainnet.base.org}"
USDC=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
GATE=0x06504d0C215027876f9B87468e7F1CE34389a419
# Slot 9 of USDC on Base holds balances. Verified rather than assumed: the gate holds
# 990000, and cast index address <gate> 9 reads exactly that. Dealing through this slot
# is how the agent gets funded without a whale to impersonate.
USDC_BALANCE_SLOT=9

mkdir -p records

if [ "$MODE" = "base" ]; then
  FORK_BLOCK="${FORK_BLOCK:-$(cast block-number --rpc-url "$BASE_RPC")}"
  echo "forking Base at block $FORK_BLOCK..."
  if ! cast chain-id --rpc-url "$RPC" >/dev/null 2>&1; then
    anvil --fork-url "$BASE_RPC" --fork-block-number "$FORK_BLOCK" --silent \
      > records/anvil.log 2>&1 &
    echo $! > records/anvil.pid
    for _ in $(seq 1 60); do
      cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 && break
      sleep 0.5
    done
  fi
  CHAIN_ID=$(cast chain-id --rpc-url "$RPC")
  if [ "$CHAIN_ID" != "8453" ]; then
    echo "expected chain 8453 (Base), got $CHAIN_ID - the fork did not come up" >&2
    exit 1
  fi
  echo "chain:    $CHAIN_ID (Base fork at $FORK_BLOCK)"

  # Anvil's default accounts cannot be the agent on Base, and neither can any other anvil
  # account. All six carry the *same* EIP-7702 delegation on Base mainnet - `cast code`
  # returns `0xef01008a67b5020ee254ef48e3b6a04927f39baf7e408a`, a delegation designator,
  # so the account has code. USDC's transferWithAuthorization refuses an authorization from
  # such an account with "FiatTokenV2: invalid signature" - the exact message a wrong
  # signature gets, which sends you looking at your EIP-712 domain for an hour. The domain
  # is fine. The account is a contract.
  #
  # So the agent key is derived from a string that is not anvil's, and the address is
  # checked for code rather than assumed to be clean.
  BASE_AGENT_KEY=$(cast keccak "clearance-freeze-base-agent")
  BASE_AGENT=$(cast wallet address --private-key "$BASE_AGENT_KEY")
  AGENT_CODE=$(cast code --rpc-url "$RPC" "$BASE_AGENT")
  if [ "$AGENT_CODE" != "0x" ] && [ -n "$AGENT_CODE" ]; then
    echo "the base agent $BASE_AGENT has code; it cannot sign an EIP-3009 authorization" >&2
    exit 1
  fi
  AGENT="$BASE_AGENT"
  echo "agent:    $AGENT (not an anvil account, no EIP-7702 delegation)"
else
  if ! cast chain-id --rpc-url "$RPC" >/dev/null 2>&1; then
    echo "starting anvil..."
    anvil --silent > records/anvil.log 2>&1 &
    echo $! > records/anvil.pid
    for _ in $(seq 1 40); do
      cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 && break
      sleep 0.3
    done
  fi
  echo "chain:    $(cast chain-id --rpc-url "$RPC")"
fi

if [ "$MODE" = "base" ]; then
  TOKEN="$USDC"
  echo "token:    $TOKEN (USDC on Base, not a test token)"
  echo "funding the agent through the USDC balance slot..."
  SLOT=$(cast index address "$AGENT" "$USDC_BALANCE_SLOT")
  cast rpc --rpc-url "$RPC" anvil_setStorageAt "$TOKEN" "$SLOT" \
    "0x$(printf '%064x' 100000000)" >/dev/null
  echo "agent balance: $(cast call --rpc-url "$RPC" "$TOKEN" 'balanceOf(address)(uint256)' "$AGENT")"
else
  echo "deploying the test token..."
  export PRIVATE_KEY="$OPERATOR_KEY"
  TOKEN=$(forge create reference-endpoint/contracts/TestToken.sol:TestToken \
    --rpc-url "$RPC" --private-key "$PRIVATE_KEY" --broadcast --json \
    | python3 -c "import json,sys; print(json.load(sys.stdin)['deployedTo'])")
  echo "token:    $TOKEN"

  echo "minting 100 units to the agent..."
  cast send --rpc-url "$RPC" --private-key "$OPERATOR_KEY" \
    "$TOKEN" 'mint(address,uint256)' "$AGENT" 100000000 >/dev/null
fi

python3 - "$TOKEN" "$AGENT" "$OPERATOR" "$MODE" "${FORK_BLOCK:-}" "$GATE" "${BASE_AGENT_KEY:-}" <<'PY'
import json, sys
token, agent, operator, mode, fork_block, gate, base_agent_key = sys.argv[1:8]
record = {
    "chainId": 8453 if mode == "base" else 31337,
    "mode": mode,
    "rpc": "http://127.0.0.1:8545",
    "token": token,
    "agent": agent,
    "operator": operator,
    "payee": operator,
    "price": 1000,
    "endpoint": "http://127.0.0.1:8500",
}
if mode == "base":
    # Named so a stranger can recreate this exact chain. A fork without its block number
    # is a chain nobody can rebuild, which is the same as no chain at all.
    record["forkOf"] = "base-mainnet"
    record["forkBlock"] = int(fork_block)
    record["forkUrl"] = "https://mainnet.base.org"
    record["gate"] = gate
    record["usdcBalanceSlot"] = 9
    # The domain the authorization is signed under, read from the token rather than
    # hardcoded. USDC is a proxy and its name and version are not constants anyone should
    # write down from memory: they are read here and the harness uses what it is given.
    import subprocess
    def call(sig):
        return subprocess.run(["cast", "call", "--rpc-url", record["rpc"], token, sig],
                              capture_output=True, text=True).stdout.strip().strip('"')
    record["usdcName"] = call("name()(string)")
    record["usdcVersion"] = call("version()(string)")
    # A throwaway key for a throwaway chain. It is on a local fork, it holds nothing, and
    # the case cannot run without it: anvil's own accounts are delegated on Base and USDC
    # will not accept an authorization from them.
    record["agentKey"] = base_agent_key
json.dump(record, open("records/setup.json", "w"), indent=2)
open("records/setup.json", "a").write("\n")
PY

echo "starting the reference endpoint..."
node reference-endpoint/server.mjs --port 8500 --rpc "$RPC" --token "$TOKEN" --payee "$OPERATOR" \
  --chain "$(cast chain-id --rpc-url "$RPC")" \
  > records/endpoint.log 2>&1 &
echo $! > records/endpoint.pid
sleep 1.5

echo ""
echo "up:"
echo "  chain     $RPC"
echo "  token     $TOKEN"
echo "  endpoint  http://127.0.0.1:8500"
echo "  agent     $AGENT   (100 units)"
echo ""
echo "receipts, which are honest and empty:"
curl -s --max-time 5 http://127.0.0.1:8500/receipts
echo ""
