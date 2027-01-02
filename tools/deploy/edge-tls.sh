#!/usr/bin/env bash
# Set the ripwildcard.com Cloudflare zone's TLS from main: minimum TLS 1.2 and forward-secret ciphers only
# (EDGE_TLS in apps/web/paycheck/live-tls.mjs) with TLS 1.3 on, on the zone and on img's R2 custom domain, which keeps its
# own. Also Always Use HTTPS and HSTS on the zone (EDGE_HTTPS in apps/web/paycheck/live-https.mjs): payout-lab and img
# aren't deployed from here, so their plain http can only be closed at the zone. Worker configs can't set these.
# Then waits until every host refuses TLS 1.0, 1.1 and RSA key transport, still answers TLS 1.2 and 1.3, sends
# plain http to https and answers https with HSTS. Undo: the same calls with the old values (docs/runbook.md 3.8, 3.9).
#
# Needs CLOUDFLARE_ZONE_TLS_TOKEN in ~/.config/wildcard/prod.env: Zone Read and Zone Settings Edit on
# ripwildcard.com, and Workers R2 Storage Edit on the production account. Not the release token.
# The zone's ciphers also need Cloudflare's paid Advanced Certificate Manager; without it this stops there (docs/gaps.md).
#
#   tools/deploy/edge-tls.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/tools/deploy/guard.sh"
deploy_guard "$ROOT"
ENV_FILE="$HOME/.config/wildcard/prod.env"
TOKEN="$(grep -E '^CLOUDFLARE_ZONE_TLS_TOKEN=' "$ENV_FILE" | tail -1 | cut -d= -f2-)" || true
TOKEN="${TOKEN%\"}"; TOKEN="${TOKEN#\"}"; TOKEN="${TOKEN%\'}"; TOKEN="${TOKEN#\'}"
[ -n "$TOKEN" ] || { echo "CLOUDFLARE_ZONE_TLS_TOKEN missing from $ENV_FILE" >&2; exit 1; }
ACCOUNT=ac70971995455ea013592df704d40a3a
BUCKET=wildcard-images
CHECK="$ROOT/apps/web/paycheck/live-tls.mjs"
HTTPS_CHECK="$ROOT/apps/web/paycheck/live-https.mjs"
POLICY="$(node "$CHECK" --policy)"
HTTPS_POLICY="$(node "$HTTPS_CHECK" --policy)"
field() { POLICY="$POLICY" node -e "process.stdout.write(JSON.stringify(JSON.parse(process.env.POLICY)$1))"; }
https_field() { POLICY="$HTTPS_POLICY" field "$1"; }

cf() {
  local method="$1" path="$2" body="${3:-}" out
  out="$(curl -sS -X "$method" "https://api.cloudflare.com/client/v4$path" -H "Authorization: Bearer $TOKEN" \
    -H 'Content-Type: application/json' ${body:+--data "$body"})"
  OUT="$out" node -e 'const r = JSON.parse(process.env.OUT); if (!r.success) { console.error(JSON.stringify(r.errors)); process.exit(1) }
    process.stdout.write(JSON.stringify(r.result))' || { echo "Cloudflare refused $method $path" >&2; exit 1; }
}

zone="$(cf GET '/zones?name=ripwildcard.com' | node -e 'const z = JSON.parse(require("fs").readFileSync(0, "utf8")); if (z.length !== 1) process.exit(1); process.stdout.write(z[0].id)')"
echo "Before: $(cf GET "/zones/$zone/settings/min_tls_version") $(cf GET "/zones/$zone/settings/ciphers") $(cf GET "/zones/$zone/settings/tls_1_3")"
echo "Before: $(cf GET "/zones/$zone/settings/always_use_https") $(cf GET "/zones/$zone/settings/security_header")"
cf PATCH "/zones/$zone/settings/min_tls_version" "{\"value\":$(field .minTlsVersion)}" >/dev/null
cf PATCH "/zones/$zone/settings/ciphers" "{\"value\":$(field .ciphers)}" >/dev/null
cf PATCH "/zones/$zone/settings/tls_1_3" '{"value":"on"}' >/dev/null
cf PATCH "/zones/$zone/settings/always_use_https" "{\"value\":$(https_field .alwaysUseHttps)}" >/dev/null
cf PATCH "/zones/$zone/settings/security_header" "{\"value\":{\"strict_transport_security\":$(https_field .hsts)}}" >/dev/null
cf PUT "/accounts/$ACCOUNT/r2/buckets/$BUCKET/domains/custom/img.ripwildcard.com" \
  "{\"domain\":\"img.ripwildcard.com\",\"minTLS\":$(field .minTlsVersion),\"ciphers\":$(field .ciphers)}" >/dev/null
echo "Set. Waiting for every edge to pick it up."

# A zone setting takes a minute or two to reach every edge.
for _ in $(seq 1 20); do
  if node "$CHECK" --strict 2>/dev/null && node "$HTTPS_CHECK" 2>/dev/null; then exit 0; fi
  sleep 15
done
node "$CHECK" --strict && node "$HTTPS_CHECK"
