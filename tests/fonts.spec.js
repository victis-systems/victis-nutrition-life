// Inter is the app's font, shipped inside the app (fonts/), so the phone's own font (Google's Roboto on Android) isn't
// used and no font is fetched from outside. Derek, 2026-12-07: "Bundle a non-Google font", then "Inter in all apps".
const { test, expect } = require('./fixtures');
const { start } = require('./app');

const startsWithInter = /^"?Inter"?\s*,/;

test('text is drawn in Inter, loaded from the app\'s own fonts/ folder, and nothing leaves the phone', async ({ page, errors, blocked, baseURL }) => {
  const origin = new URL(baseURL).origin;
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await start(page);
  await page.evaluate(() => document.fonts.ready);

  expect(await page.evaluate(() => document.fonts.check('400 16px Inter'))).toBe(true);
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'Inter' && f.status === 'loaded').map((f) => f.weight));
  expect(loaded).toContain('400');
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(startsWithInter);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#root > div')).fontFamily)).toMatch(startsWithInter);

  // The Report a bug sheet (the shared kit) is in Inter too.
  await page.evaluate(() => VictisReportBug.open());
  await expect(page.locator('.vrb')).toBeVisible();
  expect(await page.locator('.vrb').evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(startsWithInter);
  await page.keyboard.press('Escape');
  await expect(page.locator('.vrb')).toHaveCount(0);

  const fonts = requests.filter((u) => /\.(woff2?|ttf|otf)(\?|$)/i.test(u));
  expect(fonts.length).toBeGreaterThan(0);
  for (const u of fonts) expect(u).toMatch(new RegExp('^' + origin.replace(/[.]/g, '\\.') + '/fonts/Inter-[A-Za-z]+\\.woff2$'));
  expect(requests.filter((u) => !u.startsWith(origin + '/') && !/^(data|blob):/.test(u))).toEqual([]);
  expect(blocked).toEqual([]);
  expect(errors).toEqual([]);
});
