#!/usr/bin/env bash
# Applies the fix bot's patch and runs the repository's tests, if it has any.
# Run it in a job that holds no keys or write access. Prints passed, failed or none.
# Usage: run-tests.sh <change.patch>
set -uo pipefail
patch="$1"
if [[ ! -s "$patch" ]] || ! git -c core.hooksPath=/dev/null apply --whitespace=nowarn "$patch" 2>/dev/null; then
  echo none
  exit 0
fi
if [[ -f package.json ]] && node -e 'process.exit(require("./package.json").scripts?.test ? 0 : 1)' 2>/dev/null; then
  if { npm ci --ignore-scripts >&2 || npm install --ignore-scripts >&2; } && npm test >&2; then
    echo passed
  else
    echo failed
  fi
else
  echo none
fi
