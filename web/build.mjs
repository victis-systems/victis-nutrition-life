// Builds the browser voice entry into ../voice: Whisper base.en (OpenAI's model, MIT) on whisper.cpp (MIT, ggml) built to
// WebAssembly, so the mic button turns speech into text in a browser too, on the device, with nothing sent anywhere. No
// ONNX Runtime and no Google code. Never the browser's own speech recognition: Chrome's, even "on device", is Google's.
// A static folder with no outside requests, served next to index.html. The Android app doesn't use it (it has its own
// whisper.cpp and the same model file), and android-app/scripts/copy-web.mjs leaves it out. The same kit as the other
// Victis apps' browser voice (_kits/whisper-web).
//
//   cd web && npm ci && npm run build
//
// - The worker (src/whisper-worker.js + src/store.js) is bundled with esbuild. No GPL code.
// - The engine is engine/whisper-engine.mjs + engine/whisper-engine.wasm, built on this PC from the whisper.cpp submodule
//   by engine/build-engine.sh and pinned by SHA-256 in engine/engine.lock.json. A different file stops the build.
// - The model is pinned by SHA-256 in models.lock.json: found next to the Android app (the same file it packs), in
//   web/.cache or in MODEL_CACHE, or else downloaded once into web/.cache.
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

// 1. The worker, and the engine's small loader next to it (the worker imports it as it starts).
await build({
  entryPoints: [join(HERE, "src", "whisper-worker.js")],
  outfile: join(OUT, "lib", "whisper-worker.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "eof",
  logLevel: "warning",
});
const engineLock = JSON.parse(readFileSync(join(HERE, "engine", "engine.lock.json"), "utf8"));
const engineFile = (name) => {
  const buf = readFileSync(join(HERE, "engine", name));
  const want = engineLock.files[name];
  if (sha256(buf) !== want) throw new Error(`engine/${name}: SHA-256 ${sha256(buf)}, expected ${want} (rebuild with engine/build-engine.sh and update engine.lock.json)`);
  return buf;
};
writeFileSync(join(OUT, "lib", "whisper-engine.mjs"), engineFile("whisper-engine.mjs"));
cpSync(join(HERE, "engine", "whisper-engine.LICENSES.txt"), join(OUT, "lib", "whisper-engine.LICENSES.txt")); // whisper.cpp, Emscripten, musl, LLVM

// 2. The engine and model files, checked and split into parts.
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

function found(m) {
  for (const p of [...(m.alsoAt || []).map((rel) => resolve(HERE, rel)), ...CACHES.map((c) => join(c, "files", m.sha256))]) {
    if (existsSync(p)) {
      const buf = readFileSync(p);
      if (sha256(buf) === m.sha256) return buf;
    }
  }
  return null;
}

addModel("engine/whisper-engine.wasm", engineFile("whisper-engine.wasm"), engineLock.files["whisper-engine.wasm"]);
const lock = JSON.parse(readFileSync(join(HERE, "models.lock.json"), "utf8"));
for (const m of lock.files) {
  let buf = found(m);
  if (!buf) {
    console.log(`downloading ${m.url}`);
    buf = await download(m.url, join(CACHES[0], "files", m.sha256));
  }
  addModel(m.as, buf, m.sha256);
}
writeFileSync(join(OUT, "models", "manifest.json"), JSON.stringify(manifest, null, 1));
writeFileSync(join(OUT, "README.txt"), "Built by web/build.mjs. Not in git: the files are pinned in web/models.lock.json and web/engine/engine.lock.json.\n");

// 3. Check: no file over the limit, no service worker, nothing from ONNX Runtime.
let total = 0, count = 0;
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name), s = statSync(p);
    if (s.isDirectory()) { walk(p); continue; }
    if (name === "sw.js") throw new Error(`${p}: no service worker here`);
    if (/^ort[-.]|onnx/i.test(name)) throw new Error(`${p}: no ONNX Runtime files here`);
    if (s.size > LIMIT) throw new Error(`${p} is ${s.size} bytes, over 20 MiB`);
    total += s.size; count++;
  }
})(OUT);
if (/onnxruntime|ort-wasm/i.test(readFileSync(join(OUT, "lib", "whisper-worker.js"), "utf8"))) throw new Error("the worker still mentions ONNX Runtime");
console.log(`voice: ${count} files, ${(total / 1048576).toFixed(1)} MiB`);
