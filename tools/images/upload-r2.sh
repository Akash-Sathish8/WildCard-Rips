#!/usr/bin/env bash
# Upload every bottle photo in docs/bottle-images.json to the R2 bucket behind img.ripwildcard.com,
# at bottles/<path>. Paths are content-addressed (<key>.<hash>.webp), so each object is cached
# for a year and re-running only rewrites identical bytes. The seed builds URLs as
# IMAGE_BASE_URL + path, with IMAGE_BASE_URL=https://img.ripwildcard.com/bottles.
#
#   tools/images/upload-r2.sh [bucket]        # default bucket: wildcard-images
#
# Needs wrangler logged in to the ripswildcard account (WRANGLER=<path> to use a specific binary).
# JOBS=<n> sets the parallel uploads (default 8).
set -euo pipefail
cd "$(dirname "$0")/../.."
BUCKET="${1:-wildcard-images}"
WRANGLER="${WRANGLER:-npx -y wrangler@4}"
JOBS="${JOBS:-8}"
export BUCKET WRANGLER

node -e '
const m = require("./docs/bottle-images.json");
for (const i of Object.values(m.images)) console.log(i.source + "\t" + i.path);
' | xargs -P "$JOBS" -L 1 bash -c '
  src="$0"; path="$1"
  case "$src" in *.png) type=image/png ;; *.jpg|*.jpeg) type=image/jpeg ;; *) type=image/webp ;; esac
  for attempt in 1 2 3; do
    if $WRANGLER r2 object put "$BUCKET/bottles/$path" --remote --file "$src" \
        --content-type "$type" --cache-control "public, max-age=31536000, immutable" >/dev/null 2>&1; then
      echo "ok $path"; exit 0
    fi
    sleep $attempt
  done
  echo "FAILED $path" >&2; exit 1
'
