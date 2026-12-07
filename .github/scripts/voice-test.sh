#!/usr/bin/env bash
# Checks voice entry end to end on the emulator, with no microphone and no sound: a spoken sentence (made by
# espeak-ng in the workflow) is put in the app's files folder as voice-test.wav, and a debug build writes it
# down with Whisper when it starts and logs "voice test: <text>". Nothing here uses Google.
set -u
WAV="$1"
PKG=$(node -p "require('./android-app/capacitor.config.json').appId")
OUT=smoke
mkdir -p "$OUT"
fail() { echo "::error::$1"; adb logcat -d > "$OUT/voice-logcat.txt" 2>/dev/null || true; exit 1; }

adb push "$WAV" /data/local/tmp/voice-test.wav >/dev/null || fail "couldn't copy the test recording to the emulator"
adb shell am force-stop "$PKG"
adb shell run-as "$PKG" mkdir -p files
adb shell run-as "$PKG" cp /data/local/tmp/voice-test.wav files/voice-test.wav || fail "couldn't put the test recording in the app's folder"
adb logcat -c
adb shell am start -n "$PKG/.MainActivity" >/dev/null || fail "could not start the app"

said=""
for i in $(seq 1 60); do
  sleep 5
  said=$(adb logcat -d -s VictisSpeech:I | grep -o 'voice test: .*' | head -1)
  [ -n "$said" ] && break
done
adb logcat -d -s VictisSpeech:I > "$OUT/voice-logcat.txt" || true
cat "$OUT/voice-logcat.txt"
[ -n "$said" ] || fail "Whisper didn't write down the test recording within 5 minutes"
echo "$said"
text=$(echo "$said" | sed 's/^voice test: //' | tr 'A-Z' 'a-z')
case "$text" in
  *"(failed)"*) fail "Whisper couldn't load or read the test recording" ;;
esac
echo "$text" | grep -q "egg" && echo "$text" | grep -q "toast" || fail "Whisper wrote down the wrong words: $text"
echo "Voice test passed."
