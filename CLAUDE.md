# Nutrition Life

Nutrition Life is an Android-only app from Victis. It is completely free, has no tracking of any kind, and keeps all data on the device.

It is built from Victis Life's code and shows only the Meals tab (`window.VICTIS_LIFE_TAB=1` in `index.html`). Code that only Life's other tabs used has been removed, so the file holds just what this tab needs.

## Rules

- **Android only.** Do not add iOS, desktop, or other platform targets.
- **Bug fixes only, no new features.** This is the free, basic app. New features go in the paid Nutrition app (victis-nutrition). Derek: "Stop adding features to something that was already made more basic."
- **Web version.** The same files are also hosted at https://nutrition-life.victis.systems/ so Derek can open and install the app from his phone's browser: "I use the apps through website of PWA." `wrangler.toml`, `scripts/build-site.mjs` and `.github/workflows/deploy-web.yml` put it live from main. It's the same app, not another platform target, and hosting it adds no network call to the app.
- **No analytics, ads SDKs, or tracking libraries** without the owner's explicit approval.
- **All data stays on the device.** Do not add accounts, cloud sync, remote storage, or any feature that sends user data off the device.
- **Report a bug is the one thing that goes online.** Derek, 2026-12-07: "The bug report can reach Cloudflare and go to the servers there, but what I don't want is I don't want them to use our storage. They can use our bug report." So no sync, no accounts, and nothing else sent to our servers. `victis-report-bug.js` is copied unchanged from `Z:\Workshop\VictisApps\_kits\report-bug\web\`: change the kit, then copy it, never edit the copy.
- **Delete protection.** Derek, 2026-12-08: "Add it to all apps". Delete protection: an optional PIN before anything is deleted, and Recently deleted keeps what you delete for 30 days, on this phone only. `victis-delete-guard.js` is copied unchanged from `Z:\Workshop\VictisApps\_kits\delete-guard\web\` (change the kit, then copy it, never edit the copy); it makes no network calls. It keeps localStorage keys `victis-delete-guard.victis-nutrition-life.pin`, `.tries`, `.forgot` and `.trash`, none of which go in a backup. Every delete goes through `guardDelete()` in `index.html`: the app's own question (unchanged), then the delete PIN when one is set, then a copy in Recently deleted, then the delete; if the copy can't be kept, nothing is deleted. Guarded: a food log entry. Not deletes: editing, logging today's weight again (it replaces today's), restoring a backup (it only adds or updates by id), removing a PIN. `vdgRestore()` puts an item back into its saved list at the place it was (`{ key, item, index }`), leaves it alone if it's already there, and the screens reload it. The Delete protection card (`VdgCard`) sits next to Report a bug; Android Back closes its sheets first. The app's own PIN lock is separate and unchanged. Tests: `tests/delete-guard.spec.js`.
- **Secrets never go in the repo.** That includes signing keystores (`.jks`, `.keystore`), key passwords, `local.properties`, `.env` files, and API keys. Check staged files before every commit.
- **Built for F-Droid.** Every Victis app follows the F-Droid standard in `.github/fdroid/F-DROID.md` (master copy in the victis-systems repo). The "F-Droid check" on every pull request enforces it: keep it green.

## Existing network calls

One feature contacts an outside service, and only when the person asks for it. Do not add to this list without the owner's explicit approval.

- Report a bug sends the person's words, the app version and the Android version to the Victis bug intake (`bugs.victis.systems`), only when they tap Send. With no connection the report waits on the phone and sends by itself once it's back online. The internet permission is optional and is only ever used to send a bug report you write. Nothing else in the app goes online, and your data stays on your phone.
- Backup and the Excel export use tools that ship with the app (`jszip.min.js`, `xlsx.full.min.js`), so the app works with no connection.

The zip library used for backups (`jszip.min.js`, JSZip 3.10.1) ships with the app, so backup and restore make no network request.

## Removed code

Firebase sign-in, cloud sync, cloud account delete, Remote Config, the coach's Firebase server call, and the mailing-list signup were removed from `index.html`. Do not add them back. Some coach labels and settings remain, but nothing calls a coach server.
