// Shared test setup.
//
// - No network: every request that is not to the local test server is blocked.
//   The one exception is JSZip, which the app downloads from cdnjs for backups;
//   the tests answer that request with the copy installed in node_modules, so
//   the backup and restore code runs exactly as it does on a phone.
// - Console errors and uncaught page errors are collected for each test.
// - The share sheet is switched off so a backup comes back as a download.
const base = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const JSZIP_SRC = fs.readFileSync(require.resolve('jszip/dist/jszip.min.js'), 'utf8');

const test = base.test.extend({
  blocked: async ({}, use) => { await use([]); },

  errors: async ({}, use) => { await use([]); },

  context: async ({ context, baseURL, blocked }, use) => {
    const origin = new URL(baseURL).origin;
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(origin) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
      if (/\/jszip(\.min)?\.js(\?|$)/.test(url)) {
        return route.fulfill({ status: 200, contentType: 'text/javascript', body: JSZIP_SRC });
      }
      blocked.push(url);
      return route.abort('blockedbyclient');
    });
    await context.addInitScript(() => {
      try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (e) {}
      try { Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }); } catch (e) {}
    });
    await use(context);
  },

  page: async ({ page, errors, blocked }, use) => {
    page.on('pageerror', (err) => errors.push(`page error: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const where = (msg.location() && msg.location().url) || '';
      // A request the tests themselves blocked is not an app error.
      if (/ERR_BLOCKED_BY_CLIENT|net::ERR_FAILED/.test(msg.text()) && (blocked.includes(where) || !where.startsWith('http://127.0.0.1'))) return;
      errors.push(`console error: ${msg.text()}`);
    });
    await use(page);
  },
});

/** Put data in the app's storage before it starts. `data` maps storage keys to values (stored as JSON). */
async function seedStorage(page, data, raw = {}) {
  await page.goto('/manifest.json');
  await page.evaluate(({ data, raw }) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, JSON.stringify(v));
    for (const [k, v] of Object.entries(raw)) localStorage.setItem(k, v);
  }, { data, raw });
}

/** Read the app's storage. Returns { key: parsedValue } for every key (or only `keys`). */
async function readStorage(page, keys) {
  return page.evaluate((keys) => {
    const out = {};
    for (const k of keys || Object.keys(localStorage)) {
      const v = localStorage.getItem(k);
      if (v == null) continue;
      try { out[k] = JSON.parse(v); } catch (e) { out[k] = v; }
    }
    return out;
  }, keys);
}

/** Open the app and wait until it has drawn its first screen. */
async function openApp(page) {
  await page.goto('/index.html');
  await page.waitForFunction(() => !document.body.innerText.includes('Loading…') && document.querySelectorAll('button').length > 2, null, { timeout: 15_000 });
  // useStorage reads storage asynchronously after the first paint.
  await page.waitForTimeout(400);
}

/** Wait for storage writes (they are async) to settle. */
async function settle(page, ms = 400) { await page.waitForTimeout(ms); }

/**
 * True when every field of `want` is present in `got` with the same value.
 * Numbers and numeric strings count as equal ("12" == 12), because CSV backups
 * cannot keep the difference. Nested objects and arrays are compared the same way.
 */
function contains(got, want) {
  if (want === null || want === undefined || want === '') return got === want || got === undefined || got === null || got === '';
  if (Array.isArray(want)) {
    if (!Array.isArray(got)) return false;
    return want.every((w) => got.some((g) => contains(g, w)));
  }
  if (typeof want === 'object') {
    if (!got || typeof got !== 'object') return false;
    return Object.entries(want).every(([k, v]) => contains(got[k], v));
  }
  if (typeof want === 'number' || typeof got === 'number') return Number(got) === Number(want);
  if (typeof want === 'boolean') return got === want || String(got) === String(want);
  return String(got) === String(want);
}

/** List what is missing from `got`, for readable failure messages. */
function missing(got, want, at = '') {
  if (contains(got, want)) return [];
  if (Array.isArray(want) && Array.isArray(got)) {
    return want.flatMap((w, i) => (got.some((g) => contains(g, w)) ? [] : [`${at}[${i}] not found: ${JSON.stringify(w)}`]));
  }
  if (want && typeof want === 'object' && got && typeof got === 'object' && !Array.isArray(want)) {
    return Object.entries(want).flatMap(([k, v]) => missing(got[k], v, at ? `${at}.${k}` : k));
  }
  return [`${at || '(value)'}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
}

/** Every element covering the whole screen with position:fixed, topmost last. */
async function fullScreenOverlays(page) {
  return page.evaluate(() => {
    const W = innerWidth; const H = innerHeight;
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.left > 1 || r.top > 1 || r.right < W - 1 || r.bottom < H - 1) continue;
      out.push({ background: cs.backgroundColor, zIndex: cs.zIndex, opacity: cs.opacity, text: el.innerText.slice(0, 60) });
    }
    return out;
  });
}

/** Alpha channel of a CSS color string ("rgba(0, 0, 0, 0.6)" → 0.6). */
function alphaOf(color) {
  const m = /rgba?\(([^)]+)\)/.exec(color || '');
  if (!m) return color === 'transparent' ? 0 : 1;
  const parts = m[1].split(/[ ,/]+/).filter(Boolean);
  return parts.length > 3 ? Number(parts[3]) : 1;
}

module.exports = { test, expect: base.expect, seedStorage, readStorage, openApp, settle, contains, missing, fullScreenOverlays, alphaOf };
