#!/bin/bash
# Put the gate wallet key on disk, once.
#
# The key is read with echo off, so it never appears on screen and never lands in
# shell history. Nothing here prints it, and nothing writes it anywhere except the
# file below. Run it from your own terminal.

set -euo pipefail

DIR="$HOME/.config/clearance-gate"
FILE="$DIR/wallet.env"

mkdir -p "$DIR"
chmod 700 "$DIR"

if [ -f "$FILE" ]; then
  echo "A wallet file already exists at $FILE"
  printf 'Overwrite it? [y/N] '
  read -r answer
  case "$answer" in
    [yY]*) ;;
    *) echo "Left it alone."; exit 0 ;;
  esac
fi

printf 'PRIVATE_KEY=' > "$FILE"

echo
echo "Paste the private key and press Enter."
echo "Nothing will appear as you paste. That is expected."
printf '> '
read -rs KEY
printf '\n'

# Strip surrounding whitespace and any accidental quotes.
KEY="$(printf '%s' "$KEY" | tr -d '[:space:]"'"'"'')"

case "$KEY" in
  0x*) [ ${#KEY} -eq 66 ] || { echo "That is not 66 characters (0x plus 64). Nothing written."; rm -f "$FILE"; exit 1; } ;;
  *)   [ ${#KEY} -eq 64 ] || { echo "That is not 64 characters. Nothing written."; rm -f "$FILE"; exit 1; } ;;
esac

printf '%s\n' "$KEY" >> "$FILE"
unset KEY

chmod 600 "$FILE"
echo
echo "Written. Permissions: $(stat -f '%Sp' "$FILE")"
echo "The address is derived next, and only the address is printed."
