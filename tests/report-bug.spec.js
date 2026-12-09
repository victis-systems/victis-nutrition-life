// Report a bug (Settings > Data). The Victis bug intake is faked here: nothing reaches bugs.victis.systems.
// Derek, 2026-12-07: "The bug report can reach Cloudflare and go to the servers there, but what I don't want is I
// don't want them to use our storage. They can use our bug report."
const { test, expect } = require('./fixtures');
const { start, openSettings } = require('./app');

async function fakeIntake(page) {
  const intake = { up: true, posts: [] };
  await page.route('https://bugs.victis.systems/**', (route) => {
    if (!intake.up) return route.abort('internetdisconnected');
    intake.posts.push(JSON.parse(route.request().postData() || '{}'));
    return route.fulfill({ status: 202, contentType: 'application/json', body: '{"ok":true}', headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  return intake;
}

async function openReportBug(page) {
  await openSettings(page);
  await page.getByRole('button', { name: '💾 Data' }).click();
  await page.getByRole('button', { name: 'Report a bug' }).click();
  await expect(page.getByRole('dialog', { name: 'Report a bug' })).toBeVisible();
}

const status = (page) => page.locator('.vrb [role=status]');

test('Report a bug sends only the words, the app and its version when online', async ({ page, errors, blocked }) => {
  const intake = await fakeIntake(page);
  await start(page);
  await openReportBug(page);
  await expect(page.locator('.vrb-send')).toBeDisabled();
  await page.fill('#vrb-text', 'Typed 2 eggs and 1 slice toast and the calories showed zero.');
  await expect(page.locator('.vrb-what')).toContainText('Nutrition Life');
  await expect(page.locator('.vrb-what')).toContainText('1.0.0');
  await page.locator('.vrb-send').click();
  await expect(status(page)).toContainText('sent');
  expect(intake.posts).toHaveLength(1);
  expect(Object.keys(intake.posts[0]).sort()).toEqual(['android', 'app', 'description', 'version']);
  expect(intake.posts[0]).toMatchObject({ app: 'Nutrition Life', version: '1.0.0', description: 'Typed 2 eggs and 1 slice toast and the calories showed zero.' });
  expect(await page.evaluate(() => VictisReportBug.pendingCount())).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.vrb-back')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(blocked).toEqual([]);
});

test('Report a bug made offline waits on the phone and sends when back online', async ({ page, context, errors, blocked }) => {
  const intake = await fakeIntake(page);
  await start(page);
  // The bundled Inter files come from the test server here (on a phone they're inside the app), so load every
  // weight before going offline.
  await page.evaluate(() => Promise.all([...document.fonts].map((f) => f.load())));
  intake.up = false;
  await context.setOffline(true);
  await openReportBug(page);
  await page.fill('#vrb-text', 'The water total went back to zero after midnight.');
  await page.locator('.vrb-send').click();
  await expect(status(page)).toContainText('offline');
  await page.waitForFunction(() => VictisReportBug.pendingCount() === 1);
  expect(intake.posts).toHaveLength(0);
  intake.up = true;
  await context.setOffline(false);
  await page.waitForFunction(() => VictisReportBug.pendingCount() === 0, null, { timeout: 15_000 });
  expect(intake.posts).toHaveLength(1);
  expect(intake.posts[0].description).toBe('The water total went back to zero after midnight.');
  expect(errors).toEqual([]);
  expect(blocked).toEqual([]);
});

test('the privacy policy says what Report a bug sends', async ({ page, errors }) => {
  await start(page);
  await openSettings(page);
  await page.getByRole('button', { name: '💾 Data' }).click();
  await page.getByRole('button', { name: 'Privacy Policy' }).click();
  await expect(page.getByText(/only ever used to send a bug report you write/)).toBeVisible();
  await expect(page.getByText(/bugs\.victis\.systems/)).toBeVisible();
  expect(errors).toEqual([]);
});
