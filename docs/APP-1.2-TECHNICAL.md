# App 1.2: how notifications, alerts, force update, permissions and refresh work

For developers who maintain the app. Plugin 2.22+ is needed on the website for direct notifications.

## Notifications (src/remote/push.ts, plugin includes/class-app-push.php)

```
App Center "Send" ──► wp_fileora_app_pushes (history row, status "sending")
                  ├─► FCM topic messages, 4 styles in parallel  ──► apps 1.1 and older
                  └─► one FCM message per registered phone, 50 in parallel (HTTP/2) ──► apps 1.2+
                       results per phone: accepted / failed / removed (UNREGISTERED tokens deleted)
```

- **Registration**: when the website's config has `push_direct: true`, the app POSTs `/wp-json/fileora/v1/app-push-token` with `{install, platform, version, on, token, cats, quiet, private}`. This happens at start, on resume, when settings change, when the token rotates (`onTokenRefresh`), and at least daily. Once the site has accepted the token, the app leaves the old topics and keeps only `app-all` and `app-<platform>` (for the Firebase Console). If registration fails, the old topics stay, so notifications keep arriving.
- **No duplicates**: one token row per phone (the same token under an older install id is deleted). Android `tag` plus `collapse_key`, and iOS `apns-collapse-id`, are `fileora-<id>`, so a repeat replaces the earlier copy. The history is keyed by notification id.
- **App states**: in the foreground, `onMessage` shows Fileora's own banner (components/InAppBanner) plus a silent copy in the Android shade (iOS lists it in Notification Centre: firebase.json `["sound","list"]`). In the background or closed, the system shows it. index.js `setBackgroundMessageHandler` saves a copy to `inbox-pending.json`, and Alerts merges it at the next start.
- **Tracking**: Firebase acceptance per phone (App Center → History), app-reported `push received/opened <id>` events (App Monitoring), and Firebase's own delivery reports (label `push-<id>`).

## Alerts (src/remote/inbox.ts, screens/AlertsScreen + AlertDetailScreen)

- The source of truth is the website history (`inbox` in app-config: up to 100 items, 30 days by default, full text up to 1000 characters). Phones that were offline get it at their next refresh. The phone's own copies (foreground, tapped, background) are merged by id. The website copy wins for the text; the phone copy keeps the time it arrived.
- **Read state**: per id (`read[]`) plus `readBefore` ("Mark all as read", and the 2-day starting point of a fresh install). Opening the detail screen marks the alert read. A tapped notification opens the detail screen. Its button opens the target (tool, link, update, …).
- Read state is kept per phone: the app has no accounts.

## Force update (src/remote/remote.ts `requiredVersion` / `mustUpdate`, components/RemoteGate)

- Versions are normalised (`v1.2`, ` 1.2.0 `, `1.2.0-beta`), and `1.2` equals `1.2.0`.
- The screen shows only when App Center's switch is on and `installed < min(minimum, latest)`. A minimum above "latest" can't block an app that already has the newest version.
- "Try again" always asks the website (no cached copy). The screen shows the installed and the required version. App Center can set its own title and text with `{version}` and `{required}`.
- Tests: `__tests__/version.test.ts`.

## Fresh data (pull-to-refresh, resume)

- The config request uses a unique URL, `Cache-Control: no-cache` and `If-None-Match`. The plugin answers `no-store` with an ETag, and `304` when nothing changed. A LiteSpeed/WP Rocket/CDN copy or the phone's HTTP cache can no longer show old settings.
- Pull-to-refresh: the ring turns until the request has finished, then shows "Updated" or "Couldn't refresh. Showing saved info." It never shows success without new data. Coming back to the app refreshes at most once every 15 seconds.

## Permissions (components/Onboarding, lib/capture.ts)

| Feature | Android | iPhone |
|---|---|---|
| Notifications | POST_NOTIFICATIONS (13+), asked on the first-launch screen after the explanation, or from Settings | asked once, the same way |
| Choose files and photos | system pickers, no permission | system picker, no permission |
| Save to Downloads | Android 9 and older: storage, asked at the first save | — |
| Save to Photos | — | NSPhotoLibraryAddUsageDescription, asked once |
| Camera / scanner | none (Google's scanner or the camera app; CAMERA is removed from the manifest) | asked at the first scan, after Fileora's explanation |

A "no" is never asked again automatically. If the permission is blocked, the app offers the phone's Settings. A permission revoked in the phone's settings is noticed on resume (topics and direct registration are removed).

## CI deep links (screenshots, local tests)

`fileora://setup`, `fileora://setup/done`, `fileora://demo/alerts`, `fileora://demo/alert`, `fileora://demo/banner` (iOS: launch arguments `-FileoraSetup`, `-FileoraDemo`). Demo alerts exist only on that phone and their ids start with `demo-`.

## App 1.2.5 (plugin 2.25, server 2.9)

- **Server progress** (`src/lib/serverJob.ts`): the upload goes through XMLHttpRequest, so the
  screen shows how much is sent ("Uploading 45% · 2.1 MB / 4.6 MB"). When no data gets through
  for 45 seconds (`STALL_MS`) the upload is stopped and tried again (next address, or a second try
  on the website). While the server works, its step (`stage`) and a percentage (`percent`, only
  when the server can measure it) are shown; otherwise a moving bar. The download reports how much
  has arrived. "File processing speed depends on your internet connection." shows only during the
  upload and the download.
- **Get the results**: a task that reached the server is kept in `DATA/server-jobs.json` (job id,
  its one-task token, file names; no file contents) for up to 55 minutes. If the app was closed or
  lost the connection, the tool's screen offers "Get the results" (`resumeServerTool`). Done,
  failed or cancelled tasks are removed from the list.
- **Report a problem** (`src/screens/ReportScreen.tsx`, `src/lib/report.ts`): Settings → More,
  and the button in a tool's error message. Sends category, message, optional e-mail, tool id,
  error text, app version and system version to `POST /wp-json/fileora/v1/feedback` (Fileora →
  Reports & Feedback). Shown only when app-config has `report: true` and the "Report a problem"
  control isn't hidden.
- **App Center controls**: `adwhy` (the "Why you see ads" row), `notifsec` (hide or grey out the
  whole Notifications & privacy group; people's choices stay as they are) and `report`. "Share
  anonymous usage" hidden with "keep each person's choice" (value null) keeps sharing as it was.
- **Badges**: app-config `badges.device` / `badges.server` hide "On your phone" / "Fileora server"
  on tool cards and the where-it-runs box on tool screens.
- **Update availability**: app-config `update.available` (false = don't announce the newest
  version yet; a forced minimum still applies) and `update.released` (release time, shown on
  Settings → App updates).

## App 1.2.6

- **One row per file** on the processing card of server tools (two or more files), like the website
  (plugin 2.25): name, size, status (Waiting · Uploading 40 % · In line · Processing · Processing 45 %
  · Downloading · Done · Failed with the reason) and a thin bar; a moving bar while a step can't be
  measured (still when the phone asks for less motion). "2 of 4 files done" above the list.
- Rows follow the upload (the bytes sent tell which file is going up), the server's `items`
  (server 2.9: each file's status inside a task; older servers: "done of total"), the download, and
  the result (files the server couldn't process show its reason). Parts of up to `SERVER_BATCH` files
  are tracked separately: a part that fails marks only its own rows.
- Logic in `src/lib/fileRows.ts` (tested in `__tests__/fileRows.test.ts`), list in
  `src/components/FileRows.tsx`. "Get the results" shows the rows too.
- CI screenshots: `fileora://demo/progress/server` and `fileora://demo/progress/upload`.

## App 1.2.7

- **Grids fixed on every phone** (Motorola, Samsung, OnePlus…): Home quick tools, Home categories and
  the page grid were one wrapping row with measured cell widths; on fractional screen densities the
  second card didn't fit by a fraction of a pixel and every card sat alone at half width.
  `src/components/Rows.tsx` builds real rows (cells `flex: 1`), which never wrap. Shared screen grid:
  `space-between` instead of a fixed gap.
- **Text size** (Settings → Appearance): Small 90 % · Normal · Large 115 % · Extra large 130 %, on
  top of the phone's own font size. Applied in the app's `Text` (`src/i18n/Text.tsx`) to every text,
  saved on the phone (`store.textSize`).

## App 1.3.0

- **Credits** (needs Fileora Core 2.29+, App Center → Credits). app-config `credits`:
  `on, limit_mb, ads_at_pct, renew_mb, reset (never|daily|weekly|monthly), renew_method (instant|reward),
  block, epoch, house`. Off or missing = nothing changes in the app.
  - Usage: every finished task adds its input bytes (`store.logDone` → `store.onDone` hook →
    `src/credits/credits.ts`). Kept on the phone only (`store.credits`: bytes, period key, epoch).
    No accounts: clearing app data starts at 0.
  - Rules in `src/credits/creditsLogic.ts` (tested in `__tests__/credits.test.ts`): threshold =
    floor(limit × pct / 100); bar green → amber from 80 % → red from the threshold, tick at the
    threshold; a new day / week (Monday) / month, a changed reset period or a new App Center `epoch`
    starts at 0.
  - Settings (`src/credits/CreditsCard.tsx`): banner "Please renew credits" from the threshold, Account
    line "Credits almost finished", credits card with "Renew credits", note, and the dashed ad box (the
    site's own ad from App Center, else the AdMob `tool_banner` unit when live, else just the text).
  - Renew: instantly, or after a rewarded video (`watchRewarded`, uses the `reward_adfree` unit) when
    App Center asks for it; without a video available it renews anyway.
  - `block`: at 100 % server tools show "Please renew credits" (ProcessScreen); phone tools always run.
- **Dark mode colours**: `android:forceDarkAllowed=false` (values-v29, values-v31) and
  `setForceDarkAllowed(false)` in MainActivity, so phone makers' "dark mode for apps" no longer fades
  festival banners, the logo and the header icons. The festival banner keeps the festival's own colours
  in both themes; over an uploaded picture its text gets a soft shadow.
- **Text size default: Small** (0.9) after install; state saved by 1.2.7 with Normal moves to Small once
  (`store.textSizeV`).
- Version 1.3.0 (versionCode 10300).

## App 1.4.0

Needs Fileora Core 2.30+ (and processing server 2.11+ for the server check).

- **Credits popups** (`src/credits/CreditsPopups.tsx`, rules in `creditsLogic.ts`, tested):
  - `CreditsWarn` "running low": from App Center `warn.pct`, as often as `warn.every`
    (period | day | start | hours); can be closed ("Later").
  - `CreditsLock` "used up": no close/skip. `lock.scope` = tools (screens Tool, Process, ScanEditor,
    Scanner, Shared are covered; Back leaves the tool) or app (everything, Android back blocked).
  - Texts/button/colour/glass-or-solid from App Center (`warn`, `lock`, `popup`); null = app's text.
- **Renewal** (`renewCredits`): rewarded video (`rewardUnit()`, works during ad-free hours too); only
  `EARNED_REWARD` renews; closed early = nothing; no video = `no_ad` (wait | renew). Renew gives the
  whole limit (`renew_full`) or `renew_mb`.
- **Server check** (`credits.server`): every upload sends `X-Fileora-Install` (random UUID kept in
  `store.installId`, no personal data); the app shows the server's count (`GET /app/v1/credits`),
  402 `need: credits` = used up. With `credits.ssv` the rewarded ad carries
  `serverSideVerificationOptions {userId: installId, customData: 'credits'}`; Google's signed callback
  renews on the server, the app waits for it (`pending` while it hasn't arrived).
- **Settings → Ads & credits** (`AdsScreen`): ads on/off, credits card, how ads and credits work.
- **Social icons** under the version (`SocialLinks`), from `links.social` (App Center → Manage → Links).
- **Glass design**: `theme.glass()` (see-through card, light edge, soft shadow; flat in long lists),
  `Backdrop` (static soft gradient + glows) on every screen, see-through header and tab bar. No real
  blur (too heavy on mid-range Android); floating panels stay solid (`theme.card`).
- Version 1.4.0 (versionCode 10400).
