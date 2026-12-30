#!/usr/bin/env bash
# Upload every photo in docs/bottle-images.json to the R2 bucket behind IMAGE_BASE_URL
# (img.ripwildcard.com, ripswildcard Cloudflare account). Paths are content-addressed, so
# objects are cached for a year and re-running only re-sends what's there already.
#
#   tools/images/upload.sh [bucket=wildcard-images]
#
# Needs wrangler logged in as the ripswildcard account. Run tools/images/manifest.py first.
# JOBS=<n> sets the parallel uploads (default 8).
set -euo pipefail
cd "$(dirname "$0")/../.."
BUCKET="${1:-wildcard-images}"
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-ac70971995455ea013592df704d40a3a}"  # ripswildcard
export BUCKET

node -e '
const m = require("./docs/bottle-images.json");
for (const i of Object.values(m.images)) console.log(i.source + "\t" + i.path);
' | xargs -P "${JOBS:-8}" -L 1 bash -c '
  src="$0"; path="$1"
  case "$src" in *.png) type=image/png ;; *.jpg|*.jpeg) type=image/jpeg ;; *.webp) type=image/webp ;; *) type=application/octet-stream ;; esac
  for attempt in 1 2 3; do
    if out="$(pnpm exec wrangler r2 object put "$BUCKET/bottles/$path" --remote --file "$src" \
        --content-type "$type" --cache-control "public, max-age=31536000, immutable" 2>&1)"; then
      echo "ok $path"; exit 0
    fi
    sleep $attempt
  done
  printf "FAILED %s\n%s\n" "$path" "$out" >&2; exit 1
'
