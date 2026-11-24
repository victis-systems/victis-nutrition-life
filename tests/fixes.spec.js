// A PIN that locks the whole app each time it opens (added by the UI review
// fixes; an expected failure on a build without them), and water and weight
// entries outside a sensible range being refused.
const { test, expect, readStorage, openApp, settle } = require('./fixtures');
const { UI_FIXES, start, openSettings, logWater } = require('./app');

const PIN = '2468';

async function setPin(page, pin) {
  await openSettings(page);
  await page.getByRole('button', { name: '🔒 Privacy' }).click();
  await page.getByRole('button', { name: 'Set a PIN' }).click();
  const boxes = page.locator('input[type="password"]');
  await boxes.nth(0).fill(pin);
  await boxes.nth(1).fill(pin);
  await page.getByRole('button', { name: 'Set PIN', exact: true }).click();
  await settle(page);
}

test('a PIN locks the whole app when it is opened again', async ({ page, errors }) => {
  test.fail(!UI_FIXES, 'Known gap before the UI review fixes: the PIN does not lock the whole app on open. Remove this line when the fix lands.');
  await start(page);
  await setPin(page, PIN);
  const saved = await readStorage(page);
  const pinKeys = Object.keys(saved).filter((k) => /pin/i.test(k) && saved[k]);
  expect(pinKeys.length, 'a PIN is saved').toBeGreaterThan(0);
  for (const k of pinKeys) expect(String(saved[k]), `${k} holds the PIN digits`).not.toBe(PIN);

  await page.reload();
  await openApp(page);
  const lock = page.locator('[aria-label="App locked"]');
  await expect(lock).toBeVisible();
  // The lock covers the screen: what is under the middle of it is the lock.
  expect(await page.evaluate(() => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('[aria-label="App locked"]'))).toBe(true);

  // A wrong PIN keeps it locked.
  await lock.getByLabel('PIN').fill('1357');
  await lock.getByLabel('PIN').press('Enter');
  await expect(lock.getByText("That PIN doesn't match")).toBeVisible();
  await expect(lock).toBeVisible();

  // The right PIN opens it.
  // The app opens as soon as the fourth digit is typed.
  await lock.getByLabel('PIN').fill(PIN);
  await expect(lock).toHaveCount(0);
  await expect(page.getByText('What did you eat?')).toBeVisible();
  expect(errors).toEqual([]);
});

test('without a PIN the app opens straight away', async ({ page, errors }) => {
  await start(page);
  await expect(page.locator('[aria-label="App locked"]')).toHaveCount(0);
  await expect(page.getByText('What did you eat?')).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('water and weight entries outside a sensible range', () => {
  test.skip(!UI_FIXES, 'Runs on the build with the UI review fixes.');

  function captureAlerts(page) {
    const seen = [];
    page.on('dialog', (d) => { seen.push(d.message()); d.accept(); });
    return seen;
  }

  test('water over the most you can add at once is refused with a message', async ({ page, errors }) => {
    await start(page);
    const alerts = captureAlerts(page);
    await logWater(page, 999);
    await settle(page);
    expect(alerts.join(' ')).toMatch(/Check the amount: the most you can add at once is 170 oz/);
    const { ft_water: water } = await readStorage(page, ['ft_water']);
    expect(water || []).toHaveLength(0);
    // A normal glass still goes in.
    await logWater(page, 16);
    await settle(page);
    const after = await readStorage(page, ['ft_water']);
    expect(after.ft_water.map((w) => w.amount)).toEqual([16]);
    expect(errors).toEqual([]);
  });

  test('a weight outside 45 to 1000 lb is refused with a message', async ({ page, errors }) => {
    await start(page);
    const alerts = captureAlerts(page);
    const box = page.getByLabel(/^Weight in /);
    await box.fill('5');
    await page.getByRole('button', { name: 'Save weight' }).click();
    await settle(page);
    expect(alerts.join(' ')).toMatch(/Enter a weight between 45 and 1000 lbs?\./);
    const { ft_weights: weights } = await readStorage(page, ['ft_weights']);
    expect((weights || []).map((w) => Number(w.weight))).not.toContain(5);
    expect(errors).toEqual([]);
  });
});
