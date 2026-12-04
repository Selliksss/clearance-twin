#!/usr/bin/env bash
# Put a Hedera key on disk without it touching the shell history or the screen.
#
#   bash ~/Projects/clearance-hedera/set-wallet.sh
#
# The key is read with echo off, written to a file only the owner can read, and
# never printed. Nothing here ends up in ~/.zsh_history, because the value is typed
# at a prompt rather than passed as an argument.
set -euo pipefail

DIR="${HOME}/.config/hedera-testnet"
FILE="${DIR}/wallet.json"

mkdir -p "$DIR"
chmod 700 "$DIR"

if [ -f "$FILE" ]; then
  printf 'A wallet is already at %s\n' "$FILE"
  read -r -p "Overwrite it? [y/N] " yn
  case "$yn" in
    [yY]*) ;;
    *) echo "Left alone."; exit 0 ;;
  esac
fi

printf '\nAccount id, as the portal shows it (e.g. 0.0.1234567): '
read -r ACCOUNT

printf 'Private key (hidden while you paste, then press Enter): '
read -r -s KEY
printf '\n'

if [ -z "$ACCOUNT" ] || [ -z "$KEY" ]; then
  echo "Both are needed. Nothing written."
  exit 1
fi

# A quick shape check, so a truncated paste is caught here rather than at the network.
case "$KEY" in
  302e*|3030*) : ;;  # DER, which is what the portal hands out
  *) printf 'Note: the portal key normally starts with 302e or 3030. Yours starts with %s.\n' "${KEY:0:4}" ;;
esac

umask 077
cat > "$FILE" <<JSON
{
  "account_id": "${ACCOUNT}",
  "private_key": "${KEY}"
}
JSON
chmod 600 "$FILE"
unset KEY ACCOUNT

echo
echo "Written to $FILE (mode 600)."
echo "The key was not printed and is not in the shell history."
echo
echo "Check it reads back without showing the secret:"
echo "  python3 -c \"import json;d=json.load(open('$FILE'));print('account:',d['account_id']);print('key:',len(d['private_key']),'chars, starts',d['private_key'][:4])\""
