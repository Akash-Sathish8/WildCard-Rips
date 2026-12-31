#!/usr/bin/env bash
# Build and deploy the API (Worker + Container) to api.ripwildcard.com. Needs Docker Desktop and jq.
# A migration may have run. Never roll back the API. For a revert on main see docs/runbook.md 3.2.
#
#   tools/deploy/api.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/tools/deploy/guard.sh"
deploy_guard "$ROOT"
export PATH="/Applications/Docker.app/Contents/Resources/bin:$HOME/.local/bin:$PATH"
docker info >/dev/null 2>&1 || { echo "Docker Desktop isn't running: start it, then run this again." >&2; exit 1; }

cd "$ROOT/apps/api/deploy"
sha="$(git rev-parse HEAD)"
# Keep paths relative to wrangler.jsonc. Wrangler passes build_vars to the Dockerfile as build args.
tmp="$(mktemp ./wrangler.XXXXXXXX)"
trap 'rm -f "$tmp" "$tmp.json"' EXIT
sed '/^[[:space:]]*\/\//d' wrangler.jsonc |
  jq --arg sha "$sha" '.containers[0].images.base.build_vars.RELEASE_SHA = $sha' > "$tmp"
mv "$tmp" "$tmp.json"
pnpm exec wrangler deploy --config "$tmp.json" --env="" --tag "${sha:0:12}"

# During the swap the old container can still answer 200.
for _ in {1..60}; do
  if curl -fsS --max-time 5 -w '\n%{http_code}' https://api.ripwildcard.com/health/ready |
    jq -se --arg sha "$sha" 'length == 2 and .[1] == 200 and .[0].ok == true and .[0].releaseSha == $sha' >/dev/null; then
    echo "api.ripwildcard.com is ready at $sha"
    exit 0
  fi
  sleep 5
done
echo "api.ripwildcard.com/health/ready did not confirm releaseSha $sha after 60 attempts. Repair forward (docs/runbook.md 3.2)." >&2
exit 1
