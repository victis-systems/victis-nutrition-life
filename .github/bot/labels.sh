#!/usr/bin/env bash
# Makes sure the labels the fix bot uses exist. Safe to run again.
set -euo pipefail
make() { gh label create "$1" --color "$2" --description "$3" --force >/dev/null; }
make bug          d73a4a "Something isn't working"
make from-user    0e8a16 "Sent from the app or the bug form. The fix bot picks these up."
make bot-fix      5319e7 "Add this to have the fix bot try (again)"
make bot-tried    c5def5 "The fix bot has looked at this"
make bot-fixed    1d76db "The fix bot opened a pull request"
make bot-fix-pr   1d76db "A fix written by the bot, waiting for the weekly bundle"
make tests-failed b60205 "The bot's fix failed the tests, so it is held back"
make needs-look   fbca04 "The bot couldn't handle this one"
make bot-closed   cfd3d7 "Closed by the bot as not a bug"
make duplicate    cfd3d7 "Same as another report"
make weekly-fixes 0052cc "This week's bundle of fixes"
