# Nutrition Life

Nutrition Life is an Android-only app from Victis. It is completely free, has no tracking of any kind, and keeps all data on the device.

It is built from Victis Life's code and shows only the Meals tab (`window.VICTIS_LIFE_TAB=1` in `index.html`). The rest of Life's code is still in the file but is switched off.

## Rules

- **Android only.** Do not add iOS, desktop, or other platform targets.
- **No analytics, ads SDKs, or tracking libraries** without the owner's explicit approval.
- **All data stays on the device.** Do not add accounts, cloud sync, remote storage, or any feature that sends user data off the device.
- **Secrets never go in the repo.** That includes signing keystores (`.jks`, `.keystore`), key passwords, `local.properties`, `.env` files, and API keys. Check staged files before every commit.

## Existing network calls

These features contact outside services today. Do not add to this list without the owner's explicit approval.

- Barcode scanning sends the barcode number to Open Food Facts (`world.openfoodfacts.org`).
- Exercise search sends the exercise name to wger (`wger.de`).
- Spreadsheet and zip features download their libraries from `cdnjs.cloudflare.com` when used.

## Removed code

Firebase sign-in, cloud sync, cloud account delete, Remote Config, the coach's Firebase server call, and the mailing-list signup were removed from `index.html`. Do not add them back. Some coach labels and settings remain, but nothing calls a coach server.
