// A PIN that locks the whole app each time it opens (added by the UI review
// fixes; an expected failure on a build without them).
const { test, expect, readStorage, openApp, settle } = require('./fixtures');
const { UI_FIXES, start, openSettings } = require('./app');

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
