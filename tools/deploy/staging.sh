#!/usr/bin/env bash
# Build and deploy staging (staging.ripwildcard.com, api-staging.ripwildcard.com) from this checkout.
# First-time setup is in STAGING.md. Needs Docker running and jq for the API.
#
# Any branch will do, committed or not: every wrangler call here names the staging environment,
# whose Workers, secrets and database are its own. Production is api.sh and web.sh, from main only.
#
#   tools/deploy/staging.sh          both, the API first
#   tools/deploy/staging.sh api|web  one of them
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
API_URL=https://api-staging.ripwildcard.com
WEB_URL=https://staging.ripwildcard.com
what="${1:-all}"
case "$what" in all|api|web) ;; *) echo "usage: tools/deploy/staging.sh [api|web]" >&2; exit 64 ;; esac
# A name or environment left in the shell must not redirect a deploy.
unset CLOUDFLARE_ENV WRANGLER_CI_OVERRIDE_NAME

deploy_api() {
  export PATH="/Applications/Docker.app/Contents/Resources/bin:$HOME/.local/bin:$PATH"
  docker info >/dev/null 2>&1 || { echo "Docker isn't running: start it, then run this again." >&2; exit 1; }
  cd "$ROOT/apps/api/deploy"
  # Unique to this deploy, so the check below can't be answered by the container it replaces.
  local release; release="staging-$(git rev-parse --short=12 HEAD)-$(date +%s)"
  local tmp; tmp="$(mktemp ./wrangler.XXXXXXXX)"
  # shellcheck disable=SC2064  # Expanded now: the web deploy changes folder before this runs.
  trap "rm -f '$PWD/$tmp' '$PWD/$tmp.json'" EXIT
  sed '/^[[:space:]]*\/\//d' wrangler.jsonc |
    jq --arg release "$release" '.env.staging.containers[0].images.base.build_vars.RELEASE_SHA = $release' > "$tmp"
  mv "$tmp" "$tmp.json"
  jq -e '.env.staging | .name == "wildcard-api-staging" and .vars.ENVIRONMENT == "staging"' "$tmp.json" >/dev/null ||
    { echo "wrangler.jsonc has no staging environment." >&2; exit 1; }
  if jq -e '.env.staging.vars | [.STAGING_DATABASE_HOST, (select(.PAYMENTS_PROVIDER == "whop") | .WHOP_ACCOUNT_ID)] | index("REPLACE_ME")' "$tmp.json" >/dev/null; then
    echo "Fill in REPLACE_ME under env.staging in apps/api/deploy/wrangler.jsonc first (STAGING.md, 1 and 2)." >&2
    exit 1
  fi
  pnpm exec wrangler deploy --config "$tmp.json" --env staging
  for _ in {1..60}; do
    if curl -fsS --max-time 5 "$API_URL/health/ready" 2>/dev/null |
      jq -e --arg release "$release" '.ok == true and .releaseSha == $release' >/dev/null 2>&1; then
      echo "$API_URL is ready at $release"
      return 0
    fi
    sleep 5
  done
  echo "$API_URL/health/ready did not confirm $release. Look at Workers Logs for wildcard-api-staging: a missing secret or setting is named there." >&2
  exit 1
}

deploy_web() {
  cd "$ROOT"
  # Settings left in the shell would win over apps/web/.env.staging.
  unset VITE_API_BASE_URL VITE_WHOP_ENV VITE_GOOGLE_CLIENT_ID VITE_APPLE_SERVICES_ID VITE_MAPKIT_TOKEN
  # Product pictures aren't in git: copied from the live site unless this checkout has them.
  [ -f apps/web/three-stills/_index.json ] || node apps/web/scripts/three-borrow.mjs https://ripwildcard.com ||
    echo "Some product pictures could not be copied; staging shows blanks for them." >&2
  # The boxes drawn for production's shelf are not staging's.
  EARLY_BOXES="$ROOT/apps/web/no-early-boxes" pnpm --filter @rip/web build:staging
  cd apps/web/deploy
  pnpm exec wrangler deploy --env staging
  for _ in {1..20}; do
    if curl -fsS --max-time 10 "$WEB_URL/" 2>/dev/null | grep -F "$API_URL" >/dev/null; then
      echo "$WEB_URL is up"
      return 0
    fi
    sleep 3
  done
  echo "$WEB_URL did not serve the staging build." >&2
  exit 1
}

[ "$what" = web ] || deploy_api
[ "$what" = api ] || deploy_web
