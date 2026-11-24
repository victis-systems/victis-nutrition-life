#!/usr/bin/env bash
# Checks the fix bot's change and either opens a pull request or reports back on the issue.
# Usage: finish.sh <issue-number>. Needs the GitHub CLI (gh) and push access.
# Optional: PUSH_URL (a remote URL with credentials, used by the GitHub workflow).
set -euo pipefail
issue="$1"
base="${BASE_BRANCH:-main}"
branch="bot/issue-$issue"
result_file=".bot-input/result.md"

comment() { gh issue comment "$issue" --body "$1" >/dev/null; }
label() { gh issue edit "$issue" --add-label "$1" >/dev/null; }

if [[ ! -s "$result_file" ]]; then
  comment "The fix bot stopped without a result, so nothing was changed. It will try again if the \`bot-fix\` label is added."
  label needs-look
  exit 0
fi

first_line="$(head -n1 "$result_file" | tr -d '\r')"
notes="$(tail -n +2 "$result_file" | sed '/./,$!d')"
changed="$(git status --porcelain --untracked-files=all | grep -v ' \.bot-input/' || true)"

case "$first_line" in
  "RESULT: fixed") ;;
  "RESULT: duplicate #"*)
    dup="${first_line#RESULT: duplicate #}"
    if [[ "$dup" =~ ^[0-9]+$ ]] && gh issue view "$dup" >/dev/null 2>&1; then
      comment "This looks like the same problem as #$dup, so the bot closed it. Reopen it if it's different."
      gh issue close "$issue" --reason "not planned" >/dev/null
      label duplicate
    else
      comment "The bot thought this was a duplicate but couldn't name the other report, so it left it open."
      label needs-look
    fi
    exit 0 ;;
  "RESULT: not-a-bug")
    comment "The bot read this as something other than a bug, so it closed it. Reopen it if that's wrong.

$notes"
    gh issue close "$issue" --reason "not planned" >/dev/null
    label bot-closed
    exit 0 ;;
  *)
    comment "The bot couldn't fix this one on its own, so it changed nothing.

$notes"
    label needs-look
    exit 0 ;;
esac

if [[ -z "$changed" ]]; then
  comment "The bot said it fixed this but changed no files, so nothing was opened."
  label needs-look
  exit 0
fi

# Safety checks on what the bot changed. Any failure means no pull request.
files="$(git status --porcelain --untracked-files=all | grep -v ' \.bot-input/' | sed 's/^...//' | sed 's/.* -> //')"
blocked="$(echo "$files" | grep -E '^\.github/|(^|/)CLAUDE\.md$|\.(jks|keystore|p12|pem|key)$|(^|/)\.env|local\.properties$|(^|/)package(-lock)?\.json$|build\.gradle|gradle\.properties|AndroidManifest\.xml$|capacitor\.config\.json$' || true)"
git add -A
added="$(git diff --cached --unified=0 | grep -E '^\+[^+]' || true)"
new_links="$(echo "$added" | grep -Eio 'https?://[^"'"'"' )<>]+' | sort -u || true)"
size="$(git diff --cached --numstat | awk '{s+=$1+$2} END {print s+0}')"

problem=""
[[ -n "$blocked" ]] && problem="it touched files the bot may not change: $(echo "$blocked" | tr '\n' ' ')"
[[ -z "$problem" && -n "$new_links" ]] && problem="it added web addresses, and new network calls need Derek's OK: $(echo "$new_links" | tr '\n' ' ')"
[[ -z "$problem" && "$size" -gt "${MAX_CHANGED_LINES:-400}" ]] && problem="it changed $size lines, more than a small fix should"

if [[ -n "$problem" ]]; then
  git reset -q
  comment "The bot made a change but it was thrown away, because $problem. Nothing was opened."
  label needs-look
  exit 0
fi

# Run the tests if the repository has them. No secrets are available here.
tests="No tests in this repository yet."
test_label=""
if [[ -f package.json ]] && node -e 'process.exit(require("./package.json").scripts?.test ? 0 : 1)' 2>/dev/null; then
  if (npm ci --ignore-scripts >/dev/null 2>&1 || npm install --ignore-scripts >/dev/null 2>&1) && npm test >/tmp/bot-tests.log 2>&1; then
    tests="Tests passed."
  else
    tests="Tests failed. This fix is left out of the weekly bundle."
    test_label="tests-failed"
  fi
fi

title="$(gh issue view "$issue" --json title --jq .title | sed 's/^\[[^]]*\] *//' | cut -c1-60)"
git config user.name "victis-fix-bot"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git checkout -q -B "$branch"
git commit -q -m "Fix #$issue: $title"
if [[ -n "${PUSH_URL:-}" ]]; then
  git push -q --force "$PUSH_URL" "HEAD:refs/heads/$branch"
else
  git push -q --force origin "HEAD:refs/heads/$branch"
fi

body="$(printf 'Fixes #%s\n\n%s\n\n%s\n\nWritten by the fix bot. It goes out in the next weekly fixes pull request unless you close this one.\n' "$issue" "$notes" "$tests")"
labels="bot-fix-pr${test_label:+,$test_label}"
if gh pr view "$branch" --json state --jq .state 2>/dev/null | grep -q OPEN; then
  gh pr edit "$branch" --body "$body" --add-label "$labels" >/dev/null
else
  gh pr create --base "$base" --head "$branch" --title "Fix #$issue: $title" --body "$body" --label "$labels" >/dev/null
fi
label bot-fixed
