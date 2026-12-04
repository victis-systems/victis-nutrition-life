// Breaks found by trying to make the app fail on purpose (2026-12-04), one test
// each. Every test here failed on the build before the fix and passes after it.
const fs = require('fs');
const JSZip = require('jszip');
const { test, expect, seedStorage, readStorage, openApp, settle } = require('./fixtures');
const { RAW, start, logFood, openSettings, openDataSheet, expectFoodLogCount } = require('./app');

// Noon on Thursday, December 3, 2026 in Los Angeles.
const NOON = new Date('2026-12-03T20:00:00Z');
const TODAY = '2026-12-03';

/** Restore `file` through the app's own Restore button, then reload. */
async function restoreFile(page, file) {
  await openDataSheet(page, 'import');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText(/Import from ZIP/).first().click(),
  ]);
  await chooser.setFiles(file);
  await expect(page.getByText(/imported|restored|✓/i).first()).toBeVisible();
  await settle(page, 600);
  await page.reload();
  await openApp(page);
}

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

async function writeZip(testInfo, name, files) {
  const zip = new JSZip();
  for (const [n, text] of Object.entries(files)) zip.file(n, text);
  const file = testInfo.outputPath(name);
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
  return file;
}

test.describe('damaged saved data', () => {
  // What the phone's storage held (as raw text), and what reading it used to do.
  const CASES = {
    'a food log saved as an object (crashed: log.filter is not a function)': { ft_nutrition_log: '{"a":1}' },
    'an empty slot in the food log (crashed reading .date of null)': { ft_nutrition_log: `[null,{"id":5,"date":"${TODAY}","meal":"Lunch","desc":"apple","serving":"Medium"}]` },
    'a water log saved as an object (crashed)': { ft_water: '{"a":1}' },
    'weights saved as text (crashed in a date sort)': { ft_weights: '"abc"' },
    'settings saved as null (crashed reading goalWeight)': { ft_profile: 'null' },
    'badges saved as an object (crashed: map is not a function)': { ft_badges: '{"x":1}' },
    'screen settings saved as null (crashed)': { vs_tab_visibility: 'null' },
  };
  for (const [name, raw] of Object.entries(CASES)) {
    test(`${name}: the app still opens`, async ({ page, errors }) => {
      await page.clock.setFixedTime(NOON);
      await seedStorage(page, {}, { ...RAW, ...raw });
      await openApp(page);
      await expect(page.getByText('What did you eat?')).toBeVisible();
      await expect(page.getByText('Something went wrong')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }

  test('good entries next to an empty slot still show', async ({ page }) => {
    await page.clock.setFixedTime(NOON);
    await seedStorage(page, {}, { ...RAW, ...CASES['an empty slot in the food log (crashed reading .date of null)'] });
    await openApp(page);
    await expectFoodLogCount(page, expect, 1);
    await expect(page.getByText('apple', { exact: true })).toBeVisible();
  });
});

test('a backup with broken entries restores the good ones and the app keeps working', async ({ page, errors }, testInfo) => {
  // Before the fix every entry was kept as it was, and the next start crashed
  // ("foodItems.map is not a function", then a date sort on a weight with no date).
  await page.clock.setFixedTime(NOON);
  const backup = {
    app: 'Nutrition Life',
    format: 1,
    nutritionLog: [
      null,
      'not an entry',
      7,
      { id: 11, date: TODAY, meal: 'Lunch', desc: { text: 'soup' }, serving: 'Medium' },
      { id: 12, date: TODAY, meal: 'Lunch', desc: 'salad', serving: 'Medium', nutri: 1, calories: 150, foodItems: 'not a list' },
      { id: 13, meal: 'Lunch', desc: 'no date', serving: 'Medium' },
      { id: 14, date: TODAY, meal: 'Dinner', desc: 'rice bowl', serving: 'Medium', nutri: 1, calories: 400, protein: 9, carbs: 80, fat: 4, foodItems: [] },
    ],
    waterLog: [{ amount: 8 }, [1, 2], { id: 21, date: TODAY, amount: 16 }],
    weights: [{ v: 180 }, 'heavy', { date: '2026-12-01', v: 181.5, unit: 'lbs' }],
    customFoods: ['oats', { id: 'c9', name: { first: 'x' } }, { id: 'c1', name: 'Grandma oatmeal', calories: 180 }],
    profile: { calGoal: 2000, quoteCategory: { a: 1 }, metric: false },
  };
  const file = await writeZip(testInfo, 'broken-backup.zip', { 'nutrition_life_backup.json': JSON.stringify(backup) });
  await start(page);
  await restoreFile(page, file);
  await expect(page.getByText('What did you eat?')).toBeVisible();
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  const saved = await readStorage(page);
  expect(saved.ft_nutrition_log.map((e) => e.id)).toEqual([14]);
  expect(saved.ft_water.map((e) => e.id)).toEqual([21]);
  expect(saved.ft_weights.map((w) => w.v)).toEqual([181.5]);
  expect(saved.ft_foods.filter((f) => typeof f.id === 'string' && f.id.startsWith('c')).map((f) => f.id)).toEqual(['c1']);
  expect(saved.ft_profile.calGoal).toBe(2000);
  expect(saved.ft_profile.quoteCategory).toBeUndefined();
  await expect(page.getByText('rice bowl')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a food named like a formula is not a formula in the backup CSV, and comes back unchanged', async ({ page }, testInfo) => {
  // A food log line typed as =HYPERLINK(...) was written as is, so a spreadsheet
  // opening nutrition_log.csv ran it as a formula. A " in a food also vanished
  // when the CSV was read back.
  await page.clock.setFixedTime(NOON);
  const formula = '=HYPERLINK("http://example.invalid","click")';
  const quoted = '6" sub, toasted';
  await start(page, {
    ft_nutrition_log: [
      { id: 1, date: TODAY, meal: 'Lunch', desc: formula, serving: 'Medium', nutri: 1, calories: 0, foodItems: [] },
      { id: 2, date: TODAY, meal: 'Dinner', desc: quoted, serving: 'Medium', nutri: 1, calories: 0, foodItems: [] },
      { id: 3, date: TODAY, meal: 'Snack', desc: '@SUM(1+1)', serving: 'Medium', nutri: 1, calories: 0, foodItems: [] },
    ],
  });
  const file = await makeBackup(page, testInfo);
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const csv = await zip.file('nutrition_log.csv').async('text');
  for (const line of csv.split('\n').slice(1)) {
    const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, ''));
    for (const cell of cells) expect(cell, `a cell starts like a formula: ${line}`).not.toMatch(/^[=+@]/);
  }

  // An older backup holds only the CSV files: restore one of those.
  const csvOnly = await writeZip(testInfo, 'csv-only.zip', { 'nutrition_log.csv': csv });
  await seedStorage(page, {}, RAW);
  await openApp(page);
  await restoreFile(page, csvOnly);
  const { ft_nutrition_log: log } = await readStorage(page, ['ft_nutrition_log']);
  expect(log.map((e) => e.desc).sort()).toEqual([quoted, formula, '@SUM(1+1)'].sort());
});

test('an amount like 1/0 is not counted as endless calories', async ({ page, errors }) => {
  // "1/0 cup rice" divided by zero: the entry showed Infinity kcal and the day's
  // total showed ∞, and the saved calories turned into null.
  await page.clock.setFixedTime(NOON);
  await start(page);
  await logFood(page, '1/0 cup rice', 'Lunch');
  await expect.poll(async () => {
    const { ft_nutrition_log: log } = await readStorage(page, ['ft_nutrition_log']);
    return log && log[0] && log[0].nutri;
  }, { timeout: 15_000 }).toBe(1);
  const { ft_nutrition_log: log } = await readStorage(page, ['ft_nutrition_log']);
  expect(typeof log[0].calories, JSON.stringify(log[0])).toBe('number');
  expect(log[0].calories).toBeGreaterThan(0);
  expect(log[0].foodItems.every((it) => Number.isFinite(it.grams) && Number.isFinite(it.cal)), JSON.stringify(log[0].foodItems)).toBe(true);
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/Infinity|NaN|∞/);
  expect(errors).toEqual([]);
});

test('switching water units to oz and back keeps the amounts', async ({ page, errors }) => {
  // Each switch rounded ounces to whole numbers: 250 ml became 8 oz, then 237 ml.
  await page.clock.setFixedTime(NOON);
  await start(page, {
    ft_profile: { metric: true, waterGoal: 2500 },
    ft_water: [{ id: 1, date: TODAY, amount: 250 }, { id: 2, date: TODAY, amount: 750 }],
  });
  // The same event Settings sends when the units are changed and saved.
  const switchUnits = (metric) => page.evaluate((m) => window.dispatchEvent(new CustomEvent('victis_units_changed', { detail: { metric: m } })), metric);
  await switchUnits(false);
  await settle(page);
  const oz = (await readStorage(page, ['ft_water'])).ft_water.map((w) => w.amount);
  expect(oz[0]).toBeCloseTo(8.454, 2);
  await switchUnits(true);
  await settle(page);
  await switchUnits(false);
  await settle(page);
  await switchUnits(true);
  await settle(page);
  const ml = (await readStorage(page, ['ft_water'])).ft_water.map((w) => w.amount);
  expect(ml).toEqual([250, 750]);
  expect(errors).toEqual([]);
});

test('deleting one food entry that has no id leaves the others', async ({ page, errors }) => {
  // Delete matched entries by id, so with no id (an entry restored from a backup
  // written by hand) one tap deleted every entry without one, on every day.
  await page.clock.setFixedTime(NOON);
  await start(page, {
    ft_nutrition_log: [
      { date: TODAY, meal: 'Lunch', desc: 'apple', serving: 'Medium', nutri: 1, calories: 95, foodItems: [] },
      { date: TODAY, meal: 'Dinner', desc: 'banana', serving: 'Medium', nutri: 1, calories: 105, foodItems: [] },
      { date: '2026-11-01', meal: 'Dinner', desc: 'older meal', serving: 'Medium', nutri: 1, calories: 300, foodItems: [] },
    ],
  });
  await page.getByRole('button', { name: 'Delete apple' }).click();
  await settle(page);
  const { ft_nutrition_log: log } = await readStorage(page, ['ft_nutrition_log']);
  expect(log.map((e) => e.desc)).toEqual(['banana', 'older meal']);
  await expectFoodLogCount(page, expect, 1);
  expect(errors).toEqual([]);
});

// ---- Added with the second round of fixes -------------------------------------

/** Pick `file` with the app's own "Import from ZIP" button (no wait for a result). */
async function pickZip(page, file) {
  await openDataSheet(page, 'import');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText(/Import from ZIP/).first().click(),
  ]);
  await chooser.setFiles(file);
}

test('a ZIP that unpacks far too big is refused and changes nothing', async ({ page, errors }, testInfo) => {
  // Before: restore unpacked any ZIP whole into the phone's memory. Tiny on
  // disk, 25 MB once unpacked: a small zip bomb.
  const padded = `{"nutritionLog":[{"id":9101,"date":"${TODAY}","meal":"Lunch","desc":"bomb soup","serving":"Medium"}]}` + ' '.repeat(25 * 1024 * 1024);
  const zip = new JSZip();
  zip.file('nutrition_life_backup.json', padded);
  const file = testInfo.outputPath('too-big.zip');
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  expect(fs.statSync(file).size).toBeLessThan(1024 * 1024);

  await page.clock.setFixedTime(NOON);
  await start(page);
  await pickZip(page, file);
  await expect(page.getByText(/too big to be a Nutrition Life backup\. Nothing was changed\./)).toBeVisible();
  await page.reload();
  await openApp(page);
  const { ft_nutrition_log: saved } = await readStorage(page, ['ft_nutrition_log']);
  expect((saved || []).map((e) => e.id)).not.toContain(9101);
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('two open copies of the web app do not wipe out each other\'s food log', async ({ page, context }) => {
  // Before: each tab kept its own copy of the food log and wrote all of it
  // back, so the second tab's save erased what was logged in the first.
  await start(page);
  const other = await context.newPage();
  await openApp(other);
  await other.getByText('What did you eat?').waitFor();

  await logFood(page, 'apple', 'Breakfast');
  await settle(page, 800);
  await logFood(other, 'banana', 'Lunch');
  await settle(other, 800);

  const { ft_nutrition_log: log } = await readStorage(page, ['ft_nutrition_log']);
  expect((log || []).map((e) => e.desc).sort(), JSON.stringify(log)).toEqual(['apple', 'banana']);
  await page.reload();
  await openApp(page);
  await expectFoodLogCount(page, expect, 2);
  await other.close();
});

test('closing and opening the app after five wrong PINs still makes you wait', async ({ page, errors }) => {
  // Before: the wrong-try count and the 30-second wait lived only in memory,
  // so reopening the app gave five fresh tries straight away.
  const PIN = '2468';
  await page.clock.install({ time: NOON });
  await start(page);
  await openSettings(page);
  await page.getByRole('button', { name: '🔒 Privacy' }).click();
  await page.getByRole('button', { name: 'Set a PIN' }).click();
  const boxes = page.locator('input[type="password"]');
  await boxes.nth(0).fill(PIN);
  await boxes.nth(1).fill(PIN);
  await page.getByRole('button', { name: 'Set PIN', exact: true }).click();
  await settle(page);

  await page.reload();
  await openApp(page);
  const lock = page.locator('[aria-label="App locked"]');
  const box = lock.getByLabel('PIN');
  await expect(lock).toBeVisible();
  for (const wrong of ['1357', '1111', '2222', '3333']) {
    await box.fill(wrong);
    await box.press('Enter');
    await expect(lock.getByText("That PIN doesn't match")).toBeVisible();
  }
  // Close and open the app again, then one more wrong PIN.
  await page.reload();
  await openApp(page);
  await expect(lock).toBeVisible();
  await box.fill('4444');
  await box.press('Enter');
  await expect(lock.getByText('Too many tries. Wait 30 seconds.')).toBeVisible();
  await expect(box).toBeDisabled();

  // Reopening during the wait keeps the wait.
  await page.reload();
  await openApp(page);
  await expect(lock.getByText('Too many tries. Wait 30 seconds.')).toBeVisible();
  await expect(box).toBeDisabled();

  // The right PIN opens it once the wait is over, and the count starts again.
  await page.clock.fastForward(31000);
  await expect(box).toBeEnabled();
  await box.fill(PIN);
  await expect(lock).toHaveCount(0);
  const saved = await readStorage(page, ['vs_app_pin_fails', 'vs_app_pin_wait_until']);
  expect(saved).toEqual({});
  expect(errors).toEqual([]);
});
