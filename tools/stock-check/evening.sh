#!/bin/zsh
# The 6 PM store check, run by launchd (install.sh). If the Mac is asleep at 6, it runs when it wakes.
# Runs from its own checkout of main, so it never moves the deploy checkout.
set -eu
export PATH="/usr/local/bin:/opt/homebrew/bin:$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
DIR="$HOME/Code/wildcard/rip-platform-stockcheck"
LOGS="$HOME/.config/wildcard/stock-check/runs"
mkdir -p "$LOGS"
exec >>"$LOGS/$(date +%F).log" 2>&1
echo "=== $(date)"

# One run a day: launchd can fire again after a wake.
STAMP="$HOME/.config/wildcard/stock-check/last-run"
if [ "$(cat "$STAMP" 2>/dev/null)" = "$(date +%F)" ]; then echo "already ran today"; exit 0; fi

cd "$DIR"
git fetch -q origin main
before=$(git rev-parse HEAD)
git checkout -q --detach origin/main
if [ "$before" != "$(git rev-parse HEAD)" ] && ! git diff --quiet "$before" HEAD -- pnpm-lock.yaml; then pnpm install --frozen-lockfile --silent; fi

if caffeinate -d -i node tools/stock-check/check.mjs --upload apply; then
  date +%F >"$STAMP"
else
  code=$?
  # 2: uploaded, but a store needs a look (printed above). Anything else: it didn't finish.
  [ $code -eq 2 ] && date +%F >"$STAMP"
  osascript -e "display notification \"The store check needs a look: $LOGS/$(date +%F).log\" with title \"Wildcard store check\"" || true
  exit $code
fi
