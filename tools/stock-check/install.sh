#!/bin/zsh
# Sets up the 6 PM store check on this Mac: its own checkout of main, and a launchd job.
#   tools/stock-check/install.sh          install (or update), at 18:05 local time
#   tools/stock-check/install.sh 16:05    the same, at another time
#   tools/stock-check/install.sh remove   stop it
set -eu
LABEL=com.ripwildcard.stock-check
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DIR="$HOME/Code/wildcard/rip-platform-stockcheck"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"

AT="${1-18:05}"
if (( $# > 1 )) || [[ "$AT" != remove && ! "$AT" =~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' ]]; then echo "Usage: install.sh [HH:MM | remove]"; exit 1; fi

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
if [ "$AT" = remove ]; then rm -f "$PLIST"; echo "Removed."; exit 0; fi

if [ ! -d "$DIR" ]; then
  git -C "$REPO" fetch -q origin main
  git -C "$REPO" worktree add -q --detach "$DIR" origin/main
  (cd "$DIR" && pnpm install --frozen-lockfile --silent)
fi

mkdir -p "$HOME/Library/LaunchAgents"
cat >"$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/zsh</string><string>$DIR/tools/stock-check/evening.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>$((10#${AT%:*}))</integer><key>Minute</key><integer>$((10#${AT#*:}))</integer></dict>
  <key>ProcessType</key><string>Interactive</string>
</dict>
</plist>
PLIST
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed: runs every day at $AT (or when the Mac wakes after that). Logs: ~/.config/wildcard/stock-check/runs/"
