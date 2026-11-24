# Nutrition Life app icons

A cream apple with a steel blue leaf on #7A4A1F, with the small steel blue (#8DB4D4) Victis V. Nothing in this folder is wired into the app yet; copy the files where the table below says.

## Two layouts

- **Square** (`svg/square.svg`, `play-store/`): the approved design, V in the top-left corner.
- **Launcher** (everything under `res/`): the same V and symbol, with the V moved in toward the centre, just above the symbol, so both sit inside Android's 66dp safe circle. Phones crop launcher icons to a circle, squircle or other shape, and nothing here gets clipped by any of them. The symbol is drawn at 68% of its square-version size so the widest one (Workout's dumbbell) fits; all three apps use the same scale.

## Where each file goes (standard Android project)

| File in `icons/` | Goes to | Notes |
| --- | --- | --- |
| `res/mipmap-anydpi-v26/ic_launcher.xml` | `app/src/main/res/mipmap-anydpi-v26/` | Adaptive icon (Android 8+): background, foreground and themed layer. |
| `res/mipmap-anydpi-v26/ic_launcher_round.xml` | `app/src/main/res/mipmap-anydpi-v26/` | Same icon for `roundIcon`. |
| `res/drawable/ic_launcher_foreground.xml` | `app/src/main/res/drawable/` | Vector foreground: V and symbol on transparent, 108dp canvas. |
| `res/drawable/ic_launcher_monochrome.xml` | `app/src/main/res/drawable/` | One-colour layer for Android 13+ themed icons. |
| `res/values/ic_launcher_background.xml` | `app/src/main/res/values/` | Background colour `#7A4A1F`. Merge into an existing file if one has the same name. |
| `res/mipmap-<density>/ic_launcher.png` | `app/src/main/res/mipmap-<density>/` | Legacy rounded-square icon, 48/72/96/144/192 px, for Android 7.1 and older. |
| `res/mipmap-<density>/ic_launcher_round.png` | `app/src/main/res/mipmap-<density>/` | Legacy round icon, same sizes. |
| `play-store/ic_launcher-playstore.png` | Play Console, Store listing, App icon | 512 x 512, no transparency. |
| `foreground-png/ic_launcher_foreground-<density>-<px>.png` | Optional | PNG copies of the foreground at 108/162/216/324/432 px. Use these instead of the vector only if needed: put each in `mipmap-<density>/ic_launcher_foreground.png` and point `<foreground>` at `@mipmap/ic_launcher_foreground`. |
| `svg/*.svg` | Not shipped | Editable sources: square, full-bleed Play version, adaptive foreground, background and monochrome. |
| `preview.png` | Not shipped | Square, circle crop and squircle crop side by side. |

The simplest route is to copy the whole `icons/res/` tree over `app/src/main/res/` (replacing the template launcher icons Android Studio created) and keep the manifest's usual lines:

```xml
android:icon="@mipmap/ic_launcher"
android:roundIcon="@mipmap/ic_launcher_round"
```

If the project still has Android Studio's default `drawable/ic_launcher_background.xml` or `drawable-v24/ic_launcher_foreground.xml`, delete them so they don't clash with these.

## Play Store icon

The 512 px Play icon is a full-bleed square with no rounded corners, because Google Play applies its own rounded mask and pre-rounded corners would leave a visible edge. It keeps the V in the corner, as approved; Play's mask only rounds the corners and doesn't reach the V.

## Web app icons

`icon-192.png`, `icon-512.png` and `icon-maskable-512.png` at the repo root are the web app's icons. They are rendered from these sources: the two plain ones from `svg/square.svg`, and the maskable one from `svg/adaptive-background.svg` plus `svg/adaptive-foreground.svg`, so its V sits inside the safe circle.
