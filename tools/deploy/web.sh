#!/usr/bin/env bash
# Build and deploy the web app to app.ripwildcard.com (the only environment).
# Public build settings are in apps/web/.env.production; the MapKit JS token comes from
# ~/.config/wildcard/prod.env (VITE_MAPKIT_TOKEN). The build refuses to run without all of them.
#
#   tools/deploy/web.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$HOME/.config/wildcard/prod.env"
export PATH="$HOME/.local/bin:$PATH"

VITE_MAPKIT_TOKEN="$(grep -E '^VITE_MAPKIT_TOKEN=' "$ENV_FILE" | cut -d= -f2-)"
[ -n "$VITE_MAPKIT_TOKEN" ] || { echo "VITE_MAPKIT_TOKEN missing from $ENV_FILE" >&2; exit 1; }
export VITE_MAPKIT_TOKEN
# A VITE_API_BASE_URL left in the shell would win over .env.production.
unset VITE_API_BASE_URL

cd "$ROOT"
pnpm --filter @rip/web build
cd apps/web/deploy
npx -y wrangler@4.156.0 deploy

for i in $(seq 1 20); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' https://app.ripwildcard.com/)" = 200 ] && { echo "app.ripwildcard.com is up"; exit 0; }
  sleep 3
done
echo "app.ripwildcard.com did not answer 200" >&2
exit 1
