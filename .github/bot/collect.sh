#!/usr/bin/env bash
# Turns what the fix bot left in its folder into a patch file plus its result, using the
# clean copy from snapshot.sh. Git runs only in that clean copy, so nothing the bot wrote
# into its own folder's .git can run here.
# Usage: <snapshot-folder>.collect.sh <bot-folder> <snapshot-folder> <output-folder>
set -euo pipefail
work="$1"
snap="$2"
out="$3"
mkdir -p "$out"
if [[ -f "$work/.bot-input/result.md" && ! -L "$work/.bot-input/result.md" ]]; then
  head -c 20000 "$work/.bot-input/result.md" > "$out/result.md"
fi
# Replace the clean copy's files with the bot's, leaving out .git and .bot-input.
find "$snap" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
(cd "$work" && tar -cf - --exclude=./.git --exclude=./.bot-input .) | tar -xf - -C "$snap"
git -C "$snap" -c core.hooksPath=/dev/null add -A
git -C "$snap" -c core.hooksPath=/dev/null diff --cached --binary > "$out/change.patch"
