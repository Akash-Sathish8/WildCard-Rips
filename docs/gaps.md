# Wildcard: every known gap (written 2026-11-25)

**Come back and fix this.** This is the master list of what Wildcard is missing or does badly.
Top: why Wildcard will struggle to grow as built today. Then every gap by area. Tick items off
here (or delete them) as they're fixed; keep it current. Source of each item: checked in the code
on 2026-11-25 unless marked *(from TODO.md, not re-checked)*.

## Why Wildcard will struggle to grow (fix before pushing for users)

1. **Adding money is hard.** The only way in is USDC on Solana (cards are off: `PAYMENTS_PROVIDER=none`).
   Most people have never bought USDC. Cash App can send it, but reportedly caps it around
   $2k/day, and nobody has tested a Cash App → Wildcard transfer yet.
2. **"Send exactly $50.40" confuses people.** (Wallet users can now link their wallet and skip it; Cash App users can't.) Cash App sends carry no memo or reference, so each
   deposit gets a unique amount (the dollar above the request plus 1–99 cents) and the watcher
   matches on it. Testers already asked for "a better way to distinguish accounts". Wrong amount,
   a fee taken out, or a send after 72 h → not credited until a person fixes it.
3. **The exact-amount trick runs out of room.** Each whole-dollar amount has 99 cent slots, and a
   slot stays reserved for 72 h. With deposits bunched on $25 / $50 / $100:
   - ~100 deposits a day near $50 already push new ones to $52–53;
   - ~1,000 a day push people to send around $80 for a "$50" deposit;
   - past ~9,900 deposits near one amount in 72 h, Add funds fails (`allocateUniqueAmount` gives up after 100 dollars).
4. **Money out and exceptions are by hand.**
   - Every withdrawal is sent manually from Altitude, then recorded with `ops wd:pay`.
   - Every unmatched deposit (`usdc:credit`) and every refund is also by hand.
   - Shipping is manual (`ops ship:*`).
   - One person reads the alert emails. This doesn't scale past a few dozen active players.
5. **One server, one writer.**
   - The API is one container. Every write takes a single lock and waits for a D1 round trip before it commits.
   - Every boot and deploy copies the whole database into the container. That took 15 s at 24k rows, and players see 503s while it loads.
   - It can't run a second copy (D1 fencing allows one writer), and rate limits live in its memory.
   - The most tested was a soak at about 17 requests/s; the real ceiling has never been measured.
   - D1 caps a database at 10 GB.
   - Revisit with real traffic numbers, or move back to a managed Postgres on a paid plan.
6. **No App Store app.** iOS is TestFlight only. App Review is blocked on the legal opinion (5.3 gambling), licensed photos, the authenticity process, and an organization account.
7. **Legal and regulatory unknowns.** No counsel opinion yet on:
   - money transmission (balances plus USDC payouts);
   - NC G.S. 14-306.4 and other states' sweepstakes and gambling law;
   - the player-chosen Steady / Classic / Wild risk level;
   - Cash App / Coinbase terms;
   - tax on USDC receipts and sales tax on bottles.

   Any of these can force blocking states or changing the product.
8. **Inventory isn't real yet.** The bottles behind each pack's pool aren't bought or stored. There's no authentication process for incoming stock, and the photos aren't licensed.

## Money in (deposits)

- [x] ~~Wallet users had to send an exact odd amount.~~ Fixed 2026-11-25: link a wallet once by signing a message (web + iOS); any amount sent from it credits automatically.
- [ ] Cash App and exchange senders still need the exact amount (they send from shared wallets and can't sign). Real fix: per-player deposit addresses, or a provider with references/memos.
- [ ] Linking from iOS opens Phantom/Solflare's in-app browser; never tried with a real wallet app. Neither has the web flow with a real Phantom extension (tested with a stand-in wallet that signs with a real key).
- [ ] First real USDC deposit never done. Unknowns:
  - does Cash App accept Altitude's vault address? If not, switch to `USDC_DISPLAY=ata`;
  - does Cash App take a network fee out of the amount, so it arrives short and goes unmatched?
- [ ] Card deposits are off: the NMI / PayKings application, live keys and webhook are all pending. Coinflow isn't signed: no merchant account and no MSA.
- [ ] Apple Pay / Google Pay and 3-D Secure aren't built for NMI; the iOS card path is still Coinflow. *(from TODO-payments.md)*
- [ ] Disputes and chargebacks: there's only an alert. There's no automatic clawback, because the ledger can't go negative and no receivable account exists. *(from TODO-payments.md)*
- [ ] A refund of a credited deposit made from a processor dashboard doesn't debit the balance. *(from TODO-payments.md)*
- [ ] Stolen-card loop (top up → rip → sell back → withdraw): only narrowed by the play-through rule and KYC. Counsel hasn't weighed in.
- [ ] Deposit presets ($25 / 50 / 100 / 250) don't fit pack prices ($15, $500). *(from TODO.md)*
- [ ] Solana RPC is the public, rate-limited endpoints (Helius optional and unset): the watcher can stall under load.

## Money out (withdrawals)

- [ ] USDC payouts are sent by hand from Altitude. The first $10 test withdrawal plus `wd:pay` has never been run.
- [ ] Bank payouts are manual. Coinflow payouts aren't set up.
- [ ] KYC is `manual` (no vendor), and age is self-attested until the first withdrawal. Counsel hasn't confirmed that's enough.
- [ ] The review account's $1,000 came through the fake provider. Fund it with a promo grant and block it from withdrawals. *(from TODO.md, not re-checked)*

## Data and infrastructure

- [ ] Accounts that signed up after the 2026-11-23 13:42 backup aren't in production. On Dec 1, when Neon unpauses:
  1. compare Neon with the backup;
  2. re-add newer sign-ups through ops;
  3. delete the Neon project.
- [ ] No off-site backup: only D1 Time Travel (30 days). Add a nightly `wrangler d1 export` to R2 (needs an R2 bucket on the account).
- [ ] No 24-hour soak; the longest run was 20 minutes with a forced restart.
- [ ] Production runs from branch `feat/d1`, not `main`: 120 commits ahead, not merged. These branches are also unmerged:
  - `fix/pricing-margin` (pricing review findings, waiting on Akash's call);
  - `feat/brand-kit`;
  - the `review/*` branches.
- [ ] No uptime or health alerts in Cloudflare on `/health/ready`. Alerts are email only (Resend; domain verification is still on the list).
- [ ] Deploys cause about 15 s or more of 503s, and that grows with the data.
- [ ] Workers Paid plan and R2 not confirmed on the Cloudflare account. *(from TODO.md)*
- [ ] Anonymous browsing (2026-11-25) sends every visitor's `GET /packs` and `/packs/:id` to the one container, uncached (`no-store`) and without a rate limit; `/packs` loads every pack's pool and the compliance snapshot three times per call. Add a generous per-IP limit on the public catalog reads and a short cache keyed by region before driving traffic.

## Catalog, packs, categories

- [ ] Makeup, Bags, Tech, Golf, LEGO, Gold & Silver and Wallets are live on the shelves (2026-11-25) but not rippable ("Not available yet"): no fulfilment, pricing feed or inventory for them yet. Tech (36 products) and Gold (9) are too thin to sell.
- [ ] There's no dropship / price feed account (FragranceX), so the daily reprice only rebalances current prices. 29 pulled products are unpriced.
- [ ] Retail prices: `retail_cents` is unfilled, so the app shows FragranceNet's price.
- [ ] "No repeats" was decided on 11/14 but never specified or built.
- [ ] Wild pays 92% (8% edge vs 10%). Nobody watches the mix.
- [ ] The onboarding copy is fragrance-only.

## Apps (web and iOS)

- [ ] iOS: no TestFlight build with USDC, D1, the categories or browse-first sign-up (2026-11-25). Before April 2027 it must build with the Xcode 27 SDK.
- [ ] The web port isn't at pixel parity yet. *(from TODO.md)*
- [ ] AR is off behind a flag: never checked on a real iPhone, and no Android AR.
- [ ] Nobody has listened to the sound.
- [ ] Product gaps *(from TODO.md, not re-checked)*:
  - The sell-back rule and expected value aren't shown before paying.
  - Collection value is market value, but the offer uses the value at pull.
  - No share card, recent big pulls, multi-open, or alert before an offer drops.
  - Wallet history rows have no names.
  - Collection has no sort, filter or list view.
  - Odds don't show a per-bottle chance.
  - The fairness screen is seed-first.
  - Settings and Contact support can't be reached.
  - Some buttons are dead or have no ETA.
- [ ] Engineering issues *(from TODO.md, not re-checked)*:
  - Closing the rip mid-purchase.
  - Stale sell offer after a step-down.
  - No guard on double-tapping "Open another".
  - Image cache caps file count, not bytes.
  - VoiceOver: the pull isn't announced.

## Legal, company, ops (not code)

- [ ] Legal opinion on:
  - paid random pulls with cash sell-back: App Store 5.3 / 3.1.1, state law, which states to block;
  - the player-chosen risk level;
  - the "chance to win big" copy.
- [ ] Money transmission opinion (balances plus payouts).
- [ ] Terms and Privacy: lawyer review, and naming the operator (the Delaware C corp).
- [ ] Company:
  - 83(b)s;
  - EIN;
  - NC registration;
  - bank account;
  - D-U-N-S;
  - Apple organization account;
  - equity paperwork;
  - Delaware franchise tax.
- [ ] Trademark search for "WildCard".
- [ ] Sales tax on bottles sold through packs; accounting for player balances as liabilities; a cash reserve covering every sell-back offer.
- [ ] Business insurance (general and product liability, inventory).
- [ ] Inventory:
  - buy the pool bottles;
  - an authentication process and receipt;
  - storage and counts;
  - a carrier for flammable liquids;
  - packaging.
- [ ] Licensed photos for every product. The site and app currently serve unlicensed ones.
- [ ] Support inbox staffed, with saved replies.
- [ ] Email the waitlist at launch.
