# Tests

Browser tests for this app. They open the real `index.html` in headless Chromium at
phone width (390 px), in the America/Los_Angeles time zone, and never touch the
internet: every request that is not to the local test server is blocked. The app
downloads JSZip from cdnjs for backups, so the tests hand it the copy in
`node_modules` instead.

Nothing here ships with the app. GitHub runs these on every pull request
(`.github/workflows/tests.yml`).

## Run them

```
npm ci
npx playwright install chromium
npx playwright test
```

`npx playwright test --ui` shows each step in a browser window.

## What is covered

| File | What it checks |
| --- | --- |
| `screens.spec.js` | The run really opened Nutrition Life; the Meals screen (water, weight, meal types, portions, today's food log), every settings section, PIN setup, privacy policy, the Data sheet and light mode open with no console errors, empty and with sample data |
| `persistence.spec.js` | Food and water logged by hand are still there after a reload; sample data is unchanged after browsing and reloading |
| `backup.spec.js` | Backup downloads a ZIP with the food, water and food-database files; restore on an empty app brings everything back; a second restore adds no duplicates |
| `timezone.spec.js` | Food and water logged at 8:30 PM Pacific on Nov 30 are dated Nov 30, not December 1 (UTC), with a midday control |
| `dialogs.spec.js` | Dialogs in dark mode have a dimmed backdrop (at least 0.6 black, like light mode) |
| `layout.spec.js` | No screen is wider than the phone |
| `fixes.spec.js` | The whole-app PIN lock, and water or weight entries outside a sensible range being refused with a message (the range checks run on the fixed build only), and the Meals screen moving to the new day on its own after midnight |
| `break-fix.spec.js` | Breaks found by trying to make the app fail: damaged saved data no longer stops the app opening; a backup with broken entries restores only the good ones; a food that looks like a spreadsheet formula is made harmless in CSV files and comes back unchanged (a `"` too); an amount like 1/0 is not counted as endless calories; switching water units and back keeps the amounts; deleting a food entry with no id deletes only that one; a ZIP that unpacks far too big is refused and changes nothing; two open copies of the web app don't wipe out each other's food log; reopening the app after five wrong PINs still makes you wait |
| `report-bug.spec.js` | Report a bug (Settings > Data) sends only the words, the app name and its version; a report made offline waits on the phone and sends when back online; the privacy policy says what it sends. The bug intake is faked: nothing reaches bugs.victis.systems |
| `footer.spec.js` | The bottom of the main screen has a plain "Created by Victis Systems" link to https://victis.systems (no query string, no referrer) that opens a new tab and leaves the app where it was, with nothing covering it. The site is faked: nothing reaches victis.systems |
| `fonts.spec.js` | The text is drawn in Inter, loaded from the app's own `fonts/` folder (no Google font, no font from outside); the Report a bug sheet is in Inter too, and no request leaves the test server |

`app.js` holds the sample data and the small helpers for moving around the app.
`fixtures.js` holds the shared setup (network block, error collection, storage helpers).

The test server listens on port 4177 (set `TEST_PORT` to change it). It never reuses
a server that is already running on that port, because a sibling app's test server
(Budget Life, Workout Life) could be there and the tests would open the wrong app.

## Two builds of the app

The tests run against `index.html` before and after the UI review fixes (pull request
"Nutrition Life: UI review fixes, full backup, whole-app PIN, better estimates").
`app.js` sets `UI_FIXES` by looking for the whole-app PIN lock in `index.html`, and the
helpers whose screens changed (Settings sections, the weight card, the food log, the
water button) follow it. Every known bug below is marked `test.fail(!UI_FIXES, ...)`:
an expected failure on the old build and a normal test on the fixed one, where all of
them pass. Once the fixes are merged, the `UI_FIXES` checks can be deleted.

## Known bugs

Marked as expected failures today:

- **Restore drops food, water and custom foods** (`backup.spec.js`). The ZIP restore
  (the importer that calls `JSZip.loadAsync` in `index.html`) reads weights,
  measurements, strength, cardio, profile and photos, but ignores
  `nutrition_log.csv`, `water_log.csv` and `foods_database.csv`.
- **Backup leaves every food name blank** (`backup.spec.js`, found by this suite).
  The ZIP builder (search `VictisBackup_`) and the single "Nutrition log" CSV fill the
  Label column from `e.label`, but the app saves what was eaten as `e.desc`.
- **Dark-mode backdrops are see-through** (`dialogs.spec.js`). The dark theme
  (`const DARK`) sets `overlay` to `"var(--c-overlay)"`, which points at itself.

Tests that hit a bug nobody has fixed yet are marked `test.fail(...)` with a note
saying what is wrong. They count as passing while the bug is there. When a fix lands,
that test reports "passed unexpectedly" and the run goes red: delete its
`test.fail(...)` line (or its entry in the list at the top of the file) in the same
pull request as the fix.
- **The PIN does not lock the whole app** (`fixes.spec.js`).

All of these are fixed by the UI review pull request.
