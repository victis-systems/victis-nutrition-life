// Voice entry in a browser: Whisper base writes what was said down, off the page's thread, with onnxruntime-web's
// wasm build. No audio or text leaves the device; the model files come from voice/models through ModelStore (checked
// by SHA-256, then kept in the browser). Never a CDN, never the Hugging Face site. Copyright Victis Systems. All rights reserved.
import { env, pipeline } from "@huggingface/transformers";
import { ModelStore } from "./store.js";

let store = null;

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "victis-models/";
env.useBrowserCache = false;
env.useCustomCache = true;
env.customCache = {
  async match(name) {
    const key = String(name).replace(/^.*?victis-models\//, "");
    const files = await store.files();
    if (!files[key]) return undefined;
    const bytes = await store.get(key, (loaded) => progress(key, loaded));
    return new Response(bytes, { headers: { "content-length": String(bytes.length) } });
  },
  async put() {},
};
env.backends.onnx.wasm.wasmPaths = new URL("./", self.location.href).href; // never a CDN
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
env.backends.onnx.wasm.proxy = false;

let engine = null;
function ortEngine() {
  if (!engine) {
    engine = Promise.all([import(new URL("./ort-wasm-simd-threaded.mjs", self.location.href).href), store.get("engine/ort-wasm-simd-threaded.wasm")])
      .then(([, wasm]) => { env.backends.onnx.wasm.wasmBinary = wasm; })
      .catch((e) => { engine = null; throw e; });
  }
  return engine;
}

const loadedBytes = new Map();
function progress(key, loaded) {
  loadedBytes.set(key, loaded);
  let total = 0, got = 0;
  for (const [k, info] of Object.entries(store.manifest || {})) {
    if (!k.startsWith("whisper-base/")) continue;
    total += info.size;
    got += Math.min(loadedBytes.get(k) || 0, info.size);
  }
  self.postMessage({ progress: { loaded: got, total } });
}

let asr = null;
function speech() {
  if (!asr) {
    asr = ortEngine().then(() => pipeline("automatic-speech-recognition", "whisper-base", { dtype: "q8", device: "wasm" }))
      .catch((e) => { asr = null; throw e; });
  }
  return asr;
}

/** Whisper marks silence and noises like "[BLANK_AUDIO]" or "(birds chirping)"; those aren't part of what was said. */
function clean(text) {
  return String(text || "").replace(/\[[^\]]*\]/g, " ").replace(/\((?:[a-z ]+)\)/g, " ").replace(/\s+/g, " ").trim();
}

async function transcribe({ samples }) {
  if (!samples || samples.length < 8000) return ""; // under half a second: nothing said
  const run = await speech();
  const out = await run(samples, { task: "transcribe", language: "english", chunk_length_s: 30, stride_length_s: 5 });
  return clean(out && out.text);
}

let queue = Promise.resolve();
self.addEventListener("message", ({ data }) => {
  const { id, cmd } = data;
  if (cmd === "init") {
    store = new ModelStore(new URL(data.models || "../models/", self.location.href));
    ortEngine().then(() => self.postMessage({ id, result: true }), (e) => self.postMessage({ id, error: (e && e.message) || String(e) }));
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
