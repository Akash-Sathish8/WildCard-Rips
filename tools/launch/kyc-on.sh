#!/usr/bin/env bash
# Turn on Whop's ID check for withdrawals (KYC_PROVIDER=whop) in production.
#
#   tools/launch/kyc-on.sh          # check the Whop key's permissions, then switch on and deploy the API
#   tools/launch/kyc-on.sh check    # only check the key's permissions
#   tools/launch/kyc-on.sh off      # back to ID checks by hand (manual), and deploy
#
# Before: Whop dashboard → Developer → the API key: add company:create_child, identity:read,
# identity:write and webhook_receive:identity_profiles; the webhook to
# https://api.ripwildcard.com/webhooks/whop: add the identity_profile.updated event.
# A new key instead of editing the old one: put it in ~/.config/wildcard/prod.env as WHOP_API_KEY and
# run tools/launch/whop-on.sh keys first.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CONFIG="$ROOT/apps/api/deploy/wrangler.jsonc"
PROD_ENV="$HOME/.config/wildcard/prod.env"
NEEDED="company:create_child,identity:read,identity:write,webhook_receive:identity_profiles"
export PATH="/Applications/Docker.app/Contents/Resources/bin:$HOME/.local/bin:$PATH"

mode="${1:-on}"
case "$mode" in on | check | off) ;; *) echo "usage: $0 [on|check|off]" >&2; exit 2 ;; esac

check() {
  local key
  key="$(grep -E '^WHOP_API_KEY=' "$PROD_ENV" | cut -d= -f2-)"
  [ -n "$key" ] || { echo "WHOP_API_KEY missing from $PROD_ENV" >&2; return 1; }
  curl -s -H "Authorization: Bearer $key" -H "api-version-date: 2026-12-04" \
    "https://api.whop.com/api/v1/permissions?resource_id=biz_nBo93Zj6DK3APi&actions=$NEEDED" |
    python3 -c 'import sys, json
d = json.load(sys.stdin)
missing = [x["action"] for x in d.get("data", []) if not x.get("granted")]
if not d.get("data"): print("Whop answered:", d); sys.exit(1)
for x in d["data"]: print(("ok      " if x.get("granted") else "MISSING ") + x["action"])
sys.exit(1 if missing else 0)'
}

deploy() {
  docker info >/dev/null 2>&1 || { echo "Start Docker Desktop first (the API deploy builds a container)" >&2; exit 1; }
  (cd "$ROOT/apps/api/deploy" && npx -y wrangler@4.156.0 deploy)
  for _ in $(seq 1 40); do
    [ "$(curl -s -o /dev/null -w '%{http_code}' https://api.ripwildcard.com/health/ready)" = 200 ] && { echo "api.ripwildcard.com is up"; return 0; }
    sleep 6
  done
  echo "api.ripwildcard.com did not answer 200" >&2
  exit 1
}

case "$mode" in
  check) check ;;
  off)
    sed -i '' 's/"KYC_PROVIDER": "whop"/"KYC_PROVIDER": "manual"/' "$CONFIG"
    deploy ;;
  on)
    check || { echo "The Whop API key is missing permissions (above): add them in Whop's dashboard first." >&2; exit 1; }
    sed -i '' 's/"KYC_PROVIDER": "manual"/"KYC_PROVIDER": "whop"/' "$CONFIG"
    grep -q '"KYC_PROVIDER": "whop"' "$CONFIG" || { echo "KYC_PROVIDER not found in $CONFIG" >&2; exit 1; }
    deploy
    echo "Whop's ID check is on. Players who tap Withdraw go to Whop's page."
    ;;
esac
