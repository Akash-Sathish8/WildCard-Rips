# Packs people want to keep: all 28 packs

**Newer: [wider packs, 2026-12-29](wider-packs.md).** `pack-snapshot.json` and `pack-scorecard.csv` now hold that
day's live odds; the ones this page was written from are in git (`fe377d84`).

**2026-12-23. Approved by Akash on 2026-12-24**, including the 90% Aces and rarer big hits. The goal is more pulls worth
keeping: ordinary pulls near the pack price, fewer repeats, and real (rarer) chase items.

## What changes

- **184 more products**: 76 LEGO, 64 makeup, 20 golf, 19 Apple, 5 Ekster wallets
  ([LEGO, first 70](lego-additions.csv), [the rest](retail-additions.csv)). Fragrances get no new
  products; packs also share more of the ones already in the catalog. The cheapest items leave many
  packs (LEGO Deuce loses its $6 key chains). Past wins are untouched.
- **"Centered" odds** on Classic and Steady. Each item's weight is multiplied by
  `1 + 7 exp(-0.5 ((value / price - 1) / 0.16)^2)`, then the power law is solved again so the pack
  hits its payout target. Wild keeps its old formula. It is a setting on the pack
  (`packs.classic_shape`), so a pack already on sale keeps its odds until ops change it.
- **Payout targets** move with the costs. The three Aces that rise from 85% to 90% (both fragrance
  Aces, makeup) reverse the 2026-12-11 "Aces pay 85%" decision (approved 2026-12-24).
- **The pack page** lets players search, filter near price, open an item, see its exact odds and
  save it (in the browser only).

The odds are published, fixed and the same for everyone. No draw looks at a player's spending,
balance, history or last pull. There are no near misses, countdowns or prompts to open another pack.

## Classic odds, today → proposed

"Today" is the public odds on 2026-12-23. "Proposed" uses items in stock that day plus the additions.
Near price is within 20%. Every row is in [pack-scorecard.csv](pack-scorecard.csv), with Steady and Wild.

| Pack | Price | Items | Payout % | Near price % | At or above price % | 2x or more % | Likeliest item % |
|---|---:|---:|---:|---:|---:|---:|---:|
| minis | $15 | 49 → 49 | 88.5 → 88.4 | 37.5 → 61.3 | 23.9 → 26.6 | 0.22 → 0.04 | 50.5 → 34.1 |
| daily-wear | $25 | 169 → 185 | 89.5 → 89.4 | 44.5 → 83.8 | 22.2 → 32.7 | 3.15 → 0.65 | 15.5 → 3.8 |
| designer-edit | $100 | 240 → 242 | 90.0 → 90.0 | 31.7 → 59.9 | 33.6 → 36.2 | 1.99 → 0.39 | 3.8 → 1.7 |
| niche-reserve | $250 | 105 → 107 | 85.0 → 90.0 | 19.3 → 47.9 | 19.8 → 25.0 | 2.88 → 1.57 | 1.7 → 2.5 |
| her-minis | $15 | 72 → 72 | 88.5 → 88.4 | 33.2 → 62.0 | 24.3 → 17.7 | 0.50 → 0.06 | 50.0 → 32.4 |
| her-daily-wear | $25 | 185 → 204 | 89.5 → 89.4 | 77.5 → 89.1 | 14.6 → 22.8 | 1.83 → 1.31 | 11.8 → 3.3 |
| her-designer-edit | $100 | 246 → 252 | 90.0 → 90.0 | 36.8 → 65.9 | 33.4 → 30.1 | 1.71 → 0.29 | 4.5 → 1.8 |
| her-niche-reserve | $250 | 142 → 145 | 85.0 → 90.0 | 29.1 → 58.5 | 15.4 → 18.4 | 1.96 → 1.13 | 1.3 → 1.5 |
| makeup-deuce | $15 | 84 → 118 | 88.5 → 88.4 | 19.8 → 65.8 | 29.3 → 31.2 | 8.92 → 0.42 | 10.5 → 3.0 |
| makeup-jack | $25 | 71 → 143 | 89.5 → 87.2 | 21.7 → 67.2 | 34.5 → 37.5 | 6.67 → 0.05 | 4.6 → 2.2 |
| makeup-king | $50 | 53 → 135 | 90.0 → 90.0 | 17.0 → 61.6 | 28.2 → 25.0 | 5.63 → 0.25 | 1.9 → 1.5 |
| makeup-ace | $100 | 40 → 33 | 85.0 → 90.0 | 9.1 → 20.0 | 31.7 → 26.0 | 0.00 → 0.00 | 12.4 → 11.7 |
| wallets-deuce | $75 | 44 → 53 | 90.0 → 90.0 | 18.1 → 55.9 | 28.9 → 32.0 | 2.90 → 0.21 | 13.9 → 6.8 |
| wallets-jack | $150 | 46 → 44 | 90.0 → 90.0 | 10.7 → 58.5 | 19.1 → 20.6 | 11.37 → 2.59 | 7.6 → 7.4 |
| wallets-king | $300 | 41 → 36 | 87.5 → 87.5 | 18.9 → 69.5 | 32.5 → 27.3 | 8.12 → 0.41 | 4.2 → 6.6 |
| wallets-ace | $600 | 37 → 37 | 85.0 → 86.0 | 26.8 → 52.4 | 18.5 → 20.0 | 2.55 → 0.38 | 2.7 → 6.6 |
| tech-deuce | $50 | 34 → 43 | 90.0 → 90.0 | 46.4 → 75.5 | 29.4 → 43.1 | 3.27 → 0.78 | 13.8 → 7.1 |
| tech-jack | $200 | 29 → 36 | 89.0 → 89.0 | 8.9 → 46.3 | 22.6 → 36.2 | 10.10 → 1.82 | 10.8 → 8.4 |
| tech-king | $500 | 27 → 21 | 86.0 → 86.2 | 9.4 → 39.5 | 26.1 → 16.8 | 8.60 → 1.37 | 7.0 → 14.8 |
| tech-ace | $1500 | 19 → 12 | 85.0 → 85.0 | 12.5 → 47.1 | 24.1 → 9.1 | 9.11 → 1.84 | 9.1 → 26.0 |
| golf-deuce | $50 | 69 → 77 | 87.0 → 85.8 | 21.6 → 61.2 | 13.4 → 27.7 | 8.65 → 2.51 | 4.5 → 4.6 |
| golf-jack | $150 | 50 → 60 | 88.0 → 88.7 | 25.2 → 60.5 | 35.6 → 43.7 | 5.21 → 0.35 | 6.4 → 4.5 |
| golf-king | $500 | 64 → 76 | 86.0 → 86.2 | 25.6 → 65.2 | 28.8 → 32.0 | 3.13 → 0.07 | 3.2 → 2.7 |
| golf-ace | $2000 | 52 → 16 | 85.0 → 85.0 | 3.9 → 59.1 | 19.4 → 27.6 | 15.52 → 4.44 | 1.9 → 21.7 |
| lego-deuce | $25 | 75 → 112 | 89.5 → 89.4 | 2.7 → 71.1 | 17.6 → 36.7 | 14.85 → 1.22 | 7.7 → 3.8 |
| lego-jack | $75 | 75 → 112 | 90.0 → 90.3 | 31.1 → 76.5 | 33.6 → 32.9 | 7.08 → 0.68 | 24.9 → 2.7 |
| lego-king | $250 | 74 → 62 | 88.0 → 88.0 | 23.6 → 73.1 | 25.7 → 24.9 | 9.39 → 0.79 | 1.5 → 3.3 |
| lego-ace | $750 | 55 → 23 | 85.0 → 85.6 | 39.0 → 67.0 | 33.3 → 24.3 | 0.00 → 0.00 | 21.5 → 18.5 |

**The trade.** Payout barely moves, so near-price pulls are paid for by the top end: 2x pulls get
rarer on every pack that has them, often by 5 times or more. On ten packs the chance of matching the price falls too
(her-minis, her-designer-edit, makeup-king, makeup-ace, wallets-king, tech-king, tech-ace, lego-jack,
lego-king, lego-ace). Players still lose about 10 to 15% of the ticket on average.

**Still weak.** Reweighting can't fix a thin pool:
- One item is still a third of the $15 fragrance packs (minis 34%, her-minis 32%). They need about
  eight more sealed $11 to $16 minis each.
- makeup-ace is only 20% near price; it needs $80 to $120 products.
- tech-ace (12 items, one at 26%), golf-ace (16, one at 22%), lego-ace (one at 19%) and tech-king (15%).

## Margin, % of ticket (proposed)

Whop's fees taken as 4.7% of the deposit with 7% tax, plus $0.37, one pack per deposit. Shipping
charges full retail plus 7.5% tax and store delivery, less the player's $9.99. "Worst mix" assumes
that for every item the player picks whichever of selling or shipping costs us more, on the worst
of the three levels.

| Pack | All sold back, today → proposed | All shipped | Worst mix |
|---|---:|---:|---:|
| minis | 4.0 → 4.1 | 6.2 | 3.9 |
| daily-wear | 4.0 → 4.1 | 26.2 | 3.2 |
| designer-edit | 4.6 → 4.6 | 25.3 | 3.3 |
| niche-reserve | 9.8 → 4.8 | 6.7 | 2.6 |
| her-minis | 4.0 → 4.1 | 20.0 | 3.9 |
| her-daily-wear | 4.0 → 4.1 | 24.7 | 3.6 |
| her-designer-edit | 4.6 → 4.6 | 26.2 | 3.3 |
| her-niche-reserve | 9.8 → 4.8 | 5.3 | 2.5 |
| makeup-deuce | 4.0 → 4.1 | 4.5 | 3.5 |
| makeup-jack | 4.0 → 6.3 | 4.2 | 4.0 |
| makeup-king | 4.2 → 4.2 | 14.9 | 3.5 |
| makeup-ace | 9.6 → 4.6 | 7.8 | 4.5 |
| wallets-deuce | 4.5 → 4.5 | 8.5 | 3.2 |
| wallets-jack | 4.7 → 4.7 | 4.6 | 3.1 |
| wallets-king | 7.3 → 7.3 | 4.1 | 4.1 |
| wallets-ace | 9.9 → 8.9 | 4.1 | 4.1 |
| tech-deuce | 4.2 → 4.2 | 15.7 | 3.2 |
| tech-jack | 5.8 → 5.8 | 4.1 | 3.5 |
| tech-king | 8.9 → 8.7 | 4.2 | 4.2 |
| tech-ace | 9.9 → 9.9 | 4.2 | 4.2 |
| golf-deuce | 7.2 → 8.4 | 4.5 | 4.5 |
| golf-jack | 6.7 → 6.0 | 5.2 | 4.0 |
| golf-king | 8.9 → 8.7 | 4.2 | 4.2 |
| golf-ace | 9.9 → 10.0 | 4.1 | 4.1 |
| lego-deuce | 4.0 → 4.1 | 10.2 | 3.9 |
| lego-jack | 4.5 → 4.2 | 10.7 | 3.6 |
| lego-king | 6.8 → 6.8 | 4.2 | 4.2 |
| lego-ace | 9.9 → 9.3 | 4.2 | 4.2 |

All sold back and all shipped both stay above 4% on every pack and level, which is the 2026-12-13
floor. The worst mix does not: it drops to about 2.5% on the fragrance Aces. Support, disputes and
returns are not counted.

## Going live

1. Done 2026-12-24: Akash approved the odds and the 90% Aces.
2. Photos: all 1,783 products have one served. They are unlicensed placeholders; Akash's plan is to replace
   every one with our own 3D render before launch.
3. Done 2026-12-24: the evening store check read the additions; its prices and stock were applied during the rollout.
4. Done 2026-12-24: restock, prune and `pack:ev <slug> <pct> --shape=centered` rehearsed on a copy of the
   production database for all 28 packs, and undone and redone on lego-deuce. Odds matched the table above.
5. Done 2026-12-24, about 11:45 PM: live on all 28 packs. Live odds match the table within the day's stock; `db:verify`
   and `catalog:check` pass. Not done: a proof replay of a real pull on the new odds. To undo: `--shape=standard` with the old target.
6. Judge it on items kept or shipped, complaints, refunds and margin, not on packs opened per
   person. On 2026-12-20, 32 of 33 pulls had been sold back by four players: too few to read into.

Repricing enforces the payout target only. If stock thins out, near-price odds can drift: rerun
`pnpm exec tsx tools/catalog/pack-scorecard.ts > docs/designs/pack-scorecard.csv`.
