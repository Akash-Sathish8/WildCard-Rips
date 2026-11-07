#!/usr/bin/env bash
# Record a screen video of one demo launch, for stepping through motion frame by frame.
#
#   scripts/record.sh <se|pro|promax> <seconds> <out.mp4> [KEY=VALUE ...]
set -u
case $1 in
  se) UDID=A5B67245-844E-41E3-8C52-25400B1DFE4B ;;
  pro) UDID=C10B9FB0-3DCD-4B7A-BB0C-6D89833D4C5E ;;
  promax) UDID=67D25875-3F31-44B1-A958-FCEF8735AADE ;;
  *) echo "unknown device $1" >&2; exit 2 ;;
esac
SECS=$2 OUT=$3
shift 3
cd "$(dirname "$0")/.."
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl install "$UDID" build/Build/Products/Debug-iphonesimulator/Rip.app
xcrun simctl ui "$UDID" appearance dark
xcrun simctl ui "$UDID" content_size large
xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 >/dev/null 2>&1 || true
mkdir -p "$(dirname "$OUT")"
rm -f "$OUT"
xcrun simctl io "$UDID" recordVideo --codec h264 --force "$OUT" >/dev/null 2>&1 &
REC=$!
sleep 1
args=()
for kv in "$@"; do args+=("SIMCTL_CHILD_$kv"); done
env "${args[@]}" xcrun simctl launch --terminate-running-process "$UDID" dev.akash.Rip >/dev/null
sleep "$SECS"
kill -INT $REC
wait $REC 2>/dev/null
echo "$OUT"
