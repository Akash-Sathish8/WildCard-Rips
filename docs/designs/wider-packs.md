# Wider packs, a want list, and odds on Top pulls

**2026-12-29. In review; nothing here is live.** The aim is packs worth coming back to: fewer repeats and more pulls that
match the price, from real products at checked prices. The solver, the draw and every payout target are unchanged, and
the odds stay published and the same for everyone. Nothing looks at a player's history, balance or losses.

## What changes

- **39 more pool slots in 7 packs** (38 products): 18 new Apple products, and 20 already on sale in another of our packs.
  Every one, with its store page, price and read times: [pool-additions.csv](pool-additions.csv).
- **Want list** on the account: save a product from any pack, see it across devices, and see which packs hold it.
- **Top pulls show their odds**, e.g. "1 in 2.9M", worked out exactly from the pack's weights.
- **Apple's exact parts are read every evening** with the other stores (they were skipped before).
- **`ops catalog:restock --keys <file>`** adds only the listed products, so nothing unchecked can come in with them.

**3D:** every product in the 28 live packs and every new one (1,487) has a model. All were drawn again with this code with
no fault or empty picture, every pack page was opened in the app, and the 18 new ones were opened live. No product photo is used.

## Classic odds, live today → with the additions

| Pack | Products | Payout % | At or above price % | 2x or more % | Repeat in 5 rips % | Look-alike in 5 rips % | Likeliest item % |
|---|---:|---:|---:|---:|---:|---:|---:|
| Tech Jack $200 | 38 → 42 | 89.0 → 89.0 | 40.8 → 40.1 | 1.39 → 2.08 | 41.9 → 41.1 | 41.9 → 41.2 | 7.4 → 7.3 |
| Tech King $500 | 23 → 34 | 86.2 → 86.2 | 18.3 → 31.1 | 2.02 → 1.66 | 59.7 → 49.1 | 59.7 → 57.8 | 13.8 → 9.5 |
| Tech Ace $1,500 | 13 → 17 | 85.0 → 85.0 | 10.5 → 22.4 | 2.39 → 1.11 | 77.6 → 63.9 | 77.6 → 71.4 | 26.1 → 17.8 |
| Golf Deuce $50 | 78 → 86 | 85.8 → 85.8 | 22.0 → 21.8 | 3.06 → 3.38 | 27.6 → 27.2 | 27.6 → 27.2 | 4.8 → 4.7 |
| Golf King $500 | 84 → 85 | 86.2 → 86.2 | 31.3 → 31.2 | 0.07 → 0.07 | 17.0 → 16.7 | 17.0 → 16.7 | 2.9 → 2.8 |
| Makeup Jack $25 | 157 → 159 | 87.2 → 87.2 | 37.1 → 37.5 | 0.06 → 0.07 | 12.1 → 11.6 | 12.1 → 11.6 | 2.1 → 1.9 |
| Makeup King $50 | 152 → 161 | 90.0 → 90.0 | 26.2 → 26.3 | 0.40 → 0.48 | 8.3 → 8.0 | 8.3 → 8.0 | 1.3 → 1.3 |

"Look-alike" counts every colour and size of one product as the same product (all iPad Pros, all iPad Airs…).

**The trade:** Tech King and Tech Ace match their price far more often, and 2x pulls get a little rarer.

## Margin, % of ticket, worst of the three odds levels

| Pack | All sold back | All shipped | Player always takes what costs us more | 1M draws: payout % | 1M draws: at or above price % |
|---|---:|---:|---:|---:|---:|
| Tech Jack $200 | 5.8 → 5.8 | 4.1 → 4.1 | 3.5 → 3.5 | 88.98 (exact 89.00) | 40.08 (40.14) |
| Tech King $500 | 8.7 → 8.7 | 4.2 → 4.2 | 4.2 → 4.2 | 86.16 (exact 86.20) | 31.11 (31.13) |
| Tech Ace $1,500 | 9.9 → 9.9 | 4.2 → 4.2 | 4.2 → 4.2 | 85.07 (exact 85.00) | 22.39 (22.35) |
| Golf Deuce $50 | 8.4 → 8.4 | 4.6 → 4.7 | 4.6 → 4.6 | 85.92 (exact 85.80) | 21.83 (21.76) |
| Golf King $500 | 8.7 → 8.7 | 4.2 → 4.2 | 4.2 → 4.2 | 86.23 (exact 86.20) | 31.30 (31.22) |
| Makeup Jack $25 | 6.3 → 6.3 | 4.2 → 4.3 | 4.0 → 4.0 | 87.18 (exact 87.20) | 37.47 (37.49) |
| Makeup King $50 | 4.2 → 4.2 | 11.0 → 10.9 | 3.4 → 3.4 | 89.97 (exact 90.00) | 26.31 (26.32) |

The draws went through the real provably-fair code. Whop's fees and shipping are counted as in
[pack-quality.md](pack-quality.md).

## Rules every change had to pass, on Steady, Classic and Wild

- Payout within 0.1 point of today. At least 4% left if every pull is sold back, and if every pull ships.
- "Costs us more" margin, repeats, look-alikes (within half a point) and the likeliest item no worse than today.
- Matching the price falls by 3 points at most. 2x falls only if matching the price rises by at least 3 points.
- Price from the store's own page for the exact item, regular price, not on sale, in stock, two reads that agree.
  At $300 or more, a second source too. An approved 3D model.

## Left out

| What | Why |
|---|---|
| Makeup Deuce, Makeup Ace | Every mix tried made repeats or the likeliest item slightly worse on Wild |
| LEGO (all four) | lego.com refused the product-page read (403), so we stopped. Some candidates were also back-ordered |
| Callaway Chase stand bag in Golf Deuce | The store hides its price until it is in the cart, so $179.99 may not be the regular price |
| Golf Jack, Golf Ace | No mix of price-checked products improved them |
| Fragrances, wallets, Sephora makeup | FragranceNet, Nordstrom and Sephora don't allow automated price reads |
| Tech Deuce | One product to spare; it changed nothing |
| More iPad and AirPods Max colours, more iPad Pro sizes | They cut exact repeats but made look-alikes more likely (iPad Pros would have been over half of Tech Ace) |
| iPad mini (A20 Pro) in other colours | No second source confirmed its $699 price |
| 80 golf products we already sell | On sale below our value today: a sale price may be the real price |
| LEGO Santa and Buddy the Elf | Seasonal |

## Going live (on Akash's word)

1. Copy the assets git doesn't keep to the machine that deploys: 18 photos (`BottlesDev`), 17 skins
   (`apps/web/three-items-tech`), then `pnpm --filter @rip/web three:stills` (the model code changed, so every still is
   redrawn), `three:assets`, `tools/images/upload.sh`.
2. Merge, then `tools/deploy/api.sh` (runs migration `0017_want_list`) and `tools/deploy/web.sh`.
3. Golf King first: `ops catalog:restock --packs golf-king --keys docs/designs/pool-additions/golf-king.txt
   --images https://img.ripwildcard.com/bottles` (add `--dry-run` first: it must say 1 product). Compare its live odds
   with [pack-scorecard.csv](pack-scorecard.csv), then do the other six the same way, each with its own file.
   **Always pass `--keys`:** the makeup and golf catalogs also list 51 entries that aren't live and have no 3D model.
4. To undo: `ops pool:remove --keys docs/designs/pool-additions/<pack>.txt --packs <pack> <reason>`. It is permanent for
   those products in that pack. Never use one pack's file on another: some were already there.

Rehearsed on a throwaway database: exactly the listed slots added, the saved odds equal the solver's on all three levels, the
other packs' odds didn't move, the ledger check passed, and the undo restored every pack's products and payout.
Judge it by how often pulls are kept and by people coming back within 7 days, not by packs opened per person.
