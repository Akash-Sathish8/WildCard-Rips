# Gaming: price research, sources and the weekly routine

Checked 2026-12-30 (UTC times per row in [gaming-prices.csv](gaming-prices.csv)). Every price was read
from the product page itself; nothing comes from memory, search snippets or MSRP lists. Rows a page
didn't show clearly are in the CSV with `in_catalog=no` and the reason.

## What a row records

Exact name, platform, identifier (UPC from the page's own data; PlayStation Direct and Logitech
SKUs or model numbers where no UPC is shown), retailer, URL, regular price, current price, stock,
delivery to the winner, UTC time, modeled cost, and for every console and every item over $100 a
second source with its price, stock and time, and the gap (flagged over 5%).

- **Value** is the regular price (repo rule: never a sale or a marketplace price).
- **Modeled cost** is the higher of regular and current price: sales come and go, and the pack
  must still pay at full price. All cost figures are modeled.

## Sources

| Store | robots.txt | How the page was read | Delivery to the winner |
|---|---|---|---|
| Nintendo Store | allows product pages | page data (UPC, price, stock) | $6.99 UPS Ground, free over $50 (store page) |
| GameStop | allows product pages | browser page, condition=New forced | Ship to Home $7.99 (free only for paid Pro members, not used); consoles $15 each (store page) |
| PlayStation Direct | allows product pages | browser page | not read: modeled $8.95 under $35 |
| Xbox.com | allows product pages | browser page | not read: modeled $8.95 under $35 |
| Logitech G | allows product pages | browser page | free shipping (store page) |
| Funko | allows product pages (plain requests get 403; the browser page loads) | browser page | free over $65 (store page); $8.95 under is modeled |

Not used: Target (search page unavailable to us), gear.xbox.com (rate limited; not retried around).
No logins, CAPTCHAs or blocks were bypassed.

## Resale and third-party shipping terms (each store's own page)

| Store | Finding |
|---|---|
| PlayStation Direct | Terms of Use: "NO RESELLERS ... Resellers, as determined by us in our sole discretion, are not eligible to purchase." Buying prizes there is at least a terms risk. |
| Microsoft Store (xbox.com) | Terms of Sale: products are "for use by end users only and are not available for purchase or use by resellers." Same risk. |
| Nintendo Store | Terms of Use restrict commercial use of the site's services and materials; a clause about reselling goods bought there was not found. Unconfirmed. |
| Logitech G | No goods-resale clause found in the terms read. Unconfirmed. |
| GameStop, Funko | Terms pages not found at the URLs tried (404). Unconfirmed. |

Shipping a prize straight from a store to a winner (a different name and address from the buyer)
is not addressed by any terms read. Owner decision.

## Exclusions

Banned by the brief and enforced by the build: used, refurbished, recertified and pre-owned stock
(GameStop pages are read with condition=New), download codes, gift cards, memberships, old annual
sports games (EA FC, Madden, NBA 2K, MLB, NHL, PGA, WWE 2K), off-brand or unlicensed items. Rows
without a readable UPC, SKU or model number are out. Out-of-stock and pre-order items are out.

## Consoles

Only the Nintendo Switch 2 family is in stock at a source we can use: the system ($499.99,
Nintendo, GameStop second), and the Mario Kart World ($549.99) and Sports Resort ($529.99) bundles
(GameStop, Nintendo second; Nintendo shows them sold out). Every PS5 and Xbox console is sold out
or unavailable at both its maker's store and GameStop, and the makers' stores bar resellers
anyway. They are listed, not used.

## Art

Drawn fallback art only (`art: 'object'`). No product photos or 3D models were added. To show
real images, licensed photos (or 3D models) are needed for every product in the catalog,
consoles first.

## Weekly routine (manual; no automation built)

1. **Price and stock check (every row in the catalog).** Open each URL, record regular price,
   current price, stock and UTC time. Consoles and items over $100: also the second source.
2. **Remove.** Out of stock at every source, regular price gone up more than 5%, or a page that no
   longer reads: set `in_catalog=no` with the reason. A console out everywhere comes off the
   pack; the others share its odds (fixed total), and with none left the pack pauses.
3. **Add.** New releases and new merch from the same stores, same checks, second source where
   needed. Aim for 10 to 20 a week, mostly $8 to $30 for the $10 pack.
4. **Rebuild and check.** `python3 tools/catalog/build_gaming.py`, then
   `pnpm exec tsx tools/catalog/gaming-sim.ts --pulls 1000000 --runs 2000 --players 20000`; a
   pack under 4% margin sold back or shipped does not go out.
5. **Ship it** through the normal catalog sync. Odds versions change; wins already made are
   untouched.

## Counts (2026-12-30)

519 product pages read; 305 pass every check and are in the catalog; 214 are listed with the reason
they are out ([gaming-prices.csv](gaming-prices.csv), `in_catalog=no`).

| In the catalog | Count |
|---|---|
| Collectibles (Funko, amiibo) | 142 |
| Games (Switch 2 47, Xbox Series X\|S 14, PS5 12, Switch 9) | 82 |
| Accessories | 40 |
| Official merch | 21 |
| Controllers | 17 |
| Consoles (Switch 2 family) | 3 |

By store: Nintendo Store 126, Funko 116, GameStop 45, Logitech G 17, Xbox.com 1. Pools: $10 293
products, $25 289, $75 131 (most products sit in more than one pack).

| Left out (a row can have several reasons) | Rows |
|---|---|
| Not in stock (sold out, pre-order or unclear) | 156 |
| Over $100 or a console, no second source in stock | 65 |
| No UPC, SKU or model on the page | 36 |
| Price not readable | 13 |
| Only found as a second source | 12 |
| Duplicate page | 8 |
| Banned type | 2 |

PlayStation Direct: none of its 87 pages showed an item in stock to a signed-out visitor, so no
PlayStation Direct product is in the catalog; PS5 games come from GameStop.

## Final recheck

Every catalog page and second source (309 pages) was read again right before the final simulation.
No price or stock changed; [gaming-recheck.csv](gaming-recheck.csv) lists moves and is empty.
