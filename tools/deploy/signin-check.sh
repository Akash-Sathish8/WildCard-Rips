#!/usr/bin/env bash
# The sign-in check (apps/web/paycheck/live-signin.mjs): sign in and stay signed in, in iPhone Safari,
# Mac Safari and Chrome, against the live API. Sourced by tools/deploy/web.sh.
#
#   signin_check_build <root>   this checkout's apps/web/dist, through the real worker (wrangler dev),
#                               at ripwildcard.com's own address: before the deploy
#   signin_check_live <root>    the live site: after the deploy
#
# 2026-12-13: a preload in the worker signed everyone out on Safari and no test noticed, because
# local tests run without the worker, on one origin. Logins: ~/.config/wildcard/livecheck.txt.

SIGNIN_CHECK_PORT="${SIGNIN_CHECK_PORT:-8797}"

signin_check_build() {
  local root="$1" dir log pid ok=0
  dir="$(mktemp -d)"
  log="$dir/wrangler-dev.log"
  # The deploy's own config, pointed at this build, with no route or account (nothing is published).
  sed -e "s|\"directory\": \"../dist\"|\"directory\": \"$root/apps/web/dist\"|" \
      -e "s|\"main\": \"worker.ts\"|\"main\": \"$root/apps/web/deploy/worker.ts\"|" \
      -e 's|"name": "wildcard-app"|"name": "wildcard-app-signin-check"|' \
      -e '/"routes"/d' -e '/"account_id"/d' -e '/"\$schema"/d' \
      "$root/apps/web/deploy/wrangler.jsonc" > "$dir/wrangler.jsonc"
  # The pinned wrangler's runtime only knows dates up to 2026-10-30; the worker uses nothing newer.
  (cd "$dir" && exec npx -y wrangler@4.156.0 dev --port "$SIGNIN_CHECK_PORT" --local-protocol https \
    --compatibility-date 2026-10-30 > "$log" 2>&1) &
  pid=$!
  for _ in $(seq 1 90); do
    [ "$(curl -sk -o /dev/null -w '%{http_code}' "https://localhost:$SIGNIN_CHECK_PORT/" 2>/dev/null)" = 200 ] && { ok=1; break; }
    sleep 1
  done
  if [ "$ok" = 1 ]; then
    node "$root/apps/web/paycheck/live-signin.mjs" --via "https://localhost:$SIGNIN_CHECK_PORT" || ok=0
  else
    echo "The local worker didn't start (log: $log)." >&2
  fi
  pkill -P "$pid" 2>/dev/null; kill "$pid" 2>/dev/null; pkill -f "wrangler.*dev --port $SIGNIN_CHECK_PORT" 2>/dev/null
  [ "$ok" = 1 ]
}

signin_check_live() {
  node "$1/apps/web/paycheck/live-signin.mjs"
}
