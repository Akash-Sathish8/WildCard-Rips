#!/usr/bin/env bash
# The sign-in check (apps/web/paycheck/live-signin.mjs): sign in and stay signed in, in iPhone Safari,
# Mac Safari and Chrome, against the live API. Sourced by tools/deploy/web.sh.
#
#   signin_check_build <root>   this checkout's apps/web/dist, through the real worker (pnpm exec wrangler dev),
#                               at ripwildcard.com's own address: before the deploy
#   signin_check_live <root>    the live site: after the deploy
#
# 2026-12-13: a preload in the worker signed everyone out on Safari and no test noticed, because
# local tests run without the worker, on one origin. Logins: ~/.config/wildcard/livecheck.txt.

signin_check_build() {
  (cd "$1" && pnpm --filter @rip/web exec playwright test -c paycheck/playwright.config.mjs)
}

signin_check_live() {
  node "$1/apps/web/paycheck/live-signin.mjs"
}
