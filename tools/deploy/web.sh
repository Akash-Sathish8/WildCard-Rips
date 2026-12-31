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
# deploy stops if anyone can't sign in and stay signed in; then on the live site. If that or any
# other check after the deploy fails, the site is rolled back to the version before (2026-12-13:
# Safari signed everyone out). By hand: cd apps/web/deploy && pnpm exec wrangler rollback,
# then node apps/web/paycheck/live-signin.mjs (the web only; never roll back the API).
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
# The live shelf's first packs, drawn into the page itself (apps/web/scripts/early-boxes.mjs).
pnpm --filter @rip/web early-boxes || { echo "Refusing to deploy: the first packs couldn't be drawn from the live shelf (above)." >&2; exit 1; }
# The exact skins, meshes and stills the commit lists (not in git): older ones left on this Mac don't ship.
pnpm --filter @rip/web three:assets check || { echo "Refusing to deploy: the 3D files here aren't the ones this commit lists. Get them: pnpm --filter @rip/web three:assets pull <store>" >&2; exit 1; }
# Everything players can pull right now has its 3D model in this build.
pnpm --filter @rip/web three:coverage --shelf || { echo "Refusing to deploy: something on sale has no 3D model in this build (above)." >&2; exit 1; }
pnpm --filter @rip/web build
# Only when a broken site blocks its own repair: SKIP_KEEP_PREVIOUS=1 still publishes the new list.
SKIP_KEEP_PREVIOUS="${SKIP_KEEP_PREVIOUS:-0}" node apps/web/scripts/deploy-assets.mjs
signin_check_build "$ROOT" || { echo "Refusing to deploy: this build fails the sign-in check (above)." >&2; exit 1; }
cd apps/web/deploy
pnpm exec wrangler deploy --tag "$(git -C "$ROOT" rev-parse --short HEAD)"

# From here the new version is live: if anything below fails, the version before goes back up.
live_ok() {
  # app.ripwildcard.com and www.ripwildcard.com redirect to ripwildcard.com.
  (cd redirect && pnpm exec wrangler deploy --tag "$(git -C "$ROOT" rev-parse --short HEAD)") || { echo "The redirect deploy failed." >&2; return 1; }
  local up=""
  for _ in $(seq 1 20); do
    [ "$(curl -s -o /dev/null -w '%{http_code}' https://ripwildcard.com/)" = 200 ] && { echo "ripwildcard.com is up"; up=1; break; }
    sleep 3
  done
  [ "$up" = 1 ] || { echo "ripwildcard.com did not answer 200." >&2; return 1; }
  # The whole build is served (its page and every script), before anyone signs in on it.
  node "$ROOT/apps/web/paycheck/live-assets.mjs" || { echo "The live site is not serving this whole build." >&2; return 1; }
  # What players get must be what the pay check passed under.
  node "$ROOT/apps/web/paycheck/live-headers.mjs" || { echo "The live site's headers are not the ones the pay check passed." >&2; return 1; }
  # Every item on sale has its 3D model there: its description, skins, mesh and stills.
  node "$ROOT/apps/web/scripts/three-coverage.mjs" --live || { echo "The live site is missing 3D models of items on sale." >&2; return 1; }
  # And people can sign in on it.
  signin_check_live "$ROOT" || { echo "The live site fails the sign-in check." >&2; return 1; }
}
if ! live_ok; then
  echo "Rolling ripwildcard.com back to the version before." >&2
  # Wrangler ignores -y here and asks when it has a terminal; without one it goes ahead.
  pnpm exec wrangler rollback -y --message "post-deploy check failed after deploy of $(git -C "$ROOT" rev-parse --short HEAD)" </dev/null
  signin_check_live "$ROOT" && echo "Rolled back; sign-in works again. Fix and redeploy." >&2 \
    || echo "Rolled back, and sign-in STILL fails: look now (API? Whop? Cloudflare?)." >&2
  exit 1
fi
if [ "${SKIP_KEEP_PREVIOUS:-0}" = 1 ]; then
  echo "WARNING: SKIP_KEEP_PREVIOUS=1. Previous assets were not kept. Open tabs may stop working until reloaded." >&2
fi
