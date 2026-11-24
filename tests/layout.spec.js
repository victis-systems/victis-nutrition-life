// Nothing on a screen should be wider than the phone, so the page never scrolls sideways.
const { test, expect } = require('./fixtures');
const { SAMPLE, start, openSettings, openDataSheet } = require('./app');

async function sidewaysOverflow(page) {
  return page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const wide = [];
    for (const el of document.querySelectorAll('#root *')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > W + 2 && getComputedStyle(el).position !== 'fixed') wide.push(`${el.tagName.toLowerCase()} "${(el.innerText || el.placeholder || '').trim().slice(0, 40)}" right edge ${Math.round(r.right)}px`);
    }
    return { pageWidth: document.documentElement.scrollWidth, screenWidth: W, wide: wide.slice(0, 5) };
  });
}

const SCREENS = {
  'meals': async () => {},
  'meals with food log open': async (page) => { await page.getByRole('button', { name: /Show today's food log/ }).click(); },
  'settings': (page) => openSettings(page),
  'settings nutrition goals': async (page) => { await openSettings(page); await page.getByRole('button', { name: '🥗 Nutrition' }).click(); },
  'data sheet': (page) => openDataSheet(page, 'export'),
};

// Screens that are wider than the phone today. Found by this suite; remove an entry when it is fixed.
const KNOWN_WIDE = {}; // none today

for (const [label, data] of Object.entries({ empty: {}, 'sample data': SAMPLE })) {
  for (const [name, open] of Object.entries(SCREENS)) {
    test(`no sideways scroll on ${name} (${label})`, async ({ page }) => {
      if (KNOWN_WIDE[name]) test.fail(true, KNOWN_WIDE[name]);
      // The sample food log is dated Nov 21, so open the app that day.
      await page.clock.setFixedTime(new Date('2026-11-21T19:00:00Z'));
      await start(page, data);
      await open(page);
      await page.waitForTimeout(300);
      const o = await sidewaysOverflow(page);
      expect(o.pageWidth, `page is ${o.pageWidth}px wide on a ${o.screenWidth}px screen: ${o.wide.join('; ')}`).toBeLessThanOrEqual(o.screenWidth);
      expect(o.wide, `wider than the screen: ${o.wide.join('; ')}`).toEqual([]);
    });
  }
}
