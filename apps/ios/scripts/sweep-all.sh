#!/usr/bin/env bash
# Full QA sweep: three iPhones x light/dark in parallel, then the largest
# accessibility text size on iPhone 17 Pro. Contact sheets land next to each run dir.
#
#   scripts/sweep-all.sh [run-name]
set -u
cd "$(dirname "$0")/.."
RUN=qa/sweeps/${1:-$(date +%Y%m%d-%H%M%S)}
mkdir -p "$RUN"

PRO_MAX=BAF211DB-A976-4032-901B-30863F0DF2C3
PRO=40BF8C67-42EC-41CF-A1C1-F0CD5D8C1B4C
SE=C41DF7F6-F594-4EDC-AD49-38E1DCE587CD

device() { # udid label
  scripts/sweep.sh "$1" light large "$RUN/$2-light"
  scripts/sweep.sh "$1" dark large "$RUN/$2-dark"
}

device $PRO_MAX promax &
device $PRO pro &
device $SE se &
wait
scripts/sweep.sh $PRO light accessibility-extra-extra-extra-large "$RUN/pro-axl-light"
scripts/sweep.sh $PRO dark accessibility-extra-extra-extra-large "$RUN/pro-axl-dark"
echo "ALL SWEEPS DONE: $RUN"
ls "$RUN"/*.sheet.png
