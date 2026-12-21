#!/usr/bin/env bash
# Deploy freeze (O5). While it lasts, tools/deploy/api.sh and web.sh refuse to run (guard.sh) and the
# evening store check skips its run (tools/stock-check/evening.sh). For the launch: from 2h before the
# post to 4h after.
#
#   tools/deploy/freeze.sh 6        freeze for the next 6 hours (1.5 works too); replaces any freeze
#   tools/deploy/freeze.sh off      lift it now
#   tools/deploy/freeze.sh status   say whether one is on: exit 0 frozen, 1 not, 2 unreadable file
#
# The freeze is one file holding when it ends, in UTC: ~/.config/wildcard/deploy-freeze
# (e.g. 2026-12-21T19:00:00Z). An expired one does nothing. A file that doesn't hold a time counts
# as frozen (deploys refuse; fix it with `off` or a new freeze).
# The fix for an outage during a freeze: FREEZE_OVERRIDE=1 tools/deploy/api.sh (say why after).
set -euo pipefail
FILE="$HOME/.config/wildcard/deploy-freeze"
ISO='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'

# Epoch seconds to ISO UTC (BSD date on macOS, GNU date elsewhere).
iso() { date -u -r "$1" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }

status() {
  [ -e "$FILE" ] || { echo "No deploy freeze."; return 1; }
  local until; until="$(tr -d '[:space:]' <"$FILE")"
  if ! [[ "$until" =~ $ISO ]]; then
    echo "The deploy freeze file $FILE doesn't hold a UTC time (it has '${until:0:40}'): treated as frozen. Fix it: tools/deploy/freeze.sh off, or set a new one."
    return 2
  fi
  local now; now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  # Same fixed-width UTC format: the digits compare as numbers.
  if [ "${until//[^0-9]/}" -gt "${now//[^0-9]/}" ]; then
    echo "Deploys are frozen until $until (UTC; now $now)."
    return 0
  fi
  echo "No deploy freeze (the last one ended at $until)."
  return 1
}

case "${1:-}" in
  status)
    status
    ;;
  off)
    if [ -e "$FILE" ]; then rm -f "$FILE"; echo "Deploy freeze lifted."; else echo "No deploy freeze to lift."; fi
    ;;
  *)
    hours="${1:-}"
    if ! [[ "$hours" =~ ^[0-9]+([.][0-9]+)?$ ]] || [ "$(awk -v h="$hours" 'BEGIN { print (h > 0 && h <= 168) }')" != 1 ]; then
      echo "usage: tools/deploy/freeze.sh <hours>|off|status   (hours: more than 0, at most 168)" >&2
      exit 64
    fi
    until="$(iso $(( $(date -u +%s) + $(awk -v h="$hours" 'BEGIN { printf "%d", h * 3600 }') )))"
    mkdir -p "$(dirname "$FILE")"
    printf '%s\n' "$until" >"$FILE.tmp" && mv "$FILE.tmp" "$FILE"
    echo "Deploys frozen until $until (UTC). api.sh and web.sh refuse until then and the evening store check skips. Lift early: tools/deploy/freeze.sh off"
    ;;
esac
