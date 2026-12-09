// "Created by Victis Systems" at the bottom of the main screen: a plain link to https://victis.systems that opens in the browser
// (a new tab here, the phone's own browser on Android). No tracking, no query string, no referrer, and the app's own
// page stays where it is. The site is faked: nothing reaches victis.systems.
const { test, expect } = require('./fixtures');
const { start } = require('./app');

const link = (page) => page.getByRole('link', { name: 'Created by Victis Systems' });

test('the main screen ends with a plain "Created by Victis Systems" link', async ({ page, errors }) => {
  await start(page);
  await expect(link(page)).toHaveCount(1);
  await expect(link(page)).toHaveAttribute('href', 'https://victis.systems');
  await expect(link(page)).toHaveAttribute('target', '_blank');
  expect((await link(page).getAttribute('rel')).split(/\s+/)).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
  // Nothing (the tab bar included) sits on top of it once it's scrolled into view.
  await link(page).scrollIntoViewIfNeeded();
  const onTop = await link(page).evaluate((a) => {
    const r = a.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && a.contains(hit);
  });
  expect(onTop).toBe(true);
  expect(errors).toEqual([]);
});

test('tapping it opens victis.systems in a new tab and leaves the app where it was', async ({ page, context }) => {
  const asked = [];
  await context.route('https://victis.systems/**', (route) => {
    asked.push({ url: route.request().url(), referer: route.request().headers().referer || '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Victis Systems</title>' });
  });
  await start(page);
  const appUrl = page.url();
  const [tab] = await Promise.all([context.waitForEvent('page'), link(page).click()]);
  await tab.waitForLoadState();
  expect(tab.url()).toBe('https://victis.systems/');
  expect(page.url()).toBe(appUrl);
  expect(asked).toEqual([{ url: 'https://victis.systems/', referer: '' }]);
  await expect(link(page)).toBeVisible();
});
