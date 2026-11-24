#!/usr/bin/env bash
# Runs inside the emulator job. Sets a 1080x1920 phone screen and a clean
# status bar, opens the app, then hands over to store-screenshots.mjs, which
# loads the sample data from store/screenshot-plan.cjs and takes each shot.
set -eu
APK="$1"
PKG=$(node -p "require('./android-app/capacitor.config.json').appId")
mkdir -p store/screenshots
rm -f store/screenshots/*.png

adb shell wm size 1080x1920
adb shell wm density 420
adb shell settings put global sysui_demo_allowed 1
demo() { adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null; }
demo enter
demo clock -e hhmm 0941
demo battery -e level 100 -e plugged false
demo network -e wifi show -e level 4
demo network -e mobile show -e datatype none -e level 4
demo notifications -e visible false

adb shell settings put global hide_error_dialogs 1 || true
adb install -r "$APK"
# A slow emulator sometimes shows "isn't responding" over everything: tap Wait.
for i in 1 2 3; do
  adb shell am start -W -n "$PKG/.MainActivity"
  sleep 12
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml /tmp/ui.xml >/dev/null 2>&1 || continue
  grep -qE "isn('|&apos;)t responding" /tmp/ui.xml || break
  b=$(grep -o 'text="Wait"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' /tmp/ui.xml | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]' | head -1)
  if [ -n "$b" ]; then set -- $(echo "$b" | tr '[],' '   '); adb shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 )); else adb shell input keyevent KEYCODE_BACK; fi
  echo "Dismissed a system 'isn't responding' dialog."
done
# Set the status bar again now that the app is up (SystemUI can miss the
# first round while the emulator is still busy).
demo enter
demo clock -e hhmm 0941
demo battery -e level 100 -e plugged false
demo network -e wifi show -e level 4
demo network -e mobile show -e datatype none -e level 4
demo notifications -e visible false
PID=$(adb shell pidof "$PKG" | tr -d '\r')
SOCK=$(adb shell cat /proc/net/unix | tr -d '\r' | grep -o "webview_devtools_remote_$PID" | head -1)
[ -n "$SOCK" ] || { echo "::error::No WebView debug socket for $PKG"; exit 1; }
adb forward tcp:9222 "localabstract:$SOCK"
node .github/scripts/store-screenshots.mjs
ls -la store/screenshots
