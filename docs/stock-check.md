# The evening store check

Every evening at 6 PM, the Mac reads today's price and stock for every tech, golf, LEGO, makeup and
wallet product from the store that sells it, and the site follows:

- **Sold out** at the store: the item stays in its packs at its last good price and can still be
  won (decided 2026-12-27). A win of it, or of an item whose stock reading is stale or unverified,
  triggers a `SOLD_OUT_WIN` alert so ops can buy that exact item from another site and ship it (last
  resort: [runbook 5.2](runbook.md)). An item an earlier run took out as sold out comes back on the next reprice if it
  still has a price.
- **Price changed**: the item's value follows the store's regular price (a sale doesn't lower it).
  Golf and LEGO follow what the store sells it for today, sale included (decided 2026-12-30). A sale
  starting or ending is applied however big, as long as the regular price is about what it was.
  A move over 50% is held for a person (`reprice_held`), not applied.
- Odds are re-solved so every pack keeps its numbers.

Being sold out is the only one of these that keeps an item in. It still leaves its packs when it has
no price in the feed (`unpriced`), when its price moved over 50% (`held`), when its reading is over 3
days old (it drops out of the feed), and when the product is gone for good or its page was removed
(`tools/catalog/apply_check.py`, `ops pool:remove`: never put back). A sold-out page that shows no
price is unreadable: the item keeps its last reading, and a feed row without a positive price is
ignored, so a value is never set to zero.

Fragrances follow [their own refresh](fragrance-prices.md). Apple parts like `MD4A4LL/A` are read
on their own pages. Check the eight page names like `imac` and `iphone-air` by hand when Apple
changes prices. Bags and gold aren't on sale.

For a confirmed permanent removal, get owner approval and run
`ops pool:remove --keys <file> <reason>` (one product key per line). A temporary sellout stays in.

## Running it

Run `tools/stock-check/install.sh` on the stock Mac to install the 6:05 PM launchd job
(`tools/stock-check/install.sh remove` stops it). Leave the Mac plugged in and signed in. Deploy freezes have
no effect. `ops pack:pause <slug> <reason>` stops sales of a pack while prices keep updating.

If the Mac sleeps, the backup operator should wake it and check today's run log. Let launchd
catch up. If the job didn't start or setup failed, run it on that Mac.

```sh
~/Code/wildcard/rip-platform-stockcheck/tools/stock-check/evening.sh
```

It updates its own checkout, refuses overlap and skips a second upload that day. Leave Chrome
open for Ekster, Ulta, Sephora, Nordstrom and LEGO. Target, PGA TOUR Superstore and Apple use HTTPS.
Failures and skips show a Mac notification. Check each store's last stock date (UTC) in `ops launch`
before retrying a failed upload.

For diagnostics, `node tools/stock-check/check.mjs` only writes local files. `--upload dry`
previews the upload. `--only lego --limit 5` tries five products and cannot upload.

To correct a few prices by hand without a full read, put them in a feed file and run `ops reprice --feed <csv>
--category <id> --only-listed` (products not in the file stay as they are).

## When a store can't be read

- A product its store didn't give (while giving the rest) keeps its last reading for 3 days, then
  leaves its packs until it's read again. Individual readings 3+ days old also trigger
  `store_check_stale_products`, and any active win triggers `SOLD_OUT_WIN` for manual sourcing.
- A store it read less than 70% of is treated as unread for the day (a changed or blocked site), and
  keeps all its readings, however old: emptying a category would be worse than old prices.
- Above 40% sold out, prices can update but stock keeps its previous date.
- Both are printed in capitals at the end and in the notification. If a store stays that way for
  two evenings, its pages changed: fix its reader in `tools/stock-check/lib.mjs` (tests:
  `apps/api/test/stock-check.test.ts`).
- If a store asks for a human check, the check leaves that store for the day. Never work around one.
- Target says "slow down" (HTTP 435) when read too fast; the check waits and, if it keeps saying it,
  leaves Target for the day. (On 2026-12-19, 30 reads a second apart got us refused for over an hour.)
- Nordstrom sends a second read within the hour to its block page (`siteclosed.nordstrom.com`). Once
  a day is fine; don't rerun it by hand the same evening.
- A sold-out Nordstrom page doesn't say which colour is ours. When its colours have different regular
  prices the read fails (never another colour's price) and the last good reading is carried.
- "Sold out" means we can't order it from that store today (we buy a win elsewhere). A LEGO back-order counts as in stock (LEGO takes the
  order and ships when it's back); a pre-order or in-store-only item doesn't.

Once uploads have started, the morning API job emails `store_check_stale` daily for stores
with no verified stock dated yesterday or today (UTC). Individual products whose
readings go stale in an otherwise-fresh store trigger `store_check_stale_products`, and any active
win or shipment request for a sold-out, stale, or unverified product triggers `SOLD_OUT_WIN` on the
5-minute tick.

## Files

In `~/.config/wildcard/stock-check/`: `runs/<day>.log` (the 6 PM run's output), `state.json` (each product's last good reading; it moves on only
after an upload), `feeds/<day>.csv` (what was uploaded), `runs/<day>.json` (what every page said),
`chrome/` (the browser profile).
