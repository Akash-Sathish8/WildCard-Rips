#!/usr/bin/env bash
# Turn on USDC deposits (and USDC withdrawals) into Wildcard Inc.'s Altitude account. Run it yourself:
# it asks for the Helius RPC URL, checks it answers on Solana mainnet, and stores it as an API secret
# (read from the terminal, never echoed or saved here).
#
#   tools/launch/usdc-on.sh          # on
#   tools/launch/usdc-on.sh off      # Add funds back to "opens soon" (USDC payouts off too)
#
# Before anything changes it checks that the Altitude address is the same in all four places it is
# pinned (server code, API config, web app, iOS app). Then it deploys the API (the container runs
# migration 0015 on boot) and waits until the watcher reports healthy on the right account.
# Deploy the web app after it (tools/deploy/web.sh): the API must be first.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CONFIG="$ROOT/apps/api/deploy/wrangler.jsonc"
ACCOUNT=ac70971995455ea013592df704d40a3a
WRANGLER=(npx -y wrangler@4.156.0)
OWNER=RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu
ATA=EURU1frrsam7reAP6ugpAgEakri9YTMVzkiEEJ3Cw7TX
export PATH="/Applications/Docker.app/Contents/Resources/bin:$HOME/.local/bin:$PATH"

mode="${1:-on}"

# 1. The address is pinned identically everywhere.
check() { grep -q "$2" "$ROOT/$1" || { echo "STOP: $1 doesn't pin $2" >&2; exit 1; }; }
check packages/core/src/payments/solana.ts "ALTITUDE_USDC_OWNER = '$OWNER'"
check packages/core/src/payments/solana.ts "ALTITUDE_USDC_ATA = '$ATA'"
check apps/web/src/lib/usdc.ts "ALTITUDE_USDC_OWNER = '$OWNER'"
check apps/web/src/lib/usdc.ts "ALTITUDE_USDC_ATA = '$ATA'"
check apps/ios/Rip/Features/Wallet/UsdcDeposit.swift "static let owner = \"$OWNER\""
check apps/ios/Rip/Features/Wallet/UsdcDeposit.swift "static let tokenAccount = \"$ATA\""
check apps/api/deploy/wrangler.jsonc "\"USDC_RECEIVE_ADDRESS\": \"$OWNER\""
echo "Altitude address pinned the same in code, API config, web and iOS: $OWNER"

cd "$ROOT/apps/api/deploy"
"${WRANGLER[@]}" whoami 2>/dev/null | grep -q "$ACCOUNT" || { echo "wrangler isn't logged in to the ripswildcard Cloudflare account" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Start Docker Desktop first (the API deploy builds a container)" >&2; exit 1; }

if [ "$mode" = off ]; then
  sed -i '' 's/"USDC_DEPOSITS": "on"/"USDC_DEPOSITS": "off"/; s/"USDC_PAYOUTS": "on"/"USDC_PAYOUTS": "off"/' "$CONFIG"
else
  # 2. The RPC URL: checked against mainnet before it is stored.
  if "${WRANGLER[@]}" secret list 2>/dev/null | grep -q '"SOLANA_RPC_URL"'; then
    echo "SOLANA_RPC_URL is already set (to replace it: ${WRANGLER[*]} secret put SOLANA_RPC_URL)."
  else
    echo "Paste a Helius mainnet RPC URL (https://mainnet.helius-rpc.com/?api-key=...), or press Enter to run on"
    echo "Solana's keyless public endpoints (fine to launch on; add Helius later by running this again). It isn't shown."
    read -rs rpc || true
    echo
  fi
  if [ -n "${rpc:-}" ]; then
    case "$rpc" in https://*) ;; *) echo "STOP: that isn't an https URL" >&2; exit 1 ;; esac
    genesis=$(curl -s -m 15 "$rpc" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getGenesisHash"}' | sed -n 's/.*"result":"\([^"]*\)".*/\1/p')
    if [ "$genesis" != "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" ]; then
      echo "STOP: that URL doesn't answer as Solana mainnet (genesis '$genesis')" >&2
      exit 1
    fi
    # Helius first, the public endpoints behind it if Helius ever fails.
    printf '%s' "$rpc,https://solana-rpc.publicnode.com,https://api.mainnet-beta.solana.com" | "${WRANGLER[@]}" secret put SOLANA_RPC_URL
    unset rpc
  else
    # No key: the API uses the public endpoints itself. Check they answer as mainnet from here.
    for pub in https://solana-rpc.publicnode.com https://api.mainnet-beta.solana.com; do
      g=$(curl -s -m 15 "$pub" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getGenesisHash"}' | sed -n 's/.*"result":"\([^"]*\)".*/\1/p')
      [ "$g" = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" ] || { echo "STOP: $pub doesn't answer as Solana mainnet" >&2; exit 1; }
    done
    echo "No RPC key: using Solana's public mainnet endpoints (both answer as mainnet)."
  fi
  sed -i '' 's/"USDC_DEPOSITS": "off"/"USDC_DEPOSITS": "on"/; s/"USDC_PAYOUTS": "off"/"USDC_PAYOUTS": "on"/' "$CONFIG"
fi

grep -n '"USDC_' "$CONFIG"
"${WRANGLER[@]}" deploy

echo "Waiting for the API..."
for i in $(seq 1 60); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' https://api.ripwildcard.com/health/ready)" = 200 ]; then
    health=$(curl -s https://api.ripwildcard.com/health/usdc)
    echo "api.ripwildcard.com is up. USDC watcher: $health"
    if [ "$mode" = off ]; then exit 0; fi
    if echo "$health" | grep -q "\"account\":\"$ATA\"" && echo "$health" | grep -q '"ok":true'; then
      cat <<NEXT

USDC is on, watching $ATA (Altitude Account 1, owner $OWNER).
Next:
  1. Deploy the web app: tools/deploy/web.sh
  2. On https://app.ripwildcard.com: Wallet > Add funds > \$10 > send the exact amount from Cash App
     (USDC, Solana network) to $OWNER. The balance should update within about a minute.
     If Cash App refuses the address, tell Claude: the fallback is USDC_DISPLAY=ata.
  3. Check: OPS_URL=https://api.ripwildcard.com OPS_SECRET=<from ~/.config/wildcard/prod.env> OPS_ACTOR_EMAIL=<your admin email> pnpm --filter @rip/api ops usdc:reconcile
  4. Commit apps/api/deploy/wrangler.jsonc.
NEXT
      exit 0
    fi
    echo "The watcher isn't healthy yet; retrying..."
  fi
  sleep 6
done
echo "The API or the watcher didn't come back healthy. Check: npx -y wrangler@4.156.0 tail (in apps/api/deploy)" >&2
exit 1
