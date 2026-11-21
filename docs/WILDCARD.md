# WildCard: everything in one place

As of 2026-11-16. Written from the repo (`~/rip-platform`, branch `feat/nmi-cards`), its docs, and the
work of the last week. Where this file and an older doc disagree (README still mentions Railway, Coinflow
as the live processor and $10,000 deposits), this file is newer.

---

## 1. What WildCard is

WildCard ("WildCard Rips") sells digital **packs** that each resolve to one real, authenticated
**fragrance bottle**. Buy a pack, rip it open, and the bottle is yours. Then:

- **Keep** it in your collection,
- **Ship** it to a US address, or
- **Sell it back** to WildCard for balance credit at a published, decaying rate.

Colognes and perfumes first; product categories are plug-ins, so other collectibles can be added later.

- **Customers:** US adults 18+. Launch is **invite-only**, **web first** (app.ripwildcard.com); the iOS app follows.
- **Money:** customers add funds by card to a WildCard **balance**, spend it on packs, and can **withdraw cash**
  to their own bank after an ID check, once deposited money has been played through.
- **Odds:** fixed and disclosed by tier, about **90% expected value** per pull (a 10% house edge), and **provably fair**.
- **Inventory:** bottles are **drop shipped** from suppliers. WildCard holds no stock and makes no "held in our vault" claims.

### Company and people

- Delaware C corporation, filed 2026-11-11 through Clerky.
- Founders: Akash (engineering) and Robby. Anna is planned to get 3–5% equity (4-year vest, 1-year cliff).
- Open company tasks: 83(b) elections (30-day hard deadline), EIN, NC foreign registration (~$250),
  business bank account, D-U-N-S, Apple organization account, Delaware franchise tax every March 1
  (use the assumed par value method).
- Emails: `support@ripwildcard.com` (forwards to `ripswildcard@gmail.com`), alerts to `ripswildcard@gmail.com`.

### Domains and surfaces

| Surface | URL | Where it runs |
|---|---|---|
| Marketing site | https://ripwildcard.com | Cloudflare Pages project `wildcard` (ripswildcard account) |
| Web app | https://app.ripwildcard.com | Cloudflare Worker static assets (`apps/web/deploy`) |
| API | https://api.ripwildcard.com | Cloudflare Worker + Container (`apps/api/deploy`) |
| Staging web app | https://app-staging.ripwildcard.com | same, `--env staging` |
| Staging API | https://api-staging.ripwildcard.com | same, `--env staging` |

**Staging team login (2026-11-18):** `wildcardteam` / `wildcardpassword` on app-staging (account
`wildcardteam@ripwildcard.com`, onboarded, NC). It is the API's fixed-code review account (staging secrets
`REVIEW_ACCOUNT_EMAIL` + `REVIEW_ACCOUNT_CODE`; the code is also in `~/.config/wildcard/staging.env` as
`TEAM_LOGIN_CODE`), and the staging web build maps the username to it and enters the code itself. Build
staging web WITH `VITE_TEAM_LOGIN_EMAIL=wildcardteam@ripwildcard.com VITE_TEAM_LOGIN_CODE=<code>` or the
shortcut disappears. Never set these on production.
| Bottle photos | https://img.ripwildcard.com/bottles | Cloudflare R2 |
| buywildcard.com | redirects to ripwildcard.com | Cloudflare redirect rule |
| iOS app | App Store Connect "WildCard Rips" (id 6833111378), bundle `dev.akash.Rip` | TestFlight internal only |

---

## 2. The product in detail

### Packs

Eight packs are live, For Him and For Her, each priced for about 90% EV on shown bottle value.

| Pack | Audience | Price | Bottles in pool | Bottle value range |
|---|---|---|---|---|
| Deuce | For him | $15 | 327 | $6.99 – $90.99 |
| Jack | For him | $25 | 484 | $8.49 – $243.99 |
| King | For him | $100 | 429 | $40.99 – $900.00 |
| Ace | For him | $500 | 222 | $140.99 – $2,800.00 |
| Deuce | For her | $15 | 420 | $5.99 – $90.99 |
| Jack | For her | $25 | 420 | $8.99 – $259.99 |
| King | For her | $100 | 360 | $40.99 – $679.99 |
| Ace | For her | $250 | 216 | $140.99 – $868.99 |

(From the production database, 2026-11-15.)

- **Rarity tiers:** common, uncommon, rare, epic, legendary. Odds are shown **by tier**, not per bottle
  (the Terms say the same).
- **Fixed odds, drawn with replacement (built 2026-11-21):** a pull never removes a bottle from the pool.
  The drawn pool entry stays active and the buyer gets a new unit of that bottle (its own `items` row,
  booked in and out of inventory on the ledger), so odds and EV are the same on every pull until the
  rebalance re-solves them. The proof names the pool's unit (`selectedItemId`). Bottles the feed marks
  out of stock are pulled from their pack by the rebalance and put back once in stock. Pools emptied by
  the old depleting draw are refilled with `ops pools:restore`, then `ops rebalance`.
- **Odds version:** each level's odds carry an `oddsVersion` (sha256 of its sorted `itemId:weight`
  lines). The apps send the one they showed; if the odds moved, the purchase is refused
  (`409 ODDS_CHANGED`). Odds and seed are both locked before you pay. A seed rotate starts a fresh
  client seed.
- **No repeats (planned, not built):** the idea is that a pull landing on a bottle the user already owns
  gets a second provably-fair step picking a different bottle of about the same value. Today a player
  can pull the same bottle twice.
- **EV band:** a pack's EV must sit between 85% and 95% when it's activated or repriced, and a margin
  floor on real cost (cost + processor fee + expected shipping) is checked too.
- **No adaptive odds:** odds never change per user or with behaviour.
- **Shown value** is the bottle's retail list price where known, otherwise a market guide price. Retail
  and cost live in `docs/catalog-prices.csv`. `python3 tools/catalog/prices.py apply` copies them into
  the catalog and re-solves weights to 90% EV. Retail prices are still mostly unfilled (FragranceNet's
  `retailPrice` is empty for most designer houses).
- **Catalog:** `docs/fragrance-catalog.json`, ~1,500 bottles, shared with the iOS mock server.

### Provable fairness

- Commit–reveal: the server commits to a seed by publishing its hash. Each pull computes
  `roll = BigInt(HMAC_SHA256(serverSeed, clientSeed:nonce)) mod totalWeight` over the pool sorted by item id.
- The user can set their own client seed (`POST /fairness/client-seed`) and rotate the server seed
  (`POST /fairness/rotate`), which reveals the old seed so every past pull can be re-run.
- Verifiers: `packages/fairness` (WebCrypto, browsers and Node) and `FairnessVerifier.swift` (CryptoKit),
  both pinned to node:crypto test vectors.
- A pack row lock serializes pulls from a pack.

### Sell-back

- Offer = value at pull × a decaying rate: **100% for 2 minutes, 90% until 24 hours, 80% after**
  (`packages/core/src/buyback/policy.ts`). Offers may only decay.
- Proceeds go to the balance. They count as played, so they can be withdrawn.

### Shipping

- US ground only. Fragrance can't fly, so Alaska, Hawaii and US territories are refused when shipping is requested.
- **Free for bottles worth $100+, $9.99 below**, charged from the balance.
- Ops fulfil by hand: `ops ship:list`, `ship:mark <id> <carrier> <tracking>`, `ship:delivered`,
  `ship:cancel` (refunds the fee, bottle back to the collection).
- **Open with counsel:** what happens when a kept bottle is out of stock or costs more at ship time
  (substitute equal or higher value, or refund the shown value).

### Accounts and sign-in

- Email + password with a 6-digit emailed code, Google (web popup OIDC flow; iOS client), Sign in with Apple (iOS).
- Web uses an httpOnly `__Host-rip_session` cookie (`X-Rip-Client: web`), 30 days. Cookie writes must carry an
  allowed `Origin` (CSRF). iOS uses Bearer tokens.
- Invite gate on the server for every client: `/auth/email/start` refuses an uninvited new email before
  sending a code (`INVITE_REQUIRED`). Invites are managed with `ops invite:add|import|list|revoke`.
  The waitlist from the site can be imported.
- Forgot password: separate emailed code; a reset ends every other session.
- Sign-up: self-attested "I'm 18 or older and agree to the Terms". Legal name, DOB and home address are
  collected at the first deposit (Akash, 2026-11-21; older accounts are asked at the ID check) and
  confirmed by the ID check before the first withdrawal.
- Usernames and public collections, with user reports and moderation (`ops reports`, `user:rename`,
  `user:clear-username`, `user:block`, `user:unblock`).
- Account deletion: `DELETE /me` needs a sign-in from the last 10 minutes. Deleting with a balance forfeits
  it; the confirmation shows the exact balance, bottles and pending shipments, and the server answers 409
  if those changed. Deleting revokes the Apple token. Late payments after deletion are refunded.

### Compliance controls (all enforced on the server)

| Control | Rule |
|---|---|
| Invite-only | Only invited emails can sign up at launch |
| Age | 18+, attested at sign-up; confirmed by the ID check before withdrawal |
| Location | Device location and home address must be in an allowed state; **Washington is blocked**; states can be switched off per feature without a deploy (`blocked_regions`) |
| Deposit limits | **$10 to $2,500** per deposit |
| Identity before cash-out | ID check before the first withdrawal |
| Play-through | Deposited money must be spent on packs before it can be withdrawn (`users.unplayed_deposit_cents`); sell-back proceeds can be withdrawn |
| Withdrawal minimum | $10 |
| Withdrawal review | A person approves every withdrawal; a rejection returns the money |
| Payout destination | The verified customer's own account |
| Audit | Double-entry ledger; audit log of ops actions |

---

## 3. Payments: the whole history

| Date | Processor | What happened |
|---|---|---|
| ≤ 2026-11-10 | Stripe | Built first. Dropped: Stripe's restricted list prohibits games of chance with a prize of value. |
| 2026-11-12 | Coinflow | Hosted checkout + KYC + payouts built from their docs. Never ran: no merchant account (sales/underwriting stalled). |
| 2026-11-15 | Whop | Embedded checkout + subaccount payouts built (commit `d1aa457`, branch `feat/whop-payments`). Whop **suspended** the account (`biz_nBo93Zj6DK3APi`) the same day, reclassifying it as `mystery_box_gambling_site`, right after the profile, Terms and Apple Pay domain were added. Appeal window ends 2026-12-15. |
| 2026-11-15 | Coinflow again | Restored on `feat/coinflow-restore` (`b821249`). Underwriting packet written for their sales call. |
| 2026-11-15 → now | **PayKings (NMI gateway)** | Launch path, so WildCard can go live before Coinflow underwrites. Card deposits through NMI; withdrawals paid by hand. Branch `feat/nmi-cards`. |

Mainstream processors (Stripe, Square, PayPal) restrict this category. PayKings places high-risk merchants
with banks that accept it (~24h approval) and runs on NMI, which is known in advance.

### Current deposit flow (NMI)

1. `POST /wallet/deposit {amountCents}` (with `Idempotency-Key`) creates a pending deposit. The response
   carries `cardForm` (NMI tokenization key + Collect.js URL). The first deposit answers
   `409 IDENTITY_DETAILS_REQUIRED` (`details.missing`) until the legal name, birthday and home address are
   saved; the Add funds sheet asks for them, then carries on with the same deposit.
2. The web Add funds sheet loads NMI's **Collect.js** card fields (card number, expiry, CVV in NMI's iframes;
   the card never touches our page). "Pay $X" tokenizes the card into a single-use token.
3. `POST /wallet/deposits/:id/pay {paymentToken, cardholderName?, billingZip?}` charges it (`apps/api/src/nmi.ts`; the card form starts on the legal name and the home ZIP; a different typed name or ZIP wins, else the legal name and saved address):
   - first asks NMI's Query API whether this deposit (order id = deposit id) already has a sale, so it never double-charges;
   - then a `sale` on the Payment API, with payer name, address, IP, user id and deposit id;
   - approved → the deposit is credited immediately; declined → 402 `PAYMENT_DECLINED`, deposit stays open for another card.
4. NMI's webhook `POST /webhooks/nmi` (HMAC-signed) credits a sale whose answer was lost, refunds a second
   sale for the same deposit (`DEPOSIT_PAID_TWICE`), and alerts on refunds of credited deposits
   (`CREDITED_DEPOSIT_REFUNDED`) and chargebacks (`CHARGEBACK_OPENED`).
5. A credit always equals the deposit amount exactly; a mismatch is never credited (`DEPOSIT_AMOUNT_MISMATCH`).

Refunds and chargebacks don't debit the balance automatically (the ledger forbids negative balances);
ops block the user and debit by hand.

### Current withdrawal flow (manual)

ID checks are their own provider (`KYC_PROVIDER`, `apps/api/src/kyc.ts`), separate from payouts
(`PAYOUTS_PROVIDER`): `manual` (below), `coinflow` (SSN last four, then Coinflow's hosted ID + selfie
page), `fake` (dev/test). Unset, it follows `PAYOUTS_PROVIDER`; another vendor is one more provider in
`kyc.ts`. Staging and production run `manual` (no Coinflow keys yet). `GET /wallet` reports `kycMode`.

1. Customer taps Withdraw → `POST /me/identity/session` → ops get a `KYC_REVIEW_REQUESTED` alert (max one per person per hour).
2. Ops ask for a photo ID by email, compare with `ops user:identity <email>`, record `ops user:kyc <email> verified|rejected`.
3. Customer requests a withdrawal (`POST /wallet/withdrawals`); money moves to pending withdrawals.
4. Ops collect bank details by email, send the transfer from the company account, record
   `ops wd:pay <id> <reference>`, or `ops wd:reject <id> <reason>` to return the money.
5. Counsel still has to confirm paying users from the company account is fine.

### Verified on staging (2026-11-16, NMI sandbox, test money only)

- $25 deposit with test card 4111 1111 1111 1111: card fields loaded, charge approved, balance credited once.
- Declined charge: reason shown, deposit stayed open.
- NMI webhooks reached staging and passed signature checks (sale and refund).
- Fixes found by that test: the API container never picked up deploys (the cron kept it alive; now each
  deploy replaces it), the sandbox refuses sales carrying a customer email (left out on sandbox only), and
  card fields were unreadable in dark mode (now white with dark text).

### What's left before real money

- [ ] **PayKings application**, done by an owner. Handoff doc: https://claude.ai/artifact/EHWLLFfDeQFhhBHJSxsshX.
  Disclose cash withdrawals. Get rates, reserve, release schedule and termination fee in writing.
- [ ] Live NMI keys → production secrets `NMI_SECURITY_KEY`, `NMI_TOKENIZATION_KEY`, `NMI_WEBHOOK_SIGNING_KEY`
  (and `NMI_GATEWAY_URL` + the CSP in `apps/web/public/_headers` if PayKings white-labels the gateway).
- [ ] Live webhook to `https://api.ripwildcard.com/webhooks/nmi`: `transaction.sale.success`,
  `transaction.refund.success`, `transaction.void.success`, `transaction.credit.success`, `chargeback.batch.complete`.
- [ ] Redeploy production API and web from `feat/nmi-cards`; one small real deposit + refund to prove it.
- [ ] Not built: Apple Pay / Google Pay through Collect.js, 3-D Secure (Gateway.js), NMI on iOS (iOS is still Coinflow).
- [x] The legal name, birthday and home address are collected at the first deposit (2026-11-21), so NMI
  gets the cardholder's name and address; older accounts are asked at the ID check.

---

## 4. Architecture

pnpm + turbo monorepo, TypeScript everywhere except iOS.

| Path | What |
|---|---|
| `apps/api` | Fastify API, drizzle ORM, Postgres. Contract: `docs/api-contract.md` |
| `apps/api/deploy` | Cloudflare Worker that fronts the API Container; cron; passes env through |
| `apps/web` | Vite + React SPA, a screen-for-screen port of iOS (`PORTING.md`, `parity/` compares screenshots) |
| `apps/ios` | SwiftUI, iOS 18+, Swift 6, XcodeGen; Metal shaders for the vault opening |
| `apps/site` | Static marketing site + waitlist function (Pages + KV `WAITLIST`) |
| `packages/core` | Ledger, pack engine, fairness, buyback, compliance, payments, shipping (no category code) |
| `packages/fairness` | Draw steps + WebCrypto verifier |
| `packages/categories/fragrances` | The fragrance plug-in (`_template` to start another) |
| `packages/db` | Drizzle schema + SQL migrations `0000`–`0009` (ledger guards in SQL) |
| `tools/` | Catalog pricing, image upload, etc. |

### Money rules

- Integer cents as `bigint` everywhere; strings in JSON; no floats.
- Every movement is a balanced double-entry transaction. Postgres enforces balance at commit, makes
  entries append-only, maintains cached balances, and refuses user overdrafts.
- Every money-moving endpoint takes an `Idempotency-Key`.

### Database tables

users, auth identities, addresses, sessions, email login codes, invites, ledger accounts / transactions /
entries, deposits, items, price quotes, packs, pool entries, fairness seeds, pulls, shipments, withdrawals,
idempotency keys, audit log, blocked regions, feature flags, settings.

### API routes

- Auth: `/auth/email/start`, `/auth/email/verify`, `/auth/google`, `/auth/apple`, `/auth/apple/notifications`,
  `/auth/password/reset/start|finish`, `/auth/logout`
- Me: `GET|DELETE /me`, `/me/profile`, `/me/address`, `/me/eligibility`, `/me/username`, `/me/onboarding/complete`,
  `/me/collection/visibility`, `/me/identity/session`, `/me/payout-account`, `/me/payout-account/link`
- Packs and pulls: `/categories`, `/packs`, `/packs/:id`, `/packs/:id/purchase`, `/pulls`, `/pulls/:id`,
  `/pulls/:id/sell`, `/pulls/:id/vault`, `/pulls/:id/ship-quote`, `/pulls/:id/ship`, `/vault`, `/shipments`
- Wallet: `/wallet`, `/wallet/deposit`, `/wallet/deposits/:id`, `/wallet/deposits/:id/pay`, `/wallet/withdrawals`
- Fairness: `/fairness/client-seed`, `/fairness/rotate`
- Social: `/users/:username/collection`, `/users/:username/report`
- Webhooks: `/webhooks/nmi`, `/webhooks/coinflow`
- Health: `/health`, `/health/ready`

### Ops CLI (`pnpm --filter @rip/api ops <command>`, with the env file for the target database loaded)

`reports` · `user:rename|clear-username|block|unblock|identity|kyc` · `ship:list|mark|delivered|cancel` ·
`wd:list|send|pay|reject` · `invite:add|import|list|revoke`. Ops actions need an admin user
(`users.role = 'admin'`, `OPS_ACTOR_EMAIL`) and are audited.

### Hosting

- **API:** Worker `wildcard-api` on api.ripwildcard.com in front of one Cloudflare Container (`standard-1`,
  ½ vCPU, 4 GiB; staging `basic`). One instance on purpose: rate limits live in memory. The Worker strips
  client-sent IP/location headers, sets them from Cloudflare, and adds `ORIGIN_SECRET`. A 5-minute cron hits
  `/health/ready`. Migrations run at boot under an advisory lock. Since 2026-11-16, a new deploy (or secret
  change) replaces the running container automatically.
- **Database:** Neon project `wildcard` (AWS us-east-1, Postgres 18), branches `production` and `staging`
  with separate credentials. Session timeouts are sent in the startup `options` parameter (Neon drops plain ones).
- **Email:** Resend, domain ripwildcard.com verified. Codes are emailed, never logged in production.
- **Photos:** R2 at img.ripwildcard.com, content-addressed and cached a year. 1,457 of ~1,506 bottles have
  photos, but only 2 are licensed; production skips unlicensed ones and shows drawn bottle art.
- **Accounts:** everything lives in the **ripswildcard@gmail.com** Cloudflare account. Secrets live in
  `~/.config/wildcard/` (prod.env, staging.env, Apple key) on the build Mac and in Worker secrets, never in the repo.
- **Code:** private GitHub repo `Akash-Sathish8/WildCard-Rips`, CI on Actions.

### Deploy commands

```sh
# API (Docker Desktop running; its bin first on PATH)
cd apps/api/deploy && npx -y wrangler@4.156.0 deploy [--env staging]
# Web (build with the right API URL, then deploy from outside the repo root)
# (production: plain `pnpm --filter @rip/web build`, which reads apps/web/.env.production)
VITE_API_BASE_URL=https://api-staging.ripwildcard.com pnpm --filter @rip/web build --mode staging
npx -y wrangler@4.156.0 deploy --env staging --config <repo>/apps/web/deploy/wrangler.jsonc
# Site (bump ?v= in all HTML files before any CSS/JS change; the edge caches them 4h).
# Deploy a copy of public/ WITHOUT the counsel-pending refunds.html / shipping.html:
rsync -a --delete --exclude refunds.html --exclude shipping.html apps/site/public/ /tmp/wc-site/
cd apps/site && npx -y wrangler@4.40.0 pages deploy /tmp/wc-site --project-name wildcard --branch main
```

### Environment state (2026-11-16)

| | Staging | Production |
|---|---|---|
| Web | Deployed from `feat/nmi-cards` | Deployed, but the **Whop build** |
| API | `feat/nmi-cards`, NMI sandbox + manual payouts, healthy | Whop config; **won't boot**. Config now says NMI + manual; needs live NMI keys, then redeploy |
| Database | Migrated to 0009 | Migrated to 0009, seeded with 8 packs, no demo money, admin only |
| Email | Real (Resend) | Real (Resend) |
| Google sign-in, MapKit | Off (locked to app.ripwildcard.com) | On |

---

## 5. iOS app

- SwiftUI, iOS 18+, Swift 6. Debug and the **Beta** (TestFlight) configuration run an in-memory **mock
  server** with the same rules (real HMAC draws, cents, buyback decay). Release is live-only.
- TestFlight: internal group "WildCard team"; latest build 1.0 (5), 2026-11-12. Robby's 1.0 feedback is
  tracked in `TODO.md` (shipping, "Pay $X and open", haptics switch, retail prices, play-through rule).
- Payments on iOS are still Coinflow's hosted checkout; it needs moving to NMI or whichever processor lands.
- Blocks App Review: legal opinion (guidelines 5.3 / 3.1.1, state law), licensed photos, live payments,
  KYC, authenticity receipt, App Store Connect privacy labels and review notes.
- Apple: team `6LUH3937N2` (individual membership, to convert to an organization), Sign in with Apple key
  `5T8SY7L7BF` (back up the .p8; Apple won't let you download it again).

---

## 6. Marketing site (ripwildcard.com)

- Static pages (home, Terms, Privacy, 404) with a waitlist form backed by KV. Admin view at
  `/admin/waitlist` (Basic Auth from the `ADMIN_PASSWORD` / `ADMIN_USERS` secrets; `?format=csv`).
- Holo design (2026-11-17, commit a7158bd on `site/holo-landing`): card logo, Archivo wide + Inter, holo
  gradient, separate phone (swipe packs, sticky join bar) and desktop (split hero, 4-up packs) layouts.
  Pack tops/values come from `docs/fragrance-catalog.json`; sell-back copy from `buyback/policy.ts`.
  Logo source: `apps/site/brand/wildcard-card-source.png`.
- No bottle photos or example odds on the site any more (dev screenshots moved to `apps/site/img/raw/`).
- Open: launch-day copy ("Request an invite",
  "Sign in", drop "on iPhone"); operator name in the footer; Refund and Shipping policy pages are drafted
  (`apps/site/public/refunds.html`, `shipping.html`) but not linked or deployed until counsel reviews them;
  Terms need a withdrawals section.

---

## 7. Legal and risk: open questions

- **The big one:** counsel's opinion on paid random pulls with cash sell-back and cash withdrawals: state
  gambling / sweepstakes law, which states to block, required disclosures, App Store 5.3 / 3.1.1, and whether
  paying cash out of a deposit-funded balance is money transmission.
- Terms and Privacy are public drafts; they need lawyer review with the company named as operator.
- Self-attested age until the withdrawal ID check: confirm that's enough.
- **Stolen-card loop** (stolen card → deposit → rip → sell back → withdraw): narrowed by play-through,
  ID checks, own-account payouts and human approval, but not closed. Consider refund-to-card.
- Visa's excessive-dispute threshold is 1.5% of transactions; a target dispute rate is undecided.
- Trademark search for "WildCard" (the App Store name "WildCard" was taken).
- Sales tax on bottles delivered through packs, and treatment of sell-backs: accountant question.
- User balances are liabilities: accounting, and a cash reserve covering outstanding sell-back offers.
- Business insurance; supplier agreements with a written authenticity guarantee; an intake check
  (batch code, condition, fill level) before a bottle can enter a pack.
- Lesson from Whop: high-risk processors re-review on any profile change; warn before editing a processor account.

---

## 8. Where things are

| Thing | Where |
|---|---|
| Engineering decisions | `docs/decisions.md` (newest last); company log is the Google Doc "WildCard: Decisions log" |
| To-do | `TODO.md` (launch, App Store, iOS), `TODO-payments.md` (§0 = NMI runbook) |
| Changelog | `CHANGELOG.md` |
| API contract | `docs/api-contract.md` |
| Underwriting packet | https://claude.ai/artifact/ULkiz61SqwcccDPs1eNZNd (written for Coinflow; numbers still apply) |
| PayKings handoff | https://claude.ai/artifact/EHWLLFfDeQFhhBHJSxsshX |
| Catalog and prices | `docs/fragrance-catalog.json`, `docs/catalog-prices.csv`, `tools/catalog/prices.py` |
| Photo licensing | `docs/image-permissions.md`, `docs/image-credits.md`, `docs/bottle-images.json` |
| Branches | `main`; `feat/nmi-cards` (current); `feat/coinflow-restore`; `feat/whop-payments` (Whop, archived); `fix/full-audit` |
| Local setup | `README.md` (Postgres 16+, Redis, `pnpm db:migrate && pnpm db:seed`, API on :4000, web on :5173) |
| Checks | `pnpm lint && pnpm typecheck && pnpm test` |
