# Wildcard: every known gap (written 2026-11-25)

**Come back and fix this.** This is the master list of what Wildcard is missing or does badly.
Top: why Wildcard will struggle to grow as built today. Then every gap by area. Tick items off
here (or delete them) as they're fixed; keep it current. Source of each item: checked in the code
on 2026-11-25 unless marked *(from TODO.md, not re-checked)*.

## Support commands, 2026-12-30

- [ ] `ship:credit` is not proven live. After the first real one, check the balance, the two wallet rows, the player's email and `ops db:verify`; then that the credited money goes out in a withdrawal and Whop's payout id and status match.
- [ ] `user:close` and `user:move-email` have not been run on a real account.

## Sell-back timing, 2026-12-30

- [ ] The full 24 hours at 90% is not proven live. Check the displayed offer and balance credit for a sale between 24 hours and 24 hours 2 minutes after the pull.

## $5 Joker packs, 2026-12-29

- [ ] Paid fulfillment is not proven live. Check the first real purchases against the payment provider and confirm shipment tracking for each category.
- [ ] Verify ongoing supplier availability and delivered costs for all 36 listings. Joker uses exact unit prices on the new pool items so the regular whole-dollar feed cannot change the published odds. Review those values when costs change.

## Centered pack odds, 2026-12-23

- [x] [All 28 packs](designs/pack-quality.md): live 2026-12-24, approved by Akash.
- [ ] Replay the proof of the first real pull on the centered odds.
- [ ] Replace every product photo with our own 3D render before launch (Akash, 2026-12-24). Today's 1,920 are
  unlicensed placeholders.
- [ ] Thin pools: the $15 fragrance packs (one item is about a third of pulls), makeup-ace, tech-ace,
  golf-ace and lego-ace need more products (tech-ace and tech-king: 2026-12-29, below). Repricing enforces payout only, not this mix.
- [ ] The iPhone app doesn't build in Xcode 27 as is: Swift 6 isolation errors in its `Shape` types, and
  this Mac has no Metal toolchain or iOS 26 simulator. Unit tests run with `SWIFT_VERSION=5` and no shaders.

## Wider packs and the want list, 2026-12-29

[What changed](designs/wider-packs.md). Live since 2026-12-29.
- [ ] The want list is not tested on the live site while signed in.
- [ ] Apple's pages don't say whether a part is in stock, so the new iPads and AirPods are unconfirmed.
- [ ] $100 makeup, $15 fragrances, LEGO, wallets, Golf Jack and Ace: no change. They need Sephora, FragranceNet
  and Nordstrom prices (they refuse automated reads), or 3D models of new products.

## Launch experience on the web, 2026-12-27

**Not proven live**, and `paycheck` not run on it yet (Whop's script is blocked where it was built; the web
deploy runs it). Each is proven by one real payment, with the Whop payment id and its status checked:
- [ ] A first payment opens on the details it needs, then shows the total; nothing is charged before that tap.
- [ ] Add funds opened from a pack suggests amounts for that pack, and shows the balance after.
- [ ] Add funds has a new line that opens "Before you pay" ([sources and lawyer questions](trust-copy.md)). `paycheck` was not run on it
  (Whop is blocked where it was built): the web deploy runs it.
- [ ] A purchase or withdrawal whose answer was lost is asked for again with the same key, so it happens once
  ([crowd test](qa/crowd-2026-12-27.md)). Check one real withdrawal's Whop payout id.
- [ ] Changed Whop calls (review of #61): the paid payments list now sends `order=created_at` and
  `created_before`, and a refund's total is read from `payment.total.amount`. No fake checks these shapes; each is
  proven when the real Whop has answered it.
- [ ] Open in Safari / Chrome from inside the real Instagram and TikTok apps (only their user agents were tried).
- [ ] The iPhone's Text Size setting, on a real iPhone.

## Found in the 2026-12-20 launch review

Built and deployed 2026-12-20, **not proven live** (each is proven when it has happened once in production
and the Whop payment, refund, dispute or payout id and its status were checked):
- [ ] M5: a refund or dispute the webhook missed is found by the 5-minute tick and taken back once
  (`DEPOSIT_REVERSED_WITHOUT_WEBHOOK`).
- [ ] M3: a withdrawal our Whop balance can't cover waits (`waitingFor: 'funds'`), ops hear once per shortfall
  (`PAYOUTS_SHORT_OF_FUNDS`), and any withdrawal the balance covers still goes. The web says
  "Waiting to send".
- [ ] A withdrawal's state, fee and net amount in Activity (2026-12-30): the fee comes from Whop's `net_amount` on a real
  payout. Check one against Whop's record.
- [ ] F2: a rejected ID check alerts (`KYC_REJECTED`); a player can't redo one (Whop's rejection is final).
- [ ] Deletion is refused while a payout is on its way; one that bounces after a deletion alerts
  (`WITHDRAWAL_RETURNED_TO_REVENUE`). F4: `SHIPMENT_CANCELLED_BY_DELETION`.
- [ ] Web: a wallet status that isn't final shows "Payment processing" and is watched, across reloads (15
  minutes); Whop's checkout gives up after 20 s with Try again and a report.
- [ ] Edge: one API call per catalog page per isolate under a crowd; the Worker's own 429s and 503s are
  logged as `[edge]` lines. The 5-minute rebalance locks only packs with work to do.
- [ ] Alerts already told (payouts, payout and deposit watches) are remembered in Postgres. Still in memory:
  Whop's error alerts, the jobs' step failures, `KYC_REVIEW_REQUESTED`.
- [x] O5: `tools/deploy/freeze.sh <hours>|off|status`. The evening store check now runs independently.

Still open: R5, R6, R8. A card decline answered as HTTP 200 with status `failed` is now recorded as a
decline (M15), but not proven live: the shape of that answer is assumed, not seen from Whop. A returned
withdrawal doesn't show the player why ([what the API needs](returned-withdrawal-reason.md)).

## Why Wildcard will struggle to grow (fix before pushing for users)

1. **Whop** is configured for deposits and automatic bank payouts. Check a real deposit,
   payout, refund and dispute against Whop's records (see above).
2. ~~"Send exactly $50.40" confuses people.~~ Gone with USDC: Whop's checkout charges the amount asked for.
3. ~~The exact-amount trick runs out of room.~~ Gone with USDC.
4. **Exceptions are by hand.**
   - ID checks: Whop's hosted check (`KYC_PROVIDER=whop`, live 2026-12-10); `ops user:kyc` still overrides by hand.
   - Shipping is manual (`ops ship:*`), and **not proven live**: no bottle has shipped yet (0 shipments by 2026-12-13). Each request emails ops the bottle, a link to its FragranceNet page (FragranceNet's search for the item number opens it) and the address; ops buys it on fragrancenet.com shipped to the player, then `ops ship:mark`. $9.99 on every shipment, never free (Akash, 2026-12-13). Proven when one real bottle bought this way reaches someone.
   - One person reads the alert emails. This doesn't scale past a few dozen active players.
5. ~~**One server, one writer.**~~ Mostly fixed 2026-12-11: the database is Postgres on Neon (see decisions).
   - ~~Every write takes a single lock and waits for a D1 round trip.~~ Writes run concurrently in Postgres with row locks.
   - ~~Every boot copies the whole database into the container.~~ Nothing is copied at boot.
   - ~~D1 caps a database at 10 GB.~~
   - Measured: 300 concurrent rippers against a local Postgres, writes p95 24 ms, 0 errors. Not yet measured against Neon itself.
   - Still one container. A second one is possible now (payouts already claim each withdrawal), but rate limits live in its memory.
6. **No App Store app.** iOS is TestFlight only. App Review is blocked on the legal opinion (5.3 gambling), licensed photos, the authenticity process, and an organization account.
7. **Legal and regulatory unknowns.** No counsel opinion yet on:
   - money transmission (balances plus payouts to players' banks);
   - NC G.S. 14-306.4 and other states' sweepstakes and gambling law;
   - the player-chosen Steady / Classic / Wild risk level;
   - sales tax on bottles (Whop collects and remits sales tax on deposits; since the night of 12/10 the player pays it on top, ~7% in NC, shown before paying).

   Any of these can force blocking states or changing the product.
8. **Inventory isn't real yet.** The bottles behind each pack's pool aren't bought or stored. There's no authentication process for incoming stock, and the photos aren't licensed.

## Money in (deposits)

- [x] ~~Exact-amount USDC deposits, linked wallets, Cash App unknowns.~~ USDC, NMI and Coinflow were removed 2026-12-07: Whop is the only rail.
- [ ] Whop live checks: real deposits have been credited in production (7 succeeded by 2026-12-12; `ops deposit:check` found all 3 of the last 48 hours credited), so the webhook works. Never seen live: a refund and a dispute from the Whop dashboard, Apple Pay on iOS end to end.
- [x] ~~A second refund or a chargeback after a partial refund was taken for a replay of the first (the player kept the rest).~~ Each refund and dispute is its own reversal since 2026-12-13, never more than the deposit; a dispute on a deposit already refunded in full alerts ops (`CHARGEBACK_OPENED`).
- [x] ~~A second payment for an already credited deposit whose webhook was lost counted as "already credited".~~ The watch refunds it (`DEPOSIT_PAID_TWICE`). A paid payment naming no deposit (or one this database lacks) alerts `DEPOSIT_PAYMENT_UNMATCHED`.
- [ ] Apple Pay on the web: ripwildcard.com registered with Whop for Apple Pay (app.ripwildcard.com was, before the move).
- [ ] Old iOS builds (TestFlight 11 and before) open Whop's hosted page in the old Coinflow sheet: works, but upload a new build.
- [x] ~~Refunds and chargebacks only alerted.~~ A Whop refund or dispute now takes the money back out of the balance (a receivable if it was spent) and holds the account. What a player owes comes out of their next withdrawal first (2026-12-13, Akash's call): the sheet's "Up to" is net of it, and the withdrawal collects it into the ledger before the rest goes.
- [ ] Stolen-card loop (top up → rip → sell back → withdraw): only narrowed by the play-through rule and KYC. Counsel hasn't weighed in.
- [ ] Deposit presets ($25 / 50 / 100 / 250) don't fit pack prices ($15, $500). *(from TODO.md)*

- [ ] A deposit is credited by Whop's webhook. If the webhook never arrives, `deposit-watch.ts` credits it from Whop's payment list after 10 minutes and raises `DEPOSIT_CREDITED_WITHOUT_WEBHOOK` (critical). Built 2026-12-12, tested on a fake Whop; not yet seen to fire in production.
- [ ] Browser problem reports (`POST /client/problems`: something the site's security headers blocked, a wallet button that failed) email ops as `WEB_BLOCKED` / `WEB_PAY_PROBLEM`. Browser extensions can cause a few false ones.

- [ ] **Not proven live: the reworked pay sheet details (2026-12-27, `claude/launch-experience`).** Name, birthday
  and address are asked on one page, and the pay button says "Continue" until they are on file. The deposit
  calls themselves are unchanged. Tested with fake payments only: run `pnpm --filter @rip/web paycheck` and put
  one real deposit through (check the Whop payment id and status) before calling it done.

## Money out (withdrawals)

- [ ] Whop recipient payouts: **one sent live, not yet proven arrived.** Robby's $12.90 (wdrl_8JGiSO8ihpxWC, sent 2026-12-11 23:35 ET, $10.27 to the bank after Whop's $2.63 fee) was `processing / in_transit` at Whop on 2026-12-12, expected Tue 12/15 (up to 12/19). Proven when the money is in his bank. Since 2026-12-13 every sent payout is followed to the bank (`payout-watch.ts`: the tick asks Whop, webhooks too): the app says "On its way" with Whop's expected day until Whop says completed, ops get `WITHDRAWAL_SENT` / `WITHDRAWAL_ARRIVED` emails, a bounce returns the money (`WITHDRAWAL_RETURNED`), a day past the expected day raises `WITHDRAWALS_LATE`. Tested on a fake Whop shaped like Robby's real payout; the watch itself is not yet seen live.
- [ ] **A bank return more than 7 days after arrival with no webhook (2026-12-27): not proven live.** Before, a `paid` withdrawal was not asked about again once it had been arrived for a week, so such a return was never put back. The tick now keeps asking (daily to day 90, then weekly; `payout-watch.ts`). Tested against the fake Whop only: proven when a real payout comes back late and the tick, not the webhook, returns it.
- [ ] **Add funds from a shipment short of its fee picks $15, not $100 (2026-12-28): not proven live.** Only which amount is picked first; the payment is the same. Paycheck not run for it yet.
- [ ] **A refund of part of a taxed charge takes its part of the deposit (M16, 2026-12-28): not proven live.** $30.00 back of a $107.25 charge for a $100.00 deposit takes $27.98, not $30.00 (`depositShareOfCharge`; webhook, reversal watch and credit alike). It rests on Whop's refund and dispute amounts being of the whole charge, tax included, which no live partial refund has shown yet: on the first one, compare the refund's amount, the payment's `total` and `refunded_amount` in Whop with the `deposit_reversed` posting.
- [ ] **A chargeback listed in whole dollars takes the whole deposit (follow-up to M16, 2026-12-28): not proven live.** A dispute amount in whole dollars less than a dollar under the charge ($107 on $107.25) is read as the whole charge (`disputedChargeCents`); before, the player kept the dropped cents' share ($0.23). No live dispute has shown whether Whop lists them in whole dollars; a true partial dispute that close to the charge would take up to 99 cents more: the alert says when that happened and `ops dispute:round-back` gives it back (Akash, 2026-12-28). It can't for a dispute that found the deposit already taken back in full, or one Whop gave no id for: the player is out those cents, under $1. The "already taken back" alarm now allows a cent of rounding for each earlier reversal of a taxed charge, not five cents flat.
- [ ] **Under $10 at account deletion is given up (Akash, 2026-12-13), not proven live.** Whop's bank payouts have a $10.00 minimum (its `/payouts/supported_methods` says so), so less than $10 withdrawable can't be sent; the delete confirmation says so and deleting forfeits it (no top-up, Akash). $10 or more still says Withdraw first. The iPhone app (build 21, frozen) still asks to withdraw first for any amount. Proven when a real account with under $10 is deleted in production and its forfeit shows in the ledger.
- [ ] **The withdraw sheet's fixes of 2026-12-15, not proven live (web only; the iPhone app is unchanged).** Before an ID check or bank form, a balance that can't go yet says why; a sign-in too old to save a bank is asked for again before the bank form (the API's `signInFirst` on `GET /me/payout-account`), not after the numbers are typed; a routing number is checked as it's typed; Withdraw waits for Whop's fee (a failed quote says so, with Try again), and each speed shows its fee. Whop's ID page opens from a tap ("Continue"), so Safari doesn't block it. Proven when one real player adds a bank and withdraws on the live site and the Whop payout id and its status are checked.
- [x] **Withdrawals to a bank linked with Plaid (2026-12-15): proven live.** *(2026-12-20: Robby's retry `wdrl_930wPqwfbPxu6`, $11 to Wells Fargo from his sub-account, notes accepted, Whop `completed` on 2026-12-16. Venmo was taken out on 2026-12-20 before any Venmo withdrawal was made: not offered, the route is gone, and a Venmo saved earlier (none in production) is no destination.)* Web only (the iPhone app shows the destination and withdraws to it, but can't add one). Whop doesn't take it as a recipient of ours, so it is saved on the player's own Whop sub-account (made by Whop's ID check) and each withdrawal is a transfer there, then a payout from it. Off until Whop says our API key has `payout:transfer_funds` and `payout:transfer:read` (the API asks; Akash adds them in Whop's dashboard). Not seen live: a Plaid link on a real phone (an OAuth bank such as Chase, which opens in a new tab), a transfer to a sub-account (does Whop take a fee on it? the code pays out only if exactly the amount arrived, else it alerts and waits), a payout from a sub-account. Seen live so far (2026-12-15, Robby, $11 to Wells Fargo ••4920): the permissions were granted, Plaid linked the bank on the live site (Whop marked it verified), and the transfer in (`ctt_9yk3S6PM0DoLC0`) and back (`ctt_ilnbtOvGxgjFKf`) both went through with no fee. The payout was refused: Whop answers 400 "Metadata is not supported on this payout" to a payout from a sub-account, though its docs list the field. Since then such a payout sends no metadata and names the withdrawal in its notes (Whop echoes them), and the fake Whop refuses metadata there too. Whether Whop takes the notes on a sub-account payout is not yet seen. Tested on a fake Whop that keeps balances; the pay check loads Plaid's real script under the site's headers. Proven (above) when one real player links a bank on the live site, withdraws, and the Whop transfer (`ctt_…`) and payout (`wdrl_…`) ids and their statuses are checked.
- [ ] **Refunds and chargebacks whose webhook never came, and a short float (M5, M3; 2026-12-20): not proven live.** The jobs tick reads Whop's `GET /refunds` and `GET /disputes` (last 7 days) and takes back, once, any on a credited deposit the webhook missed (`DEPOSIT_REVERSED_WITHOUT_WEBHOOK`); inquiries and disputes already won are left alone. A withdrawal our Whop balance can't cover waits with `waitingFor: 'funds'` (the web and iPhone apps don't show it yet), ops get one `PAYOUTS_SHORT_OF_FUNDS` per shortfall, and any withdrawal the balance covers goes (a smaller one never waits behind a larger one short of funds). Whop's "insufficient balance" is told by our balance read again, since Whop documents no code for it. Tested on the fake Whop only. Proven when a real refund made in Whop's dashboard with the webhook off is taken back by the tick (its `rf_` id checked), and a real withdrawal waits for a top-up and then goes (its `wdrl_` id and status checked).
- [ ] **The deposit watch reading more than 2,000 payments (2026-12-27): not proven live.** `paidPayments` now asks Whop's `GET /payments` for `order=created_at` and, past 20 pages, `created_before` (both in Whop's API reference; before, it asked for `order=paid_at` and stopped at 2,000). Tested on the fake only: after the deploy, run `ops deposit:check --dry-run` and check it answers without a Whop error.
- [ ] **A payment refunded in part before its credit (2026-12-27): not proven live.** The webhook, the deposit watch and `ops deposit:credit` credit the deposit and take each refund back under its Whop refund id, so the player gets what is left (before, the deposit was closed and the rest stranded). It reads `refunded_amount` on `GET /payments/:id` and the refunds from `GET /refunds` (the list the reversal watch already uses) and credits only when they add up. Tested on the fake only: prove it with one real partial refund made before the credit, and check the payment and refund ids in Whop.
- [ ] **Launch-day instant fixes (2026-12-19): not proven live.** `ops deposit:credit` (one Whop payment of any age, reopening a deposit closed uncredited), `ops deposit:restore` (undo a reversal), `ops wd:reclaim` (sub-account money back and the withdrawal rejected, one step), `ops pull:buyout` (100% of a won item's value), and `flag:set payouts '*' off` (stops every payout). Tested on the fake Whop and in the ledger tests; none has run against real money. Proven when each has been used once in production and the Whop payment, transfer or payout id and its status were checked.
- [ ] **Card money clears before it can be withdrawn, and a replaced bank waits 48 hours (2026-12-15): not proven live.** A deposit's `clears_at` is Whop's `settlement_time_at` (about 4 days on the live Google Pay payment of 2026-12-12), else 5 days, never over 14; until then the wallet says "$X clears Wed, Dec 16" and a withdrawal of that money is refused. Tested on a fake Whop. Proven when a real small deposit shows "clears" with Whop's date and a withdrawal goes once it has cleared.
- [x] **Apple Pay / Google Pay quotes are signed with the amount and player (2026-12-15): proven live 2026-12-19** (`pay_3fwPlUobxMSOX6`, $15 Apple Pay, Whop paid, credited). Proven when a real wallet deposit goes through after the deploy and its Whop payment id is checked.
- [ ] Withdrawals are slow and dear for small amounts: Whop's standard payout is 1–5 business days and costs $2.50 + 1% (20% of a $12.90 withdrawal).
- [x] **Instant payouts: taken out 2026-12-15 (Akash: "remove instant from the thing completely").** They never went live: Whop kept our `instant_payout` capability inactive, so no player saw the option and no instant payout was ever sent. Withdrawals are bank transfers only, 1 to 5 business days. The withdraw sheet has no speed choice; the API no longer offers Instant, refuses `speed: instant` on `POST /wallet/withdrawals` and the quote (`400 VALIDATION`, nothing sent to Whop, no money moves), and saves each bank once (the standard method; saving a bank clears any instant method saved 2026-12-13/15). The `payout_instant_method_id` and `payout_speed` columns stay, unused, so old rows still read.
- [ ] (Earlier note, still true) Whop recipient payouts (to the player's bank, no Whop account). Payouts come out of Whop's balance for the business: Whop pays only from settled money (card payments take ~2 days), so with nothing settled a withdrawal stays "Waiting to send" (checked before asking Whop; Whop's 400 "insufficient balance" also just waits) until it settles or Whop is topped up; `WITHDRAWALS_NOT_PAID` tells ops after 30 minutes, with why, and every six hours after (any unpaid withdrawal, whatever the reason). Keep a float in Whop.
- [ ] KYC: Whop's hosted ID check is built (`KYC_PROVIDER=whop`: a sub-account per player only for the check, no Whop sign-in for them; ID, selfie and SSN on Whop's page) and live since 2026-12-10. Not yet proven with a real player end to end. Age is self-attested until the first withdrawal. Counsel hasn't confirmed that's enough.
- [ ] The review account's $1,000 came through the fake provider. Fund it with a promo grant and block it from withdrawals. *(from TODO.md, not re-checked)*

## Data and infrastructure

- [ ] Accounts that signed up after the 2026-11-23 13:42 backup aren't in production. On Dec 1, when Neon unpauses:
  1. compare Neon with the backup;
  2. re-add newer sign-ups through ops;
  3. ~~delete the Neon project.~~ Production runs on Neon again (2026-12-11): check which project before deleting anything.
- [ ] Alert emails were fire-and-forget until 2026-12-13 (a Resend refusal vanished without a log line). Now Resend's answer is checked, retried once, and a failure logs `ALERT EMAIL NOT SENT`; money warnings are never held back by the hourly cap. Second channel since 2026-12-13: critical alerts and money warnings are also texted (as an email to the phone's carrier email-to-text address, `ALERT_SMS_EMAIL`, a Worker secret; at most 12 texts an hour, then one "paused" text), and so is the Worker's DOWN alert. Still the same Resend key for both, and carrier gateways drop or delay texts without telling anyone: a real SMS provider (Twilio, needs US 10DLC registration) would be sturdier. Still missing: an external uptime check (healthchecks.io-style) that notices the 5-minute cron stopping, which nothing inside can.
- [ ] Jobs tick: a step failing three ticks running now raises `JOBS_FAILING`, a tick stuck over 15 minutes makes the Worker's down email fire, and a ledger check that can't run raises `LEDGER_CHECK_FAILED` (2026-12-13). Nothing notices if Cloudflare's cron stops firing altogether (see above).
- [ ] Backups are Neon's point-in-time restore only (the D1 Time Travel and nightly R2 plans are gone with D1); our Launch plan keeps 7 days. Akash decided 2026-12-13: no backup outside Neon for now.
- [ ] No 24-hour soak; the longest run was 20 minutes with a forced restart.
- [x] ~~Production runs from branch `feat/d1`.~~ GitHub `main` is production since 2026-12-10. These branches are still unmerged:
  - `fix/pricing-margin` (pricing review findings, waiting on Akash's call);
  - `feat/brand-kit`;
  - the `review/*` branches.
- [ ] No uptime or health alerts in Cloudflare on `/health/ready`. Alerts are email only (Resend; domain verification is still on the list).
- [ ] Deploys restart the one container, so players see a short window of 503s. It no longer grows with the data (nothing is copied at boot).
- [ ] Workers Paid plan and R2 not confirmed on the Cloudflare account. *(from TODO.md)*
- [ ] Anonymous browsing (2026-11-25) sends every visitor's `GET /packs` and `/packs/:id` to the one container, uncached (`no-store`) and without a rate limit; `/packs` loads every pack's pool and the compliance snapshot three times per call. Add a generous per-IP limit on the public catalog reads and a short cache keyed by region before driving traffic.

## Catalog, packs, categories

- [ ] Bags and Gold & Silver are on the shelves but not rippable ("Not available yet"). LEGO, Wallets, Tech, Makeup and Golf are live (2026-12-13): every win is ordered from the retailer by hand, and their prices and stock come from one read of each product page (2026-12-11/12), not a feed. Nothing re-checks them: a product that sells out stays in its pack until someone runs the check again.
- [ ] Makeup shades and club specs are fixed per product (the shade on the card; clubs right-handed in the stock shaft). A winner who can't use theirs can only sell it back.
- [ ] There's no dropship / price feed account (FragranceX), so the daily reprice only rebalances current prices. 29 pulled products are unpriced.
- [ ] Retail prices: `retail_cents` is unfilled, so the app shows FragranceNet's price.
- [ ] "No repeats" was decided on 11/14 but never specified or built.
- [ ] Wild pays 92% (8% edge vs 10%). Nobody watches the mix.
- [ ] The onboarding copy is fragrance-only.

## Apps (web and iOS)

- [ ] iOS: no TestFlight build with Whop, the categories or browse-first sign-up (2026-12-07). Before April 2027 it must build with the Xcode 27 SDK.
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
  - ~~No guard on double-tapping "Open another".~~ Fixed 12/8 on both ("Rip another" takes one tap).
  - Image cache caps file count, not bytes.
  - ~~VoiceOver: the pull isn't announced.~~ Fixed 12/8 on both, after the reveal (not before).
  - Public collections need an account (GET /users/:username/collection calls requireUser), so a
    shared shelves link asks the visitor to sign in first. Opening it to signed-out visitors is a
    new public endpoint: Akash's call.

- **Safari and production-only checks (2026-12-13).** Fixed that day: the worker's /me preload signed everyone out on Safari; sheets crashed the app on iOS 16–17.1 (`linear()` easing); "10,50" read as $1,050 on comma-decimal phones; Google sign-in could hang from a Home Screen app; a reload while waiting for the emailed code lost the step. Every web deploy now signs in on iPhone Safari, Mac Safari and Chrome against the live API, before (this build through the real worker) and after (the live site, rolled back on failure): `tools/deploy/signin-check.sh`. Still open:
  - **Apple Pay is never checked before a deploy.** The pay check runs Google Pay in Chrome only. Needs a real $10 Apple Pay deposit on an iPhone after any change to `_headers`, `@whop/elements` or the wallet.
  - **Apple sign-in from a Home Screen app** uses Apple's popup, which may not hand back (Google now redirects there). Check on a real iPhone; the fix is Apple's redirect flow (needs an API endpoint).
  - **iCloud Private Relay / VPN** can place a player in Washington (the one blocked state) by IP: they get "not available in your region" with no hint why. Say the state and suggest turning Relay off for the site (API message change).

## CI & provider contract evidence (Finding #21)

- [x] **CI runs native iOS unit tests (`RipTests`) on macOS Simulator** (`.github/workflows/ci.yml` `ios` job; `ARBottleTests` synthesizes a bottle cutout when gitignored `BottlesDev` photos are absent).
- [x] **CI enforces strict Whop wire contracts with no live money** (`apps/api/test/whop-contract.ts`, `whop-contract.test.ts`, wrapped around `apple-pay.test.ts` and `own-payouts.test.ts`): Bearer auth, `api-version-date`, 1–255 byte `Idempotency-Key`, stored 4xx / exact-body replay, `idempotency_key_mismatch`, quote-to-charge variant parity, tax-exclusive subtotal vs total, realistic 634-char quote tokens, $10 payout minimum, sub-account metadata refusal, ambiguous post-accept timeout recovery without duplicates, and ops alerts on refusals.
- [x] **Scheduled/manual browser pay check workflow** (`.github/workflows/paycheck.yml` runs `pnpm --filter @rip/web paycheck` against real Whop, Google Pay, and Plaid scripts under `apps/web/public/_headers` with no live money).
- [ ] **Owner-approved live provider evidence (still not proven live in production per `CLAUDE.md` rule 5):**
  - Authorization & real tax-exclusive Apple Pay / Google Pay deposit (`pay_3fwPlUobxMSOX6` proven for Apple Pay; re-verify after any wallet/header change).
  - Full & partial refund amount + reversal reconciliation (`rf_` id checked in production).
  - Received payout & late bank return / reversal (`wdrl_930wPqwfbPxu6` proven for Plaid sub-account payout; recipient payout arrival & bounce not yet proven live).
  - Ambiguous provider reply (timeout/5xx after accept) recovery without duplicate charge or payout (proven against contract fake in CI; monitor live alerts after deploy).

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
- [ ] Support inbox staffed, with saved replies. The procedures are in `docs/support.md` (2026-12-30). Akash decides:
  - who holds Support, Money and Tech, and who covers a day off;
  - whether the proposed reply and update times there stand;
  - what a player gets for a damaged, wrong or lost parcel, and how long they have to say so.
- [ ] Email the waitlist at launch.
