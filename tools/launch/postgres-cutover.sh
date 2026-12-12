#!/usr/bin/env bash
# Move production (api.ripwildcard.com) from Cloudflare D1 to Postgres on Neon. Run it yourself,
# from the main checkout (the deploy refuses anything but a clean main == origin/main).
#
#   tools/launch/postgres-cutover.sh
#   REPLACE=1 tools/launch/postgres-cutover.sh    # the target already has players: empty it first
#   FORCE_DB=1 tools/launch/postgres-cutover.sh   # allow a target database named neondb
#
# Before the first run:
#   - Neon: create the production database and add its POOLED connection string (the host has
#     -pooler in it) to ~/.config/wildcard/prod.env as a line PG_URL=postgres://... The old
#     DATABASE_URL line there points at the stale pre-11/24 neondb copy: this script never uses it.
#   - Docker Desktop running; wrangler logged in to the ripswildcard Cloudflare account; sqlite3
#     and psql installed.
#
# What it does (the site answers "down for maintenance" for roughly 10-20 minutes):
#   0. checks (deploy guard, Docker, tools, PG_URL reachable and empty), then asks for Enter
#   1. KV mode -> frozen: once the new Worker is live, every request but health answers 503
#      (Whop's webhooks too; Whop retries them for 3 days) and the jobs tick is skipped
#   2. sets the Worker secret DATABASE_URL to PG_URL (read from stdin, never shown)
#   3. deploys the Postgres API (tools/deploy/api.sh) and proves it answers 503 MAINTENANCE.
#      From here nothing writes to D1 (the D1 code is gone) or to Postgres (frozen).
#   4. exports D1 "wildcard" (now still) to ~/.config/wildcard/cutover-<time>/, loads it into
#      SQLite and copies it into Postgres (import-d1.ts: one transaction, money checked)
#   5. KV mode -> readonly; smoke: /health/ready, /packs
#   6. Enter -> KV mode open, then ops db:verify through the live API
# The old D1 database is never changed: it stays as the pre-move copy.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DEPLOY_DIR="$ROOT/apps/api/deploy"
PROD_ENV="$HOME/.config/wildcard/prod.env"
API=https://api.ripwildcard.com
ACCOUNT=ac70971995455ea013592df704d40a3a
WRANGLER=(npx -y wrangler@4.156.0)
export PATH="/Applications/Docker.app/Contents/Resources/bin:$HOME/.local/bin:$PATH"

# Where we are, for the message on failure.
STAGE="checks"
KV=(npx -y wrangler@4.156.0 kv key put mode)
REOPEN="(cd $DEPLOY_DIR && npx -y wrangler@4.156.0 kv key put mode open --binding MODE --remote)"
BACK_TO_D1="check out the previous main commit on a branch and deploy it forward: DEPLOY_ANY_BRANCH=1 tools/deploy/api.sh (D1 was never touched; set the KV mode to open after)"

on_exit() {
  local code=$?
  [ "$code" = 0 ] && return 0
  echo >&2
  case "$STAGE" in
    checks)
      echo "Stopped before changing anything. Production is as it was." >&2 ;;
    frozen | secret)
      echo "STOPPED before the deploy. Production still runs the old D1 API, which ignores the KV mode and the" >&2
      echo "DATABASE_URL secret: it is serving normally. Put the mode back so the next deploy isn't frozen:" >&2
      echo "  $REOPEN" >&2 ;;
    deploying)
      echo "STOPPED during the deploy. If wrangler deploy finished, the Postgres API is live but FROZEN on an" >&2
      echo "EMPTY database: do NOT reopen. Either run the copy by hand (step 4 in this script) or go back:" >&2
      echo "  $BACK_TO_D1" >&2 ;;
    copying)
      echo "STOPPED while copying. The site is FROZEN (all 503) on the Postgres API; Postgres is missing the" >&2
      echo "data (the import is one transaction: nothing or everything). Do NOT reopen. Fix and rerun the copy:" >&2
      echo "  (cd $ROOT/apps/api && DATABASE_URL=\"\$PG_URL\" pnpm exec tsx src/scripts/import-d1.ts <export>.sqlite --replace)" >&2
      echo "or go back: $BACK_TO_D1" >&2 ;;
    copied)
      echo "STOPPED after the copy (Postgres holds everything, checked). The site is frozen or read-only." >&2
      echo "Check the logs: (cd $DEPLOY_DIR && npx -y wrangler@4.156.0 tail). If fine, reopen with:" >&2
      echo "  $REOPEN" >&2 ;;
    open)
      echo "The site is OPEN on Postgres, but the last check failed (above). To make it read-only again:" >&2
      echo "  (cd $DEPLOY_DIR && npx -y wrangler@4.156.0 kv key put mode readonly --binding MODE --remote)" >&2 ;;
  esac
}
trap on_exit EXIT

prod_key() { grep -E "^$1=" "$PROD_ENV" | head -n1 | cut -d= -f2- || true; }

# ---------------------------------------------------------------------------------------------
echo "== 0. Checks"
# shellcheck source=SCRIPTDIR/../deploy/guard.sh
source "$ROOT/tools/deploy/guard.sh"
deploy_guard "$ROOT"
docker info >/dev/null 2>&1 || { echo "Docker Desktop isn't running: start it, then run this again." >&2; exit 1; }
for tool in sqlite3 psql node curl pnpm; do
  command -v "$tool" >/dev/null || { echo "$tool is not installed." >&2; exit 1; }
done
[ -f "$PROD_ENV" ] || { echo "$PROD_ENV is missing." >&2; exit 1; }

PG_URL="$(prod_key PG_URL)"
[ -n "$PG_URL" ] || { echo "No PG_URL in $PROD_ENV. Add the new production database's pooled (-pooler) connection string as PG_URL=..." >&2; exit 1; }
pg_db="${PG_URL%%\?*}"
pg_db="${pg_db##*/}"
if [ "$pg_db" = neondb ] && [ "${FORCE_DB:-}" != 1 ]; then
  echo "PG_URL's database is 'neondb' (the name of the OLD, stale database). Refusing. If this really is the new one: FORCE_DB=1 $0" >&2
  exit 1
fi
case "$PG_URL" in *-pooler*) ;; *) echo "Warning: PG_URL has no -pooler host; production should use Neon's pooled string." >&2 ;; esac

OPS_SECRET="$(prod_key OPS_SECRET)"
[ -n "$OPS_SECRET" ] || { echo "No OPS_SECRET in $PROD_ENV (needed for ops db:verify)." >&2; exit 1; }

psql "$PG_URL" -X -q -c 'select 1' >/dev/null 2>&1 || { echo "Can't connect to PG_URL with psql (database '$pg_db')." >&2; exit 1; }
# (A plain subquery on users fails to plan on a fresh database without the table.)
has_users="$(psql "$PG_URL" -X -q -t -A -c "select to_regclass('public.users') is not null" 2>/dev/null || echo error)"
case "$has_users" in
  f) players=0 ;;
  t) players="$(psql "$PG_URL" -X -q -t -A -c "select count(*) from users" 2>/dev/null || echo error)" ;;
  *) players=error ;;
esac
case "$players" in
  0) replace_flag=() ;;
  error | '') echo "Couldn't count players in the target database." >&2; exit 1 ;;
  *)
    if [ "${REPLACE:-}" = 1 ]; then
      echo "The target already has $players players; REPLACE=1, so the import empties it first."
      replace_flag=(--replace)
    else
      echo "The target database '$pg_db' already has $players players. Refusing. To empty it and copy again: REPLACE=1 $0" >&2
      exit 1
    fi ;;
esac

cd "$DEPLOY_DIR"
"${WRANGLER[@]}" whoami 2>/dev/null | grep "$ACCOUNT" >/dev/null || { echo "wrangler isn't logged in to the ripswildcard Cloudflare account." >&2; exit 1; }

cat <<PLAN

This moves api.ripwildcard.com from D1 to Postgres (database '$pg_db'). The site answers
"down for maintenance" for roughly 10-20 minutes:
  1. KV mode -> frozen (takes effect with the new Worker)
  2. the Worker's DATABASE_URL secret -> the new database
  3. deploy the Postgres API; check it answers 503 MAINTENANCE (nothing writes anywhere now)
  4. export D1 and copy it into Postgres in one transaction (counts, money, ledger checked)
  5. read-only + smoke checks; then you press Enter to reopen
D1 is never changed: it stays as the pre-move copy.
PLAN
read -r -p "Press Enter to start (Ctrl-C to stop; nothing has changed yet) "

# ---------------------------------------------------------------------------------------------
echo "== 1. KV mode -> frozen"
STAGE="frozen"
"${KV[@]}" frozen --binding MODE --remote
[ "$("${WRANGLER[@]}" kv key get mode --binding MODE --remote 2>/dev/null)" = frozen ] || { echo "The KV mode didn't read back as frozen." >&2; exit 1; }

# ---------------------------------------------------------------------------------------------
echo "== 2. Worker secret DATABASE_URL -> the new database"
STAGE="secret"
printf '%s' "$PG_URL" | "${WRANGLER[@]}" secret put DATABASE_URL

# ---------------------------------------------------------------------------------------------
echo "== 3. Deploy the Postgres API (frozen)"
STAGE="deploying"
"$ROOT/tools/deploy/api.sh"
frozen=no
for _ in 1 2 3 4 5 6; do
  body="$(curl -s -w '\n%{http_code}' "$API/packs" || true)"
  if [ "${body##*$'\n'}" = 503 ] && printf '%s' "$body" | grep MAINTENANCE >/dev/null; then frozen=yes; break; fi
  sleep 5
done
[ "$frozen" = yes ] || { echo "The new API is NOT frozen (/packs didn't answer 503 MAINTENANCE) while Postgres is empty." >&2; exit 1; }
echo "Frozen: every request but health answers 503 MAINTENANCE. Nothing writes to D1 any more."

# ---------------------------------------------------------------------------------------------
echo "== 4. Export D1 and copy it into Postgres"
STAGE="copying"
TS="$(date +%Y%m%d-%H%M%S)"
WORK="$HOME/.config/wildcard/cutover-$TS"
umask 077
mkdir -p "$WORK"
chmod 700 "$WORK"
echo "Working folder: $WORK"
"${WRANGLER[@]}" d1 export wildcard --remote --output "$WORK/d1.sql"
echo "Loading into SQLite..."
sqlite3 "$WORK/d1.sqlite" < "$WORK/d1.sql"
(cd "$ROOT/apps/api" && DATABASE_URL="$PG_URL" pnpm exec tsx src/scripts/import-d1.ts "$WORK/d1.sqlite" ${replace_flag[@]+"${replace_flag[@]}"})
STAGE="copied"

# ---------------------------------------------------------------------------------------------
echo "== 5. Read-only and smoke"
"${KV[@]}" readonly --binding MODE --remote
echo "Waiting 20 s (the Worker caches the mode for 10 s)..."
sleep 20
code="$(curl -s -o /dev/null -w '%{http_code}' "$API/health/ready")"
[ "$code" = 200 ] || { echo "/health/ready answered $code" >&2; exit 1; }
echo "/health/ready 200"
code="$(curl -s -o "$WORK/packs.json" -w '%{http_code}' "$API/packs")"
[ "$code" = 200 ] || { echo "/packs answered $code" >&2; exit 1; }
n="$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const n=Array.isArray(j.packs)?j.packs.length:0;if(!n)process.exit(1);console.log(n)' "$WORK/packs.json")" \
  || { echo "/packs answered 200 but with no packs" >&2; exit 1; }
echo "/packs 200, $n packs"

# ---------------------------------------------------------------------------------------------
echo
echo "== 6. Reopen"
echo "Postgres is live and checked. The site is read-only (Whop's held-back webhooks now land in Postgres)."
read -r -p "Press Enter to reopen the site (Ctrl-C keeps it read-only) "
"${KV[@]}" open --binding MODE --remote
STAGE="open"
echo "Waiting 20 s for the mode to reach every Worker..."
sleep 20
# The ops route is a POST, so it only works once the site is open.
echo "ops db:verify through the live API:"
( export OPS_URL="$API" OPS_SECRET
  cd "$ROOT" && pnpm --silent --filter @rip/api ops db:verify )
STAGE="done"

cat <<NEXT

api.ripwildcard.com runs on Postgres and is open. Now:
  1. On https://ripwildcard.com: add a real \$10, rip a pack, sell it back.
  2. The old D1 database "wildcard" stays untouched as the fallback copy (and $WORK has the export).
  3. In $PROD_ENV, set DATABASE_URL to the PG_URL value (it still points at the old neondb).
NEXT
