#!/usr/bin/env bash
# Build and deploy the API (Worker + Container) to api.ripwildcard.com. Needs Docker Desktop running.
# The old container keeps serving until the new one has loaded the database (~15-20 s of waiting at
# the swap). NEVER use `wrangler rollback` for the API: an older version can't take the D1 writer
# back, so the API stays down. To undo, check out the earlier commit on a branch and deploy it forward
# with DEPLOY_ANY_BRANCH=1.
#
#   tools/deploy/api.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/tools/deploy/guard.sh"
deploy_guard "$ROOT"
export PATH="/Applications/Docker.app/Contents/Resources/bin:$HOME/.local/bin:$PATH"
docker info >/dev/null 2>&1 || { echo "Docker Desktop isn't running: start it, then run this again." >&2; exit 1; }

cd "$ROOT/apps/api/deploy"
npx -y wrangler@4.156.0 deploy --env=""

for i in $(seq 1 60); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' https://api.ripwildcard.com/health/ready)" = 200 ] && { echo "api.ripwildcard.com is ready"; exit 0; }
  sleep 5
done
echo "api.ripwildcard.com/health/ready did not answer 200 within 5 minutes" >&2
exit 1
