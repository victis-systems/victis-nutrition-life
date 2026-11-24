// Something logged in the evening in a US time zone belongs to that local day,
// not to the next one (which is where UTC already is).
const { test, expect, readStorage, settle } = require('./fixtures');
const { start, logFood, logWater } = require('./app');

// 8:30 PM on Monday, November 30 in Los Angeles is already December 1 in UTC.
const EVENING_LAST_DAY = new Date('2026-12-01T04:30:00Z');
// 12:30 PM the same day, when UTC and Los Angeles agree on the date. A control:
// if a test fails here too, the problem is not the time zone.
const MIDDAY_SAME_DAY = new Date('2026-11-30T20:30:00Z');

test.use({ timezoneId: 'America/Los_Angeles' });

test('the test browser really is on Pacific time', async ({ page }) => {
  await page.clock.install({ time: EVENING_LAST_DAY });
  await page.goto('/manifest.json');
  expect(await page.evaluate(() => new Date().getDate())).toBe(30);
});

for (const [when, time] of Object.entries({ 'evening (UTC is already Dec 1)': EVENING_LAST_DAY, 'midday (control)': MIDDAY_SAME_DAY })) {
  test(`food logged on Nov 30 ${when} is dated Nov 30`, async ({ page }) => {
    await page.clock.install({ time });
    await start(page);
    await logFood(page, 'turkey sandwich', 'Dinner');
    await settle(page);
    const { ft_nutrition_log: log } = await readStorage(page, ['ft_nutrition_log']);
    expect(log && log.length, 'no food entry was saved').toBeTruthy();
    expect(log[log.length - 1].date).toBe('2026-11-30');
    // And it shows in today's log.
    await expect(page.getByRole('button', { name: /today's food log \(1 entries/ })).toBeVisible();
  });

  test(`water logged on Nov 30 ${when} is dated Nov 30`, async ({ page }) => {
    await page.clock.install({ time });
    await start(page);
    await logWater(page, 12);
    await settle(page);
    const { ft_water: water } = await readStorage(page, ['ft_water']);
    expect(water && water.length, 'no water entry was saved').toBeTruthy();
    expect(water[water.length - 1].date).toBe('2026-11-30');
    await expect(page.getByText(/^12 \/ 64 oz/)).toBeVisible();
  });
}
