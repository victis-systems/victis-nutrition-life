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
| `dialogs.spec.js` | Dialogs in dark mode have an opaque backdrop |
| `layout.spec.js` | No screen is wider than the phone |

`app.js` holds the sample data and the small helpers for moving around the app.
`fixtures.js` holds the shared setup (network block, error collection, storage helpers).

The test server listens on port 4177 (set `TEST_PORT` to change it). It never reuses
a server that is already running on that port, because a sibling app's test server
(Budget Life, Workout Life) could be there and the tests would open the wrong app.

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
