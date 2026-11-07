#!/usr/bin/env bash
# Full QA sweep: three iPhones x light/dark in parallel, then the largest
# accessibility text size on iPhone 17 Pro. Contact sheets land next to each run dir.
#
#   scripts/sweep-all.sh [run-name]
set -u
cd "$(dirname "$0")/.."
RUN=qa/sweeps/${1:-$(date +%Y%m%d-%H%M%S)}
mkdir -p "$RUN"

PRO_MAX=67D25875-3F31-44B1-A958-FCEF8735AADE
PRO=C10B9FB0-3DCD-4B7A-BB0C-6D89833D4C5E
SE=A5B67245-844E-41E3-8C52-25400B1DFE4B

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
