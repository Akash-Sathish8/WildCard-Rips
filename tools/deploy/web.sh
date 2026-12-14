#!/usr/bin/env bash
# Build and deploy the web app to ripwildcard.com (the only environment; app. and www. redirect there).
# Public build settings are in apps/web/.env.production; the MapKit JS token comes from
# ~/.config/wildcard/prod.env (VITE_MAPKIT_TOKEN). The build refuses to run without all of them.
#
# Before anything ships, the pay check (apps/web/paycheck/run.mjs) loads the real wallet button with
# Whop's and Google's real scripts in Chrome under this checkout's security headers, and the deploy
# stops if anything it needs is blocked or its sheet doesn't open (2026-12-11: the headers blocked
# Google Pay and nothing noticed). After the deploy, the live site must serve those same headers.
# Only if Whop or Google themselves are down and the deploy can't wait: SKIP_PAY_CHECK=1 (say why
# in the handoff, and run `pnpm --filter @rip/web paycheck` as soon as they are back).
#
# The sign-in check (tools/deploy/signin-check.sh) signs in with demo accounts in iPhone Safari, Mac
# Safari and Chrome against the live API: first on this build through the real worker, and the
# deploy stops if anyone can't sign in and stay signed in; then on the live site, and the site is
# rolled back to the version before if it fails there (2026-12-13: Safari signed everyone out).
#
#   tools/deploy/web.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/tools/deploy/guard.sh"
source "$ROOT/tools/deploy/signin-check.sh"
deploy_guard "$ROOT"
ENV_FILE="$HOME/.config/wildcard/prod.env"
export PATH="$HOME/.local/bin:$PATH"

VITE_MAPKIT_TOKEN="$(grep -E '^VITE_MAPKIT_TOKEN=' "$ENV_FILE" | cut -d= -f2-)"
[ -n "$VITE_MAPKIT_TOKEN" ] || { echo "VITE_MAPKIT_TOKEN missing from $ENV_FILE" >&2; exit 1; }
export VITE_MAPKIT_TOKEN
# A VITE_API_BASE_URL left in the shell would win over .env.production.
unset VITE_API_BASE_URL

cd "$ROOT"
if [ "${SKIP_PAY_CHECK:-}" = 1 ]; then
  echo "PAY CHECK SKIPPED (SKIP_PAY_CHECK=1): nothing checked that players can pay." >&2
else
  pnpm --filter @rip/web paycheck || { echo "Refusing to deploy: the pay check failed (above)." >&2; exit 1; }
fi
pnpm --filter @rip/web build
signin_check_build "$ROOT" || { echo "Refusing to deploy: this build fails the sign-in check (above)." >&2; exit 1; }
cd apps/web/deploy
npx -y wrangler@4.156.0 deploy
# app.ripwildcard.com and www.ripwildcard.com redirect to ripwildcard.com.
(cd redirect && npx -y wrangler@4.156.0 deploy)

for i in $(seq 1 20); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' https://ripwildcard.com/)" = 200 ] && { echo "ripwildcard.com is up"; up=1; break; }
  sleep 3
done
[ "${up:-}" = 1 ] || { echo "ripwildcard.com did not answer 200" >&2; exit 1; }
# What players get must be what the pay check passed under.
node "$ROOT/apps/web/paycheck/live-headers.mjs"
# And people can sign in on it. If not, the version before goes back up at once.
if ! signin_check_live "$ROOT"; then
  echo "The live site fails the sign-in check: rolling ripwildcard.com back to the version before." >&2
  npx -y wrangler@4.156.0 rollback -y --message "sign-in check failed after deploy of $(git -C "$ROOT" rev-parse --short HEAD)"
  signin_check_live "$ROOT" && echo "Rolled back; sign-in works again. Fix and redeploy." >&2 \
    || echo "Rolled back, and sign-in STILL fails: look now (API? Whop? Cloudflare?)." >&2
  exit 1
fi
