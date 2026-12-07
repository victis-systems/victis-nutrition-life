// Builds the browser voice entry into ../voice: Whisper base (OpenAI's model, MIT), so the mic button turns speech into
// text in a browser too, on the device, with nothing sent anywhere. Never the browser's own speech recognition: Chrome's,
// even "on device", is Google's. A static folder with no outside requests, served next to index.html. The Android app
// doesn't use it (it has its own whisper.cpp), and android-app/scripts/copy-web.mjs leaves it out. The same files as
// Victis Sleep's browser voice.
//
//   cd web && npm ci && npm run build    (web/.npmrc leaves out npm's optional packages: sharp's LGPL image library is never installed)
//
// - The worker is bundled with esbuild: transformers.js + onnxruntime-web's wasm build. No GPL code.
// - Model files are pinned by SHA-256 in models.lock.json and downloaded once into web/.cache (or found in
//   MODEL_CACHE, for builds with no network: Victis Legacy's or the voice translator's web/.cache has the same files).
// - Every file stays under 20 MiB: model files are split into parts, listed with their size and SHA-256 in
//   voice/models/manifest.json. The page puts the parts back together and checks the SHA-256.
// Copyright Victis Systems. All rights reserved.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, cpSync, statSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, "..", "voice");
const CACHES = [join(HERE, ".cache"), ...(process.env.MODEL_CACHE || "").split(";").filter(Boolean)].map((p) => resolve(p));
const NM = join(HERE, "node_modules");
const PART = 16 * 1024 * 1024;
const LIMIT = 20 * 1024 * 1024;

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function download(url, dest) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { redirect: "follow" });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const buf = Buffer.from(await res.arrayBuffer());
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, buf);
      return buf;
    } catch (e) {
      if (attempt >= 4) throw new Error(`download ${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "lib"), { recursive: true });
mkdirSync(join(OUT, "models", "parts"), { recursive: true });

// 1. The worker.
await build({
  entryPoints: [join(HERE, "src", "whisper-worker.js")],
  outfile: join(OUT, "lib", "whisper-worker.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "eof",
  alias: { "onnxruntime-web": "onnxruntime-web/wasm" },
  logLevel: "warning",
});
// onnxruntime-web's small wasm loader sits next to the worker (it imports it as it starts).
cpSync(join(NM, "onnxruntime-web", "dist", "ort-wasm-simd-threaded.mjs"), join(OUT, "lib", "ort-wasm-simd-threaded.mjs"));

// 2. Model files, checked and split into parts.
const manifest = { files: {} };
function addModel(key, buf, expected) {
  const got = sha256(buf);
  if (got !== expected) throw new Error(`${key}: SHA-256 ${got}, expected ${expected}`);
  const parts = [];
  for (let off = 0, i = 0; ; off += PART, i++) {
    const name = `parts/${got.slice(0, 16)}-${i}.bin`;
    writeFileSync(join(OUT, "models", name), buf.subarray(off, Math.min(off + PART, buf.length)));
    parts.push(name);
    if (off + PART >= buf.length) break;
  }
  manifest.files[key] = { size: buf.length, sha256: got, parts };
}

function cached(rel, hash) {
  for (const c of CACHES) {
    const p = join(c, rel);
    if (existsSync(p)) {
      const buf = readFileSync(p);
      if (sha256(buf) === hash) return buf;
    }
  }
  return null;
}

const lock = JSON.parse(readFileSync(join(HERE, "models.lock.json"), "utf8"));
for (const m of lock.huggingface) {
  for (const [file, hash] of Object.entries(m.files)) {
    let buf = cached(join(m.as, file), hash);
    if (!buf) {
      console.log(`downloading ${m.repo} ${file}`);
      buf = await download(`https://huggingface.co/${m.repo}/resolve/${m.commit}/${file}`, join(CACHES[0], m.as, file));
    }
    addModel(`${m.as}/${file}`, buf, hash);
  }
}
// The engine (onnxruntime-web's wasm) goes in the same store, so once the page is open it never needs the internet.
{
  const buf = readFileSync(join(NM, "onnxruntime-web", "dist", "ort-wasm-simd-threaded.wasm")); // pinned by package-lock.json
  addModel("engine/ort-wasm-simd-threaded.wasm", buf, sha256(buf));
}
writeFileSync(join(OUT, "models", "manifest.json"), JSON.stringify(manifest, null, 1));
writeFileSync(join(OUT, "README.txt"), "Built by web/build.mjs. Not in git: the model files are pinned in web/models.lock.json.\n");

// 3. Check: no file over the limit, no service worker.
let total = 0, count = 0;
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name), s = statSync(p);
    if (s.isDirectory()) { walk(p); continue; }
    if (name === "sw.js") throw new Error(`${p}: no service worker here`);
    if (s.size > LIMIT) throw new Error(`${p} is ${s.size} bytes, over 20 MiB`);
    total += s.size; count++;
  }
})(OUT);
console.log(`voice: ${count} files, ${(total / 1048576).toFixed(1)} MiB`);
