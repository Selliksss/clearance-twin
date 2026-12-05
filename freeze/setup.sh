#!/usr/bin/env bash
#
# Bring up the frozen case: a local chain, the test token, and the reference endpoint.
#
# Nothing here touches a public network, holds real funds, or needs an account. That is
# the point - the case has to be runnable by whoever reads it.
#
#   bash freeze/setup.sh
#
# Leaves running: anvil on 8545, the endpoint on 8500. Writes freeze/records/setup.json
# with the addresses, so the harness does not have to guess them.
set -euo pipefail
cd "$(dirname "$0")"

RPC=http://127.0.0.1:8545
# anvil's first two accounts. Printed in every anvil banner, funded with nothing of value.
OPERATOR_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
OPERATOR=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
AGENT=0x70997970C51812dc3A010C7d01b50e0d17dc79C8

mkdir -p records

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

echo "deploying the test token..."
export PRIVATE_KEY="$OPERATOR_KEY"
TOKEN=$(forge create reference-endpoint/contracts/TestToken.sol:TestToken \
  --rpc-url "$RPC" --private-key "$PRIVATE_KEY" --broadcast --json \
  | python3 -c "import json,sys; print(json.load(sys.stdin)['deployedTo'])")
echo "token:    $TOKEN"

echo "minting 100 units to the agent..."
cast send --rpc-url "$RPC" --private-key "$OPERATOR_KEY" \
  "$TOKEN" 'mint(address,uint256)' "$AGENT" 100000000 >/dev/null

python3 - "$TOKEN" "$AGENT" "$OPERATOR" <<'PY'
import json, sys
token, agent, operator = sys.argv[1:4]
record = {
    "chainId": 31337,
    "rpc": "http://127.0.0.1:8545",
    "token": token,
    "agent": agent,
    "operator": operator,
    "payee": operator,
    "price": 1000,
    "endpoint": "http://127.0.0.1:8500",
}
json.dump(record, open("records/setup.json", "w"), indent=2)
open("records/setup.json", "a").write("\n")
PY

echo "starting the reference endpoint..."
node reference-endpoint/server.mjs --port 8500 --rpc "$RPC" --token "$TOKEN" --payee "$OPERATOR" \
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
