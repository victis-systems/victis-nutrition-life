#!/usr/bin/env bash
# Writes the bug report and the list of other reports into .bot-input/ for the fix bot.
# Usage: prepare.sh <issue-number>. Needs the GitHub CLI (gh), signed in or with GH_TOKEN.
set -euo pipefail
issue="$1"
mkdir -p .bot-input
exclude="$(git rev-parse --git-path info/exclude)"
mkdir -p "$(dirname "$exclude")"
grep -qxF '.bot-input/' "$exclude" 2>/dev/null || echo '.bot-input/' >> "$exclude"

gh issue view "$issue" --json number,title,body \
  --template '# Issue #{{.number}}: {{.title}}{{"\n\n"}}{{.body}}{{"\n"}}' > .bot-input/issue.md

{
  echo "# Other bug reports"
  echo
  gh issue list --label bug --state all --limit 150 --json number,title,state \
    --jq ".[] | select(.number != $issue) | \"- #\(.number) [\(.state | ascii_downcase)] \(.title)\""
} > .bot-input/other-issues.md
rm -f .bot-input/result.md
