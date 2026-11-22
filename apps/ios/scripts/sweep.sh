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
  env ${args[@]+"${args[@]}"} xcrun simctl launch --terminate-running-process "$UDID" "$BID" >/dev/null 2>&1
  sleep "$wait"
  xcrun simctl io "$UDID" screenshot "$OUT/$name.png" >/dev/null 2>&1
}

shot 01-signin 2.5
shot 02-signin-email 2.5 DEMO_SCREEN=signin DEMO_SIGNIN_STEP=email
shot 03-signin-code 2.5 DEMO_SCREEN=signin DEMO_SIGNIN_STEP=code
shot 04-eligibility 2.5 DEMO_SCREEN=onboarding DEMO_ONBOARDING_STEP=eligibility
for page in 0 1 2 3 4; do
  shot "05-explainer-$page" 3 DEMO_SCREEN=onboarding DEMO_ONBOARDING_STEP=explainer DEMO_EXPLAINER_PAGE=$page
done
shot 10-terms 3 DEMO_SCREEN=packs DEMO_TERMS=outdated
shot 11-packs 3 DEMO_SCREEN=packs
shot 12-packs-her 3 DEMO_SCREEN=packs DEMO_AUDIENCE=her
shot 13-packs-bottom 3 DEMO_SCREEN=packs DEMO_SCROLL=bottom
n=14
for slug in minis daily-wear designer-edit niche-reserve; do
  shot "$n-pack-$slug" 3.5 DEMO_SCREEN=pack DEMO_PACK=$slug
  n=$((n + 1))
done
shot 18-pack-bottom 3.5 DEMO_SCREEN=pack DEMO_PACK=niche-reserve DEMO_SCROLL=bottom
shot 19-pack-wild 3.5 DEMO_SCREEN=pack DEMO_PACK=designer-edit DEMO_VOLATILITY=wild
shot 20-pack-odds 4 DEMO_SCREEN=pack DEMO_PACK=niche-reserve DEMO_SHEET=odds
shot 21-pack-fairness 5 DEMO_SCREEN=pack DEMO_PACK=niche-reserve DEMO_SHEET=fairness
shot 22-pack-pay 4 DEMO_SCREEN=pack DEMO_PACK=daily-wear DEMO_SHEET=pay
shot 23-rip-decision 12 DEMO_SCREEN=rip DEMO_PACK=niche-reserve DEMO_RARITY=legendary
shot 24-rip-decision-common 10 DEMO_SCREEN=rip DEMO_PACK=daily-wear DEMO_RARITY=common
shot 25-rip-sold 14 DEMO_SCREEN=rip DEMO_RIP_STAGE=sold DEMO_RARITY=epic DEMO_PACK=niche-reserve
shot 26-rip-vaulted 14 DEMO_SCREEN=rip DEMO_RIP_STAGE=vaulted DEMO_RARITY=rare
shot 27-rip-error 5 DEMO_SCREEN=rip DEMO_RIP_STAGE=error
shot 28-collection-empty 3 DEMO_SCREEN=collection
shot 29-collection 3.5 DEMO_SCREEN=collection DEMO_SEED_PULLS=1
shot 30-collection-end 5 DEMO_SCREEN=collection DEMO_SEED_PULLS=24 DEMO_SCROLL=bottom
shot 31-item 4.5 DEMO_SCREEN=collection DEMO_SEED_PULLS=1 DEMO_SHEET=item
shot 32-ship-address 5 DEMO_SCREEN=collection DEMO_SEED_PULLS=1 DEMO_SHEET=ship
shot 33-ship-confirm 5 DEMO_SCREEN=collection DEMO_SEED_PULLS=1 DEMO_SHEET=ship DEMO_ADDRESS=named
shot 34-collector 4 DEMO_SCREEN=collection DEMO_SEED_PULLS=1 DEMO_SHEET=collector
shot 35-collector-public 5 DEMO_SCREEN=collection DEMO_SEED_PULLS=1 DEMO_SHEET=collector DEMO_COLLECTOR=scent.hunter
shot 36-wallet 3.5 DEMO_SCREEN=wallet DEMO_SEED_PULLS=1
shot 37-deposit 4 DEMO_SCREEN=wallet DEMO_SEED_PULLS=1 DEMO_SHEET=deposit
shot 38-wallet-withdrawals 3.5 DEMO_SCREEN=wallet DEMO_SEED_PULLS=1 DEMO_WITHDRAWALS=1
shot 39-profile 3 DEMO_SCREEN=profile
shot 40-fairness 3.5 DEMO_SCREEN=fairness DEMO_SEED_PULLS=1
shot 41-proof 4.5 DEMO_SCREEN=fairness DEMO_SEED_PULLS=1 DEMO_SHEET=proof
shot 42-username 3 DEMO_SCREEN=username
shot 43-shipments 3 DEMO_SCREEN=shipments
shot 44-how-it-works 3.5 DEMO_SCREEN=how-it-works

xcrun simctl terminate "$UDID" "$BID" >/dev/null 2>&1 || true
xcrun simctl ui "$UDID" content_size large >/dev/null 2>&1 || true

ffmpeg -v error -y -pattern_type glob -i "$OUT/[0-9]*.png" \
  -vf "scale=200:-1,tile=10x5:padding=4:color=gray" -frames:v 1 "$OUT.sheet.png"
echo "sweep done: $OUT ($(ls "$OUT" | wc -l | tr -d ' ') shots)"
