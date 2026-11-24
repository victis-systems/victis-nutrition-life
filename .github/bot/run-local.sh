#!/usr/bin/env bash
# Runs the fix bot on your own computer with Claude Code, instead of in GitHub Actions.
# It uses whatever Claude Code is signed in with (your Claude plan or an API key), so the
# repository needs no ANTHROPIC_API_KEY secret for this path.
#
# Needs: git, the GitHub CLI (gh, signed in), and Claude Code (claude, signed in).
# Usage, from anywhere inside a clone of this repository:
#   .github/bot/run-local.sh            # every open report the bot hasn't tried yet
#   .github/bot/run-local.sh 12 15      # just these issues
# Each issue is worked in a separate temporary copy, so your own checkout isn't touched.
set -euo pipefail

for tool in git gh claude; do
  command -v "$tool" >/dev/null || { echo "Needs $tool on the PATH." >&2; exit 1; }
done

root="$(git rev-parse --show-toplevel)"
cd "$root"
git fetch -q origin
base="$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)"
max="${MAX_ISSUES:-5}"

bash .github/bot/labels.sh

if [[ $# -gt 0 ]]; then
  issues=("$@")
else
  issues=()
  while read -r n; do
    [[ -n "$n" ]] && issues+=("$n")
  done < <(gh issue list --state open --label from-user --limit 50 --json number,labels \
    --jq '.[] | select([.labels[].name] | index("bot-tried") | not) | .number' | sort -n | head -n "$max")
fi

if [[ ${#issues[@]} -eq 0 ]]; then
  echo "No new bug reports."
  exit 0
fi

bot="$root/.github/bot"
for issue in "${issues[@]}"; do
  echo "Issue #$issue"
  work="$(mktemp -d)"
  # The bot works in its own copy. Its change is then measured against a clean copy and
  # applied to a second clean copy, so nothing the bot wrote ever runs on this computer.
  git worktree add -q --detach "$work/repo" "origin/$base"
  git worktree add -q --detach "$work/open" "origin/$base"
  (
    cd "$work/repo"
    bash "$bot/prepare.sh" "$issue"
    bash "$bot/snapshot.sh" "$work/clean"
    gh issue edit "$issue" --add-label bot-tried >/dev/null
    claude -p "Read .github/bot/fix-prompt.md and follow it exactly. The bug report is in .bot-input/issue.md. Write your result to .bot-input/result.md." \
      --model claude-opus-5-5 \
      --max-turns 40 \
      --allowedTools "Read,Glob,Grep,Edit(./**),Write(./**)" \
      --disallowedTools "Bash,WebFetch,WebSearch,Edit(./.git),Write(./.git),Edit(./.git/**),Write(./.git/**),Edit(./.github/**),Write(./.github/**)" \
      > "$work/claude.log" 2>&1 || echo "  Claude stopped early; see $work/claude.log"
    bash "$work/clean.collect.sh" "$work/repo" "$work/clean" "$work/out"
    # Tests aren't run here, because they would run the bot's code on this computer.
    cd "$work/open"
    TESTS=none BASE_BRANCH="$base" bash "$bot/finish.sh" "$issue" "$work/out/change.patch" "$work/out/result.md"
  ) || echo "  Something failed on #$issue; it is labeled bot-tried, so remove that label to retry."
  git worktree remove --force "$work/repo"
  git worktree remove --force "$work/open"
done
