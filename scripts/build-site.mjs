// Gathers the web version of the app into dist/ for hosting.
// It copies exactly the files the service worker (sw.js) keeps for offline
// use, plus sw.js itself, so the hosted app holds nothing the phone can't
// cache and nothing else in this repo (tests, Android project, store files)
// is put online. Run by `npx wrangler deploy` (see wrangler.toml).
import { readFileSync, mkdirSync, rmSync, copyFileSync, cpSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(repo, "dist");
const sw = readFileSync(join(repo, "sw.js"), "utf8");
const m = sw.match(/const\s+SHELL\s*=\s*\[([^\]]*)\]/);
if (!m) throw new Error("Couldn't find the SHELL list in sw.js");
const files = [...m[1].matchAll(/["']([^"']+)["']/g)]
  .map((x) => x[1])
  .filter((f) => f !== "./" && f !== "/");
files.push("sw.js");

const html = readFileSync(join(repo, "index.html"), "utf8");
if (/<script[^>]+src=["']https?:/i.test(html)) {
  throw new Error("index.html loads a script from the internet; the app must work offline");
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of files) {
  const src = join(repo, f);
  if (!existsSync(src)) throw new Error(`sw.js lists ${f}, but it isn't in the repo`);
  mkdirSync(dirname(join(out, f)), { recursive: true }); // fonts/ sits in its own folder
  copyFileSync(src, join(out, f));
}
// Browser voice entry (Whisper on the device), built by web/build.mjs into voice/. It isn't in the SHELL list:
// webvoice.js keeps the model in its own cache the first time the mic is used.
if (existsSync(join(repo, "voice", "models", "manifest.json"))) {
  cpSync(join(repo, "voice"), join(out, "voice"), { recursive: true });
  files.push("voice/");
}
console.log(`dist/ ready: ${files.join(", ")}`);
