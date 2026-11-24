// Back up, wipe the phone, restore: everything must come back.
const fs = require('fs');
const JSZip = require('jszip');
const { test, expect, seedStorage, readStorage, openApp, settle, missing } = require('./fixtures');
const { UI_FIXES, SAMPLE, NUTRITION_KEYS, RAW, start, openDataSheet } = require('./app');

/** Make a backup through the app's own Backup button and return the file's path. */
async function makeBackup(page, testInfo) {
  await openDataSheet(page, 'export');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByText(/Backup as ZIP/).first().click(),
  ]);
  const file = testInfo.outputPath(download.suggestedFilename() || 'backup.zip');
  await download.saveAs(file);
  return file;
}

/** Start from an empty app (like a new phone) and restore `file` through the app's Restore button. */
async function restoreInto(page, file) {
  await seedStorage(page, {}, RAW);
  await openApp(page);
  await openDataSheet(page, 'import');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText(/Import from ZIP/).first().click(),
  ]);
  await chooser.setFiles(file);
  await expect(page.getByText(/imported|restored|✓/i).first()).toBeVisible();
  await settle(page, 600);
  // Reload so we check what was saved, not just what is on screen.
  await page.reload();
  await openApp(page);
  return readStorage(page);
}

/** Read one file out of a backup zip. */
async function zipText(file, name) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const entry = zip.file(name);
  return entry ? entry.async('text') : null;
}

test('backup downloads a file and restore reads it without errors', async ({ page, errors }, testInfo) => {
  await start(page, SAMPLE);
  const file = await makeBackup(page, testInfo);
  expect(fs.statSync(file).size).toBeGreaterThan(100);
  for (const name of ['nutrition_log.csv', 'water_log.csv', 'foods_database.csv', 'weights.csv']) {
    expect(await zipText(file, name), `${name} is missing from the backup`).not.toBeNull();
  }
  await restoreInto(page, file);
  expect(errors).toEqual([]);
});

test('the backup file names each food that was logged', async ({ page }, testInfo) => {
  // Found by this suite on 2026-11-24.
  test.fail(!UI_FIXES, 'Known bug: the ZIP builder writes nutrition_log.csv\'s Label column from e.label, but logFood saves what was eaten as e.desc, so every food name is blank in the backup. Remove this line when the fix lands.');
  await start(page, SAMPLE);
  const file = await makeBackup(page, testInfo);
  const csv = await zipText(file, 'nutrition_log.csv');
  for (const entry of SAMPLE.ft_nutrition_log) expect(csv, `nutrition_log.csv:\n${csv}`).toContain(entry.desc);
});

test('backup then restore brings back all food, water and weight tracking', async ({ page }, testInfo) => {
  test.fail(!UI_FIXES, 'Known bug: the ZIP restore (the loadAsync importer) only reads weights, measurements, strength, cardio, profile and photos. It ignores nutrition_log.csv, water_log.csv and foods_database.csv, so the food log, water and custom foods are lost. Remove this line when the fix lands.');
  await start(page, SAMPLE);
  const file = await makeBackup(page, testInfo);
  const restored = await restoreInto(page, file);
  const problems = NUTRITION_KEYS.flatMap((key) => missing(restored[key], SAMPLE[key], key));
  expect(problems, problems.join('\n')).toEqual([]);
});

test('restoring a backup twice does not duplicate anything', async ({ page }, testInfo) => {
  await start(page, SAMPLE);
  const file = await makeBackup(page, testInfo);
  const once = await restoreInto(page, file);
  await openDataSheet(page, 'import');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByText(/Import from ZIP/).first().click()]);
  await chooser.setFiles(file);
  await settle(page, 800);
  const twice = await readStorage(page);
  for (const key of Object.keys(once)) {
    if (Array.isArray(once[key])) expect(twice[key].length, `${key} grew on a second restore`).toBe(once[key].length);
  }
});
