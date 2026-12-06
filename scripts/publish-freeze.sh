#!/bin/bash
# Publish the frozen case to its own repository.
#
#   bash scripts/publish-freeze.sh            # dry run: show what would change
#   bash scripts/publish-freeze.sh --push     # copy and push
#
# The case lives in two places on purpose, and they serve different readers.
#
#   clearance-twin    the window's submission. Everything in one repository, which is what
#                     that submission requires, and the freeze case is part of it.
#   clearance-freeze  what was promised to the people who offered to re-run it: the case on
#                     its own, 83 files, so a stranger clones the test rather than a
#                     repository that happens to contain it.
#
# Two copies drift. That is not a risk, it is a certainty, and a frozen case whose copies
# disagree is worth nothing to either reader. So `freeze/` here is the only source, and
# `clearance-freeze` is generated from it by this script and never edited directly. Editing
# it directly is the one thing that breaks the arrangement; if a change belongs in the
# published copy, it belongs in `freeze/` first.
#
# The published copy gets one addition: a line at the top of its README saying where it came
# from and that it is generated, so a reader who edits it is told before they waste the
# edit. Everything else is byte-identical, and the script says so on the way out.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$HERE/freeze"
# HTTPS, not SSH: the credential that works here is the gh CLI's, and an SSH remote
# fails with "make sure you have the correct access rights" which reads like a permissions
# problem on the repository rather than the wrong transport.
REMOTE="${FREEZE_REMOTE:-https://github.com/Selliksss/clearance-freeze.git}"
PUSH=false
[ "${1:-}" = "--push" ] && PUSH=true

[ -d "$SRC" ] || { echo "no freeze/ next to this script" >&2; exit 1; }

# The verdict verifier exists in two places: gate/verify.mjs, where it was written, and
# freeze/verdicts/verify.mjs, so the published case carries its own. Two copies drift, so
# this refuses to publish a case whose copy no longer matches the original. The reader who
# runs it from the published repository is checking the same code the author did.
if ! cmp -s "$HERE/gate/verify.mjs" "$SRC/verdicts/verify.mjs"; then
  echo "freeze/verdicts/verify.mjs has drifted from gate/verify.mjs." >&2
  echo "Copy gate/verify.mjs over it, then publish:" >&2
  echo "  cp gate/verify.mjs freeze/verdicts/verify.mjs" >&2
  exit 1
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Tracked files only, and never node_modules: the published copy is the case, not the
# build tree.
cd "$HERE"
git ls-files freeze/ | grep -v node_modules | while read -r f; do
  rel="${f#freeze/}"
  mkdir -p "$WORK/$(dirname "$rel")"
  cp "$f" "$WORK/$rel"
done

# The one difference between the copies, and it is a note rather than a change: the reader
# of the published copy should know it is generated before they edit it.
python3 - "$WORK/README.md" <<'PY'
import sys
p = sys.argv[1]
text = open(p).read()
note = (
    "> This is the published copy of the case, generated from `freeze/` in\n"
    "> `github.com/Selliksss/clearance-twin` by `scripts/publish-freeze.sh`. It exists so a\n"
    "> stranger can clone the test on its own rather than a repository that contains it.\n"
    "> **Edit `freeze/` there, not here** - a change made here is lost on the next publish.\n"
    "\n"
)
open(p, "w").write(note + text)
PY

cd "$WORK"
git init -q
git config user.email "277231264+Selliksss@users.noreply.github.com"
git config user.name "Selliksss"
git add -A
git commit -q -m "Publish the frozen case from clearance-twin"

if [ "$PUSH" = false ]; then
  echo "dry run. would publish $(git ls-files | wc -l | tr -d ' ') files:"
  git ls-files | sed 's/^/  /' | head -20
  echo "  ..."
  echo
  echo "re-run with --push to send it."
  exit 0
fi

git remote add origin "$REMOTE"
git push -q --force origin HEAD:main
echo "published $(git ls-files | wc -l | tr -d ' ') files to $REMOTE"
