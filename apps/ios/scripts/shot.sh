#!/usr/bin/env bash
# One targeted screenshot, for verifying a single fix.
#
#   scripts/shot.sh <se|pro|promax> <light|dark> <large|ax5> <out.png> <wait-seconds> [KEY=VALUE ...]
set -u
case $1 in
  se) UDID=A5B67245-844E-41E3-8C52-25400B1DFE4B ;;
  pro) UDID=C10B9FB0-3DCD-4B7A-BB0C-6D89833D4C5E ;;
  promax) UDID=67D25875-3F31-44B1-A958-FCEF8735AADE ;;
  *) echo "unknown device $1" >&2; exit 2 ;;
esac
SIZE=$3
[ "$SIZE" = ax5 ] && SIZE=accessibility-extra-extra-extra-large
THEME=$2 OUT=$4 WAIT=$5
shift 5
cd "$(dirname "$0")/.."
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl install "$UDID" build/Build/Products/Debug-iphonesimulator/Rip.app
xcrun simctl ui "$UDID" appearance "$THEME"
xcrun simctl ui "$UDID" content_size "$SIZE"
xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 >/dev/null 2>&1 || true
args=()
for kv in "$@"; do args+=("SIMCTL_CHILD_$kv"); done
env "${args[@]}" xcrun simctl launch --terminate-running-process "$UDID" dev.akash.Rip >/dev/null
sleep "$WAIT"
mkdir -p "$(dirname "$OUT")"
xcrun simctl io "$UDID" screenshot "$OUT" >/dev/null 2>&1
xcrun simctl ui "$UDID" content_size large
echo "$OUT"
