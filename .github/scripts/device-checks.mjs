// One step of the device checks, run over the WebView debug socket:
//   node device-checks.mjs seed     load the sample data and reload
//   node device-checks.mjs mark     leave a marker that only survives if the page is not reloaded
//   node device-checks.mjs state    print what is saved and whether the marker is still there
//   node device-checks.mjs a11y     list tap targets under 48dp and controls TalkBack has no name for
//   node device-checks.mjs layout   check nothing runs off the side of the screen
//   node device-checks.mjs type     type a draft into the first empty text box, without saving it
//   node device-checks.mjs draft    check whether that draft is still there
// Debug builds only. Nothing here changes the app.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const plan = require(process.cwd() + "/store/screenshot-plan.cjs");
const step = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const targets = await (await fetch("http://127.0.0.1:9222/json")).json();
const page = targets.find((t) => t.type === "page" && String(t.url).startsWith("https://localhost")) || targets[0];
if (!page) throw new Error("No page to drive");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
const waiting = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(typeof m.data === "string" ? m.data : m.data.toString());
  if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
};
const send = (method, params) => new Promise((res) => {
  const id = nextId++;
  waiting.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = (expression) => new Promise((res) => {
  const id = nextId++;
  waiting.set(id, (r) => {
    if (r.result && r.result.exceptionDetails) { console.log("page error:", JSON.stringify(r.result.exceptionDetails).slice(0, 300)); res(undefined); }
    else res(r.result && r.result.result ? r.result.result.value : undefined);
  });
  ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
});
const out = (label, v) => console.log(`[${step}] ${label}: ${typeof v === "string" ? v : JSON.stringify(v)}`);

const data = plan.seed();
const keys = Object.keys(data.storage || {});
const DRAFT = "unsaved draft check 4711";
const draftTab = process.env.DRAFT_TAB || "";

if (step === "seed") {
  out("seeded", await evaluate(`(async () => {
    const data = (${plan.seed.toString()})();
    for (const [k, v] of Object.entries(data.local || {})) localStorage.setItem(k, String(v));
    for (const [k, v] of Object.entries(data.storage || {})) await window.storage.set(k, JSON.stringify(v));
    return Object.keys(data.storage || {}).length + " records";
  })()`));
  await evaluate("location.reload(); true");
  await sleep(plan.settleMs || 9000);
} else if (step === "mark") {
  out("marker", await evaluate("window.__devCheckMarker = 'still here'; 'set'"));
} else if (step === "state") {
  out("saved records", await evaluate(`(async () => {
    const keys = ${JSON.stringify(keys)}; const r = {};
    for (const k of keys) { try { const v = await window.storage.get(k); const j = v && JSON.parse(v.value || v); r[k] = Array.isArray(j) ? j.length : (j ? Object.keys(j).length : 0); } catch (e) { r[k] = "error"; } }
    return r;
  })()`));
  out("marker", await evaluate("window.__devCheckMarker || 'gone (page reloaded)'"));
} else if (step === "a11y") {
  // A badge pop-up may be up; close it first.
  await evaluate(`(() => { const b = Array.from(document.querySelectorAll("button")).find((x) => /i earned this/i.test(x.innerText)); if (b) b.click(); return true; })()`);
  await sleep(800);
  const r = await evaluate(`(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && r.bottom > 0 && r.top < innerHeight * 3; };
    const els = Array.from(document.querySelectorAll("button,a[href],input,select,textarea,[role=button],[onclick]")).filter(vis);
    const nameOf = (el) => {
      const lab = el.getAttribute("aria-label") || el.getAttribute("title") || "";
      if (lab.trim()) return lab.trim();
      if (el.id) { const l = document.querySelector('label[for="' + el.id + '"]'); if (l && l.innerText.trim()) return l.innerText.trim(); }
      const t = (el.innerText || el.value || el.placeholder || "").trim();
      if (t) return t;
      const img = el.querySelector("img[alt],svg[aria-label]"); return img ? (img.getAttribute("alt") || img.getAttribute("aria-label") || "") : "";
    };
    const small = [], noName = [], emojiOnly = [];
    for (const el of els) {
      const r = el.getBoundingClientRect(); const n = nameOf(el);
      const short = (n || el.tagName.toLowerCase()).replace(/\\s+/g, " ").slice(0, 30);
      if ((r.width < 48 || r.height < 48) && el.type !== "hidden") small.push(short + " " + Math.round(r.width) + "x" + Math.round(r.height));
      if (!n) noName.push(el.tagName.toLowerCase() + (el.type ? "[" + el.type + "]" : ""));
      else if (!/[\\p{L}\\p{N}]/u.test(n)) emojiOnly.push(n);
    }
    return { controls: els.length, under48dp: small.length, smallExamples: small.slice(0, 15), noName: noName.length, noNameExamples: noName.slice(0, 10), emojiOnly: emojiOnly.length, emojiOnlyExamples: [...new Set(emojiOnly)].slice(0, 12) };
  })()`);
  out("summary", r);
} else if (step === "layout") {
  out("layout", await evaluate(`(() => {
    const w = document.documentElement.clientWidth;
    const over = Array.from(document.querySelectorAll("body *")).filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > w + 2 && getComputedStyle(el).position !== "fixed"; });
    const outer = over.filter((el) => !over.some((o) => o !== el && o.contains(el)));
    return { viewportWidth: w, pageWidth: document.documentElement.scrollWidth, sidewaysScroll: document.documentElement.scrollWidth > w + 2, elementsPastRightEdge: over.length, examples: outer.slice(0, 6).map((el) => (el.innerText || el.tagName).replace(/\\s+/g, " ").slice(0, 40) + " (right " + Math.round(el.getBoundingClientRect().right) + ")"), bodyFontPx: getComputedStyle(document.body).fontSize, devicePixelRatio };
  })()`));
} else if (step === "type" || step === "draft") {
  // Some apps have no text box on the first screen; draftTab names a tab
  // or button that opens one (set as DRAFT_TAB in the workflow).
  const findBox = `Array.from(document.querySelectorAll("textarea,input[type=text],input:not([type])")).find((i) => { const r = i.getBoundingClientRect(); return !i.value && r.width > 0 && r.height > 0; })`;
  const openTab = async () => {
    if (!draftTab || await evaluate(`!!${findBox}`)) return;
    await evaluate(`(() => { const want = ${JSON.stringify(draftTab.toLowerCase())}; const el = Array.from(document.querySelectorAll("button,[role=button],a")).filter((b) => (b.innerText || "").replace(/\\s+/g, " ").trim().toLowerCase().replace(/^[^\\p{L}\\p{N}]+/u, "") === want).pop(); if (el) el.click(); return !!el; })()`);
    await sleep(2000);
  };
  await openTab();
  if (step === "type") {
    const where = await evaluate(`(() => { const el = ${findBox}; if (!el) return ""; el.scrollIntoView({ block: "center" }); el.focus(); return (el.placeholder || el.getAttribute("aria-label") || el.tagName).slice(0, 40); })()`);
    if (!where) out("typed", "no text box on screen");
    else {
      // Typed like a person would, so the page sees real key input.
      await send("Input.insertText", { text: DRAFT });
      await sleep(500);
      out("typed", "into " + where);
    }
  } else {
    await sleep(1500);
    out("draft", await evaluate(`Array.from(document.querySelectorAll("textarea,input")).some((i) => i.value === ${JSON.stringify(DRAFT)}) ? "kept" : "lost (a kept draft is " + (localStorage.getItem("victis_android_drafts") ? "still waiting" : "not there") + ")"`));
  }
}
ws.close();
process.exit(0);
