# The evening store check

Every evening at 18:15 (6:15 PM), the Mac reads today's price and stock for every tech, golf, LEGO, makeup,
wallet and gaming product from the store that sells it, and the site follows:

- **Sold out** at the store: the item stays in its packs at its last good price and can still be
  won (decided 2026-12-27). A win of it, or of an item whose stock reading is stale or unverified,
  triggers a `SOLD_OUT_WIN` alert so ops can buy that exact item from another site and ship it (last
  resort: [runbook 5.2](runbook.md)). An item an earlier run took out as sold out comes back on the next reprice if it
  still has a price: at that price, or held (ops are told) if its value is more than 50% away from it.
  Gaming is the exception ([below](#gaming)).
- **Price changed**: the item's value follows the store's regular price (a sale doesn't lower it).
  Golf, LEGO and Gaming follow what the store sells it for today, sale included (golf and LEGO decided 2026-12-30). A sale
  starting or ending is applied however big. Any other move over 50% is held for a person
  (`reprice_held`), not applied.
- Odds are re-solved so every pack keeps its numbers.

Being sold out is the only one of these that keeps an item in (Gaming's leave). It still leaves its packs when its price
moved over 50% (`held`), when its last reading is over 3 days old though the rest of its store was read
(`unpriced`), and when the product is gone for good or its page was removed (`tools/catalog/apply_check.py`,
`ops pool:remove`: never put back). A sold-out page that shows no price is unreadable: the item keeps its
last reading.

Gaming's stores have no address by SKU, so each product's page (and which of its colours or SKUs is ours) is in
`tools/stock-check/gaming-pages.json`, with the store's own number for it: a product added to Gaming needs a line there, or the tests fail.

Fragrances follow [their own refresh](fragrance-prices.md). Apple parts like `MD4A4LL/A` are read
on their own pages. Check the eight page names like `imac` and `iphone-air` by hand when Apple
changes prices. Bags and gold aren't on sale.

For a confirmed permanent removal, get owner approval and run
`ops pool:remove --keys <file> <reason>` (one product key per line). A temporary sellout stays in.

## Gaming

Gaming only has what its stores have (`soldOutLeaves`, decided 2026-12-31). A prize is in the packs only while a reading of
the last 36 hours says it is in stock:

- Sold out, unclear, or not read for 36 hours: it leaves its packs, however many leave at once, and comes back with the next
  reading that says in stock. Ops get `prizes_not_in_stock`. If a pack's consoles are all gone, or its odds can't be solved, it
  pauses (`pack_auto_paused`) and goes back on sale by itself. An upload is never held back for a person, and a price set by
  hand keeps nothing in.
- What a store says of its stock is kept on its own (`stock_readings`), whatever comes of the price: "sold out" counts at once even if
  the price is held, too few products were read, or the store then blocked us. The newest wins, by number and never by clock: a store
  check takes its number before it reads the store, "sold out" by hand when it is saved. So "in stock" only undoes a "sold out" from before
  its check began, however often or late it is sent.
  "In stock" is only taken from a store read enough. A price sent by hand can say `false`, never `true`.
- "Sold out" with a time that can't be right (over 5 minutes ahead) refuses the whole upload (`store_check_failed`): send it again. A time less ahead than that is stored as now. "In stock" from a run that read
  under 70% of the store is not taken, and the store isn't done for the day.
- **Gone.** A page that is gone (404 or 410), leads to an ordinary page of the same store, or no longer has our number or colour takes the prize out at once too. Being
  sent to a sign-in, a "back soon" or another site says nothing. A timeout, a
  block or a broken page says nothing: the last reading counts until it is 36 hours old. If more than half of a store's products
  are gone at once ops also get `store_check_gone`: the store probably changed its site. The same
  when more than half of them turn from in stock to sold out in one check (`store_check_sold_out`). One that can't be sent goes with the next tick.
- A purchase checks it again under the pack's lock, and once more just before the draw, after its last wait. A reading counts at once and waits for no purchase: a sale already past that last look may finish just after it. If one prize has no such reading the player gets "temporarily
  unavailable", no money is taken, and ops get `pack_stock_unproven` (once a day a pack).
- New packs start off sale and open once a store check has read their stores. So if the check doesn't run for a day and a
  half, Gaming stops selling: run it.
- **Value.** A prize is worth what its store sells it for today, never the "retail" or list price beside it. A move over 50% is held as anywhere.
- **"In stock" has to be plain** (`tools/stock-check/gaming.mjs`): our product by the store's own number, on the store's own site, new, sold by the
  store itself to anyone, one price in US dollars, still good and the same everywhere on the page, with a working "Add to Cart". A back-order, a
  pre-order, "limited stock", a disabled or hidden button: not in stock. PowerA sells what it has run out of as usual and only says
  "backordered" in a hidden note: not in stock.
- **At least 5 left**, where the store gives a number: PowerA what is on hand, Central Computer all its shops together, Colamco "N available", Videogames New York
  the lower of on hand and for sale, Stone Age Gamer and Retro Fighters the product's or colour's own, where they keep a count. Miniature Market only
  says how many one person may buy: under 5 counts as too few. SteelSeries gives no number.
- **"Sold out" and "gone" need the page to say so.** Something we look for that is missing, renamed or new to us (a button, a stock mark, a count) is
  unreadable, not sold out: the last reading counts until it is 36 hours old. A 404 from another site isn't gone either.
- **Unreadable**, so the last reading counts: prices on one page that differ, a price range with nothing chosen, several products or offers, an
  offer that says something we don't know, maintenance, an empty page. A store that changed its pages is fixed in its reader: save the new page
  in `apps/api/test/gaming-pages/`, cut down, and read the whole store with `check.mjs --only <store>`.
- **A human check** ends that store for the day at the first page, as anywhere. One refused page counts once, however many of its colours are ours.
- **Stores.** Only ones with no state left out: Electronic Express (not Alaska or Hawaii) and HYTE (silent on Hawaii) were taken out on 2026-12-31.
  Central Computer, Colamco, Miniature Market and Videogames New York say they ship beyond the lower 48; PowerA, SteelSeries, Stone Age Gamer
  and Retro Fighters name no state they don't ship to. A store never read triggers `store_check_stale` too.

## Running it

Run `tools/stock-check/install.sh 18:15` on the stock Mac to install the 18:15 (6:15 PM) launchd job (`install.sh 16:05`
for another time, `install.sh remove` stops it). Deploy freezes have no effect. `ops pack:pause <slug> <reason>` stops sales of a pack while prices keep updating.

If the Mac sleeps, the backup operator should wake it and check today's run log. Let launchd
catch up. If the job didn't start or setup failed, run it on that Mac.

```sh
~/Code/wildcard/rip-platform-stockcheck/tools/stock-check/evening.sh
```

It updates its own checkout and refuses overlap on that Mac. Leave Chrome
open for Ekster, Ulta, Sephora, Nordstrom and LEGO. Target, PGA TOUR Superstore, Apple and Gaming's stores use HTTPS.
Failures and skips show a Mac notification. Check each store's last stock date (UTC) in `ops launch`
before retrying. A run where no store finished can be run again that day: the API says which stores it may read.

For diagnostics, `node tools/stock-check/check.mjs --only lego --limit 5` tries five products and cannot
upload. `--upload dry` previews the upload. Both claim the stores they read, so those can't be read again for an hour.

## What is uploaded

Each store on its own, as soon as it is read (`ops stock:upload <store> <claim> --feed <csv>`): only what was
read, each with the time it was read. The API keeps the last price, stock and date of everything else, so
nothing is saved on the Mac and any Mac can run it. The API checks all of this itself:

- **Claims.** Before reading a store the check runs `ops stock:claim <store>` and gets an id. The claim is held until
  its upload, a block (`stock:blocked`), a release (`stock:release`: a dry run, a diagnostic, too few read) or 3
  hours; the check stops reading a store after 2.5, also when the Mac slept. The next one waits 60 minutes from that end, and until tomorrow (Eastern) if the store was read. A store
  that asked for a human check, refused us or said to slow down is left alone by every Mac for the rest of that day,
  and an hour at least. No answer, or an API that doesn't know the command, is a no: deploy the API before the check.
- **Rows.** All must be that store's products. One counts only if it was read under this claim, in the last 24 hours,
  and is newer than the price we hold. Others are listed and change nothing. Each row says its claim and how many
  seconds after it was read, so the Mac's clock doesn't matter and a file from another claim is refused.
- **Read enough.** At least 80% of the store's products in packs on sale got a price, counting only those the check
  reads (`apps/api/src/store-check.json`, shared with the check). Then the store is done for the day, and its
  products whose own price is over 3 days old by then leave their packs until they're read again. That holds in every
  pack, one put back on sale later too, until the store is next read enough: days when nobody could read it make
  nothing older. Otherwise, or if the store
  blocked us, prices apply and nothing leaves: a held price isn't applied, and its product stays at the old one.
- **Too many out.** If more than 10 products would leave (too old or held), or a pack would pause, the upload changes
  nothing and ops get `store_check_leaving`. If it is right, run the command in the alert before the time it
  gives (a day after the oldest reading), even if the store was read again since. If the preview itself fails, the
  same: nothing changes, and ops get `store_check_failed`.
- **Held.** Each product has one price, the last accepted one (`product_prices.retail_cents`), and every pack takes it.
  A reading over 50% away from it is held: it waits in `held_cents`, changes nothing else, and the product is out of
  every pack until a person accepts it or a reading is near the accepted price again. A sale doesn't end it.
  Ops get `reprice_held` once per product and price, as soon as it is held.
  A pack also keeps the value it has from before this version until a price is accepted; then every pack takes that.
  Prices from before this version have no regular price, so a big rise may be a sale that ended: that product stays in
  its packs at the old price, and ops get `reprice_held`, until a person accepts it (`--accept-moves`) or it is read on sale.
  It is a golf or LEGO sale, not held, if the store shows a higher regular price that is near the
  catalog's. Going back up to about that regular price (within 10%) is not held. To accept a held price, upload it by hand with `--accept-moves`.
- **Again.** An upload that fails half way can be sent again: the claim stays open until every pack succeeded. A claim takes one
  file: a different one is refused.
- **One at a time.** Price commands (`ops stock:upload`, `reprice`, `price:override`, `catalog:restock`, `pack:price`...)
  and the API's own reprice take turns. One that waits 20 seconds says another is running, and changes nothing. One
  that loses its turn (its database connection dropped) stops at its next write. `pack:pause` and `flag:set` never wait.
- **Packs not on sale** are skipped. Putting one back (`ops pack:activate`, a draft too) takes the prices we hold and
  re-solves its odds first. A product held or too old then comes back if it was priced meanwhile, and one that is now
  held or too old leaves, as in the other packs. One removed by hand stays out.
- **Left out of a whole feed** (a supplier's daily list, or `ops reprice --feed` without `--only-listed`): the product is
  out of every pack, those not on sale too (`product_prices.omitted_at`), until a price is accepted for it after that.
- Apple's eight products listed by page aren't read or uploaded. They keep their price and never go stale.

## Deploying a change to this

Deploy the API first, then the Macs' checkouts. Run no price commands during the deploy: the old API doesn't write
a price's own date or a sale's regular price, so a price set through it can be judged by the one before.

## Which Mac runs it

Any Mac can, and two can have the job: whichever claims a store first reads it, the other skips it. If one dies
mid-run, the other can read its stores 4 hours after it claimed them.

The Mac needs:

- Chrome, Node 22 (`.node-version`), pnpm, git access to the repo, and a signed-in desktop (the check opens a Chrome window).
- `OPS_SECRET` in `~/.config/wildcard/prod.env` (mode 600). Nothing else from that file is used.
- To be awake at that time: plugged in, `pmset -g | grep ' sleep'` says 0, or `sudo pmset repeat wakeorpoweron
  MTWRFSU 16:00:00`. The run keeps itself awake once started.

To stop it on the old Mac, run `tools/stock-check/install.sh remove` there. Without a checkout:
`launchctl bootout gui/$(id -u)/com.ripwildcard.stock-check; rm ~/Library/LaunchAgents/com.ripwildcard.stock-check.plist`.

## Correcting prices by hand

Put them in a feed file with the source `manual` and run `ops reprice --feed <csv> --category <id> --only-listed`.
Products not in the file stay as they are. A manual price is dated when it is uploaded and stays until the store
is next read. Leave `in_stock` empty unless you checked it: the stock then keeps its own date, and its alerts.
Rows with a `store-check:` source are refused.

## When a store can't be read

- A product its store didn't give (while giving the rest) keeps its last reading for 3 days, then
  leaves its packs until it's read again (above). Readings 3+ days old also trigger
  `store_check_stale_products`, and any active win triggers `SOLD_OUT_WIN` for manual sourcing. So does a win of a product never read, which has no date to
  go stale by: the upload lists those.
- A store it read less than 70% of is treated as unread for the day (a changed or blocked site): nothing from it is
  uploaded and none of its products leave, however old: emptying a category would be worse than old prices.
- Above 40% sold out, prices apply but the stock and its date stay as they were, and nothing leaves.
- Both are printed at the end (`LOOK AT`) and in the notification. If a store stays that way for
  two evenings, its pages changed: fix its reader in `tools/stock-check/lib.mjs` (tests:
  `apps/api/test/stock-check.test.ts`), Gaming's in `gaming.mjs`.
- If a store asks for a human check, every Mac leaves that store for the day. Never work around one.
- Target says "slow down" (HTTP 435) when read too fast; the check waits and, if it keeps saying it,
  leaves Target for the day.
- Any store refusing three products in a row (HTTP 403 or 429) is left for the day too.
- Nordstrom sends a second read within the hour to its block page (`siteclosed.nordstrom.com`). The claim prevents it.
- A sold-out Nordstrom page doesn't say which colour is ours. When its colours have different regular
  prices the read fails (never another colour's price) and the API keeps the last good reading.
- "Sold out" means we can't order it from that store today (we buy a win elsewhere). A LEGO back-order counts as in stock (LEGO takes the
  order and ships when it's back); a pre-order or in-store-only item doesn't.

Once uploads have started, the morning API job emails `store_check_stale` daily for stores
with no verified stock dated yesterday or today (UTC). Individual products whose
readings go stale in an otherwise-fresh store trigger `store_check_stale_products`, and any active
win or shipment request for a sold-out, stale, or unverified product triggers `SOLD_OUT_WIN` on the
5-minute tick.

## Files

In `~/.config/wildcard/stock-check/`: `runs/<day>.log` (the 18:15 run's output), `feeds/<day>-<store>.csv` (what was uploaded), `runs/<day>.json` (what every page said),
`chrome/` (the browser profile).
