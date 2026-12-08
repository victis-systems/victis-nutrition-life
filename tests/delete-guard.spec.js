// Delete protection (victis-delete-guard.js, the shared _kits/delete-guard kit): the optional delete PIN asked
// before anything is deleted, and Recently deleted, which keeps what's deleted for 30 days on this phone.
// Derek, 2026-12-08: "Add it to all apps". Made-up meals only.
const { test, expect, readStorage, openApp, settle } = require('./fixtures');
const { SAMPLE, start, openSettings, showFoodLog, logFood } = require('./app');

const APP = 'victis-nutrition-life';
const TRASH = `victis-delete-guard.${APP}.trash`;
const LOG = 'ft_nutrition_log';

const pinSheet = (page) => page.locator('.vdg-back[data-vdg="pin"]');
const trashLen = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]').length, TRASH);
const descs = async (page) => ((await readStorage(page, [LOG]))[LOG] || []).map((e) => e.desc);

async function openCard(page) {
  if (await page.locator('#guard-card').isVisible()) return page.locator('#guard-card');
  await openSettings(page);
  await page.getByRole('button', { name: '💾 Data' }).click();
  await expect(page.locator('#guard-card')).toBeVisible();
  return page.locator('#guard-card');
}
async function setPin(page, pin) {
  const card = await openCard(page);
  await card.locator('[data-act="guard-settings"]').click();
  const s = page.locator('.vdg-back[data-vdg="settings"]');
  await s.getByRole('button', { name: 'Set a PIN' }).click();
  const set = page.locator('.vdg-back[data-vdg="set-pin"]');
  await set.locator('input').nth(0).fill(pin);
  await set.locator('input').nth(1).fill(pin);
  await set.getByRole('button', { name: 'Save the PIN' }).click();
  await expect(set).toHaveCount(0);
  await s.getByRole('button', { name: 'Close' }).click();
  await expect(card).toContainText('Delete PIN is on.');
}
async function typePin(page, pin) {
  await pinSheet(page).locator('input').fill(pin);
  await pinSheet(page).getByRole('button', { name: 'Delete' }).click();
}
async function reopen(page) {
  await openApp(page);
  await page.getByText('What did you eat?').waitFor();
  await showFoodLog(page);
}

test("Settings has Delete protection; a wrong PIN deletes nothing, the right one does, and Recently deleted brings the meal back", async ({ page, errors, blocked }) => {
  await start(page, SAMPLE);
  await logFood(page, 'Example oatmeal with banana');
  await settle(page);
  const card = await openCard(page);
  await expect(card).toContainText('An optional PIN before anything is deleted, and Recently deleted keeps what you delete for 30 days, on this phone only.');
  await expect(card).toContainText('Delete PIN is off.');
  await setPin(page, '2580');
  expect(await page.evaluate((k) => localStorage.getItem(k), `victis-delete-guard.${APP}.pin`)).not.toContain('2580');
  await reopen(page);

  await page.getByRole('button', { name: 'Delete Example oatmeal with banana' }).click();
  await expect(pinSheet(page)).toContainText('To delete this food entry, enter the delete PIN.');
  await typePin(page, '0000');
  await expect(pinSheet(page)).toContainText("That PIN isn't right.");
  await pinSheet(page).getByRole('button', { name: 'Cancel' }).click();
  await settle(page);
  expect(await descs(page)).toContain('Example oatmeal with banana');
  expect(await trashLen(page)).toBe(0);

  await page.getByRole('button', { name: 'Delete Example oatmeal with banana' }).click();
  await typePin(page, '2580');
  await settle(page);
  expect(await descs(page)).not.toContain('Example oatmeal with banana');
  expect(await descs(page)).toEqual(['2 eggs and toast', 'chicken breast and rice']);

  const c2 = await openCard(page);
  await c2.locator('[data-act="guard-trash"]').click();
  const trash = page.locator('.vdg-back[data-vdg="trash"]');
  await expect(trash).toContainText('Food: Example oatmeal with banana (Breakfast, ');
  await trash.getByRole('button', { name: /^Bring back Food: Example oatmeal/ }).click();
  await expect(trash).toContainText('Brought back: Food: Example oatmeal with banana');
  await trash.getByRole('button', { name: 'Close' }).click();
  await settle(page);
  expect(await descs(page)).toEqual(['2 eggs and toast', 'chicken breast and rice', 'Example oatmeal with banana']);
  await expect(card).toContainText('Nothing in Recently deleted.');
  await reopen(page);
  await expect(page.getByRole('button', { name: 'Delete Example oatmeal with banana' })).toBeVisible();
  expect(errors).toEqual([]);
  expect(blocked).toEqual([]);
});

test("when Recently deleted can't keep a copy (phone full), nothing is deleted", async ({ page }) => {
  await start(page, SAMPLE);
  await logFood(page, 'Must not be lost');
  await settle(page);
  await showFoodLog(page);
  await page.evaluate(() => {
    let i = 0, size = 1 << 20;
    while (size >= 256) { try { localStorage.setItem('junk' + i++, 'x'.repeat(size)); } catch (e) { size >>= 1; } }
  });
  await page.getByRole('button', { name: 'Delete Must not be lost' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'nothing was deleted' })).toBeVisible();
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('junk')).forEach((k) => localStorage.removeItem(k)));
  expect(await descs(page)).toContain('Must not be lost');
});

test('Android Back closes the PIN sheet first and deletes nothing; the app lock PIN is untouched', async ({ page, errors }) => {
  await start(page, SAMPLE);
  await logFood(page, 'Back button meal');
  await settle(page);
  await setPin(page, '2468');
  await reopen(page);
  await page.getByRole('button', { name: 'Delete Back button meal' }).click();
  await expect(pinSheet(page)).toBeVisible();
  const handled = await page.evaluate(() => {
    const ev = new CustomEvent('victisandroidback', { cancelable: true });
    window.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  expect(handled).toBe(true);
  await expect(pinSheet(page)).toHaveCount(0);
  await settle(page);
  expect(await descs(page)).toContain('Back button meal');
  expect(await page.evaluate(() => localStorage.getItem('vs_app_pin'))).toBeNull();
  expect(errors).toEqual([]);
});
