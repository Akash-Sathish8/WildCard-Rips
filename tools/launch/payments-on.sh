#!/usr/bin/env bash
# Turn card deposits on in production the day PayKings/NMI is live. Run it yourself: it asks for
# the three NMI keys (wrangler reads them from the terminal, nothing is echoed or saved here).
#
#   tools/launch/payments-on.sh                 # NMI at https://secure.nmi.com
#   NMI_GATEWAY_URL=https://<host> tools/launch/payments-on.sh   # PayKings gave a white-label gateway
#   tools/launch/payments-on.sh off             # back to "Adding funds opens soon" (keys stay set)
#
# What it does: checks Docker and the Cloudflare login, stores NMI_SECURITY_KEY,
# NMI_TOKENIZATION_KEY and NMI_WEBHOOK_SIGNING_KEY as API secrets, sets PAYMENTS_PROVIDER=nmi in
# apps/api/deploy/wrangler.jsonc, deploys the API, and waits for it to answer. The web app and
# the iOS app need no change: they ask the API whether deposits are open.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CONFIG="$ROOT/apps/api/deploy/wrangler.jsonc"
HEADERS="$ROOT/apps/web/public/_headers"
ACCOUNT=ac70971995455ea013592df704d40a3a
WRANGLER=(npx -y wrangler@4.156.0)
export PATH="/Applications/Docker.app/Contents/Resources/bin:$HOME/.local/bin:$PATH"

mode="${1:-on}"
cd "$ROOT/apps/api/deploy"

"${WRANGLER[@]}" whoami 2>/dev/null | grep -q "$ACCOUNT" || { echo "wrangler isn't logged in to the ripswildcard Cloudflare account" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Start Docker Desktop first (the API deploy builds a container)" >&2; exit 1; }

if [ "$mode" = off ]; then
  sed -i '' 's/"PAYMENTS_PROVIDER": "nmi"/"PAYMENTS_PROVIDER": "none"/' "$CONFIG"
else
  gateway="${NMI_GATEWAY_URL:-https://secure.nmi.com}"
  host="${gateway#https://}"; host="${host%%/*}"
  # The card fields load Collect.js from the gateway: the web app's CSP has to allow that host.
  if ! grep -q "https://$host" "$HEADERS"; then
    echo "The web CSP in apps/web/public/_headers doesn't allow https://$host." >&2
    echo "Add it to script-src, style-src, img-src, connect-src and frame-src, deploy the web app (tools/deploy/web.sh), then run this again." >&2
    exit 1
  fi
  echo "Paste each NMI key when asked (PayKings merchant portal: Settings > Security Keys and Settings > Webhooks)."
  for key in NMI_SECURITY_KEY NMI_TOKENIZATION_KEY NMI_WEBHOOK_SIGNING_KEY; do
    echo "== $key"
    "${WRANGLER[@]}" secret put "$key"
  done
  sed -i '' 's/"PAYMENTS_PROVIDER": "none"/"PAYMENTS_PROVIDER": "nmi"/' "$CONFIG"
  if [ "$gateway" != https://secure.nmi.com ]; then
    if grep -q '"NMI_GATEWAY_URL"' "$CONFIG"; then
      sed -i '' "s#\"NMI_GATEWAY_URL\": \"[^\"]*\"#\"NMI_GATEWAY_URL\": \"$gateway\"#" "$CONFIG"
    else
      sed -i '' "s#\"PAYMENTS_PROVIDER\": \"nmi\",#\"PAYMENTS_PROVIDER\": \"nmi\",\n    \"NMI_GATEWAY_URL\": \"$gateway\",#" "$CONFIG"
    fi
  fi
fi

grep -n '"PAYMENTS_PROVIDER"\|"NMI_GATEWAY_URL"' "$CONFIG"
"${WRANGLER[@]}" deploy

echo "Waiting for the API..."
for i in $(seq 1 40); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' https://api.ripwildcard.com/health/ready)" = 200 ]; then
    echo "api.ripwildcard.com is up."
    if [ "$mode" != off ]; then
      cat <<'NEXT'

Deposits are on. Before telling anyone:
  1. In the NMI/PayKings portal, add the webhook https://api.ripwildcard.com/webhooks/nmi
     (events: transaction.sale.success, transaction.refund.success, transaction.void.success,
     transaction.credit.success, chargeback.batch.complete) signed with the same signing key.
  2. On https://app.ripwildcard.com, add $10 with your own card, rip a Deuce, then refund the
     charge in the portal and check it shows up (balance back, `pnpm --filter @rip/api ops` reports).
  3. Commit apps/api/deploy/wrangler.jsonc.
NEXT
    fi
    exit 0
  fi
  sleep 6
done
echo "The API didn't come back healthy. Check: npx -y wrangler@4.156.0 tail (in apps/api/deploy)" >&2
exit 1
