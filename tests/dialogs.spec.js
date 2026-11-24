// In dark mode, a dialog's backdrop must be fully opaque so the screen behind it
// does not show through and make the dialog hard to read.
const { test, expect, fullScreenOverlays, alphaOf } = require('./fixtures');
const { SAMPLE, start, openSettings, openDataSheet } = require('./app');

const DIALOGS = {
  'settings': (page) => openSettings(page),
  'backup and restore': (page) => openDataSheet(page, 'export'),
  'PIN setup': async (page) => {
    await openSettings(page);
    await page.getByRole('button', { name: '🔒 Privacy' }).click();
    await page.getByRole('button', { name: 'Set a PIN' }).click();
  },
  'privacy policy': async (page) => {
    await openSettings(page);
    await page.getByRole('button', { name: '💾 Data' }).click();
    await page.getByRole('button', { name: 'Privacy Policy' }).click();
  },
  'badge earned': async (page) => {
    await page.getByText('BADGE EARNED', { exact: false }).first().waitFor();
  },
};

// Data each dialog test starts with. "badge earned" leaves the badge unseen so its popup opens.
const DATA = { 'badge earned': { ft_weights: SAMPLE.ft_weights } };

// Dialogs whose backdrop is see-through today. Each one flips to an unexpected
// pass when it is fixed; remove it from this list then.
// The dark theme (const DARK in index.html) sets overlay to "var(--c-overlay)",
// which points at itself, so the browser draws nothing.
const SEE_THROUGH = 'Known bug: the dark theme sets --c-overlay to var(--c-overlay) (itself), so the backdrop is transparent. Remove this entry when the fix lands.';
// Today all five fail that way.
const KNOWN_SEE_THROUGH = { 'settings': SEE_THROUGH, 'backup and restore': SEE_THROUGH, 'PIN setup': SEE_THROUGH, 'privacy policy': SEE_THROUGH, 'badge earned': SEE_THROUGH };

// "Opaque" means nothing behind shows through at all.
const MIN_BACKDROP_ALPHA = 1;

for (const [name, open] of Object.entries(DIALOGS)) {
  test(`${name} dialog has an opaque backdrop in dark mode`, async ({ page }) => {
    if (KNOWN_SEE_THROUGH[name]) test.fail(true, KNOWN_SEE_THROUGH[name]);
    await start(page, DATA[name] || SAMPLE);
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).not.toBe('light');
    await open(page);
    await page.waitForTimeout(300);
    const overlays = await fullScreenOverlays(page);
    expect(overlays.length, 'no full-screen layer found behind the dialog').toBeGreaterThan(0);
    const most = Math.max(...overlays.map((o) => alphaOf(o.background) * Number(o.opacity)));
    expect(most, `backdrop colors: ${overlays.map((o) => o.background).join(', ')}`).toBeGreaterThanOrEqual(MIN_BACKDROP_ALPHA);
  });
}
