#!/usr/bin/env bash
# Parity environment (web on :5181, so it never collides with another dev server on :5173): a separate local database (rip_parity, so rip_dev is untouched) seeded with
# the catalog and bottle photos, an API on :4100 that allows the web dev server, and the parity
# account both apps sign in as.
#
#   apps/web/parity/setup.sh            # first time, or --reset to rebuild the database
#   pnpm --filter @rip/web exec vite --port 5181   # the web app for parity (serves the dev photos)
#   npx tsx parity/capture-ios.ts --build && npx tsx parity/capture-web.ts && npx tsx parity/diff.ts
set -euo pipefail
cd "$(dirname "$0")/../../.."
ROOT="$PWD"
DB=rip_parity
export DATABASE_URL="postgres://localhost:5432/$DB"

if [[ "${1:-}" == "--reset" ]]; then dropdb --if-exists "$DB"; fi
if ! psql -lqt | cut -d'|' -f1 | grep -qw "$DB"; then
  createdb "$DB"
  pnpm --silent db:migrate
  IMAGE_BASE_URL=http://localhost:5181/dev-img/bottles pnpm --silent --filter @rip/api seed
fi

# The parity API (stopped and restarted each run so it picks up code changes).
lsof -ti tcp:4100 | xargs kill 2>/dev/null || true; sleep 1
(
  cd apps/api
  API_PORT=4100 WEB_ORIGINS=http://localhost:5181 GEOIP_PROVIDER=header EMAIL_PROVIDER=console PAYMENTS_PROVIDER=fake \
    nohup npx tsx --env-file-if-exists=../../.env src/server.ts >"$ROOT/apps/web/parity/out-api.log" 2>&1 &
)
for _ in $(seq 1 40); do curl -sf http://localhost:4100/health >/dev/null && break; sleep 0.5; done
curl -sf http://localhost:4100/health >/dev/null || { echo "parity API didn't start; see apps/web/parity/out-api.log"; exit 1; }

cd apps/web && PARITY_API=http://localhost:4100 npx tsx parity/fixture.ts
