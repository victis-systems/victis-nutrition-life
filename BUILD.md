# Building Nutrition Life for Android

The Android app lives in `android-app/`. It wraps the web app (`index.html` in the repo root) with [Capacitor](https://capacitorjs.com) 8. The web app itself is not changed: each build copies it into the Android project.

| | |
| --- | --- |
| App ID (package name) | `systems.victis.nutritionlife` (permanent once the app is on Play) |
| Target and compile SDK | Android 16 (API 36) |
| Minimum Android version | 7.0 (API 24) |
| Permissions | Microphone (for voice entry), and internet only to send a bug report the person writes |

## What you need

- Node.js 22 or newer
- JDK 21
- Android Studio, or the Android SDK command-line tools with API 36 installed

## Build a debug APK

```
cd android-app
npm ci
npm run sync
cd android
./gradlew assembleDebug
```

On Windows, type `gradlew.bat` instead of `./gradlew` (here and below).

The APK is at `android-app/android/app/build/outputs/apk/debug/app-debug.apk`. Install it with `adb install -r app-debug.apk`, or open `android-app/android` in Android Studio and press Run.

Run `npm run sync` again whenever `index.html` changes, so the app gets the new version.

GitHub also checks every pull request (the "Android debug build" check). It builds a debug APK and an unsigned release bundle, checks the app asks for no permissions beyond the microphone and internet (listed in `android-app/allowed-permissions.txt`; internet is only for Report a bug), then opens the APK on an emulator to check the page loads and that Back sends the app to the background. The APK, a screenshot and the log are attached to that run under Artifacts.

## Store screenshots

`.github/workflows/store-screenshots.yml` opens the debug app on a phone-size emulator (1080x1920), loads the made-up sample data from `store/screenshot-plan.cjs`, takes each shot listed there and commits the PNGs to `store/screenshots/` on the same branch. It runs when the latest commit changes that plan or the scripts in `.github/scripts/store-screenshots.*`, or by hand from the Actions tab. A commit that only swaps PNGs doesn't start a run, so a shot you put back by hand stays. GitHub lists the checks for the bot's own commit as waiting for approval; they can be ignored. Nothing in `store/` ships in the app.

## F-Droid listing

F-Droid reads the app's listing from `fastlane/metadata/android/en-US/`: `title.txt`, `short_description.txt`, `full_description.txt`, `changelogs/<versionCode>.txt`, and `images/` (the 512x512 icon, the 1024x500 feature graphic and `phoneScreenshots/`). The text matches the Google Play listing. The screenshots there are copies of `store/screenshots/`, so copy them over again when those change. Each new release needs a `changelogs/<versionCode>.txt` and a git tag such as `v1.0.1`, because F-Droid builds from the tag. Nothing in `fastlane/` ships in the app.

F-Droid builds only from readable source. The app's own code is the `<script type="text/x-victis-app">` block in `index.html`, kept as readable JavaScript: edit it there, and don't squeeze it back onto one line.

The web version serves `jszip.min.js` and `xlsx.full.min.js` from the repo root. The app takes the same files from npm instead (`android-app/package.json`, copied in by `scripts/copy-web.mjs`), so F-Droid can delete the repo copies before it builds. When you update one, change both to the same version.

## Device checks

`.github/workflows/device-checks.yml` installs the debug app on an emulator with the same made-up sample data and prints its findings to the job log: tap targets smaller than 48dp and buttons TalkBack has no name for, the layout at 200% font size, whether data survives rotating the phone and switching dark mode, whether unsaved typing survives Android closing the app in the background, and whether data survives installing over the existing install. It runs when those checks or `android-app/web-extra/` change, or by hand from the Actions tab. It commits nothing.

## Build a signed release for Google Play

Signing is yours to do. Never commit the keystore or its passwords: `*.jks`, `*.keystore` and `keystore.properties` are already ignored by git.

1. Make an upload key once, and keep it somewhere safe outside the repo:
   ```
   keytool -genkeypair -v -keystore ~/victis-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
   ```
   On Windows, use `-keystore %USERPROFILE%\victis-upload.jks` instead. The same upload key can sign all three Life apps.
   Google Play App Signing holds the real app signing key. This upload key only proves the upload came from you, and Google can reset it if it's lost.
2. Build the bundle, either way:
   - **Android Studio:** open `android-app/android`, then **Build > Generate Signed App Bundle or APK > Android App Bundle**, pick your keystore, and choose **release**.
   - **Command line:** create `android-app/android/keystore.properties` (git ignores it) with these four lines, then run `npm run sync` in `android-app` and `./gradlew bundleRelease` in `android-app/android`:
     ```
     storeFile=/full/path/to/victis-upload.jks
     storePassword=...
     keyAlias=upload
     keyPassword=...
     ```
     On Windows, write `storeFile` with forward slashes, for example `C:/Users/you/victis-upload.jks`, and run `gradlew.bat bundleRelease`.
3. Upload the `.aab` file to the Play Console. Android Studio puts it in `android-app/android/app/release/`; the command line puts it in `android-app/android/app/build/outputs/bundle/release/`.

Before each new upload, raise `versionCode` (by 1) and `versionName` in `android-app/android/app/build.gradle`. Play rejects a bundle whose `versionCode` it has already seen.

## How the Android app differs from the website

- **The internet permission is optional and is only ever used to send a bug report you write. Nothing else in the app goes online, and your data stays on your phone.** Report a bug sends your words, the app version and the Android version to the Victis bug intake (bugs.victis.systems), only when you tap Send. The page's own `jszip.min.js` (backups) and `xlsx.full.min.js` (the Excel export) sit next to `index.html` and are copied into the app with it, so nothing is downloaded. If `index.html` ever loads a library from cdnjs, `npm run sync` stops and says so.
- **Saving files.** Backups and exports open Android's "Save to" screen, so people choose where the file goes. Importing a backup uses Android's file picker.
- **Links** (videos, the donation page) open in the phone's browser.
- **Data** is kept in the app's private storage on the phone. Google cloud backup is turned off for the app, so nothing leaves the phone. A direct phone-to-phone transfer when setting up a new phone still carries it over. Data from the website does not move into the app on its own: use the app's backup export and import.
- **Back button.** It goes back if there is somewhere to go back to, and otherwise sends the app to the background. The page can handle it first by listening for the `victisandroidback` event and calling `preventDefault()`.
- **Unsaved typing.** Android may close the app while it is in the background. Whatever the person had typed and not saved yet is kept on the phone when the app goes to the background and put back into the same box when the app opens again (password and PIN boxes excepted; a draft is dropped after six hours).
- **TalkBack.** Buttons that show only a symbol (the gear, the bin, a cross, a plus, the microphone) get a spoken name such as "Settings", "Delete", "Close", "Add" or "Voice entry". Proper labels in `index.html` would be better; this covers the gap.
- **The mic button uses Whisper on the phone, with no Google.** `SpeechPlugin.java` records up to 30 seconds, stops by itself once the person goes quiet, and has whisper.cpp (`android-app/whisper.cpp`, a submodule pinned to v1.9.5, built by `src/main/cpp/CMakeLists.txt`) turn it into text on the phone. The English model (`ggml-base.en-q5_1.bin`, OpenAI's Whisper weights, MIT licence, about 57 MB) is downloaded once at build time by the `fetchWhisperModel` Gradle task, checked against its SHA-256, and packed into the APK, so the app never downloads anything. `victis-android.js` gives the page `window.VictisSpeechRecognition` for it. Android asks for the microphone the first time the button is tapped. The audio isn't kept. It never uses Android's SpeechRecognizer or the browser's speech recognition, because both are Google's on most phones. The web version uses Whisper too: `web/build.mjs` builds `voice/` (the same `ggml-base.en-q5_1.bin`, pinned in `web/models.lock.json`, run in a worker by whisper.cpp built to WebAssembly: `web/engine/`, made on this PC by `web/engine/build-engine.sh` from the same submodule with Emscripten 7.0.4 and pinned by SHA-256 in `web/engine/engine.lock.json`; no ONNX Runtime and no Google code), the deploy puts it online next to the page, and `voice-entry.js` gives the page the same `window.VictisSpeechRecognition`. Without `voice/`, the mic says to type instead. Check it on the emulator: put a 16 kHz mono WAV at `files/voice-test.wav` in the app's folder and open a debug build; the log shows `voice test:` and the text.
- The website's service worker (`sw.js`) is not used in the app.

## For the Play Console

- **Data safety:** the app collects no data on its own. The internet permission is optional and is only ever used to send a bug report you write. Nothing else in the app goes online, and your data stays on your phone. Report a bug sends your words, the app version and the Android version to the Victis bug intake (bugs.victis.systems), only when you tap Send. The report holds no name, email or device ID. Voice entry is turned into text on the phone and the audio isn't kept.
- **Permissions:** microphone (`RECORD_AUDIO`), only for the mic button, and internet (`INTERNET`), only for Report a bug. Play may ask why: "Voice entry for meals, processed on the device." (The other entry an APK tool lists, `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, is AndroidX's internal check that only this app can hold; it gives no access to anything.)
- **Ads:** none.
- **Target API:** 36, which meets Play's current requirement.

## Don't change these later

- The app ID.
- `server.hostname` (`localhost`) and `server.androidScheme` (`https`) in `android-app/capacitor.config.json`. The app's saved data belongs to that address, so changing either one makes existing data look gone.

## Files

- `android-app/capacitor.config.json`: app ID, name and Capacitor settings.
- `android-app/scripts/copy-web.mjs`: copies the web app into `android-app/www/` and adds `web-extra/victis-android.js`.
- `android-app/web-extra/victis-android.js`: the small Android-only script described above.
- `.github/workflows/device-checks.yml` and `.github/scripts/device-checks.*`: the device checks above.
- `android-app/android/`: the Android Studio project. The approved icons are in `app/src/main/res/`.
- `.github/workflows/android-debug.yml`: the debug build check.
- `.github/workflows/store-screenshots.yml` and `store/screenshot-plan.cjs`: the Play Store screenshots.
