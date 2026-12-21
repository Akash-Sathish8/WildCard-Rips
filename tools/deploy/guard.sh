#!/usr/bin/env bash
# Production deploys only ship what is on GitHub's main: this checkout must be on main, clean, and
# exactly origin/main. Other worktrees hold old wrangler configs for the SAME production workers
# (pre-apex CORS, old payment settings), so deploying from them would break the live site.
# It must also have passed CI (ci_guard below).
# Sourced by tools/deploy/*.sh. Emergency override: DEPLOY_ANY_BRANCH=1 (say why in the commit after).
# First of all, no deploy during a deploy freeze (freeze_guard below).
deploy_guard() {
  local root="$1"
  freeze_guard "$root"
  [ "${DEPLOY_ANY_BRANCH:-}" = 1 ] && { echo "deploy guard skipped (DEPLOY_ANY_BRANCH=1)" >&2; return 0; }
  local branch; branch="$(git -C "$root" rev-parse --abbrev-ref HEAD)"
  [ "$branch" = main ] || { echo "Refusing to deploy: on '$branch', production deploys come from main." >&2; exit 1; }
  [ -z "$(git -C "$root" status --porcelain)" ] || { echo "Refusing to deploy: uncommitted changes. Commit (and push) first." >&2; exit 1; }
  git -C "$root" fetch -q origin main
  [ "$(git -C "$root" rev-parse HEAD)" = "$(git -C "$root" rev-parse origin/main)" ] \
    || { echo "Refusing to deploy: HEAD is not origin/main. Push (or pull) first so GitHub matches production." >&2; exit 1; }
  ci_guard "$root"
}

# CI (.github/workflows/ci.yml: lint, typecheck, every suite, e2e) must have passed on this exact
# commit. 2026-12-15: 228760d failed lint on CI and was deployed anyway, because nothing looked.
# A run still going is waited for (25 to 50 minutes after a push, queue included), up to CI_WAIT_MINUTES
# (90: 45 ran out on 2026-12-15). After the wait, the commit must still be origin/main: a fix pushed
# meanwhile is never rolled back by deploying the older commit.
# Fails closed: no gh, no answer from GitHub, or no run for the commit is a refusal.
# Emergency only (CI itself broken, production down): SKIP_CI_CHECK=1, and say why in the commit after.
ci_guard() {
  local root="$1"
  [ "${SKIP_CI_CHECK:-}" = 1 ] && { echo "CI check skipped (SKIP_CI_CHECK=1)" >&2; return 0; }
  command -v gh >/dev/null 2>&1 || { echo "Refusing to deploy: the GitHub CLI (gh) is needed to check CI on this commit." >&2; exit 1; }
  local sha; sha="$(git -C "$root" rev-parse HEAD)"
  local limit=$(( ${CI_WAIT_MINUTES:-90} * 60 )) poll="${CI_POLL_SECONDS:-30}" waited=0 said=""
  while :; do
    local out
    out="$(cd "$root" && gh run list --workflow ci.yml --commit "$sha" --event push --limit 1 \
      --json status,conclusion,url --jq '.[0] // {} | [(.status // "" | if . == "" then "none" else . end), (.conclusion // "" | if . == "" then "-" else . end), (.url // "" | if . == "" then "-" else . end)] | join(" ")' 2>&1)" \
      || { echo "Refusing to deploy: couldn't ask GitHub about CI for ${sha:0:7}: $out" >&2; exit 1; }
    local status conclusion url
    read -r status conclusion url <<<"$out"
    case "$status" in
      completed)
        if [ "$conclusion" = success ]; then
          echo "CI passed on ${sha:0:7} ($url)"
          # A long wait: main may have moved on. Deploy only what is still its tip.
          git -C "$root" fetch -q origin main
          [ "$(git -C "$root" rev-parse origin/main)" = "$sha" ] \
            || { echo "Refusing to deploy: main moved on while CI ran (now ${sha:0:7} -> $(git -C "$root" rev-parse --short origin/main)). Pull and deploy again." >&2; exit 1; }
          return 0
        fi
        echo "Refusing to deploy: CI on ${sha:0:7} ended '$conclusion'. Fix it on main first: $url" >&2; exit 1 ;;
      none)
        # GitHub can take a minute to register the run after a push.
        [ "$waited" -ge 300 ] && { echo "Refusing to deploy: no CI run for ${sha:0:7} on GitHub (pushed to main?)." >&2; exit 1; } ;;
      queued|in_progress|waiting|pending|requested) ;;
      *) echo "Refusing to deploy: CI on ${sha:0:7} is '$status' ($url)." >&2; exit 1 ;;
    esac
    [ "$waited" -ge "$limit" ] && { echo "Refusing to deploy: CI on ${sha:0:7} still '$status' after $(( limit / 60 )) minutes: $url" >&2; exit 1; }
    [ "$said" = "$status" ] || { echo "Waiting for CI on ${sha:0:7} ($status) before deploying: $url"; said="$status"; }
    sleep "$poll"; waited=$(( waited + poll ))
  done
}

# The deploy freeze (O5, tools/deploy/freeze.sh: launch day, 2h before the post to 4h after). While
# it lasts, nothing deploys; an expired freeze does nothing. A freeze file that can't be read refuses
# too (fails closed), and so does a missing freeze.sh. DEPLOY_ANY_BRANCH and SKIP_CI_CHECK don't lift it.
# Only the fix for an outage: FREEZE_OVERRIDE=1, and say why in the handoff.
freeze_guard() {
  local root="$1" said code=0
  said="$("$root/tools/deploy/freeze.sh" status 2>&1)" || code=$?
  [ "$code" = 1 ] && return 0
  if [ "${FREEZE_OVERRIDE:-}" = 1 ]; then
    echo "!!!!!!!! DEPLOY FREEZE OVERRIDDEN (FREEZE_OVERRIDE=1): $said Deploying anyway. Say why in the handoff. !!!!!!!!" >&2
    return 0
  fi
  echo "Refusing to deploy: $said Only the fix for an outage deploys now: FREEZE_OVERRIDE=1 (lift it early: tools/deploy/freeze.sh off)." >&2
  exit 1
}
