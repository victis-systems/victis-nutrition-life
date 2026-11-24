// What you enter is still there after the app is closed and opened again.
const { test, expect, readStorage, openApp, settle, contains } = require('./fixtures');
const { SAMPLE, NUTRITION_KEYS, start, logFood, logWater } = require('./app');

test('food and water logged by hand survive a reload', async ({ page, errors }) => {
  await start(page);
  await logFood(page, '2 eggs and toast', 'Breakfast');
  await logWater(page, 16);
  await settle(page);

  await page.reload();
  await openApp(page);
  const saved = await readStorage(page);
  expect(contains(saved.ft_nutrition_log, [{ meal: 'Breakfast', desc: '2 eggs and toast', serving: 'Medium' }]), JSON.stringify(saved.ft_nutrition_log)).toBe(true);
  expect(contains(saved.ft_water, [{ amount: 16 }]), JSON.stringify(saved.ft_water)).toBe(true);

  await expect(page.getByText(/^16 \/ 64 oz/)).toBeVisible();
  await page.getByRole('button', { name: /Show today's food log \(1 entries/ }).click();
  await expect(page.getByText('2 eggs and toast')).toBeVisible();
  expect(errors).toEqual([]);
});

test('saved tracking is unchanged after browsing and reloading', async ({ page, errors }) => {
  await page.clock.setFixedTime(new Date('2026-11-21T19:00:00Z'));
  await start(page, SAMPLE);
  await page.getByRole('button', { name: /Show today's food log/ }).click();
  for (const meal of ['Lunch', 'Dinner', 'Snack']) await page.getByRole('button', { name: meal, exact: true }).click();
  await page.locator('button', { hasText: '⚙' }).first().click();
  for (const section of ['🥗 Nutrition', '✂️ Training', '🔒 Privacy', '💾 Data']) await page.getByRole('button', { name: section }).click();
  await settle(page);
  await page.reload();
  await openApp(page);
  const saved = await readStorage(page, NUTRITION_KEYS);
  for (const key of NUTRITION_KEYS) {
    expect(contains(saved[key], SAMPLE[key]), `${key} changed: ${JSON.stringify(saved[key])}`).toBe(true);
    expect(saved[key].length, `${key} gained entries`).toBe(SAMPLE[key].length);
  }
  // Nov 21: 24 oz of water and the chicken dinner.
  await expect(page.getByText(/^24 \/ 64 oz/)).toBeVisible();
  await page.getByRole('button', { name: /Show today's food log \(1 entries/ }).click();
  await expect(page.getByText('chicken breast and rice')).toBeVisible();
  expect(errors).toEqual([]);
});
