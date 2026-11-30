#!/bin/bash
# Re-import the testnet account key with an EMPTY password.
#
# Why: an encrypted keystore asks for its password on every signing operation,
# and a demo run needs six to eight signatures. With an empty password the key is
# stored unencrypted and no prompt appears at all.
#
# This is a TESTNET key holding no value. Do NOT do this with a mainnet key.
#
# When the import asks for a password, just press Enter.

set -e
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
CC="$HOME/Projects/concordium-tools/cc"
EXPORT=$(ls keys/*.export | head -1)

if [ -z "$EXPORT" ]; then
  echo "No .export file found in keys/. Export the account key from the wallet first." >&2
  exit 1
fi

echo "Dropping the existing account entry (the encrypted one)..."
$CC config account remove clearance 2>/dev/null || echo "  (nothing to remove)"

echo
echo "Importing $EXPORT"
echo ">>> WHEN IT ASKS FOR A PASSWORD, PRESS ENTER AND LEAVE IT EMPTY <<<"
echo

$CC config account import "$EXPORT" --name clearance

echo
echo "Done. Signing operations will no longer ask for a password."
