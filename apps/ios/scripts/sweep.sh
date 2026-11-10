#!/usr/bin/env bash
# Screenshot every screen and state of the app on one simulator configuration,
# then tile them into a contact sheet.
#
#   scripts/sweep.sh <udid> <light|dark> <content-size> <outdir>
#
# content-size: a simctl content_size value, e.g. large (default) or
# accessibility-extra-extra-extra-large. Requires a Debug build at
# build/Build/Products/Debug-iphonesimulator/Rip.app (mock server, DEMO_* flags).
set -u
UDID=$1 THEME=$2 SIZE=$3 OUT=$4
APP=build/Build/Products/Debug-iphonesimulator/Rip.app
BID=dev.akash.Rip
mkdir -p "$OUT"

xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl install "$UDID" "$APP"
xcrun simctl ui "$UDID" appearance "$THEME"
xcrun simctl ui "$UDID" content_size "$SIZE"
xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 \
  --cellularMode active --cellularBars 4 --wifiBars 3 >/dev/null 2>&1 || true

# shot <name> <seconds-to-wait> [KEY=VALUE ...]
shot() {
  local name=$1 wait=$2
  shift 2
  local args=()
  for kv in "$@"; do args+=("SIMCTL_CHILD_$kv"); done
  env "${args[@]}" xcrun simctl launch --terminate-running-process "$UDID" "$BID" >/dev/null 2>&1
  sleep "$wait"
  xcrun simctl io "$UDID" screenshot "$OUT/$name.png" >/dev/null 2>&1
}

shot 01-signin-email 2.5 DEMO_SCREEN=signin
shot 02-signin-code 2.5 DEMO_SCREEN=signin DEMO_SIGNIN_STEP=code
shot 03-packs-top 2.5 DEMO_SCREEN=packs
shot 04-packs-bottom 2.5 DEMO_SCREEN=packs DEMO_SCROLL=bottom
n=5
for slug in daily-wear designer-edit niche-reserve; do
  for pos in top middle bottom; do
    shot "$(printf %02d $n)-pack-$slug-$pos" 3.5 DEMO_SCREEN=pack DEMO_PACK=$slug DEMO_SCROLL=$pos
    n=$((n + 1))
  done
done
shot 14-rip-sealed 4 DEMO_SCREEN=rip DEMO_RIP_STAGE=sealed
shot 15-rip-tearing 4.5 DEMO_SCREEN=rip DEMO_RIP_STAGE=tearing
shot 16-rip-building 7 DEMO_SCREEN=rip DEMO_RIP_STAGE=building DEMO_RARITY=legendary
shot 17-rip-revealed 9.5 DEMO_SCREEN=rip DEMO_RIP_STAGE=revealed DEMO_RARITY=legendary
shot 18-rip-decision 10.5 DEMO_SCREEN=rip DEMO_RIP_STAGE=decision DEMO_RARITY=legendary
shot 19-rip-decision-common 8.5 DEMO_SCREEN=rip DEMO_RIP_STAGE=decision DEMO_RARITY=common
shot 20-rip-sold 12.5 DEMO_SCREEN=rip DEMO_RIP_STAGE=sold DEMO_RARITY=epic DEMO_PACK=niche-reserve
shot 21-rip-vaulted 12.5 DEMO_SCREEN=rip DEMO_RIP_STAGE=vaulted DEMO_RARITY=rare
shot 22-rip-error 4.5 DEMO_SCREEN=rip DEMO_RIP_STAGE=error
shot 23-collection 3 DEMO_SCREEN=collection DEMO_SEED_PULLS=1
shot 24-collection-end 3 DEMO_SCREEN=collection DEMO_SEED_PULLS=24 DEMO_SCROLL=bottom
shot 25-collection-item 4 DEMO_SCREEN=collection DEMO_SEED_PULLS=1 DEMO_SHEET=item
shot 26-wallet 3 DEMO_SCREEN=wallet DEMO_SEED_PULLS=1
shot 27-deposit 4 DEMO_SCREEN=wallet DEMO_SEED_PULLS=1 DEMO_SHEET=deposit
shot 28-profile 3 DEMO_SCREEN=profile
shot 29-fairness 3.5 DEMO_SCREEN=fairness DEMO_SEED_PULLS=1
shot 30-proof 4.5 DEMO_SCREEN=fairness DEMO_SEED_PULLS=1 DEMO_SHEET=proof

xcrun simctl terminate "$UDID" "$BID" >/dev/null 2>&1 || true
xcrun simctl ui "$UDID" content_size large >/dev/null 2>&1 || true

ffmpeg -v error -y -pattern_type glob -i "$OUT/[0-9]*.png" \
  -vf "scale=200:-1,tile=10x3:padding=4:color=gray" -frames:v 1 "$OUT.sheet.png"
echo "sweep done: $OUT ($(ls "$OUT" | wc -l | tr -d ' ') shots)"
