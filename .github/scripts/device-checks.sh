#!/usr/bin/env bash
# Device checks on the emulator, for things a phone does that a browser
# doesn't: 200% font size, rotation, dark mode, Android killing the app in
# the background, and installing over an existing install. Prints what it
# finds and small screenshots (base64 JPEG between IMG markers) to the log.
# Nothing here changes the app or the branch.
set -u
APK="$1"
PKG=$(node -p "require('./android-app/capacitor.config.json').appId")
adb shell wm size 1080x1920
adb shell wm density 420
adb shell settings put global hide_error_dialogs 1 || true

wait_ready() { sleep "${1:-12}"; }
start() { adb shell am start -W -n "$PKG/.MainActivity" >/dev/null; wait_ready "${1:-12}"; }
connect() {
  local pid sock
  pid=$(adb shell pidof "$PKG" | tr -d '\r')
  sock=$(adb shell cat /proc/net/unix | tr -d '\r' | grep -o "webview_devtools_remote_$pid" | head -1)
  [ -n "$sock" ] || { echo "no debug socket (pid '$pid')"; return 1; }
  adb forward --remove-all >/dev/null 2>&1 || true
  adb forward tcp:9222 "localabstract:$sock" >/dev/null
}
run() { connect && node .github/scripts/device-checks.mjs "$@"; }
shot() {
  adb exec-out screencap -p > "/tmp/$1.png"
  if command -v convert >/dev/null; then
    convert "/tmp/$1.png" -resize 30% -quality 55 "/tmp/$1.jpg"
    echo "IMG-BEGIN $1"; base64 -w0 "/tmp/$1.jpg"; echo; echo "IMG-END $1"
  fi
}

echo "== Fresh install with sample data"
adb uninstall "$PKG" >/dev/null 2>&1 || true
adb install "$APK" >/dev/null || { echo "::error::install failed"; exit 1; }
start 15
run seed
run state

echo "== Accessibility (normal font)"
run a11y
run layout

echo "== 200% font size"
adb shell settings put system font_scale 2.0
adb shell am force-stop "$PKG"; start 15
run layout
run a11y
shot font200
adb shell settings put system font_scale 1.0
adb shell am force-stop "$PKG"; start 12

echo "== Rotation"
run mark
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1
sleep 5
run state
run layout
shot landscape
adb shell settings put system user_rotation 0
sleep 4
run state

echo "== Dark mode"
run mark
adb shell cmd uimode night yes
sleep 5
run state
shot dark
adb shell cmd uimode night no
sleep 4
run state
shot light

echo "== Android kills the app in the background"
run type
adb shell input keyevent KEYCODE_HOME
sleep 3
adb shell am kill "$PKG"
sleep 2
if adb shell pidof "$PKG" >/dev/null; then echo "[kill] process still running"; else echo "[kill] process was killed"; fi
start 15
run state
run draft

echo "== Install over the existing install"
adb install -r "$APK" >/dev/null && echo "[upgrade] reinstalled"
start 15
run state
echo "Device checks finished."
