#!/bin/bash
# GitHub Actions (android.yml, emulator job): installs the APK in the running emulator, takes
# screenshots of the start, the offline engine's self-test and some tool screens.
set -u
APK="${1:-app-release.apk}"
OUT=out/emulator
mkdir -p "$OUT"
adb install -r "$APK"
adb logcat -c
adb shell am start -W -n in.fileora.app/.MainActivity
sleep 25
# app 1.2: the first-launch permissions screen, then Android's own notification question (API 33+)
adb exec-out screencap -p > "$OUT/v12-setup.png"
adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 && adb exec-out cat /sdcard/ui.xml > "$OUT/v12-setup-ui.xml" || true
B=$(adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -E '(text|content-desc)="Allow"' | grep -o 'bounds="[^"]*"' | head -1 | grep -o '[0-9]\+' | tr '\n' ' ')
# tap a button found by its text or description (uiautomator), returns 1 when not found
tapText() {
  local b
  b=$(adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -E "(text|content-desc)=\"$1\"" | grep -o 'bounds="[^"]*"' | head -1 | grep -o '[0-9]\+' | tr '\n' ' ')
  [ -n "$b" ] || return 1
  set -- $b
  adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
}
if [ -n "$B" ]; then
  set -- $B; adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); sleep 3
  adb exec-out screencap -p > "$OUT/v12-setup-system-question.png"
  # answer Android's question with its own button (Back here would close the app)
  tapText "Don.t allow" || tapText "Don’t allow" || adb shell input keyevent 4
  sleep 2; adb exec-out screencap -p > "$OUT/v12-setup-after.png"
fi
# app 1.2.2: close the first-launch screen the way people do: scroll down and tap Continue
read SW SH < <(adb shell wm size | tail -1 | sed 's/.*: //; s/x/ /' | tr -d '\r')
adb shell input swipe $((SW / 2)) $((SH * 80 / 100)) $((SW / 2)) $((SH * 20 / 100)) 300; sleep 1
if tapText "Continue"; then sleep 3; adb exec-out screencap -p > "$OUT/v122-setup-continue.png"; else echo "Continue not found" > "$OUT/v122-setup-continue.txt"; fi
adb shell am start -W -a android.intent.action.VIEW -d fileora://setup/done in.fileora.app
sleep 4
adb exec-out screencap -p > "$OUT/home.png"
adb shell am start -W -a android.intent.action.VIEW -d fileora://selftest in.fileora.app
sleep 75
adb exec-out screencap -p > "$OUT/selftest.png"
adb shell input keyevent 4
sleep 2
for t in watermark sign examphoto organize imgblur ocr; do
  adb shell am start -W -a android.intent.action.VIEW -d "fileora://tool/$t" in.fileora.app
  sleep 8
  adb exec-out screencap -p > "$OUT/tool-$t.png"
  adb shell input keyevent 4
  sleep 2
done
# app 1.0: new tool screens
for t in txt2pdf jpg2avif; do
  adb shell am start -W -a android.intent.action.VIEW -d "fileora://tool/$t" in.fileora.app
  sleep 8
  adb exec-out screencap -p > "$OUT/tool-$t.png"
  adb shell input keyevent 4
  sleep 2
done
# app 1.0: pull to refresh on Home (Fileora logo with the ring), caught while it spins.
# Coordinates from the screen size (the CI emulator is small, e.g. 320 x 640).
read W H < <(adb shell wm size | tail -1 | sed 's/.*: //; s/x/ /' | tr -d '\r')
X=$((W / 2))
adb shell am start -W -n in.fileora.app/.MainActivity
sleep 4
adb shell input swipe $X $((H * 28 / 100)) $X $((H * 85 / 100)) 900
adb exec-out screencap -p > "$OUT/refresh.png"
sleep 0.3
adb exec-out screencap -p > "$OUT/refresh-2.png"
sleep 3
adb exec-out screencap -p > "$OUT/refresh-done.png"
# Closes App Center's Daily Update popup (its X button is labelled "Close"), so Home is visible
close_popup() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || return 0
  B=$(adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep 'content-desc="Close"' | grep -o 'bounds="[^"]*"' | head -1 | grep -o '[0-9]\+' | tr '\n' ' ')
  if [ -n "$B" ]; then set -- $B; adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); sleep 1; fi
}
# app 1.0: Home categories with a 30% larger "Display size" (two cards per row must stay)
D=$(adb shell wm density | head -1 | sed 's/.*: //' | tr -d '\r')
adb shell am force-stop in.fileora.app
adb shell wm density $((D * 130 / 100))
sleep 3
adb shell am start -W -n in.fileora.app/.MainActivity
sleep 10
close_popup
adb exec-out screencap -p > "$OUT/home-large-display-top.png"
adb shell input swipe $X $((H * 80 / 100)) $X $((H * 30 / 100)) 600
sleep 2
adb exec-out screencap -p > "$OUT/home-large-display.png"
adb shell input swipe $X $((H * 80 / 100)) $X $((H * 45 / 100)) 600
sleep 2
adb exec-out screencap -p > "$OUT/home-large-display-2.png"
adb shell input swipe $X $((H * 80 / 100)) $X $((H * 30 / 100)) 600
sleep 2
adb exec-out screencap -p > "$OUT/home-large-display-3.png"
adb shell input swipe $X $((H * 80 / 100)) $X $((H * 40 / 100)) 600
sleep 2
adb exec-out screencap -p > "$OUT/home-large-display-4.png"
adb shell wm density reset
# app 1.1: Downloads ("Delete all" per tab), the language list, Home in Hindi, Urdu, Spanish and
# Arabic, and Arabic after a restart (the system's right-to-left mode), then back to English.
tap_desc() { # taps the first element whose accessibility label matches the grep -E pattern $1
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || return 0
  B=$(adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -E "content-desc=\"$1" | grep -o 'bounds="[^"]*"' | head -1 | grep -o '[0-9]\+' | tr '\n' ' ')
  if [ -n "$B" ]; then set -- $B; adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); sleep 2; else echo "not found: $1"; fi
}
adb shell am force-stop in.fileora.app
adb shell am start -W -n in.fileora.app/.MainActivity
sleep 10
close_popup
adb shell am start -W -a android.intent.action.VIEW -d fileora://screen/downloads in.fileora.app
sleep 4
adb exec-out screencap -p > "$OUT/v11-downloads.png"
adb shell input keyevent 4
sleep 2
tap_desc 'Language: '
adb exec-out screencap -p > "$OUT/v11-language-list.png"
# picking a left-to-right language closes the list
tap_desc '[^"]*\(Hindi\)'
sleep 1
adb exec-out screencap -p > "$OUT/v11-home-hi.png"
for l in ur es ar; do
  adb shell am start -W -a android.intent.action.VIEW -d "fileora://lang/$l" in.fileora.app
  sleep 3
  adb exec-out screencap -p > "$OUT/v11-home-$l.png"
done
adb shell am force-stop in.fileora.app
adb shell am start -W -n in.fileora.app/.MainActivity
sleep 10
close_popup
adb exec-out screencap -p > "$OUT/v11-home-ar-restart.png"
adb shell am start -W -a android.intent.action.VIEW -d fileora://tool/merge in.fileora.app
sleep 6
adb exec-out screencap -p > "$OUT/v11-tool-merge-ar.png"
adb shell input keyevent 4
sleep 2
adb shell am start -W -a android.intent.action.VIEW -d fileora://screen/downloads in.fileora.app
sleep 4
adb exec-out screencap -p > "$OUT/v11-downloads-ar.png"
adb shell input keyevent 4
adb shell am start -W -a android.intent.action.VIEW -d fileora://lang/en in.fileora.app
sleep 2
# app 1.1.2: tab switching (the logo must not show a frame edge or a second logo while the tabs
# change), caught in several frames right after each tap; and the result screen (party popper inside
# the top area, "Keep going" in two full columns, the ZIP card and the failed-files box).
adb shell am force-stop in.fileora.app
adb shell am start -W -n in.fileora.app/.MainActivity
sleep 10
close_popup
tab_frames() { # $1 = accessibility label pattern of the tab, $2 = file name part
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || return 0
  B=$(adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -E "(content-desc|text)=\"($1)" | grep -o 'bounds="[^"]*"' | tail -1 | grep -o '[0-9]\+' | tr '\n' ' ')
  [ -n "$B" ] || { echo "tab not found: $1"; return 0; }
  set -- $B
  adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
  for f in 1 2 3; do adb exec-out screencap -p > "$OUT/v112-tab-$TAB-$f.png"; done
}
TAB=tools; tab_frames 'Tools'
sleep 1
TAB=files; tab_frames 'Files|Downloads'
sleep 1
TAB=home; tab_frames 'Home'
sleep 1
for n in 1 2 6; do
  adb shell am start -W -a android.intent.action.VIEW -d "fileora://demo/result/$n" in.fileora.app
  sleep 0.6
  adb exec-out screencap -p > "$OUT/v112-result-$n-popper.png"
  sleep 3
  adb exec-out screencap -p > "$OUT/v112-result-$n.png"
  adb shell input swipe $X $((H * 80 / 100)) $X $((H * 25 / 100)) 500
  sleep 1
  adb exec-out screencap -p > "$OUT/v112-result-$n-down.png"
  adb shell input keyevent 4
  sleep 2
done
# app 1.2.6: the per-file list on the processing card (server step, and upload)
for d in server upload; do
  adb shell am start -W -a android.intent.action.VIEW -d "fileora://demo/progress/$d" in.fileora.app
  sleep 3
  adb exec-out screencap -p > "$OUT/v126-progress-$d.png"
  adb shell input keyevent 4
  sleep 1
done
# app 1.2: Alerts with unread dots, an alert's whole message, the in-app banner, pull-to-refresh result
adb shell am start -W -a android.intent.action.VIEW -d fileora://demo/alerts in.fileora.app
sleep 4
adb exec-out screencap -p > "$OUT/v12-alerts.png"
adb shell am start -W -a android.intent.action.VIEW -d fileora://demo/alert in.fileora.app
sleep 0.4
adb exec-out screencap -p > "$OUT/v12-alert-detail-transition.png"
sleep 3
adb exec-out screencap -p > "$OUT/v12-alert-detail.png"
adb shell input keyevent 4
sleep 2
adb exec-out screencap -p > "$OUT/v12-alerts-after-read.png"
adb shell am start -W -a android.intent.action.VIEW -d fileora://demo/banner in.fileora.app
sleep 0.5
adb exec-out screencap -p > "$OUT/v12-banner.png"
sleep 6
adb exec-out screencap -p > "$OUT/v12-banner-gone.png"
adb shell input swipe $X $((H * 28 / 100)) $X $((H * 85 / 100)) 900
sleep 3
adb exec-out screencap -p > "$OUT/v12-refresh-result.png"
# app 1.2: the first-launch screen again (to check it after the run), then closed
adb shell am start -W -a android.intent.action.VIEW -d fileora://setup in.fileora.app
sleep 2
adb exec-out screencap -p > "$OUT/v12-setup-again.png"
adb shell am start -W -a android.intent.action.VIEW -d fileora://setup/done in.fileora.app
sleep 2
# app 1.2.2: Settings row with installed vs latest version, then Settings -> App updates (live App Center)
adb shell am start -W -a android.intent.action.VIEW -d fileora://screen/settings in.fileora.app
sleep 3
adb exec-out screencap -p > "$OUT/v122-settings.png"
adb shell input swipe $X $((H * 85 / 100)) $X $((H * 15 / 100)) 400
sleep 1
adb shell input swipe $X $((H * 85 / 100)) $X $((H * 15 / 100)) 400
sleep 2
adb exec-out screencap -p > "$OUT/v122-settings-bottom.png"
adb shell am start -W -a android.intent.action.VIEW -d fileora://screen/updates in.fileora.app
sleep 6
adb exec-out screencap -p > "$OUT/v122-updates.png"
adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 && adb exec-out cat /sdcard/ui.xml > "$OUT/v122-updates-ui.xml" || true
adb shell input keyevent 4
sleep 1
# app 1.2.3: festival banners with each festival's own animation (plugin 2.24 data, only on this phone).
# The emulator runs with system animations off ("remove animations"); the app honours that and plays
# no festival animation (first shot below). Then animations are switched on and the app restarted.
adb shell am start -W -a android.intent.action.VIEW -d "fileora://demo/festival/diwali" in.fileora.app
sleep 2
adb exec-out screencap -p > "$OUT/v123-festival-reduced-motion.png"
adb shell settings put global window_animation_scale 1
adb shell settings put global transition_animation_scale 1
adb shell settings put global animator_duration_scale 1
adb shell am force-stop in.fileora.app
first=1
for fest in diwali holi onam lunar-new-year; do
  adb shell am start -W -a android.intent.action.VIEW -d "fileora://demo/festival/$fest" in.fileora.app
  if [ "$first" = 1 ]; then sleep 4; first=0; else sleep 1.2; fi
  adb exec-out screencap -p > "$OUT/v123-festival-$fest.png"
  sleep 1.5
  adb exec-out screencap -p > "$OUT/v123-festival-$fest-2.png"
  sleep 1.5
  adb exec-out screencap -p > "$OUT/v123-festival-$fest-3.png"
  sleep 6
done
adb exec-out screencap -p > "$OUT/v123-festival-after.png"
# ---------------------------------------------------------------- app 1.2.4
# Home quick tools grid, Files (storage grid, filters, Delete all)
adb shell am start -W -a android.intent.action.VIEW -d fileora://screen/home in.fileora.app
sleep 3
adb exec-out screencap -p > "$OUT/v124-home.png"
adb shell am start -W -a android.intent.action.VIEW -d fileora://demo/files in.fileora.app
sleep 5
adb exec-out screencap -p > "$OUT/v124-files.png"
adb shell input swipe $((W / 2)) $((H * 75 / 100)) $((W / 2)) $((H * 35 / 100)) 300; sleep 2
adb exec-out screencap -p > "$OUT/v124-files-list.png"
if tapText "Delete all files shown here" || tapText "Delete all"; then
  sleep 2; adb exec-out screencap -p > "$OUT/v124-files-delete-question.png"
  # the dialog's own button (the last "Delete all" on screen)
  b=$(adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -E '(text|content-desc)="Delete all"' | grep -o 'bounds="[^"]*"' | tail -1 | grep -o '[0-9]\+' | tr '\n' ' ')
  if [ -n "$b" ]; then set -- $b; adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); fi
  sleep 3; adb exec-out screencap -p > "$OUT/v124-files-after-delete.png"
  adb shell input swipe $((W / 2)) $((H * 35 / 100)) $((W / 2)) $((H * 80 / 100)) 300; sleep 2
  adb exec-out screencap -p > "$OUT/v124-files-after-delete-top.png"
else
  echo "Delete all not found" > "$OUT/v124-files-delete.txt"
fi

# Android share list: is Fileora offered for each file type? (what the share sheet asks Android)
: > "$OUT/v124-share-targets.txt"
for t in application/pdf application/msword application/vnd.openxmlformats-officedocument.wordprocessingml.document application/vnd.ms-excel application/vnd.openxmlformats-officedocument.spreadsheetml.sheet application/vnd.ms-powerpoint application/vnd.openxmlformats-officedocument.presentationml.presentation image/gif image/png image/jpeg image/webp "*/*"; do
  for a in SEND SEND_MULTIPLE; do
    if adb shell cmd package query-activities --brief -a "android.intent.action.$a" -t "$t" 2>/dev/null | grep -q "in.fileora.app"; then r=listed; else r=NOT-LISTED; fi
    echo "$a $t $r" >> "$OUT/v124-share-targets.txt"
  done
done
cat "$OUT/v124-share-targets.txt"

# Real shares, the way people do it: Files app → Downloads → long-press a file → Share → Fileora
python3 scripts/ci-share-files.py share-files > /dev/null
adb shell mkdir -p /sdcard/Download
for f in share-files/*; do adb push "$f" /sdcard/Download/ > /dev/null; done
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null 2>&1 || true
sleep 3
: > "$OUT/v124-share-log.txt"
boundsOf() { # bounds of the first view whose text or description matches $1
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -E "(text|content-desc)=\"$1\"" | grep -o 'bounds="[^"]*"' | head -1 | grep -o '[0-9]\+' | tr '\n' ' '
}
longPress() {
  local b; b=$(boundsOf "$1"); [ -n "$b" ] || return 1
  set -- $b; local x=$((($1 + $3) / 2)) y=$((($2 + $4) / 2))
  adb shell input swipe $x $y $x $y 900
}
openDownloads() {
  # a fresh Files app each time (no files left selected from the last share)
  adb shell am force-stop com.google.android.documentsui 2>/dev/null; adb shell am force-stop com.android.documentsui 2>/dev/null
  adb shell am start -W -a android.intent.action.VIEW -t vnd.android.document/root -d content://com.android.providers.downloads.documents/root/downloads > /dev/null 2>&1
  sleep 5
}
shareFromFiles() { # $1.. file names, last: screenshot name
  local shot="${@: -1}" n=$(($# - 1)) i=0
  openDownloads
  adb exec-out screencap -p > "$OUT/$shot-1-files-app.png"
  for f in "${@:1:$n}"; do
    i=$((i + 1))
    if [ $i -eq 1 ]; then longPress "$f" || { echo "$shot: $f not in Files" >> "$OUT/v124-share-log.txt"; return 1; }
    else tapText "$f" || echo "$shot: $f not tapped" >> "$OUT/v124-share-log.txt"; fi
    sleep 1
  done
  tapText "Share" || { echo "$shot: Share button not found" >> "$OUT/v124-share-log.txt"; adb exec-out screencap -p > "$OUT/$shot-2-no-share.png"; adb shell input keyevent 4; return 1; }
  sleep 3
  adb exec-out screencap -p > "$OUT/$shot-2-share-sheet.png"
  if tapText "Fileora"; then
    echo "$shot: Fileora in the share list, tapped" >> "$OUT/v124-share-log.txt"
  else
    # the list may need a scroll
    adb shell input swipe $((W / 2)) $((H * 85 / 100)) $((W / 2)) $((H * 35 / 100)) 300; sleep 2
    tapText "Fileora" && echo "$shot: Fileora in the share list (after scrolling), tapped" >> "$OUT/v124-share-log.txt" || { echo "$shot: Fileora NOT in the share list" >> "$OUT/v124-share-log.txt"; adb exec-out screencap -p > "$OUT/$shot-3-no-fileora.png"; adb shell input keyevent 4; return 1; }
  fi
  sleep 7
  adb exec-out screencap -p > "$OUT/$shot.png"
}
shareFromFiles fileora-share-test.pdf v124-share-pdf
tapText "Compress PDF" && { sleep 7; adb exec-out screencap -p > "$OUT/v124-share-pdf-compress.png"; adb shell input keyevent 4; sleep 2; }
adb shell input keyevent 4; sleep 2
shareFromFiles fileora-share-test.docx v124-share-docx
adb shell input keyevent 4; sleep 2
shareFromFiles fileora-share-test.xlsx v124-share-xlsx
adb shell input keyevent 4; sleep 2
shareFromFiles fileora-share-test.pptx v124-share-pptx
adb shell input keyevent 4; sleep 2
shareFromFiles fileora-share-test.png v124-share-png
adb shell input keyevent 4; sleep 2
shareFromFiles fileora-share-test.pdf fileora-share-test.docx v124-share-multi
adb shell input keyevent 4; sleep 2
cat "$OUT/v124-share-log.txt"
adb logcat -d | grep -iE "ReactNativeJS.*(share|Shared)|FileoraNative" | tail -30 >> "$OUT/v124-share-log.txt" || true

adb logcat -d | grep -iE "FATAL|AndroidRuntime" | tail -40 > "$OUT/crash.txt" || true
if adb shell pidof in.fileora.app > /dev/null; then echo RUNNING > "$OUT/status.txt"; else echo "NOT RUNNING" > "$OUT/status.txt"; fi
cat "$OUT/status.txt"
