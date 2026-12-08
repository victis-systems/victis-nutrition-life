/*
 * Voice entry in a browser (the web version, or a Dev tab): the microphone is recorded in this page at 16 kHz, and
 * Whisper base.en (OpenAI's model, MIT) turns it into text in a worker (voice/lib/whisper-worker.js, whisper.cpp built
 * to WebAssembly; no ONNX Runtime, no Google code). Nothing is sent anywhere: the model files come from this site's
 * voice/models folder once, are checked by SHA-256 and kept in the browser. Never the browser's own speech recogniser: Chrome's, even "on device", is Google's.
 *
 * Only switched on when voice/ has been built next to the page, or at the site's root (cd web && npm ci && npm run
 * build); otherwise the mic says voice entry isn't set up and the person types. voice-entry.js turns this into the
 * small speech interface the page's mic button uses. The same code as Victis Sleep's browser voice.
 * Copyright Victis Systems. All rights reserved.
 */
(function (root) {
  "use strict";

  var RATE = 16000;
  var MAX_SECONDS = 60; // a spoken entry is short; the mic stops itself well before this
  var SILENCE = 0.03; // a recording that never got above this was silence; Whisper would invent words for it
  // voice/ next to the page, or at the site's root (Dev builds it once for every tab).
  var BASES = ["voice/", "/voice/"];
  var BASE = BASES[0];

  var me = {
    ready: false,
    state: "idle",
    seconds: 0,
    level: 0,
    peak: 0,
    progress: 0,
  };
  var stream = null, ctx = null, source = null, node = null, chunks = [], count = 0, wakeLock = null;
  var worker = null, jobs = {}, nextId = 1, workerReady = null;

  function supported() {
    return !!(root.navigator && root.navigator.mediaDevices && root.navigator.mediaDevices.getUserMedia &&
      (root.AudioContext || root.webkitAudioContext) && root.Worker && root.fetch);
  }

  /** Switches the voice on if voice/ is here (next to the page, or at the site's root). Resolves true or false; never throws. */
  var checking = null;
  me.check = function () {
    if (!supported()) return Promise.resolve(false);
    if (me.ready) return Promise.resolve(true);
    if (checking) return checking;
    function tryBase(i) {
      if (i >= BASES.length) return Promise.resolve(false);
      var url = BASES[i] + "models/manifest.json";
      return root.fetch(url, { cache: "no-cache" }).then(function (r) {
        if (r && r.ok) { BASE = BASES[i]; return true; }
        return tryBase(i + 1);
      }, function () {
        // No internet: the model list may still be kept from last time; the worker reads it from the cache.
        return (root.caches ? root.caches.open("victis-voice-v1").then(function (c) {
          return c.match(new URL(url, root.location.href).href);
        }) : Promise.resolve(null)).then(function (hit) {
          if (hit) { BASE = BASES[i]; return true; }
          return tryBase(i + 1);
        }, function () { return tryBase(i + 1); });
      });
    }
    checking = tryBase(0).then(function (ok) { me.ready = ok; checking = null; return ok; });
    return checking;
  };

  function getWorker() {
    if (!workerReady) {
      worker = new root.Worker(BASE + "lib/whisper-worker.js", { type: "module" });
      worker.onmessage = function (ev) {
        var d = ev.data || {};
        if (d.progress) {
          var p = d.progress;
          me.progress = p.total ? Math.min(99, Math.round((p.loaded / p.total) * 100)) : 0;
          return;
        }
        var job = jobs[d.id];
        if (!job) return;
        delete jobs[d.id];
        if (d.error) job.reject(new Error(d.error)); else job.resolve(d.result);
      };
      worker.onerror = function (ev) {
        var err = new Error((ev && ev.message) || "The speech model stopped.");
        Object.keys(jobs).forEach(function (id) { jobs[id].reject(err); delete jobs[id]; });
        workerReady = null;
      };
      workerReady = send("init", { models: new URL(BASE + "models/", root.location.href).href });
      workerReady.catch(function () { workerReady = null; });
    }
    return workerReady;
  }
  function send(cmd, msg, transfer) {
    return new Promise(function (resolve, reject) {
      var id = nextId++;
      jobs[id] = { resolve: resolve, reject: reject };
      worker.postMessage(Object.assign({ id: id, cmd: cmd }, msg || {}), transfer || []);
    });
  }

  /** 16 kHz from whatever rate the microphone runs at: the average of each output sample's stretch (a simple low-pass). */
  function downsample(input, from) {
    if (from === RATE) return new Float32Array(input);
    var ratio = from / RATE, n = Math.floor(input.length / ratio), out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var a = Math.floor(i * ratio), b = Math.min(input.length, Math.floor((i + 1) * ratio)), sum = 0;
      for (var j = a; j < b; j++) sum += input[j];
      out[i] = b > a ? sum / (b - a) : input[a] || 0;
    }
    return out;
  }

  function take(samples) {
    if (me.state !== "recording") return;
    var room = RATE * MAX_SECONDS - count;
    if (room <= 0) return;
    if (samples.length > room) samples = samples.subarray(0, room);
    chunks.push(samples);
    count += samples.length;
    me.seconds = count / RATE;
    var sum = 0;
    for (var i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    var rms = samples.length ? Math.sqrt(sum / samples.length) : 0;
    me.level = Math.min(1, rms * 6); // the same scale the Android plugin reports
    if (me.level > me.peak) me.peak = me.level;
  }

  function release() {
    if (node) { try { node.disconnect(); } catch (e) { /* gone */ } node.onaudioprocess = null; }
    if (source) { try { source.disconnect(); } catch (e) { /* gone */ } }
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    if (ctx) ctx.close().catch(function () {});
    if (wakeLock) wakeLock.release().catch(function () {});
    node = source = stream = ctx = wakeLock = null;
    me.level = 0;
  }

  function start() {
    if (me.state !== "idle") return Promise.reject(new Error("Already listening."));
    me.state = "starting";
    return root.navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (s) {
      stream = s;
      var AC = root.AudioContext || root.webkitAudioContext;
      ctx = new AC();
      source = ctx.createMediaStreamSource(stream);
      node = ctx.createScriptProcessor(4096, 1, 1);
      var rate = ctx.sampleRate;
      node.onaudioprocess = function (ev) { take(downsample(ev.inputBuffer.getChannelData(0), rate)); };
      source.connect(node);
      node.connect(ctx.destination); // silent: the output buffer is left empty
      chunks = []; count = 0; me.seconds = 0; me.peak = 0; me.progress = 0;
      me.state = "recording";
      // Keep the screen on while listening, so it doesn't lock halfway through.
      if (root.navigator.wakeLock) root.navigator.wakeLock.request("screen").then(function (l) { wakeLock = l; }, function () {});
      getWorker().catch(function () {}); // starts loading the model while you talk
      return ctx.state === "suspended" ? ctx.resume() : null;
    }).then(function () { return undefined; }, function (err) {
      release();
      me.state = "idle";
      var name = err && err.name;
      if (name === "NotAllowedError" || name === "SecurityError") throw new Error("The microphone isn't allowed for this page. Allow it in the browser's site settings, or type it instead.");
      if (name === "NotFoundError") throw new Error("No microphone was found.");
      throw new Error("Couldn't start the microphone. Close anything else using it and try again.");
    });
  }

  function stop() {
    if (me.state !== "recording") return Promise.reject(new Error("Not listening."));
    var silent = me.peak < SILENCE, seconds = count / RATE;
    release();
    me.state = "transcribing";
    var all = new Float32Array(silent ? 0 : count), at = 0;
    if (!silent) chunks.forEach(function (c) { all.set(c, at); at += c.length; });
    chunks = []; count = 0;
    if (all.length < RATE / 2) { me.state = "idle"; return Promise.resolve({ text: "", seconds: seconds }); }
    return getWorker().then(function () { return send("transcribe", { samples: all }, [all.buffer]); }).then(function (text) {
      me.state = "idle";
      return { text: String(text || "").trim(), seconds: seconds };
    }, function (err) {
      me.state = "idle";
      throw new Error("The speech model couldn't run here (" + ((err && err.message) || "unknown") + "). You can still type it.");
    });
  }

  function cancel() {
    if (me.state === "recording" || me.state === "starting") { release(); chunks = []; count = 0; }
    me.state = "idle";
    return Promise.resolve();
  }

  me.call = function (method) {
    if (method === "start") return start();
    if (method === "stop") return stop();
    if (method === "cancel") return cancel();
    if (method === "status") return Promise.resolve({ state: me.state, seconds: me.seconds, level: me.level, progress: me.state === "transcribing" ? me.progress : 0 });
    if (method === "info") return Promise.resolve({ available: me.ready, modelReady: !!workerReady });
    return Promise.reject(new Error("Not available."));
  };
  me._downsample = downsample; // for the tests

  root.VictisWebVoice = me;
})(typeof window !== "undefined" ? window : this);
