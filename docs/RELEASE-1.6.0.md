# Fileora app 1.6.0: file conversion update

Version name **1.6.0** · Android versionCode **10600** · iOS build **10600** (`MARKETING_VERSION 1.6.0`)
Replaces 1.5.1 (versionCode 10501). Package `in.fileora.app` and the signing key are unchanged. The version comes from `package.json` only; Gradle derives versionCode from it (`1*10000 + 6*100 + 0`).

## Release notes (for testers and Play Console)

- A new **Conversion screen** shows a circular progress, the percentage, the status ("Uploading 80%", "Converting on the server…") and how many files are completed, pending and failed, with a row for each file.
- Conversions keep going when you leave the tool's screen. A bar on every other screen shows "Converting · 3 of 7 files · 42%".
- **Android:** the conversion continues in the background with a progress notification, and you get a notification when it is ready or did not finish.
- If the phone is **not connected**, the app asks "Your device is not connected to the internet. Are you sure you want to continue?" (Accept / Cancel). Accept waits for the connection and starts by itself.
- A dropped connection is no longer a silent failure: the screen says "Trying to reconnect…", a file that did not go through is sent again once the internet is back, and a result stays on the server for 55 minutes ("Get the results").
- One failed file does not stop the others. "Retry failed files" sends only the files that failed.
- The same files can't be converted twice at the same time (no duplicate uploads).
- The app connects to the processing server when it opens and when you come back to it.
- (from 1.5.1) Text to PDF: very long words and web addresses no longer run off the page.

## What changed in the code

Server and backend: **no change**. Server 2.13.0 works as it is. No database, environment or deployment change.

### Added
| File | What it is |
|---|---|
| `src/lib/conversions.ts` | The conversion manager: state, progress over all files, counts, history, duplicate guard |
| `src/lib/net.ts` | Internet check (processing server first, then the website), the Accept / Cancel question, waiting for the connection |
| `src/lib/convNotify.ts` | Progress and "ready / failed" notifications (Android service on/off, text) |
| `src/lib/apiWarm.ts` | Connects to the processing server at start and on return |
| `src/screens/ConversionScreen.tsx` | The Conversion screen |
| `src/components/ConversionBar.tsx` | The bar on other screens |
| `android/.../ConversionService.kt` | Foreground service + progress notification (Android) |
| `__tests__/conversions.test.ts` | 13 tests (manager, progress, duplicates, internet check, notification text) |
| `docs/RELEASE-1.6.0.md` | This file |

### Modified
| File | Change |
|---|---|
| `src/screens/ProcessScreen.tsx` | Internet question before a server task; reports to the manager; opens the Conversion screen; a server task is no longer cancelled when the screen is left; waits for the internet and sends a part again; Retry; no ad after the person has left |
| `src/lib/serverJob.ts` | "reconnecting" progress, up to ~2 minutes of failed status checks before a task is kept for "Get the results" (was ~1 minute), `isUnreachable`, `forgetVpsFailure` |
| `src/lib/fileRows.ts` | `resetPart` |
| `src/components/FileRows.tsx` | `Row` exported (the Conversion screen uses it) |
| `src/lib/native.ts` | `conversionStart / Update / Stop` (Android) |
| `src/remote/push.ts` | A conversion notification opens the Conversion screen |
| `src/navigation/types.ts`, `App.tsx` | Route `Conversion`, the bar, start of the manager, notifier and server warm-up |
| `android/.../FileoraNativeModule.kt` | Three methods for the service |
| `android/app/src/main/AndroidManifest.xml` | `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, the service (`dataSync`) |
| `assets-shared/engine/modules/converter.js` | (1.5.1) Text to PDF long-word fix |
| `package.json`, `package-lock.json`, `ios/FileoraApp.xcodeproj/project.pbxproj` | 1.6.0 / 10600 (iOS was still 1.4.0 / 10400) |
| `__tests__/serverJob.test.ts` | 2 tests (reconnecting, outage length) |

### Removed
Nothing.

## New permissions and Play Console

- Android: `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_DATA_SYNC`. Play Console → App content → **Foreground service permissions** asks what the service does and for a short video: "Keeps a file conversion running with a progress notification while the person uses another app". The permission is used only while a conversion runs.
- No new libraries. `POST_NOTIFICATIONS` was already declared.

## How to build (same as before, see docs/BUILD-ANDROID.md)

Easiest: push to GitHub `main`. GitHub Actions (**Build Android APK**) builds the signed `fileora-apk` and `fileora-aab` from the same commit with your existing signing secrets. Or on your computer:

```bash
npm ci
cp /path/to/google-services.json android/app/        # not in the ZIP
export FILEORA_KEYSTORE_FILE=... FILEORA_KEYSTORE_PASSWORD=... FILEORA_KEY_ALIAS=... FILEORA_KEY_PASSWORD=...
npx tsc --noEmit && npx eslint App.tsx src && npx jest
cd android && ./gradlew assembleRelease bundleRelease
```
Use the **same signing key as before**. Without the secrets Gradle signs with the public test key, which Google Play and phones with the earlier app will refuse.

APK: `android/app/build/outputs/apk/release/app-release.apk` · AAB: `android/app/build/outputs/bundle/release/app-release.aab`.

## Installing for the 14 testers

- **APK:** send `app-release.apk` (link or file). Each tester allows "Install unknown apps" for the app they open it with and installs. It updates the earlier app only when it was signed with the same key; otherwise uninstall first (files inside Fileora are deleted).
- **Google Play:** Play Console → Test and release → Testing → Closed (or Internal) testing → Create release → upload the AAB, release name `1.6.0`, paste the notes above. Testers open the opt-in link and install from Play.

## Testing

Done here (all passed):
- `npx tsc --noEmit`, `npx eslint` on the changed files (no errors), `npx jest`: 13 suites, 89 tests
- Android and iOS JavaScript bundles build (Metro)
- Tests cover: overall percentage, completed / pending / failed counts, duplicate refusal, history after the end, cancel and lost connection states, the exact internet question and its buttons, waiting for the connection, the notification texts, reconnecting during polling, a 2-minute outage, a longer outage keeps the task

**Not done here** (this workspace has no phone, emulator or Android SDK, and its network blocks the SDK download): the Kotlin service was written against the existing notification code but **has not been compiled**, and the 12 scenarios below have **not been run on real Android and iOS devices**. Please run them on one Android phone and one iPhone before release:

| # | Scenario | Expected |
|---|---|---|
| 1 | One file (Word to PDF) | Conversion screen opens, ring goes to 100%, "View results" shows the file |
| 2 | 10+ files | "X of 10 files", each row has its own status; ZIP in the result |
| 3 | Slow internet (throttle) | Progress moves; no failure unless data stops for 45 s (then it is sent again) |
| 4 | Aeroplane mode, tap Convert | Question with Accept / Cancel. Cancel: back. Accept: "Waiting for the internet…", turn data on: starts by itself |
| 5 | Switch to another app during conversion | Android: progress notification; iOS: see known issues |
| 6 | Minimise during conversion | Same as 5 |
| 7 | Come back during processing | Conversion screen / bar shows the latest status |
| 8 | Finish while in another app | Android: "… is ready" notification, tap opens the Conversion screen |
| 9 | A bad file among good ones | Others finish; the bad one is "Failed" with the reason; "Retry failed files" sends only it |
| 10 | Turn data off during processing, on again within 2 minutes | "Trying to reconnect…", then continues |
| 11 | Go to Files / Home during conversion | The bar shows progress; the task is not stopped |
| 12 | Two tools at the same time | Bar says "2 conversions"; each has its own Conversion screen |

## Known issues and limits

- **iOS** gives apps only a short time after they are left and offers no progress notification without extra native code. The server keeps working; when the person returns, the app fetches the result (up to 55 minutes) and the Conversion screen shows the status. A "ready" notification while the app is closed on iOS needs a push from the server (not in 1.6.0).
- **Android** may stop background work on some phones (Xiaomi, Vivo, Oppo…) unless battery is "Unrestricted" (Settings → Check notifications has the shortcut). If it stops, the result can still be fetched with "Get the results".
- A task that was running when the app was swiped away shows as "stopped"; "Get the results" fetches it.
- "Retry failed files" after the tool's screen was closed opens the tool; the files are picked again (their ids are not kept).
- On-device tools (Text to PDF, merge, compress…) do not use the internet and are unchanged: no question, no service.
- Not verified here: Android 15 behaviour of the `dataSync` service on a real device, and the exact look of the Conversion screen on small phones.
