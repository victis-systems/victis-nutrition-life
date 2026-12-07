#!/usr/bin/env bash
# Saves a clean copy of the code as it is before the fix bot runs, outside the folder the
# bot works in, so the bot's change can later be measured against it without trusting
# anything the bot could have touched.
# Usage, from the repository before the bot runs: snapshot.sh <empty-folder-outside-the-repo>
set -euo pipefail
out="$1"
mkdir -p "$out"
git archive HEAD | tar -xf - -C "$out"
cp "$(dirname "$0")/collect.sh" "$out.collect.sh"
cd "$out"
git init -q
git add -A
git -c user.name=snapshot -c user.email=snapshot@localhost.invalid commit -q -m snapshot
