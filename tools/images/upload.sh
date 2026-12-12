#!/usr/bin/env bash
# Upload every photo in docs/bottle-images.json to the R2 bucket behind IMAGE_BASE_URL
# (img.ripwildcard.com, ripswildcard Cloudflare account). Paths are content-addressed, so
# objects are cached for a year and re-running only re-sends what's there already.
#
#   tools/images/upload.sh [bucket=wildcard-images]
#
# Needs wrangler logged in as the ripswildcard account. Run tools/images/manifest.py first.
set -euo pipefail
cd "$(dirname "$0")/../.."
BUCKET="${1:-wildcard-images}"
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-ac70971995455ea013592df704d40a3a}"  # ripswildcard
WRANGLER="npx -y wrangler@4.40.0"

python3 - <<'PY' > /tmp/rip-bottle-uploads.tsv
import json
for v in json.load(open("docs/bottle-images.json"))["images"].values():
    print(f"{v['source']}\t{v['path']}")
PY

upload() {
  local src="$1" path="$2" type
  case "$src" in *.webp) type=image/webp ;; *.png) type=image/png ;; *) type=application/octet-stream ;; esac
  $WRANGLER r2 object put "$BUCKET/bottles/$path" --file "$src" --remote \
    --content-type "$type" --cache-control "public, max-age=31536000, immutable" >/dev/null
  echo "$path"
}
export -f upload; export BUCKET WRANGLER
awk -F'\t' '{print $1" "$2}' /tmp/rip-bottle-uploads.tsv | xargs -P 8 -n 2 bash -c 'upload "$0" "$1"'
echo "Uploaded $(wc -l < /tmp/rip-bottle-uploads.tsv) photos to r2://$BUCKET/bottles/"
