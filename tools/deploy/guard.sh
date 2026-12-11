#!/usr/bin/env bash
# Production deploys only ship what is on GitHub's main: this checkout must be on main, clean, and
# exactly origin/main. Other worktrees hold old wrangler configs for the SAME production workers
# (pre-apex CORS, old payment settings), so deploying from them would break the live site.
# Sourced by tools/deploy/*.sh. Emergency override: DEPLOY_ANY_BRANCH=1 (say why in the commit after).
deploy_guard() {
  local root="$1"
  [ "${DEPLOY_ANY_BRANCH:-}" = 1 ] && { echo "deploy guard skipped (DEPLOY_ANY_BRANCH=1)" >&2; return 0; }
  local branch; branch="$(git -C "$root" rev-parse --abbrev-ref HEAD)"
  [ "$branch" = main ] || { echo "Refusing to deploy: on '$branch', production deploys come from main." >&2; exit 1; }
  [ -z "$(git -C "$root" status --porcelain)" ] || { echo "Refusing to deploy: uncommitted changes. Commit (and push) first." >&2; exit 1; }
  git -C "$root" fetch -q origin main
  [ "$(git -C "$root" rev-parse HEAD)" = "$(git -C "$root" rev-parse origin/main)" ] \
    || { echo "Refusing to deploy: HEAD is not origin/main. Push (or pull) first so GitHub matches production." >&2; exit 1; }
}
