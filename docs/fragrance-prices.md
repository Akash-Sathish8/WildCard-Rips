# Fragrance prices: monthly refresh

Every bottle's value is FragranceNet's retail and its cost is FragranceNet's price. Both drift: in
one month (11/09 to 12/11) 28% of our SKUs left its pages. A stale SKU is a bottle we can't buy when
a player ships it.

## Daily (the goal)
The API reprices every day at 08:00 UTC from `PRICE_FEED`. Set it to the supplier's own price file:
`PRICE_FEED=fragrances=sku:https://<feed url>` (wrangler var on wildcard-api, then deploy). The file
is read by SKU (every catalog product carries FragranceNet's) with the retail rule below; header
names are matched loosely (packages/core/src/pricing/skuFeed.ts). Moves over 50% are held for a
person (`ops reprice --sku-feed <file> --accept-moves`). Until it's set, the job emails
`prices_not_refreshed` every day.

The feed has to come from FragranceNet itself (its drop-ship program's inventory file, or an
affiliate-network product feed): fragrancenet.com answers servers with a "Security check" 403, and
we don't work around that. Until then, the monthly re-crawl below (by hand, in a normal browser).

## Rules (tools/catalog/fn_verify.py)
- Value = the retail FragranceNet shows (flag S), or its own price when it shows none; the higher
  of the two; capped at 3x its price. Cost = its price.
- A bottle stays only if FragranceNet sells exactly it: same SKU, concentration, size (±2 ml or
  5%), sealed. No testers, unboxed, refills, gift sets, or its 8 ml travel-spray decants.
- No sample vials (fn_cheap.py): the Deuce is real minis.
- Free shipping only on bottles worth over $100; otherwise $9.99 from the balance.

## Steps
1. Crawl, in a normal Chrome tab on fragrancenet.com (product pages and sitemaps only; robots.txt
   disallows /search): for every catalog line's pages, write `sku:retail:our:flags:variant:size`
   rows, plus every variant at $15 or less with its page path and name. 2 workers, 500 ms apart,
   back off on 429 (about 25 minutes). Get the text out by putting it in the page and copying it
   (`pbpaste`); tool output truncates.
2. Rebuild from the pre-check catalog:
   `python3 tools/catalog/fn_cheap.py <cheap.txt> <rows.txt>`, then
   `python3 tools/catalog/fn_verify.py <rows.txt> --as-of YYYY-MM-DD`, then
   `python3 tools/catalog/prices.py apply`. Run the fragrances tests.
3. Commit, push, deploy the API (tools/deploy/api.sh).
4. Prod, in this order (ops sends files named in its args; keep key files under ~200 lines):
   - new removals: `ops pool:remove --keys <keys file> <reason>` (pauses, removes for good, re-solves)
   - `ops catalog:restock --images https://img.ripwildcard.com/bottles` (new products, descriptions)
     after `tools/dev-images/fragrancenet.py`, `tools/images/manifest.py` and uploading the new
     photos to R2 `wildcard-images`
   - `ops reprice --feed docs/fragrance-feed.csv --category fragrances --dry-run`, read it, then
     again with `--accept-moves`.
