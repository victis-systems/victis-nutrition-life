// Voice in a browser: Whisper (OpenAI's model, MIT) writes what was said down, off the page's thread, with whisper.cpp
// (MIT, ggml) built to WebAssembly (lib/whisper-engine.mjs + engine/whisper-engine.wasm, from _kits/whisper-web). No
// ONNX Runtime and no Google code. No audio or text leaves the device; the engine and model files come from
// voice/models through ModelStore (checked by SHA-256, then kept in the browser). Never a CDN, never the Hugging Face site.
// Copyright Victis Systems. All rights reserved.
import { ModelStore } from "./store.js";

const MODEL = "whisper/ggml-base.en-q5_1.bin";
const ENGINE = "engine/whisper-engine.wasm";

let store = null;
let mod = null, ctx = 0;
// How it runs (the tests compare other settings through "init"): greedy, flash attention, and for a short recording
// only the part of Whisper's 30-second window it fills, plus three seconds of room. Measured on the fixed recordings:
// fewer wrong words than the old onnxruntime-web build, and a short entry is written out about twice as fast.
const opts = { beam: 1, flash: 1, shortWindow: true, pad: 3 };

const loadedBytes = new Map();
function progress(key, loaded) {
  loadedBytes.set(key, loaded);
  let total = 0, got = 0;
  for (const k of [MODEL, ENGINE]) {
    const info = (store.manifest || {})[k];
    if (!info) continue;
    total += info.size;
    got += Math.min(loadedBytes.get(k) || 0, info.size);
  }
  self.postMessage({ progress: { loaded: got, total } });
}

let engine = null;
function whisperEngine() {
  if (!engine) {
    engine = Promise.all([import(new URL("./whisper-engine.mjs", self.location.href).href), store.get(ENGINE, (n) => progress(ENGINE, n))])
      .then(([m, wasm]) => m.default({ wasmBinary: wasm, print() {}, printErr() {} }))
      .then((m) => { mod = m; return m; })
      .catch((e) => { engine = null; throw e; });
  }
  return engine;
}

let asr = null;
function speech() {
  if (!asr) {
    asr = Promise.all([whisperEngine(), store.get(MODEL, (n) => progress(MODEL, n))]).then(([m, bytes]) => {
      const at = m._malloc(bytes.length);
      if (!at) throw new Error("Not enough memory for the speech model.");
      m.HEAPU8.set(bytes, at);
      ctx = m._vw_init(at, bytes.length, opts.flash);
      m._free(at); // whisper.cpp keeps its own copy of the weights
      if (!ctx) throw new Error("The speech model couldn't be loaded.");
      return m;
    }).catch((e) => { asr = null; throw e; });
  }
  return asr;
}

/** Whisper marks silence and noises like "[BLANK_AUDIO]" or "(birds chirping)"; those aren't part of what was said. */
function clean(text) {
  return String(text || "").replace(/\[[^\]]*\]/g, " ").replace(/\((?:[a-z ]+)\)/g, " ").replace(/\s+/g, " ").trim();
}

/** Encoder frames for a recording of n samples: 50 a second plus the room, or 0 for the whole window. */
function encoderFrames(n) {
  if (!opts.shortWindow) return 0;
  const frames = Math.ceil((n / 16000 + opts.pad) * 50);
  return frames >= 1500 ? 0 : Math.ceil(frames / 64) * 64;
}

function cString(m, s) {
  if (!s) return 0;
  const bytes = new TextEncoder().encode(String(s));
  const at = m._malloc(bytes.length + 1);
  m.HEAPU8.set(bytes, at);
  m.HEAPU8[at + bytes.length] = 0;
  return at;
}

function readString(m, at) {
  let end = at;
  while (m.HEAPU8[end]) end++;
  return new TextDecoder().decode(m.HEAPU8.subarray(at, end));
}

async function transcribe({ samples, prompt }) {
  if (!samples || samples.length < 8000) return ""; // under half a second: nothing said
  const m = await speech();
  const pcm = m._malloc(samples.length * 4);
  if (!pcm) throw new Error("Not enough memory for this recording.");
  const lang = cString(m, "en"), hint = cString(m, prompt);
  try {
    m.HEAPF32.set(samples, pcm >> 2);
    m.onProgress = (p) => self.postMessage({ progress: { loaded: p, total: 100, stage: "words" } });
    const out = m._vw_transcribe(ctx, pcm, samples.length, lang, opts.beam, hint, encoderFrames(samples.length));
    if (!out) throw new Error("The speech model stopped.");
    return clean(readString(m, out));
  } finally {
    m.onProgress = null;
    m._free(pcm); m._free(lang); if (hint) m._free(hint);
  }
}

let queue = Promise.resolve();
self.addEventListener("message", ({ data }) => {
  const { id, cmd } = data;
  if (cmd === "init") {
    if (data.beam > 1) opts.beam = Math.min(5, data.beam | 0);
    if (data.flash === 0) opts.flash = 0;
    if (data.shortWindow === false) opts.shortWindow = false;
    if (typeof data.pad === "number" && data.pad >= 0) opts.pad = data.pad;
    store = new ModelStore(new URL(data.models || "../models/", self.location.href));
    whisperEngine().then(() => self.postMessage({ id, result: true }), (e) => self.postMessage({ id, error: (e && e.message) || String(e) }));
    return;
  }
  queue = queue.then(async () => {
    try {
      let result;
      if (cmd === "transcribe") result = await transcribe(data);
      else if (cmd === "prepare") { await speech(); result = true; }
      else throw new Error(`Unknown job ${cmd}`);
      self.postMessage({ id, result });
    } catch (e) {
      self.postMessage({ id, error: (e && e.message) || String(e) });
    }
  });
});
