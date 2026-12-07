/*
 * Voice entry for the mic button in a browser, with Whisper on this device (webvoice.js). It gives the page a small
 * speech interface, window.VictisSpeechRecognition (marked victisWhisper), with the part of the Web Speech interface
 * the mic button uses: start, stop, abort, lang, onstart, onresult, onerror and onend. It stops by itself once the
 * person has spoken and gone quiet, then Whisper writes it down.
 *
 * In the Android app, victis-android.js gives the page the same interface with the VictisSpeech plugin (whisper.cpp
 * on the phone), so this file steps aside there. Never the browser's own SpeechRecognition: Chrome's, even
 * "on device", is Google's.
 * Copyright Victis Systems. All rights reserved.
 */
(function (root) {
  "use strict";
  if (root.VictisSpeechRecognition) return;
  var cap = root.Capacitor;
  if (cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()) return;
  var voice = root.VictisWebVoice;
  if (!voice) return;

  // When to stop on its own: after 1.5 s of quiet once the person has talked, after 8 s if they never do, or at 30 s.
  var QUIET_STOP = 1.5, WAIT_FOR_SPEECH = 8, MAX_SECONDS = 30, MIN_LOUD = 0.05, LOUD_CAP = 0.25;

  /** Decides from the level (0..1, every ~0.1 s) whether someone is still talking. The quiet floor is the
   *  quietest one-second stretch so far, so a noisy room doesn't count as talking. */
  function quietWatch() {
    var t = 0, floor = Infinity, win = [], winT = 0, winSum = 0, spoke = 0, heard = false, quiet = 0;
    return function (level, dt) {
      dt = dt > 0 ? Math.min(dt, 2) : 0.1;
      level = level > 0 ? Math.min(1, level) : 0;
      t += dt;
      win.push([dt, level]);
      winT += dt;
      winSum += dt * level;
      while (win.length > 1 && winT - win[0][0] >= 1) { winT -= win[0][0]; winSum -= win[0][0] * win[0][1]; win.shift(); }
      if (winT >= 1) floor = Math.min(floor, winSum / winT);
      var est = isFinite(floor) ? floor : winSum / winT;
      var loud = level > Math.max(MIN_LOUD, Math.min(est * 2.5, LOUD_CAP));
      if (loud) { spoke += dt; quiet = 0; if (spoke >= 0.3) heard = true; } else quiet += dt;
      if (heard && quiet >= QUIET_STOP) return "stop";
      if (!heard && t >= WAIT_FOR_SPEECH) return "nothing";
      if (t >= MAX_SECONDS) return "stop";
      return "listen";
    };
  }

  function fire(rec, name, ev) {
    var fn = rec["on" + name];
    if (typeof fn === "function") {
      try { fn.call(rec, ev || {}); } catch (e) { /* the page's own handler failed; nothing to do here */ }
    }
  }

  function VictisSpeechRecognition() {
    this.lang = "en-US";
    this.continuous = false;
    this.interimResults = false;
    this.maxAlternatives = 1;
    this.onstart = this.onend = this.onerror = this.onresult = null;
    this._active = false;
    this._timer = null;
  }
  VictisSpeechRecognition.victisWhisper = true;
  /** True once voice/ is here, so Whisper can run in this browser. */
  VictisSpeechRecognition.available = function () { return voice.check(); };

  function finish(rec) {
    if (rec._timer) { clearInterval(rec._timer); rec._timer = null; }
    if (!rec._active) return;
    rec._active = false;
    fire(rec, "end");
  }

  VictisSpeechRecognition.prototype.start = function () {
    var rec = this;
    if (rec._active) return;
    rec._active = true;
    rec._stopping = false;
    voice.check().then(function (ok) {
      if (!ok) throw new Error("Voice entry isn't set up in this browser.");
      return voice.call("start");
    }).then(function () {
      if (!rec._active) { voice.call("cancel"); return; }
      fire(rec, "start");
      var watch = quietWatch(), last = Date.now();
      rec._timer = setInterval(function () {
        var now = Date.now(), dt = (now - last) / 1000;
        last = now;
        var said = watch(voice.level, dt);
        if (said === "stop") rec.stop();
        else if (said === "nothing") {
          rec._nothing = true;
          rec.stop();
        }
      }, 100);
    }, function (err) {
      if (rec._active) fire(rec, "error", { error: "not-allowed", message: (err && err.message) || "" });
      finish(rec);
    });
  };

  VictisSpeechRecognition.prototype.stop = function () {
    var rec = this;
    if (rec._timer) { clearInterval(rec._timer); rec._timer = null; }
    if (!rec._active || rec._stopping) return;
    rec._stopping = true;
    var nothing = rec._nothing;
    rec._nothing = false;
    if (voice.state !== "recording") { finish(rec); return; }
    var job = nothing ? voice.call("cancel").then(function () { return { text: "" }; }) : voice.call("stop");
    job.then(function (r) {
      var text = String((r && r.text) || "").trim();
      // One full stop at the end is dropped: the text goes into a box (a food or a search), not a sentence.
      if (/[^.]\.$/.test(text)) text = text.slice(0, -1).trim();
      if (!rec._active) return;
      if (text) {
        var result = [{ transcript: text, confidence: 1 }];
        result.isFinal = true;
        fire(rec, "result", { results: [result], resultIndex: 0 });
      } else {
        fire(rec, "error", { error: "no-speech" });
      }
    }, function (err) {
      if (rec._active) fire(rec, "error", { error: "aborted", message: (err && err.message) || "" });
    }).then(function () { finish(rec); });
  };

  VictisSpeechRecognition.prototype.abort = function () {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    this._active = false;
    voice.call("cancel");
  };

  VictisSpeechRecognition._quietWatch = quietWatch; // for the tests
  root.VictisSpeechRecognition = VictisSpeechRecognition;
})(typeof window !== "undefined" ? window : this);
