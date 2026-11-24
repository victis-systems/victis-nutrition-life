// Drives the app's WebView over the debug protocol: loads the sample data
// from store/screenshot-plan.cjs, reloads, then for each shot runs its steps
// and saves a screenshot with adb. Debug builds only (release builds have no
// debug socket).
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const plan = require(process.cwd() + "/store/screenshot-plan.cjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const targets = await (await fetch("http://127.0.0.1:9222/json")).json();
const page = targets.find((t) => t.type === "page" && String(t.url).startsWith("https://localhost")) || targets[0];
if (!page) throw new Error("No page to drive");
console.log("Page:", page.url);

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
const waiting = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(typeof m.data === "string" ? m.data : m.data.toString());
  if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
};
const send = (method, params = {}) => new Promise((res) => {
  const id = nextId++;
  waiting.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result && r.result.exceptionDetails) {
    console.log("  page error:", JSON.stringify(r.result.exceptionDetails).slice(0, 400));
    return undefined;
  }
  return r.result && r.result.result ? r.result.result.value : undefined;
};

// Helpers the steps use inside the page.
const helpers = `window.__shot = {
  visible(el) { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; },
  find(text, nth) {
    const all = Array.from(document.querySelectorAll("button,a,[role=button],div,span,label,h1,h2,h3,p"));
    // innerText follows CSS text-transform, so compare without case.
    const norm = (t) => (t || "").replace(/\\s+/g, " ").trim().toLowerCase();
    const want = norm(text);
    // Labels often start with an emoji ("📝 Session Notes"), so also try without it.
    const bare = (t) => norm(t).replace(/^[^\\p{L}\\p{N}]+/u, "");
    const tries = [
      (el) => norm(el.innerText) === want,
      (el) => bare(el.innerText) === want,
      (el) => bare(el.innerText).startsWith(want),
    ];
    let loose = [];
    for (const t of tries) { loose = all.filter((el) => this.visible(el) && t(el)); if (loose.length) break; }
    // The innermost match is the element the words are on.
    const inner = loose.filter((el) => !loose.some((o) => o !== el && el.contains(o)));
    return (nth === "last" ? inner[inner.length - 1] : inner[0]) || null;
  },
  click(text, nth) {
    const el = this.find(text, nth);
    if (!el) return "not found: " + text;
    const target = el.closest("button,a,[role=button]") || el;
    target.click();
    return "clicked: " + text;
  },
  scrollTo(text) {
    const el = this.find(text);
    if (!el) return "not found: " + text;
    el.scrollIntoView({ block: "start" });
    return "scrolled to: " + text;
  },
  scroll(px) {
    window.scrollBy(0, px);
    const boxes = Array.from(document.querySelectorAll("*")).filter((el) => el.scrollHeight > el.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(el).overflowY));
    boxes.forEach((el) => { el.scrollTop += px; });
    return "scrolled " + px;
  },
  type(placeholder, value) {
    const el = Array.from(document.querySelectorAll("input,textarea")).find((i) => this.visible(i) && (i.placeholder || "").includes(placeholder));
    if (!el) return "no field: " + placeholder;
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return "typed into: " + placeholder;
  },
  dismiss(labels) {
    let n = 0;
    for (let i = 0; i < 8; i++) {
      const label = labels.find((l) => this.find(l));
      if (!label) break;
      this.click(label);
      n++;
    }
    return n;
  },
  top() { window.scrollTo(0, 0); document.querySelectorAll("*").forEach((el) => { if (el.scrollTop) el.scrollTop = 0; }); return "top"; }
}; true`;

const seed = await evaluate(`(async () => {
  const data = (${plan.seed.toString()})();
  for (const [k, v] of Object.entries(data.local || {})) localStorage.setItem(k, String(v));
  for (const [k, v] of Object.entries(data.storage || {})) await window.storage.set(k, JSON.stringify(v));
  return Object.keys(data.local || {}).length + " flags, " + Object.keys(data.storage || {}).length + " records";
})()`);
console.log("Seeded:", seed);
await evaluate("location.reload(); true");
await sleep(plan.settleMs || 9000);

const step_dismissAfter = (shot) => shot.keepPopups !== true;
let n = 0;
for (const shot of plan.shots) {
  n++;
  await evaluate(helpers);
  // Close pop-ups such as a new badge before each shot.
  for (let i = 0; i < 4; i++) {
    const closed = await evaluate(`__shot.dismiss(${JSON.stringify(plan.dismiss || ["I earned this"])})`);
    if (!closed) break;
    console.log(`  [${shot.name}] closed ${closed} pop-up(s)`);
    await sleep(1200);
  }
  for (const step of shot.steps || []) {
    let out;
    if (step.click) out = await evaluate(`__shot.click(${JSON.stringify(step.click)}, ${JSON.stringify(step.nth || "first")})`);
    else if (step.scrollTo) out = await evaluate(`__shot.scrollTo(${JSON.stringify(step.scrollTo)})`);
    else if (step.scroll) out = await evaluate(`__shot.scroll(${Number(step.scroll)})`);
    else if (step.type) out = await evaluate(`__shot.type(${JSON.stringify(step.type)}, ${JSON.stringify(step.text || "")})`);
    else if (step.top) out = await evaluate(`__shot.top()`);
    else if (step.eval) out = await evaluate(step.eval);
    else if (step.back) { execSync("adb shell input keyevent KEYCODE_BACK"); out = "back"; }
    console.log(`  [${shot.name}]`, out);
    await sleep(step.wait || 1200);
  }
  await sleep(shot.wait || 1500);
  if (step_dismissAfter(shot)) await evaluate(`__shot.dismiss(${JSON.stringify(plan.dismiss || ["I earned this"])})`);
  const file = `store/screenshots/${String(n).padStart(2, "0")}-${shot.name}.png`;
  writeFileSync(file, execSync("adb exec-out screencap -p", { maxBuffer: 64 * 1024 * 1024 }));
  const text = await evaluate("document.body.innerText.replace(/\\s+/g, ' ').slice(0, 500)");
  console.log(`Saved ${file}\n  shows: ${text}`);
}
ws.close();
