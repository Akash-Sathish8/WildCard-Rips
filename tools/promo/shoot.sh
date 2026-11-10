#!/usr/bin/env bash
# Shoots one take for the promo: a screen recording of a demo launch, plus the log of every
# sound the app played during it (screen recordings carry no audio; score.py lays the same
# sounds back under the footage).
#
#   tools/promo/shoot.sh <name> <seconds> [KEY=VALUE ...]     -> $PROMO_OUT/<name>.mp4 + .cues
#
# SLOW=5 shoots in slow motion: the app runs its rip five times slower (DEMO_TIME_SCALE), the
# recording runs five times longer, and the footage is sped back up to a steady 60 fps. The
# simulator can't draw the opening's smoke and blast at full speed, so a real-time take
# stutters; a slowed one has a freshly drawn picture for every frame. <seconds> stays the
# length of the finished take. The sound log is already on the app's slowed clock.
#
# Needs a Debug build at apps/ios/build (see README) and the "Rip iPhone 17 Pro" simulator.
set -u
UDID=C10B9FB0-3DCD-4B7A-BB0C-6D89833D4C5E
BID=dev.akash.Rip
NAME=$1 SECS=$2
SLOW=${SLOW:-1}
shift 2
OUT=${PROMO_OUT:-"$(dirname "$0")/out/takes"}
APP="$(dirname "$0")/../../apps/ios/build/Build/Products/Debug-iphonesimulator/Rip.app"
mkdir -p "$OUT"

xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl terminate "$UDID" "$BID" >/dev/null 2>&1 || true
xcrun simctl install "$UDID" "$APP"
xcrun simctl ui "$UDID" appearance "${PROMO_THEME:-dark}"
xcrun simctl ui "$UDID" content_size large
xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 \
  --cellularMode active --cellularBars 4 --wifiBars 3 >/dev/null 2>&1 || true

DATA=$(xcrun simctl get_app_container "$UDID" "$BID" data)
rm -f "$DATA/tmp/cues.log" "$OUT/$NAME.mp4"
RAW="$OUT/$NAME.mp4"
[ "$SLOW" != 1 ] && RAW="$OUT/$NAME.raw.mp4"

xcrun simctl io "$UDID" recordVideo --codec h264 --force "$RAW" >/dev/null 2>&1 &
REC=$!
sleep 1
args=(SIMCTL_CHILD_DEMO_CUE_LOG=1 SIMCTL_CHILD_DEMO_TIME_SCALE=$SLOW)
for kv in "$@"; do args+=("SIMCTL_CHILD_$kv"); done
env "${args[@]}" xcrun simctl launch "$UDID" "$BID" >/dev/null
sleep "$(echo "$SECS * $SLOW" | bc)"
kill -INT $REC
wait $REC 2>/dev/null
if [ "$SLOW" != 1 ]; then
  # Back to real speed, one drawn frame per output frame.
  ffmpeg -v error -y -i "$RAW" -vf "setpts=(PTS-STARTPTS)/$SLOW,fps=60" -c:v libx264 -preset slow -crf 14 -pix_fmt yuv420p "$OUT/$NAME.mp4"
  rm -f "$RAW"
fi
cp "$DATA/tmp/cues.log" "$OUT/$NAME.cues" 2>/dev/null || : > "$OUT/$NAME.cues"
echo "$OUT/$NAME.mp4 ($(wc -l < "$OUT/$NAME.cues" | tr -d ' ') cues)"
