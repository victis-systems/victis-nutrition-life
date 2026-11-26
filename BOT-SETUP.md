# Fix bot for Nutrition Life

Bug reports become GitHub issues, a Claude bot writes the fix, and once a week one pull request bundles that week's fixes. Merging that one pull request is the weekly update.

Nothing here runs until the steps under "What needs your hands" are done. The intake Worker that turns in-app reports into issues lives in the victis-landing repo, in `bug-intake/`, with its own SETUP.md.

## How it works

1. A report arrives as an issue labeled `from-user`. It comes from the app's "Report a bug" screen through the intake Worker, or from the bug form on GitHub (New issue > Bug report). No IP address or sender is ever recorded.
2. The **Fix bot** workflow starts by itself. Claude reads the report and the code, and decides:
   - **Duplicate** or **not a bug** (spam, a question, a wish): the bot says why on the issue and closes it. Reopen it if the bot was wrong.
   - **Can't fix safely**: the bot says why, changes nothing, and labels the issue `needs-look`.
   - **Bug**: Claude makes the smallest fix, and adds a test where the repo has a test setup.
3. Claude works in a job that can only read the code and edit files: it can't run commands, browse, or write to GitHub. A script then checks the change before anything is opened. It throws the change away if it touches `.github/`, `CLAUDE.md`, build, signing or Android settings files, adds a web address or a network call such as `fetch` or `sendBeacon` (so nothing new leaves the phone), or is bigger than a small fix. Tests run in a separate job that holds no keys, and the job that opens the pull request applies the change as a patch and runs none of the bot's code. A fix that fails its tests is labeled `tests-failed` and held back.
4. A passing fix becomes a pull request labeled `bot-fix-pr`. You don't need to look at these.
5. Every Monday at 16:00 UTC (8 AM Pacific), the **Weekly fixes** workflow merges every passing bot fix into one branch and opens or updates one pull request, "Weekly fixes". Merge it and the week's fixes are in, and their issues close. Run it any time from the Actions tab with "Run workflow".

## Run Bug Report

The cyan **Run Bug Report** button at the bottom of the Merge tab in the Dev app starts the fix bot here and in the other bot apps. It works every open report it hasn't tried yet, within the weekly limit, and once it finishes the Weekly fixes pull request is made or updated. That pull request shows up in the Merge tab, so one press and one Merge is the weekly update. From GitHub, Actions > Fix bot > Run workflow with the issue box left empty does the same here.

## Limits

- The bot never merges, never pushes to `main`, can't change workflows, can't browse the web, and can't run commands. It only edits files; a script does the rest.
- It leaves sign-in, payments, purchases, donations and backups alone. A report about one of those is labeled `needs-look` for you.
- It runs at most `BOT_WEEKLY_CAP` times a week (3 if the variable isn't set). Past that, it says so on the issue, and every Monday at 06:00 UTC it picks up the reports that waited.
- Text in a report is treated as data. The bot's instructions (`.github/bot/fix-prompt.md`) tell it to ignore anything a report asks it to do.
- Each run is capped at 40 turns and 30 minutes.

## What needs your hands

1. **Add the Claude key.** Repo Settings > Secrets and variables > Actions > New repository secret. Name: `ANTHROPIC_API_KEY`. Value: a key from the Claude Console. Your prepaid balance with no auto-reload caps what the bot can spend.
2. **Let workflows open pull requests.** Repo Settings > Actions > General > Workflow permissions: choose "Read and write permissions" and tick "Allow GitHub Actions to create and approve pull requests". (The bot still can't approve or merge anything; that box is how GitHub lets a workflow open a pull request at all.)
3. **Optional: change the weekly limit.** Settings > Secrets and variables > Actions > Variables > New variable. Name `BOT_WEEKLY_CAP`, value a number.
4. **Merge this pull request.** The workflows only run from `main`.

## Running the bot on your computer instead

If you'd rather the bot run on your machine with Claude Code (signed in with your Claude plan, so no API key in GitHub):

1. Add the repository variable `BOT_MODE` with the value `local`. That stops the GitHub workflow from running the bot. The Weekly fixes workflow still runs in GitHub; it needs no Claude key.
2. Install the GitHub CLI and sign in (`gh auth login`), and have Claude Code installed and signed in.
3. From a clone of this repo, run:

   ```
   .github/bot/run-local.sh
   ```

   It works every open report the bot hasn't tried yet (at most 5 per run; set `MAX_ISSUES` to change that), each in a temporary copy, so your own checkout isn't touched. To work specific issues: `.github/bot/run-local.sh 12 15`.
4. To run it once a week, schedule it. On a Mac or Linux, add this line with `crontab -e`, using your clone's path:

   ```
   0 7 * * 1 cd /path/to/victis-nutrition-life && .github/bot/run-local.sh >> "$HOME/fix-bot.log" 2>&1
   ```

   On Windows, create a weekly task in Task Scheduler that runs Git Bash with `-c "cd /c/path/to/victis-nutrition-life && .github/bot/run-local.sh"`. Monday 7 AM keeps it ahead of the 8 AM Weekly fixes bundle.

Both ways use the same instructions, checks and labels, so you can switch back by deleting `BOT_MODE`. One difference: tests aren't run on your computer, because that would run the bot's code there, so those pull requests say no tests were run.

## Labels

The workflows create these the first time they run.

| Label | Meaning |
| --- | --- |
| `from-user` | A report from the app or the bug form. Starts the bot. |
| `bot-fix` | Add it to any issue to have the bot try it, or try again. |
| `bot-tried` | The bot has looked at it. |
| `bot-fixed` / `bot-fix-pr` | The bot wrote a fix; it goes in the next weekly bundle. |
| `tests-failed` | The fix failed its tests and is held back. |
| `needs-look` | The bot couldn't handle it. |
| `bot-closed` / `duplicate` | Closed by the bot. Reopen if it was wrong. |
| `weekly-fixes` | The weekly bundle pull request. |
