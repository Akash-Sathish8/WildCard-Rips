#!/usr/bin/env bash
# Turn Whop on in production: deposits (Whop's checkout: card, Apple Pay, Google Pay) and automatic
# withdrawals to the player's own bank (Whop recipient payouts). Run it yourself, from the
# feat/whop checkout: it asks for the two Whop secrets (wrangler reads them from the terminal;
# nothing is echoed or saved here).
#
#   tools/launch/whop-on.sh          # turn Whop on (first time: also stores the two secrets)
#   tools/launch/whop-on.sh keys     # store or replace the two secrets only
#   tools/launch/whop-on.sh off      # deposits back to "opens soon", withdrawals back to manual
#
# Before the first run (docs: TODO-payments.md, "Launch"):
#   - Whop dashboard (business Wildcard, biz_nBo93Zj6DK3APi) → Developer: an API key with the
#     checkout, payment, refund and payout permissions, and a webhook to
#     https://api.ripwildcard.com/webhooks/whop (payment.*, refund.*, dispute.*, payout.*).
#   - Docker Desktop running, and wrangler logged in to the ripswildcard Cloudflare account.
#
# What it does: checks the old USDC rail is settled (production still runs it until this deploy),
# stores WHOP_API_KEY and WHOP_WEBHOOK_SECRET as API secrets, sets PAYMENTS_PROVIDER and
# PAYOUTS_PROVIDER to whop in apps/api/deploy/wrangler.jsonc, deploys the API, waits for it to
# answer, then deploys the web app (Whop's checkout and the bank form). iOS needs a new build.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CONFIG="$ROOT/apps/api/deploy/wrangler.jsonc"
PROD_ENV="$HOME/.config/wildcard/prod.env"
ACCOUNT=ac70971995455ea013592df704d40a3a
WRANGLER=(npx -y wrangler@4.156.0)
export PATH="/Applications/Docker.app/Contents/Resources/bin:$HOME/.local/bin:$PATH"

mode="${1:-on}"
case "$mode" in on | keys | off) ;; *) echo "usage: $0 [on|keys|off]" >&2; exit 2 ;; esac
cd "$ROOT/apps/api/deploy"

"${WRANGLER[@]}" whoami 2>/dev/null | grep -q "$ACCOUNT" || { echo "wrangler isn't logged in to the ripswildcard Cloudflare account" >&2; exit 1; }

put_keys() {
  echo "Paste each value when asked (Whop dashboard → Developer)."
  echo "== WHOP_API_KEY (the API key)"
  "${WRANGLER[@]}" secret put WHOP_API_KEY
  echo "== WHOP_WEBHOOK_SECRET (the webhook's signing secret, ws_…)"
  "${WRANGLER[@]}" secret put WHOP_WEBHOOK_SECRET
}

if [ "$mode" = keys ]; then
  put_keys
  exit 0
fi

docker info >/dev/null 2>&1 || { echo "Start Docker Desktop first (the API deploy builds a container)" >&2; exit 1; }

ops() {
  # Runs an ops command inside the API that's deployed now (OPS_SECRET from prod.env).
  ( export OPS_URL=https://api.ripwildcard.com OPS_SECRET="$(grep -E '^OPS_SECRET=' "$PROD_ENV" | cut -d= -f2-)"
    cd "$ROOT" && pnpm --silent --filter @rip/api ops "$@" )
}

if [ "$mode" = off ]; then
  sed -i '' 's/"PAYMENTS_PROVIDER": "whop"/"PAYMENTS_PROVIDER": "none"/; s/"PAYOUTS_PROVIDER": "whop"/"PAYOUTS_PROVIDER": "manual"/' "$CONFIG"
else
  if grep -q '"PAYMENTS_PROVIDER": "none"' "$CONFIG" && [ -f "$PROD_ENV" ] && grep -q '^OPS_SECRET=' "$PROD_ENV"; then
    # The API in production may still be the USDC build: nothing may be left half-done on it.
    echo "== The USDC rail as it stands (this deploy removes it)"
    ops usdc:status || true
    ops usdc:reconcile || true
    ops usdc:list unmatched || true
    echo "== Withdrawals waiting (USDC ones must be paid by hand from Altitude, then wd:pay)"
    ops wd:list || true
    echo
    read -r -p "Every USDC deposit settled, nothing unmatched, no USDC withdrawal waiting? Type yes to go on: " ok
    [ "$ok" = yes ] || { echo "Stopped. Nothing changed." >&2; exit 1; }
  fi
  if ! "${WRANGLER[@]}" secret list 2>/dev/null | grep -q '"WHOP_WEBHOOK_SECRET"'; then
    put_keys
  fi
  sed -i '' 's/"PAYMENTS_PROVIDER": "none"/"PAYMENTS_PROVIDER": "whop"/; s/"PAYOUTS_PROVIDER": "manual"/"PAYOUTS_PROVIDER": "whop"/' "$CONFIG"
fi

grep -n '"PAYMENTS_PROVIDER"\|"PAYOUTS_PROVIDER"\|"WHOP_' "$CONFIG"
"${WRANGLER[@]}" deploy

echo "Waiting for the API..."
up=no
for i in $(seq 1 40); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' https://api.ripwildcard.com/health/ready)" = 200 ]; then up=yes; break; fi
  sleep 6
done
if [ "$up" != yes ]; then
  echo "The API didn't come back healthy. Check: ${WRANGLER[*]} tail (in apps/api/deploy). To undo: $0 off" >&2
  exit 1
fi
echo "api.ripwildcard.com is up."
[ "$mode" = off ] && exit 0

# The web app with Whop's checkout and the bank form (it asks the API whether deposits are open).
"$ROOT/tools/deploy/web.sh"

cat <<'NEXT'

Whop is on. Before telling anyone:
  1. Whop dashboard → Developer → Webhooks: send a test event; `npx -y wrangler@4.156.0 tail`
     (in apps/api/deploy) should show POST /webhooks/whop 200.
  2. On https://app.ripwildcard.com: add $10 with your own card, rip a Deuce, sell it back, then
     withdraw to your own bank. The withdrawal should say "Sent" and show the fee.
  3. Refund the $10 payment in the Whop dashboard: the balance and activity should show it.
  4. Commit apps/api/deploy/wrangler.jsonc, and upload a new iOS build (the App Store build still
     shows the old card and USDC screens).
NEXT
