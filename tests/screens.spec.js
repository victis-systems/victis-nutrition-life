// Every screen opens without an error, with no data and with sample data.
const { test, expect } = require('./fixtures');
const { SAMPLE, start, openSettings, openDataSheet, UI_FIXES, SETTINGS_SECTIONS, GOALS_SECTION, showFoodLog, expectFoodLogCount } = require('./app');

const DATASETS = { empty: {}, 'sample data': SAMPLE };

// The sample food log is dated Nov 20 and 21; open the app on Nov 21 (11 AM Pacific)
// so "today's food log" has something in it.
const ON_SAMPLE_DAY = new Date('2026-11-21T19:00:00Z');

// Sibling apps (Budget, Workout) have their own test servers; make sure this run
// really opened Nutrition Life and not another app's index.html.
test('the app under test is Nutrition Life', async ({ page }) => {
  await start(page);
  expect(await page.evaluate(() => window.VICTIS_LIFE_TAB)).toBe(1);
  await expect(page.getByText(/Nutrition Life v/)).toBeVisible();
  expect(await page.title()).toMatch(/Nutrition Life/);
});

for (const [label, data] of Object.entries(DATASETS)) {
  test.describe(`screens (${label})`, () => {
    test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(ON_SAMPLE_DAY); });

    test('meals screen: water, weight, food card and today\'s food log', async ({ page, errors }) => {
      await start(page, data);
      await expect(page.getByText(/64 oz/)).toBeVisible();
      await expect(page.getByText(UI_FIXES ? 'Save weight' : 'Log your weight')).toBeVisible();
      for (const meal of ['Lunch', 'Dinner', 'Snack', 'Breakfast']) {
        await page.getByRole('button', { name: meal, exact: true }).click();
        await expect(page.locator('button', { hasText: new RegExp(`^Log ${meal}$`) })).toBeVisible();
      }
      for (const size of ['Small', 'Large', 'Extra Large', 'Medium']) await page.getByRole('button', { name: size, exact: true }).click();
      await page.getByPlaceholder(UI_FIXES ? 'or an amount, e.g. 6oz' : 'or type e.g. 6oz').fill('6oz');
      await showFoodLog(page);
      if (label === 'sample data') await expect(page.getByText('chicken breast and rice')).toBeVisible();
      else await expectFoodLogCount(page, expect, 0);
      if (!UI_FIXES) await page.getByRole('button', { name: /Hide today's food log/ }).click();
      expect(errors).toEqual([]);
    });

    test('settings: every section', async ({ page, errors }) => {
      await start(page, data);
      await openSettings(page);
      for (const section of [...SETTINGS_SECTIONS.slice(1), SETTINGS_SECTIONS[0]]) {
        await page.getByRole('button', { name: section }).click();
        await page.waitForTimeout(200);
      }
      await page.getByRole('button', { name: GOALS_SECTION }).click();
      await expect(page.getByText('Calorie & Macro Goals')).toBeVisible();
      await page.getByRole('button', { name: '💾 Data' }).click();
      await expect(page.getByText('Data Management')).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('settings: PIN setup opens', async ({ page, errors }) => {
      await start(page, data);
      await openSettings(page);
      await page.getByRole('button', { name: '🔒 Privacy' }).click();
      await page.getByRole('button', { name: 'Set a PIN' }).click();
      await page.waitForTimeout(300);
      expect(errors).toEqual([]);
    });

    test('settings: privacy policy opens', async ({ page, errors }) => {
      await start(page, data);
      await openSettings(page);
      await page.getByRole('button', { name: '💾 Data' }).click();
      await page.getByRole('button', { name: 'Privacy Policy' }).click();
      await page.waitForTimeout(300);
      await expect(page.getByText(/privacy/i).first()).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('data sheet: export and import tabs', async ({ page, errors }) => {
      await start(page, data);
      await openDataSheet(page, 'export');
      await expect(page.getByText('Nutrition log')).toBeVisible();
      await expect(page.getByText('Water log')).toBeVisible();
      await page.getByRole('button', { name: /Import/ }).first().click();
      await expect(page.getByRole('button', { name: /Import from ZIP/ })).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('light mode toggle', async ({ page, errors }) => {
      await start(page, data);
      await page.locator('button', { hasText: '☀️' }).first().click();
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('light');
      await openSettings(page);
      expect(errors).toEqual([]);
    });
  });
}
