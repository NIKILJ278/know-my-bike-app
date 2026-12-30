#!/usr/bin/env bash
# Opens an APK in an Android 16 emulator and saves pictures of it to screens/.
# Used by .github/workflows/build-play.yml.
set -euo pipefail
apk=$1
mkdir -p screens
sdk=$ANDROID_HOME/cmdline-tools/latest/bin
export ANDROID_AVD_HOME=$PWD/avd # the tools disagree on the default place
mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-36;google_apis;x86_64'

echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules >/dev/null
sudo udevadm control --reload-rules && sudo udevadm trigger --name-match=kvm

yes 2>/dev/null | "$sdk/sdkmanager" --install "$image" emulator platform-tools >/dev/null || true
echo no | "$sdk/avdmanager" create avd --force --name try --package "$image" --device pixel_6
"$ANDROID_HOME/emulator/emulator" -avd try -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect >screens/emulator.log 2>&1 &
emulator=$!
sleep 10
kill -0 "$emulator" || { cat screens/emulator.log; exit 1; }
adb="$ANDROID_HOME/platform-tools/adb"
timeout 420 "$adb" wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'

shot() { sleep "$2"; "$adb" exec-out screencap -p >"screens/$1.png"; }
# Finds the first thing on screen whose description contains $1 and prints its
# middle and its edges. The web page can be missing from the first few looks.
find_it() {
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    "$adb" shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
    "$adb" exec-out cat /sdcard/ui.xml >screens/ui.xml || true
    if python3 - "$1" <<'P'
import re, sys
for node in re.findall(r'<node [^>]*>', open('screens/ui.xml').read()):
    if sys.argv[1] in node:
        a, b, c, d = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
        print((a + c) // 2, (b + d) // 2, a, b, c, d)
        sys.exit()
sys.exit(1)
P
    then return; fi
    sleep 3
  done
  echo "\"$1\" is not on the screen. What is there:" >&2
  grep -oE '(text|content-desc|hint)="[^"]+"' screens/ui.xml >&2 || true
  "$adb" exec-out screencap -p >screens/failed.png
  return 1
}
tap() {
  local at
  at=$(find_it "$1")
  echo "$1: $at"
  "$adb" shell input tap $(cut -d' ' -f1,2 <<<"$at")
}
trap '[ -s screens/logcat.txt ] || timeout 30 "$adb" logcat -d >screens/logcat.txt || true' EXIT

"$adb" install -g "$apk"
"$adb" logcat -c
"$adb" shell cmd uimode night no
"$adb" shell am start -W -n com.knowmybike.app/.MainActivity
shot 1-login 20
tap 'Create an account'
shot 2-signup 4
tap 'Confirm password' # the lowest field, which the keyboard would cover
shot 3-keyboard 6
"$adb" shell dumpsys input_method | grep -m1 mInputShown
echo "With the keyboard open: $(find_it 'Confirm password')"
"$adb" shell dumpsys window InputMethod | grep -iE 'frame|touchable region|givenContent' || true
"$adb" shell input keyevent KEYCODE_BACK; sleep 2
tap 'privacy policy'
shot 4-privacy 4
"$adb" shell input keyevent KEYCODE_BACK
shot 5-back 3
"$adb" logcat -d >screens/logcat.txt
if grep -A5 'FATAL EXCEPTION' screens/logcat.txt; then exit 1; fi
"$adb" shell pidof com.knowmybike.app
"$adb" emu kill || true
