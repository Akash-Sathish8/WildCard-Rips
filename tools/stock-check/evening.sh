#!/bin/zsh
# The 6 PM store check, run by launchd (install.sh). If the Mac is asleep at 6, it runs when it wakes.
# Runs from its own checkout of main, so it never moves the deploy checkout.
set -eu
export PATH="/usr/local/bin:/opt/homebrew/bin:$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
DIR="$HOME/Code/wildcard/rip-platform-stockcheck"
STATE="$HOME/.config/wildcard/stock-check"
LOGS="$STATE/runs"
DAY=$(date +%F)
notify() {
  local message="${1:-Check runs/$DAY.log}"
  echo "$message"
  osascript -e "display notification \"$message\" with title \"Wildcard store check\"" || true
}
trap notify ZERR
mkdir -p "$LOGS"
exec >>"$LOGS/$DAY.log" 2>&1
echo "=== $(date)"

# A manual catch-up can overlap a wake. zsh releases the lock when this process exits.
zmodload zsh/system
: >>"$STATE/run.lock"
zsystem flock -t 0 "$STATE/run.lock"
STAMP="$STATE/last-run"
if [ "$(cat "$STAMP" 2>/dev/null)" = "$DAY" ]; then notify "Store check already ran today"; exit 0; fi

cd "$DIR"
git fetch -q origin main
before=$(git rev-parse HEAD)
git checkout -q --detach origin/main
if [ "$before" != "$(git rev-parse HEAD)" ] && ! git diff --quiet "$before" HEAD -- pnpm-lock.yaml; then pnpm install --frozen-lockfile --silent; fi

code=0
caffeinate -d -i node tools/stock-check/check.mjs --upload apply || code=$?
# 2: at least one store finished, but another needs a look. Any other failure can be retried today.
if (( code == 0 || code == 2 )); then echo "$DAY" >"$STAMP"; else notify; fi
exit "$code"
