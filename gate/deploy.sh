#!/usr/bin/env bash
#
# Deploy the gate to Base, and write down what it found.
#
#   bash gate/deploy.sh            # mainnet
#   bash gate/deploy.sh sepolia    # Base Sepolia
#
# The key is read from ~/.config/clearance-gate/wallet.env, which set-wallet.sh wrote
# with echo off. It is exported for forge and never printed. The address is derived
# first and shown, so the operator can see which wallet is about to spend before it
# does.
set -euo pipefail

NETWORK="${1:-mainnet}"
cd "$(dirname "$0")"

KEY_FILE="$HOME/.config/clearance-gate/wallet.env"
[ -f "$KEY_FILE" ] || { echo "no key at $KEY_FILE - run gate/set-wallet.sh first"; exit 2; }

KEY="$(grep -oE '0x[0-9a-fA-F]{64}' "$KEY_FILE" | head -1)"
[ -n "$KEY" ] || { echo "$KEY_FILE holds no key"; exit 2; }

export PRIVATE_KEY="$KEY"
OPERATOR="$(cast wallet address --private-key "$KEY")"
unset KEY

case "$NETWORK" in
  mainnet) RPC="https://mainnet.base.org";  CHAIN=8453 ;;
  sepolia) RPC="https://sepolia.base.org";  CHAIN=84532 ;;
  *) echo "unknown network: $NETWORK"; exit 2 ;;
esac

# The registry is at the same address on every chain ERC-8004 lists.
REGISTRY="0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"
# USDC on Base. On Sepolia the test token differs and is passed in.
USDC="${USDC_ADDRESS:-0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913}"
TREASURY="${TREASURY_ADDRESS:-$OPERATOR}"

echo "network:  $NETWORK (chain $CHAIN)"
echo "operator: $OPERATOR"
echo "registry: $REGISTRY"
echo "asset:    $USDC"
echo "treasury: $TREASURY"
echo ""

BALANCE="$(cast balance "$OPERATOR" --rpc-url "$RPC" 2>/dev/null || echo 0)"
echo "balance:  $BALANCE wei"
echo ""

# --json comes before --constructor-args: that flag is variadic and swallows whatever
# follows it, which turns --json into a fourth constructor argument.
forge create src/ClearanceGate.sol:ClearanceGate \
  --rpc-url "$RPC" \
  --private-key "$PRIVATE_KEY" \
  --broadcast \
  --json \
  --constructor-args "$REGISTRY" "$TREASURY" "$USDC" > "deployment.$NETWORK.json.raw"

python3 - "$NETWORK" <<'PY'
import json, sys, datetime
net = sys.argv[1]
raw = json.load(open(f"deployment.{net}.json.raw"))
record = {
    "network": net,
    "contract": raw["deployedTo"],
    "operator": raw["deployer"],
    "registry": "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
    "transactionHash": raw["transactionHash"],
    "deployedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
}
json.dump(record, open(f"deployment.{net}.json", "w"), indent=2)
open(f"deployment.{net}.json", "a").write("\n")
print("deployed:", record["contract"])
print("tx:      ", record["transactionHash"])
PY

rm -f "deployment.$NETWORK.json.raw"
echo ""
echo "recorded in gate/deployment.$NETWORK.json"
