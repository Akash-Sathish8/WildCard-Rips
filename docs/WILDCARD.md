# Wildcard: the one-file overview

When this file and the code disagree, the code wins: fix this file in the same change.

---

## 1. What Wildcard is

Wildcard ("Wildcard Rips") sells digital packs. Each pack opens to one real product, bought new from
a retailer. After the reveal the player can:

- **Sell it back** for balance at a published rate that only goes down over time,
- **Keep** it in their collection, or
- **Ship** it to a US address for $9.99.

- **Where:** https://ripwildcard.com, a web app. The iOS app is TestFlight only (section 7).
- **Who:** US adults 18+. Sign-up is open (`INVITE_ONLY=false`). Packs and deposits work only in
  the US; blocked states (currently Washington) cannot deposit, rip, sell back, ship, or withdraw.
- **Money:** players add funds through Whop (card, Apple Pay, Google Pay) to a Wildcard balance, rip
  packs with it, and withdraw to their own bank after Whop's ID check (no Venmo, since 2026-12-20).
- **Odds:** fixed, published per pack, paying 85% to about 90% of the pack price in expected value, and
  provably fair.
- **Stock:** nothing is held. A won item is bought from its store when the player asks to ship it,
  or from another site when its store is sold out (sold-out items stay winnable).

---

## 2. The product

### Categories and packs

Categories are plug-ins (`packages/categories/*`, registered in `apps/api/src/registry.ts`). Each
category has four tiers: Deuce, Jack, King, Ace. The six rippable categories have 28 regular packs.
`GET /packs` shows what is available to the caller.

| Category | Tab | Deuce | Jack | King | Ace |
|---|---|---|---|---|---|
| Fragrances | Colognes | $15 · 88.4% | $25 · 89.4% | $100 · 90% | $250 · 90% |
| Fragrances | Perfumes | $15 · 88.4% | $25 · 89.4% | $100 · 90% | $250 · 90% |
| Makeup | Makeup | $15 · 88.4% | $25 · 87.2% | $50 · 90% | $100 · 90% |
| Wallets | Wallets | $75 · 90% | $150 · 90% | $300 · 87.5% | $600 · 86% |
| Tech | Tech | $50 · 90% | $200 · 89% | $500 · 86.2% | $1,500 · 85% |
| Golf | Golf | $50 · 85.8% | $150 · 88.7% | $500 · 86.2% | $2,000 · 85% |
| LEGO | LEGO | $25 · 89.4% | $75 · 90.3% | $250 · 88% | $750 · 85.6% |

The percentage is the pack's payout target (expected value over price, Classic odds), as set
in the catalogs. Pool sizes run from 16 products (Tech Ace) to 257 (Perfumes King).

- **Tabs:** one per kind of item on the Packs screen (Colognes, Perfumes, Makeup, Wallets, Tech, Golf, LEGO), and the Vault with everything (`vault` flag, on). Packs keep their stored shelf ids (`him`, `her`, `vault`).
- **Off:** Bags and Gold & Silver exist as plug-ins (`packages/categories/bags`, `gold`) but have
  `rippable: false` and are switched off, so `/categories` does not list them.
- **No fit items:** no product has to fit its winner. No foundations, concealers or skin-tone powders,
  no golf gloves or iron sets (decision 2026-12-13). Makeup shows its shade; clubs are the stock spec.
- **Value shown** is the store's regular price, rounded up to the dollar. Golf and LEGO use today's
  selling price instead, sale included (2026-12-30).
- **Tiers** are set by value against the pack price: under 0.5x common, under 1x uncommon, under 2x
  rare, under 5x epic, 5x and up legendary (`packages/core/src/views/views.ts`).
- Each pack shows its odds by tier and the chance of pulling at least its price
  (`chanceAtLeastPricePpm`).
- **Odds levels:** the API still serves three per pack (`packages/core/src/packs/volatility.ts`):
  Steady (2 points under target, pulls near the price), Classic, and Wild (same target, more weight
  on the top tiers). The web shows Classic only.

### Prices and stock

- **Daily reprice** in the 5-minute jobs tick at 08:00 UTC (`REPRICE_HOUR_UTC`), from `PRICE_FEED`
  when set. Products with no fresh price or moved over 50% leave their pack and come back once
  resolved (`pool_entries.removed_reason`). A sold-out product stays in at its last good price
  (decision 2026-12-27). Manual pauses are never lifted by the job.
- **Evening store check** (`tools/stock-check`, `docs/stock-check.md`): at 18:15 (6:15 PM) a launchd job on
  the Mac reads price and stock for Tech, Golf, LEGO, Makeup and Wallets from Target, PGA TOUR
  Superstore, Ulta, Sephora, Nordstrom, Ekster, LEGO and Apple, then `ops reprice` applies it. A sold-out item stays
  in its packs; a win of it sends `SOLD_OUT_WIN`. Check dates in `ops launch`. The morning job flags missed stores with `store_check_stale`.
- **Fragrances** use a [separate price refresh](fragrance-prices.md).
- **Sold out when won or at ship time:** buy it from another store by hand (`SOLD_OUT_WIN`). If it can't be had anywhere,
  `ops ship:cancel` then `ops pull:buyout` pays 100% of its value at the reveal (runbook 5.2).

### Odds can't drift (E1, live 2026-12-20)

- Every price change re-solves the odds of every pack holding that product, to within 0.1 point of
  the target (`SOLVE_TOLERANCE_BPS = 10`); a solve further off pauses the pack (`pack_auto_paused`).
- No pack can pay 100% or more (`MAX_EV_BPS`, `packages/core/src/packs/ev.ts`). The 5-minute tick
  re-solves any live pack 0.5 points off and alerts `pack_ev_drift`. Odds never change per player.

### Provable fairness

- Commit-reveal: `roll = BigInt(HMAC_SHA256(serverSeed, clientSeed:nonce)) mod totalWeight` over the
  pool sorted by item id (`packages/fairness/src/index.ts`). The server seed's hash is published first.
- Players set their own client seed (`POST /fairness/client-seed`) and rotate the server seed
  (`POST /fairness/rotate`), which reveals it so every past pull can be re-run. Verifiers:
  `packages/fairness` (WebCrypto) and `FairnessVerifier.swift` (CryptoKit).
- Draws are with replacement: a pull never removes a product from the pool.
- Each level's odds carry an `oddsVersion` (sha256 of sorted `itemId:weight` lines). If the odds moved
  since the app showed them, the purchase is refused (`409 ODDS_CHANGED`).

### Sell-back

- A sale across the 24-hour boundary is **not proven live**.
- Offer = value at the reveal × a rate that decays: **100% for 2 minutes, 90% for the next 24 hours, 80%
  after** (`packages/core/src/buyback/policy.ts`, every category). Offers may only go down.
- Proceeds go to the balance and count as played, so they can be withdrawn.

### Shipping

- A shipment from order to delivery is **not proven live**.
- $9.99 on every shipment from the balance, whatever the item is worth (`SHIPPING_FEE_CENTS`).
- Fragrance ships by ground only: Alaska, Hawaii and US territories are refused (`AIR_ONLY_REGIONS`).
- Fulfilment is by hand. Each request emails ops the item, its store, item number and link
  (`apps/api/src/buy-from.ts`). Ops buy it shipped to the player, then `ops ship:mark <id> <carrier>
  <tracking>`, which emails the player. `SHIPMENTS_WAITING` fires after a day unsent, then daily.

### Accounts and sign-in

- **Ways in:** email with a password and a 6-digit emailed code; Google (web popup or redirect, iOS
  client); Sign in with Apple (iOS natively, web through Services ID `com.ripwildcard.web`).
- **Limits:** each code allows five tries. Sign-in and reset have separate sending limits, and each network has its own.
  See [Email and password](api-contract.md#email-and-password).
- **Sessions:** web uses an httpOnly `__Host-rip_session` cookie (30 days); cookie writes must carry
  an allowed `Origin`. iOS uses Bearer tokens.
- **Browse first:** shelves, pack pages and odds need no account (`GET /categories`, `/packs`,
  `/packs/:id` are public). The account gate (web `features/auth/AccountGate.tsx`, iOS
  `App/AccountGate.swift`) asks only at Rip, Add funds and the Collection, Wallet and Profile tabs:
  account, then state and 18+, then back to the same page.
  Create account and Sign in are separate buttons and screens on the web (`features/auth/way.ts`); the API takes both the same way.
- **Identity details:** legal name, birthday and home address are asked at the first deposit
  (`409 IDENTITY_DETAILS_REQUIRED`) and confirmed by the ID check before the first withdrawal.
- **Terms:** `TERMS_VERSION = '2026-12-31'` (`apps/api/src/terms.ts`); a bump asks everyone again.
- **Public collections:** private by default. One its owner made public opens for anyone with the link on the
  web, signed in or not; the iPhone app asks for an account first. Usernames can be reported; ops moderates.
- **Deleting an account:** needs a sign-in from the last 10 minutes. Refused while unspent added funds
  still buy a pack the player can open (`RIP_FIRST`) or while money is owed. $10 or more withdrawable
  says withdraw first; under $10 is given up (Whop's payout minimum). Deleting revokes the Apple token.
- The web worker never preloads or caches anything from the API (2026-12-13 Safari sign-out).

### Controls enforced in code

| Control | Rule | Where |
|---|---|---|
| Age | 18+ attested at sign-up; Whop's ID check before the first withdrawal | account gate, `apps/api/src/kyc.ts` |
| Location | From Cloudflare's headers. `US-WA` blocked (`blocked_regions`). `packs` and `deposits` flags on for `US` only, so abroad gets "Wildcard is only available in the US." Withdrawals require a known IP region, and both that region and the player's saved address region (or declared home state) must be unblocked and allow withdrawals | `packages/core/src/compliance/regions.ts` |
| Switches | Any feature or category can be turned off per state or for everyone, without a deploy (`ops flag:set`) | `feature_flags` |
| Per deposit | $10 to $2,500 | `MIN_DEPOSIT_CENTS`, `MAX_DEPOSIT_CENTS` in `packages/core/src/payments/deposits.ts` |
| Play-through | Deposited money must be spent on packs before it can be withdrawn (`users.unplayed_deposit_cents`) | `packages/core/src/payments/withdrawals.ts` |
| Clearing | Card money can be ripped at once but not withdrawn until Whop settles it (`settlement_time_at`, else 5 days, never over 14) | `apps/api/src/deposit-credit.ts`, `whop.ts` |
| Payout destination | A replaced bank waits 48 hours; every new destination emails the player | `PAYOUT_CHANGE_WAIT_MS` in `apps/api/src/routes.ts` |
| Withdrawal minimum | $10 | `MIN_WITHDRAWAL_CENTS` |
| Refunds and disputes | Reverse the deposit, hold the account; anything owed comes out of the next withdrawal first | `packages/core/src/payments/reversals.ts` |
| Holds | `ops user:hold` stops a player's withdrawals, payouts, shipments and charges | `packages/core/src/accounts/holds.ts` |
| Audit | Double-entry ledger with SQL guards; every ops action audited; the ledger re-checked daily (09:00 UTC) | `packages/db/migrations/0001_guards.sql`, `runDbVerifyTick` in `apps/api/src/jobs.ts` |

---

## 3. Payments (Whop is the only rail)

Code: `apps/api/src/whop.ts`,
`whop-webhook.ts`, `deposit-credit.ts`, `deposit-watch.ts`, `payouts.ts`, `payout-watch.ts`, `kyc.ts`.

### Deposits

1. `POST /wallet/deposit` makes a deposit and a Whop checkout configuration for exactly that amount
   (`metadata.deposit_id`). Methods: card, Apple Pay, Google Pay (`DEPOSIT_PAYMENT_METHODS`).
2. The web embeds Whop's checkout in Add funds (`@whop/elements`). Apple Pay and Google Pay also have a
   wallet button whose quote is signed with the amount and player (`/wallet/deposit/quote`,
   `/wallet/deposits/:id/apple-pay`). iOS opens Whop's hosted page in a web view.
3. Sales tax is on top: the player pays the amount plus their state's tax and is credited the amount
   (`override_tax_type: 'exclusive'`).
4. Whop's signed `payment.succeeded` webhook (`POST /webhooks/whop`) normally credits the pre-tax subtotal, once.
5. If the webhook never comes, the 5-minute tick credits it from Whop's payment list after 10 minutes
   and alerts `DEPOSIT_CREDITED_WITHOUT_WEBHOOK` (`deposit-watch.ts`); `ops deposit:credit` does it by hand.
   Both are **not proven live**. A second payment for one deposit
   is refunded (`DEPOSIT_PAID_TWICE`).
6. Add funds defaults to $100. Pack and shipping screens can suggest a different amount.
7. Refunds and disputes are **not proven live**.

### Withdrawals

Returned payouts, withdrawals after clearing and the others unchecked in [gaps.md](gaps.md) are **not proven live**.

1. `GET /wallet/withdrawals/quote` shows Whop's fee first (about $2.50 + 1%, paid by the player).
   `POST /wallet/withdrawals` then sends at once, after the checks: ID check, play-through, clearing,
   the 48-hour destination wait, holds, $10 minimum.
2. Standard transfer only, usually 1 to 5 business days once sent (no Instant since 2026-12-15). The wallet shows
   Whop's expected arrival window as a range once given.
3. Two destinations:
   - **A bank typed in** (routing and account, `PUT /me/payout-account/bank`): a Whop recipient payout
     from our Whop balance. The player has no Whop account.
   - **A bank linked with Plaid** (web only, `PAYOUT_LINKING=true`): saved on the player's
     own Whop sub-account. Each withdrawal is a transfer to the sub-account, then a payout from it.
     Whop refuses metadata on those payouts, so the withdrawal is named in the notes.
4. Payouts are paid only from settled money in Whop's balance. With too little, the withdrawal waits
   ("Waiting to send") and retries every tick. Keep a float in Whop.
5. `payout-watch.ts` follows each payout to the bank: `WITHDRAWAL_SENT`, `WITHDRAWAL_ARRIVED`,
   `WITHDRAWAL_RETURNED` (money back in the balance), `WITHDRAWALS_LATE` (past Whop's window).
   `WITHDRAWALS_NOT_PAID` tells ops when one is unpaid after 30 minutes, then every 6 hours.
6. Stop switches: `ops flag:set payouts '*' off` (every payout, queued ones too),
   `ops flag:set withdrawals '*' off` (new requests only).

### ID checks (KYC)

`KYC_PROVIDER=whop` has been enabled since 2026-12-10. The hosted ID check end to end is **not proven live**. Tapping Withdraw makes a Whop sub-account for the player
(`external_id wildcard:<userId>`; they never sign in to Whop) and opens Whop's hosted check: ID,
selfie, and SSN typed only on Whop's page. Whop's `identity_profile.updated` webhook, or the player
coming back, records the result. A rejection stands. `KYC_ACTION_REQUIRED` tells ops when Whop needs
more; `ops user:kyc-sync` re-reads it; `ops user:kyc <email> verified` overrides after a person has
seen the ID.

---

## 4. Architecture

pnpm 10 + turbo monorepo, Node 22 (`.node-version`), TypeScript everywhere except iOS.

| Path | What |
|---|---|
| `apps/api` | Fastify 5 API, drizzle ORM, postgres.js. Routes in `src/routes.ts` and `src/auth.ts`; ops in `src/ops/` |
| `apps/api/deploy` | Cloudflare Worker `wildcard-api` in front of one Container; cron, rate limits, edge cache, maintenance switch |
| `apps/web` | Vite + React 19 SPA (react-router, TanStack Query, three.js for the reveal) |
| `apps/web/deploy` | Worker `wildcard-app` (static assets, `public/_headers`, per-pack link previews from `og-images.json`); `redirect/` is `wildcard-redirect` for app. and www. |
| `apps/ios` | SwiftUI, iOS 18+, Swift 6, XcodeGen; Metal shaders for the vault opening |
| `packages/core` | Ledger, packs and odds, fairness, sell-back, compliance, payments, shipping. No category code |
| `packages/fairness` | Draw steps and the WebCrypto verifier |
| `packages/db` | Drizzle schema, SQL migrations `0000`-`0024`, ledger guards in SQL, the runtime |
| `packages/categories/*` | `fragrances`, `makeup`, `bags` (Bags and Wallets), `retail` (Tech, Golf, LEGO), `gold`, `_template` |
| `tools/` | `deploy/`, `stock-check/`, `catalog/`, `images/`, `new-category.mjs` |

### Money rules

- Integer cents as `bigint` everywhere; strings in JSON; no floats.
- Every movement is a balanced double-entry transaction. Postgres enforces balance at commit, keeps
  entries append-only, maintains cached balances, and refuses user overdrafts.
- Every money-moving endpoint takes an `Idempotency-Key`.

### Hosting

- **API:** Worker `wildcard-api` on api.ripwildcard.com, in front of one Cloudflare Container
  (`standard-3`: 2 vCPU, 8 GiB) behind a Durable Object. One instance. A 5-minute cron calls
  `/internal/jobs/tick` (payouts, deposit and payout watches, shipments, the daily ledger check,
  maintenance, pricing). The Worker sets IP and location from Cloudflare, adds `ORIGIN_SECRET`, limits per IP
  (sign-in email, catalog 1,500/min, the rest 5,000/min; Whop's webhooks never), keeps the
  signed-out catalog at the edge (`x-edge-cache`: fresh for 10 seconds, then served while it refreshes for up to
  10 minutes, and for up to an hour if the API fails), and answers a signed-out `/me` itself. A container
  whose Node stops answering is restarted. KV `MODE` (`open`, `readonly`, `closed`, `frozen`) pauses
  writes or the whole API without a deploy.
- **Rate limits (decided):** the edge and API limits both stay. The edge counts each IP; the API counts sign-in and money calls.
- **Database:** Neon project `wildcard-prod` (AWS us-east-1, Postgres 18), branch `production`, pooled
  connection. READ COMMITTED with `FOR UPDATE` row locks, retried on serialization failures and
  deadlocks. Migrations run at boot under an advisory lock. Backups are Neon's point-in-time restore
  (7 days of history). Compute: never scales to zero, 1 to 8 CU.
  The old Neon project `wildcard` is archived and unused. Postgres since 2026-12-11; Cloudflare D1 before that (kept, untouched).
- **Web:** Worker `wildcard-app` on ripwildcard.com. Terms, Privacy and Help are static pages of the
  app (`/terms`, `/privacy`, `/support`). There is no separate marketing site (since 2026-12-10).
- **Redirects (decided):** www. and app. keep redirecting to ripwildcard.com, so old links still open.
- **Email:** Resend on Pro since 2026-12-20 (50,000 a month, no daily cap, 10/s; the API paces at
  8/s). Sign-in codes, player emails and alerts share it. From `hello@ripwildcard.com`.
- **Photos:** R2 at img.ripwildcard.com, content-addressed, cached a year.
- **Code and CI:** a public GitHub repository. `main` is production. CI on GitHub Actions: lint, typecheck,
  tests (Postgres 18), web e2e on Chromium and WebKit, and a run of the API image. The native iOS tests are not in
  CI: run them in Xcode (README).

### Deploys

- Both refuse anything but a clean, pushed `main` whose CI passed (`tools/deploy/guard.sh`).
- `api.sh` needs Docker Desktop and jq. It waits for `/health/ready` to report the deployed commit.
  Never `wrangler rollback` the API. See [runbook 3.2](runbook.md#32-a-bad-api-deploy).
- `web.sh` runs the pay check (Whop's and Google's real scripts in Chrome under `_headers`), signs in
  on iPhone Safari, Mac Safari and Chrome before and after, and rolls the web back on a failed check.
- After a money deploy, look: alert inbox, `ops wd:list`, the live pay sheet (CLAUDE.md rule 6).

---

## 5. Alerts and ops

- **Alert inbox:** `ALERT_EMAIL`, subjects `[Wildcard critical]`, `[Wildcard warning]`, `[Wildcard info]`.
  Critical alerts and money warnings are also texted (`ALERT_SMS_EMAIL`).
- **Outside check:** an uptime monitor on `/health/ready`.
- **Money:** every refused or unanswered Whop call (`whopErrorAlerts`); a Whop payment uncredited
  after 10 minutes; `WITHDRAWALS_NOT_PAID` after 30; `DEPOSITS_DECLINING`, `DEPOSIT_REVERSED`,
  `CHARGEBACK_OPENED`, `LEDGER_DRIFT`.
- **Site:** `DOWN`, `API_ERRORS`, `API_SLOW`, `JOBS_FAILING`; from browsers (`POST /client/problems`)
  `WEB_BLOCKED`, `WEB_PAY_PROBLEM`, `WEB_CRASH`, `WEB_SIGNIN_NOT_KEPT`.
- **Pricing:** `pack_ev_drift`, `pack_auto_paused`, `reprice_held`, `store_check_stale`.
- Every alert and the command that fixes it: `docs/runbook.md`.

### Ops CLI

`pnpm --filter @rip/api ops <command>` with `OPS_URL=https://api.ripwildcard.com` and `OPS_SECRET`
from `~/.config/wildcard/prod.env`; it runs inside the API (`POST /ops/run`) and is audited.

- Money: `launch`, `stats`, `deposit:check|credit|restore|reverse`, `dispute:round-back`, `wd:list|check|send|pay|reject|return|returned|reclaim`, `user:collect`
- Players: `user:hold|release|block|unblock|identity|kyc|kyc-sync|rename|clear-username|role|close|move-email`, `reports`
- Shipping: `ship:list|mark|delivered|cancel|credit|replaced`, `pull:buyout`
- Packs and prices: `pack:pause|activate|price|ev`, `price:override`, `reprice`, `rebalance`,
  `pool:remove`, `pools:restore`, `catalog:stock|restock|prune|check|link|photos|titles|facts`
- Switches: `flag:list|set|user` (US rows win: use `deposits US off`, not `'*' off`; runbook section 0)
- Database: `db:verify`, `db:stats`, `db:maintain`. Invites and demo accounts: `invite:*`, `demo:*`

---

## 6. Live checks

Money paths still unchecked in [gaps.md](gaps.md) are **not proven live**.

---

## 7. iOS app

- SwiftUI, iOS 18+, Swift 6, XcodeGen (`apps/ios/project.yml`). App Store Connect
  name "Wildcard Rips".
- Latest build: 1.0 (21), TestFlight internal, 2026-12-13. It has Whop (hosted page in a web view),
  the categories and browse-first sign-up. It can't add a Plaid bank.
- Beta builds run live against api.ripwildcard.com; Debug runs an in-memory mock with the same rules.
- Frozen for now, web first. Not submitted to the App Store. Needs the Xcode 27 SDK before April 2027.

---

## 8. Where things are

| Thing | Where |
|---|---|
| Rules for changing the repo | `CLAUDE.md` |
| Live checks still to record | `docs/gaps.md` |
| What to do when something breaks | `docs/runbook.md` |
| Recent work log | `CHANGELOG.md` |
| API contract | `docs/api-contract.md` |
| Evening store check | `docs/stock-check.md`, `tools/stock-check/` |
| Catalogs | `docs/fragrance-catalog.json`, `packages/categories/*/data/`, `docs/catalog-prices.csv` |
| Photo sources | `docs/bottle-images.json`, `docs/image-credits.md` |
| Adding a category | `packages/categories/README.md`, `pnpm new:category` |
| Local setup | `README.md` |
| Secrets | `~/.config/wildcard/prod.env` on the build Mac and Worker secrets; never in the repo |
| Checks | `pnpm lint && pnpm typecheck && pnpm test`; web e2e `pnpm --filter @rip/web e2e`; `pnpm --filter @rip/web paycheck` |
