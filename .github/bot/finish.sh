#!/usr/bin/env bash
# Checks the fix bot's change and either opens a pull request or reports back on the issue.
# Run it in a clean checkout of the default branch, never in the folder the bot worked in.
# Usage: finish.sh <issue-number> <change.patch> <result.md>
# Needs the GitHub CLI (gh) and push access.
# Optional: PUSH_URL (a remote URL with credentials, used by the GitHub workflow),
#           TESTS (passed, failed or none: what the separate test job found).
set -euo pipefail
issue="$1"
patch="$2"
result_file="$3"
base="${BASE_BRANCH:-main}"
branch="bot/issue-$issue"
git() { command git -c core.hooksPath=/dev/null "$@"; }

comment() { gh issue comment "$issue" --body "$1" >/dev/null; }
label() { gh issue edit "$issue" --add-label "$1" >/dev/null; }

if [[ ! -s "$result_file" ]]; then
  comment "The fix bot stopped without a result, so nothing was changed. It will try again if the \`bot-fix\` label is added."
  label needs-look
  exit 0
fi

first_line="$(head -n1 "$result_file" | tr -d '\r')"
notes="$(tail -n +2 "$result_file" | sed '/./,$!d' | sed 's/@/(at)/g' | head -c 3000)"

case "$first_line" in
  "RESULT: fixed") ;;
  "RESULT: duplicate #"*)
    dup="${first_line#RESULT: duplicate #}"
    if [[ "$dup" =~ ^[0-9]+$ && "$dup" != "$issue" ]] && gh issue view "$dup" >/dev/null 2>&1; then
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

if [[ ! -s "$patch" ]]; then
  comment "The bot said it fixed this but changed no files, so nothing was opened."
  label needs-look
  exit 0
fi

reject() {
  git reset -q --hard
  git clean -qfd
  comment "The bot made a change but it was thrown away, because $1. Nothing was opened."
  label needs-look
  exit 0
}

# git apply refuses paths inside .git or outside the repository.
if ! git apply --index --whitespace=nowarn "$patch" 2>/dev/null; then
  reject "it couldn't be applied cleanly"
fi

# Safety checks on what the bot changed. Any failure means no pull request.
files="$(git diff --cached --name-only)"
blocked="$(echo "$files" | grep -E '^\.github/|(^|/)CLAUDE\.md$|\.(jks|keystore|p12|pem|key)$|(^|/)\.env|local\.properties$|(^|/)package(-lock)?\.json$|build\.gradle|gradle\.properties|AndroidManifest\.xml$|capacitor\.config\.json$|google-services\.json$|(^|/)firebase\.json$|(^|/)\.firebaserc$|(^|/)wrangler\.toml$|(^|/)\.git(attributes|modules)$' || true)"
odd_modes="$(git diff --cached --summary | grep -E 'mode (120000|160000)' || true)"
# A web address counts as new only if the changed lines didn't already have it,
# because some files keep a whole app on one long line.
links_in() { git diff --cached --unified=0 | grep -E "^$1" | grep -vE '^(\+\+\+|---) ' | grep -Eio 'https?://[^"'"'"' )<>]+' | sort -u || true; }
new_links="$(comm -23 <(links_in '\+') <(links_in '-'))"
# Network calls built from pieces (like "ht"+"tps://") get past the address check,
# so a fix may not add any more fetch, XMLHttpRequest, sendBeacon, WebSocket,
# EventSource or importScripts calls than the changed lines already had.
net_count() { git diff --cached --unified=0 | grep -E "^$1" | grep -vE '^(\+\+\+|---) ' | grep -oE "$2" | wc -l || true; }
new_net=""
for api in 'fetch[[:space:]]*\(' 'XMLHttpRequest' 'sendBeacon' 'WebSocket' 'EventSource' 'importScripts'; do
  if [[ "$(net_count '\+' "$api")" -gt "$(net_count '-' "$api")" ]]; then
    new_net="$new_net ${api%%\[*}"
  fi
done
size="$(git diff --cached --numstat | awk '{s+=$1+$2} END {print s+0}')"
# Encoded code (like an app stored as base64) can't be read by these checks, so it can't change.
encoded="$(git diff --cached --unified=0 | grep -E '^[-+]' | grep -vE '^(\+\+\+|---) ' | grep -cE '[A-Za-z0-9+/]{1000,}' || true)"

[[ -n "$blocked" ]] && reject "it touched files the bot may not change: $(echo "$blocked" | tr '\n' ' ')"
[[ -n "$odd_modes" ]] && reject "it added a link to another file or folder"
[[ "$encoded" -gt 0 ]] && reject "it changed encoded code that the checks can't read"
[[ -n "$new_links" ]] && reject "it added web addresses, and new network calls need Derek's OK: $(echo "$new_links" | tr '\n' ' ')"
[[ -n "$new_net" ]] && reject "it added a network call ($new_net ), and new network calls need Derek's OK"
[[ "$size" -gt "${MAX_CHANGED_LINES:-400}" ]] && reject "it changed $size lines, more than a small fix should"

case "${TESTS:-none}" in
  passed) tests="Tests passed."; test_label="" ;;
  failed) tests="Tests failed. This fix is left out of the weekly bundle."; test_label="tests-failed" ;;
  *) tests="No tests were run for this fix."; test_label="" ;;
esac

# The issue title is the reporter's text: keep it short and drop # so it can't close other issues.
title="$(gh issue view "$issue" --json title --jq .title | sed 's/^\[[^]]*\] *//' | tr -d '#\r\n' | cut -c1-60)"
git checkout -q -B "$branch"
git -c user.name="victis-fix-bot" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
  commit -q -m "Fix #$issue: $title"
if [[ -n "${PUSH_URL:-}" ]]; then
  git push -q --force "$PUSH_URL" "HEAD:refs/heads/$branch"
else
  git push -q --force origin "HEAD:refs/heads/$branch"
fi

body="$(printf 'Fixes #%s\n\n%s\n\n%s\n\nWritten by the fix bot. It goes out in the next weekly fixes pull request unless you close this one.\n' "$issue" "$notes" "$tests")"
labels="bot-fix-pr${test_label:+,$test_label}"
if gh pr view "$branch" --json state --jq .state 2>/dev/null | grep -q OPEN; then
  gh pr edit "$branch" --body "$body" --add-label "$labels" >/dev/null
  [[ -z "$test_label" ]] && gh pr edit "$branch" --remove-label tests-failed >/dev/null 2>&1 || true
else
  gh pr create --base "$base" --head "$branch" --title "Fix #$issue: $title" --body "$body" --label "$labels" >/dev/null
fi
label bot-fixed
