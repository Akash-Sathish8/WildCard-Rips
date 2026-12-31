#!/usr/bin/env bash
# Build and deploy Wildcard Data (data.ripwildcard.com, apps/data) from main.
#
# First gives the read-only database role the columns this version reads (packages/data/scripts/role.ts)
# and sets the Worker's secrets from ~/.config/wildcard/prod.env: DATA_PG_URL, PLAYER_KEY_SECRET and
# DATA_ALLOWED_EMAILS. Then deploys, checks that strangers are kept out, and waits for the first refresh
# made by the new version (every ten minutes; Cloudflare can take a while to start a new schedule).
# If it's bad: cd apps/data/deploy && pnpm exec wrangler rollback. It only reads the main database.
#
#   tools/deploy/data.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/tools/deploy/guard.sh"
deploy_guard "$ROOT"
ENV_FILE="$HOME/.config/wildcard/prod.env"
setting() {
  local v; v="$(grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2-)" || true
  v="${v%\"}"; v="${v#\"}"; v="${v%\'}"; v="${v#\'}"
  [ -n "$v" ] || { echo "$1 missing from $ENV_FILE" >&2; return 1; }
  printf %s "$v"
}
PG_URL="$(setting PG_URL)"; SOURCE="$(setting DATA_PG_URL)"; KEY="$(setting PLAYER_KEY_SECRET)"; PEOPLE="$(setting DATA_ALLOWED_EMAILS)"

cd "$ROOT"
pnpm --filter @rip/data-app build
PG_URL="$PG_URL" pnpm --filter @rip/data role
cd apps/data/deploy
SOURCE="$SOURCE" KEY="$KEY" PEOPLE="$PEOPLE" node -e 'const e = process.env; process.stdout.write(JSON.stringify({ SOURCE_DATABASE_URL: e.SOURCE, PLAYER_KEY_SECRET: e.KEY, ALLOWED_EMAILS: e.PEOPLE }))' \
  | pnpm exec wrangler secret bulk
since="$(date -u +%Y-%m-%dT%H:%M:%S)"
pnpm exec wrangler deploy --tag "$(git -C "$ROOT" rev-parse --short HEAD)"

for path in / /api/overview /api/csv/players; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "https://data.ripwildcard.com$path")"
  case "$code" in 302|401|403) ;; *) echo "https://data.ripwildcard.com$path answered $code to a stranger. Roll back." >&2; exit 1 ;; esac
  code="$(curl -s -o /dev/null -w '%{http_code}' "https://data-job.ripwildcard.com$path")"
  [ "$code" = 403 ] || { echo "https://data-job.ripwildcard.com$path answered $code to a stranger. Roll back." >&2; exit 1; }
done
echo "Strangers are kept out. Waiting for the first refresh by this version."
for _ in $(seq 1 90); do
  last="$(curl -s -i --max-time 20 https://data-job.ripwildcard.com/health | tr -d '\r' | awk 'tolower($1) == "x-last-refresh:" { print $2 }')" || last=""
  if [[ -n "$last" && "$last" > "$since" ]]; then echo "Refreshed at $last. Done."; exit 0; fi
  sleep 20
done
echo "No refresh in 30 minutes. See docs/runbook.md 5.9." >&2
exit 1
