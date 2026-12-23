# Fileora App 1.6.1 (versionCode 10601)

Fix release on top of 1.6.0. Same server (2.13.0); no server or website change.

## What changed
- **Progress notification on Android (ConversionService.kt).** On a Xiaomi / HyperOS phone 1.6.0 showed no
  notification while a conversion ran in the background, although Notifications were allowed.
  - The notification is now posted directly first, and the foreground service is requested after it, so the
    notification no longer depends on the service starting. If the phone refuses the service, the notification stays.
  - New channel "File conversion progress" (normal importance, silent: no sound, no vibration). Some phones
    fold "low importance" channels where nobody sees them. The old 1.6.0 channel is removed.
  - The notification shows at once on Android 12+ and removes itself after 20 minutes if the app was killed.
  - A progress notification left behind by a killed app is cleared when the app starts.
  - Reasons Android gives for refusing the service are written to the log (tag `FileoraConv`).
- **Conversion screen hint (Android).** When notifications for Fileora are off, the screen says so and has a
  "Turn on notifications" button (system permission, or the app's notification settings if the phone blocked it).

## Not changed
Everything else from 1.6.0 (conversion screen, no-internet prompt, retry, background conversion). iOS: only the version number.

## Test (Android)
1. Start a server tool (e.g. PDF to Word) with 3+ files, tap "Continue in background", press Home.
2. Pull down the notification panel: "PDF to Word · 1 of 3 files" with a progress bar, updated while it runs.
3. When it ends: the "… is ready" notification; tapping it opens the Conversion screen.
4. Turn notifications off for Fileora in the phone settings, start a conversion: the Conversion screen shows the hint and the button.
