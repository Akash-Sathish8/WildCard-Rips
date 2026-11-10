#!/usr/bin/env bash
# Shoots every take cut.py needs. The opening and the rip are shot in slow motion (SLOW=5, see
# shoot.sh): the simulator can't draw the smoke and the blast at full speed, and a real-time
# take stutters. The shelf, pack page and collection are light enough to shoot as they are.
#
#   tools/promo/shoot-all.sh            # builds, then writes tools/promo/out/takes/*
#   tools/promo/shoot-all.sh --no-build # reuse apps/ios/build
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "${1:-}" != "--no-build" ]; then
  (cd "$HERE/../../apps/ios" && xcodebuild -project Rip.xcodeproj -scheme Rip -configuration Debug \
    -destination 'platform=iOS Simulator,id=C10B9FB0-3DCD-4B7A-BB0C-6D89833D4C5E' -derivedDataPath build \
    SWIFT_OPTIMIZATION_LEVEL=-O SWIFT_COMPILATION_MODE=wholemodule build | grep -E '^\*\* BUILD|error:' )
fi
export PROMO_OUT="${PROMO_OUT:-$HERE/out/takes}"
# The simulator all but stops drawing once the display sleeps, which ruins a take.
caffeinate -d -w $$ &
T="$HERE/shoot.sh"
$T shelf-him 7 DEMO_SCREEN=packs DEMO_AUDIENCE=him
$T detail 6 DEMO_SCREEN=pack DEMO_PACK=niche-reserve
$T collection 7 DEMO_SCREEN=collection DEMO_SEED_PULLS=24
SLOW=5 $T open-ace 17 DEMO_SCREEN=vault-open
SLOW=5 $T rip-ace-sold 27 DEMO_SCREEN=rip DEMO_PACK=niche-reserve DEMO_ITEM=creed-aventus-edp-250-2010 DEMO_RIP_STAGE=sold
SLOW=5 $T rip-jack-kept 27 DEMO_SCREEN=rip DEMO_PACK=daily-wear DEMO_RARITY=legendary DEMO_RIP_STAGE=vaulted
SLOW=5 $T open-jack 17 DEMO_SCREEN=vault-open DEMO_ITEM=dior-sauvage-edt-100
SLOW=5 $T open-her-jack 17 DEMO_SCREEN=vault-open DEMO_ITEM=dior-jadore-edp-100
SLOW=5 $T open-br540 17 DEMO_SCREEN=vault-open DEMO_ITEM=maison-francis-kurkdjian-baccarat-rouge-540-edp-75
