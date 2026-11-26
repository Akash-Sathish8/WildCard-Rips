# Wildcard to-do

> **Every known gap, and why Wildcard will struggle to grow: [docs/gaps.md](docs/gaps.md). Come back and fix those.**

## LIVE since 2026-11-23

- app.ripwildcard.com + api.ripwildcard.com are live with open sign-up (Apple, Google, email) and **deposits off** (`PAYMENTS_PROVIDER=none`: Add funds says it opens soon). ripwildcard.com is `data-phase="live"` with the waitlist forms removed from the HTML.
- Prod DB migrated 0010 -> 0013 and `ops rebalance` run on 2026-11-23 (CSV backup in `~/.config/wildcard/backups/2026-11-23-pre-launch`). `JOB_SECRET` set (also in prod.env).
- [ ] **USDC deposits + withdrawals via Altitude (built 2026-11-24, branch `feat/altitude-usdc`, runbook in [TODO-payments.md](TODO-payments.md) "Altitude USDC")**: D1 live (see "Database: D1" below) → `tools/launch/usdc-on.sh` (Enter = public RPC, no Helius needed) → `tools/deploy/web.sh` → first real deposit → `ops usdc:reconcile`. Mainnet replay test (no money) passes.
- [ ] Turn deposits on: NMI live keys as secrets (`NMI_SECURITY_KEY`, `NMI_TOKENIZATION_KEY`, `NMI_WEBHOOK_SIGNING_KEY`), `PAYMENTS_PROVIDER` back to `nmi` in apps/api/deploy/wrangler.jsonc, deploy the API. The apps need no change.
- [x] MapKit JS token for production address suggestions: existing token "WildCard web address search" (Apple Maps tokens page), in prod.env as VITE_MAPKIT_TOKEN; pass it on every production web build.
- Test accounts (Claude's launch QA): akakash.sathish+wcprod1123@gmail.com and +wcprod1123b, password in prod.env.

## Web launch (decided 2026-11-12: web first, real money; invite-only dropped 2026-11-23, sign-up is open)

- [x] Sign in with Apple on the web (Services ID `com.ripwildcard.web` created 2026-11-23): code done on `feat/open-signup` (button hidden until `VITE_APPLE_SERVICES_ID` is set). Needs a Services ID in the Apple developer account (team 6LUH3937N2), grouped with `dev.akash.Rip`, domain app.ripwildcard.com, return URL `https://app.ripwildcard.com/`; then `APPLE_WEB_CLIENT_ID` in apps/api/deploy/wrangler.jsonc + `VITE_APPLE_SERVICES_ID` on the web build, redeploy API then web.

Plan and every decision: the Google Doc "WildCard: Decisions log" and [docs/decisions.md](docs/decisions.md).

Done:
- [x] API serves the web app: cookie sessions + CSRF guard, CORS, invite-only sign-up (`ops invite:*`), forgot password, re-auth before deletion, Google web client, Coinflow return to the web, bottle photos with credits, lighter pull lists.
- [x] Session timeouts actually apply on Neon (`options` startup parameter); suite passes on Postgres 18.
- [x] `@rip/fairness` (browser verifier); `apps/web` foundation (tokens, client, shell); parity harness (`apps/web/parity`).
- [x] Neon project `wildcard` (ripswildcard@gmail.com): `production` (migrated) + `staging` (own password; staging was removed 2026-11-23). Credentials in `~/.config/wildcard/`.
- [x] Google OAuth web client "WildCard Web"; MapKit JS token (app.ripwildcard.com).
- [x] Deploy config: `apps/api/deploy` (Worker + Container), Dockerfile (PID 1, migrate under lock), dry-run passes.
- [x] Private GitHub repo + CI (Actions enabled 2026-11-13).

Needs a person (cards, logins):
- [ ] Cloudflare (ripswildcard account): Workers Paid plan ($5/mo) and enable R2. Optionally add akakash.sathish@gmail.com as Super Administrator so the dashboard works from the usual login.
- [ ] Resend: account as ripswildcard@gmail.com (Google sign-in), then verify ripwildcard.com (DNS records go in Cloudflare).
- [x] ~~Neon paid plan~~: the database moved to Cloudflare D1 (2026-11-25; branch `feat/d1`). Time Travel = 30-day point-in-time restore.
- [ ] **Dec 1: Neon unpauses.** Compare it with the 2026-11-23 13:42 backup (`apps/api/src/scripts/import-pg-backup.ts` on a fresh CSV export); anything newer (sign-ups after launch) is re-entered through ops, never by merging rows. Then delete the Neon project.
- [ ] Nightly `wrangler d1 export` to R2 (needs an R2 bucket on the account) on top of Time Travel.

Engineering, in order:
- [ ] Finish the web port to pixel parity (in progress: art, packs, collection, wallet + shipping, profile + fairness, onboarding, rip).
- [ ] R2 bucket `wildcard-img` on img.ripwildcard.com; `tools/images/upload.sh`; seed with `IMAGE_BASE_URL`.
- [ ] Health checks / alerts in Cloudflare on `/health/ready`.
- [ ] Launch day site copy (apps/site): flip the launch switch (see Marketing site below); drop "on iPhone" (meta description, OG, hero eyebrow and note, closing line, FAQ "Adults 18+ on iPhone", "Apple Pay or card"). Terms/Privacy: the website, cookies, Coinflow and Neon as processors, the Delaware C corp as operator (lawyer reviews), bump `TERMS_VERSION`.

Open items after the sign-in work of 2026-11-09 (commits `50b03aa`, `a0d00c9` on `feat/onboarding`).

## Review fixes + Robby's feedback (2026-11-21, branch `fix/review-robby`)

All 49 non-pricing findings of [docs/reviews/2026-11-21-local-ultra-review.md](docs/reviews/2026-11-21-local-ultra-review.md), Robby's web + TestFlight feedback, and Akash's calls (details at the first deposit, `KYC_PROVIDER` pluggable). Pricing findings (#4, 5, 10, 14, 27, 28, 29, 44, 45) are on `fix/pricing-margin`, not merged: Akash decides.

- [x] Staging: DB migrated to 0013, `ops pools:restore` + `ops rebalance` run, API + web deployed (2026-11-21).
- [x] Site redeployed (dark brand, "Wildcard", `data-phase="waitlist"` launch switch).
- [x] TestFlight build 1.0 (6) uploaded; ASC app renamed "Wildcard Rips"; SIWA S2S endpoint set to https://api.ripwildcard.com/auth/apple/notifications.
- [ ] Money smoke by a person on a local API with NMI sandbox keys: deposit, 30+ minis rips, sell, withdraw (details step → `ops user:kyc`), then refund the deposit in the NMI sandbox and check the reversal + hold.
- [ ] Production DB: still at 0010 with no pulled entries; run migrations + `pools:restore --dry-run` with the production API deploy.
- [ ] Robby's favicon file (the site's icon stands in).
- [ ] Before April 2027: build with Xcode 27 / iOS 27 SDK (Apple warning ITMS-90725 on build 6).
- [x] Fixed 2026-11-21 (`7fece19`..`b5e8511`, on staging): Terms changes ask again (`TERMS_VERSION` in `apps/api/src/terms.ts`; bump it whenever the Terms change); invite-only no longer points at the site form (attempts are recorded, `ops invite:requests`); 390px pack buy bar above the tab bar; dark NMI card fields (web + iOS); iOS xxxLarge rip panel keeps the market value on screen. Shipped bottles leaving Collection is intended (Akash).
- [ ] Check the dark card fields during the local money smoke (not verifiable without entering details).

## Volatility: Steady / Classic / Wild (built 2026-11-21, uncommitted)

Players pick the odds on the pack page: Steady 88% / Classic 90% / Wild 92% average return, same
pack and price. Solver: `packages/core/src/packs/volatility.ts` (κ steady 1.5, wild −0.8; Classic
is the original solver, unchanged). Weights in `pool_entries.weight` / `weight_steady` /
`weight_wild`; `pulls.volatility` records the level; proofs verify from the snapshot as before.

- [x] Run migration `0012_volatility`, then `pnpm --filter @rip/api ops rebalance` on production
      (done 2026-11-23 with 0010 -> 0013; Steady/Wild show as unavailable until solved). Order: 0011, 0012, rebalance, API, web/iOS.
- [ ] Wild pays 92%: house edge 8% on Wild rips (vs 10%). Watch the mix in reports.
- [ ] Counsel: a player-chosen risk level is the kind of thing they flagged as slot-like (ships on, Akash's call 2026-11-21).
- [ ] Web e2e not re-run; unit/API/iOS tests pass.

## Makeup + Bags (built 2026-11-24; LIVE 2026-11-25, not rippable yet)

Code is done and tested locally (web, iOS, API). NOT in production yet: the prod database
(Neon) was over its plan quota on 2026-11-24 (api.ripwildcard.com answered 503), so nothing
was deployed.

- Makeup: 258 products (Sephora + Ulta), packs $15 / $25 / $50 / $100. Bags: 233 new designer
  bags and small leather goods (Nordstrom), packs $100 / $250 / $1,000 / $2,500 (Deuce raised
  from $50: no designer piece under $68). All 8 packs solve Classic 90 / Steady 88 / Wild 92.
- 2026-11-25 (Akash): the hide flag is gone, every category is live for everyone; only fragrances
  open. Every other plug-in has `rippable: false`: its packs, odds and pool show, and the buy button
  says "Not available yet" (the API refuses with 409 PACK_UNAVAILABLE). To sell one, drop the line.
  For Her has a category row (Fragrances · Makeup · Bags).
- Rebuild a catalog: `python3 tools/catalog/build_category.py makeup|bags` (harvests in
  tools/catalog/data/, gitignored; photos into BottlesDev, then `tools/images/manifest.py`).
- iOS mock mode only knows fragrances: test the new categories against a local API
  (`RIP_API_MODE=live RIP_API_BASE_URL=http://localhost:4420`, see CategoryRowUITests).

Shipped 2026-11-25 on D1: API deploy, missing photos to R2, `ops catalog:stock --images
https://img.ripwildcard.com/bottles` (stocks only new slugs). The steps below are the old Postgres plan:
1. Back up prod (CSV per table, as on 11/23).
2. `pnpm db:migrate` against prod (0014: feature_flag_users, additive).
3. Deploy the API (`apps/api/deploy`, wrangler). Before seeding: the old API doesn't know these
   categories and its reprice job would error on their packs.
4. Upload only the new photos to R2 (`dev/makeup-*`, `dev/bags-*` in docs/bottle-images.json).
5. `IMAGE_BASE_URL=https://img.ripwildcard.com/bottles pnpm db:seed` against prod (adds only the
   8 new pack slugs).
6. `tools/deploy/web.sh`; TestFlight build with the category row.
7. `ops user:role <akash's email> admin` (or `ops flag:user <email> category:makeup on`) to see them.

Hide one again in a region: `ops flag:set category:makeup US-WA off` (no deploy). `ops flag:list` shows the state.
Prices: `ops reprice --feed tools/catalog/data/makeup-feed.csv --category makeup` (a fresh harvest
writes a new feed). Fulfilment = buy at the retailer on demand and ship to the winner (no insurance or signature rule).

## Vault tab + Tech, Golf, LEGO, Gold & Silver, Men's Wallets (built 2026-11-24; LIVE 2026-11-25, not rippable yet)

- Top switch `[For Him | For Her | Vault]`. Vault = every pack of every category the viewer sees,
  category chips + an Everyone / For Him / For Her filter (unisex categories show under both).
  On for everyone since 2026-11-25 (`vault` flag defaults on; `GET /packs` -> `features.vault`).
- New categories, each `rippable: false` ("Not available yet"), unisex shelf `vault`:
  Tech $50/$200/$500/$1,500 (36 products: Target + apple.com), Golf $50/$150/$500/$2,000
  (154, PGA Tour Superstore), LEGO $25/$75/$250/$750 (129, lego.com, retail only),
  Gold & Silver $50/$250/$1,000/$2,500 (42, JM Bullion). Men's Wallets `wallets` on For Him,
  $75/$150/$300/$600 (99, Nordstrom). All 20 packs: Classic 90 / Steady 88 / Wild 92.
- Gold & Silver is live-priced: value = spot (gold-api.com, no key) × fine oz × (1 + dealer
  premium at harvest), never below melt; the daily reprice requotes every unit
  (`CategoryPlugin.livePrices`). `SPOT_PRICES=off` keeps harvest values (tests, offline).
- Tech is thin (36 products; B&H blocks with a human check, Best Buy disallows robots, Target's
  internal API is off-limits). Gold Ace has 9 products. Widen both before launch.
- To sell one: remove its `rippable: false`, deploy the API (the apps follow `GET /categories`).

## Plug-and-play categories (built 2026-11-21, uncommitted on `feat/vault-v4`)

Adding a product type = `pnpm new:category <id> "<Name>" <noun> <nouns>`, fill in the new folder,
`pnpm db:seed`. Guide: `packages/categories/README.md`. Contract: `docs/api-contract.md`
(ItemDisplay, CategoryManifest, ArtKind).

- [ ] Run migration `0011_pack_shelf` (packs.audience enum -> packs.shelf text, backfilled) on
      rip_dev and production (production done 2026-11-23). Deploy order: API + migration first, then web and iOS.
      rip_dev was left unmigrated on purpose (another session's API was running on it).
- [ ] Older iOS builds still read the deprecated `audience` field; drop it from the API once
      every TestFlight/App Store build reads `shelf`.
- [ ] Onboarding is still fragrance-only marketing (AccountStep "signature scent" tagline,
      BottleTurntable, the How it works rip art). Decide what it says once a second category ships.
- [ ] Web e2e (Playwright) not re-run after this change; unit, API and iOS unit tests pass.
- [ ] Pick the next category and its art kind (manifest `art`) and tints; photos go in
      `docs/bottle-images.json` keyed by product key.

## Daily reprice (built 2026-11-20)

Runs on the production API cron (every 5 min tick; daily reprice after 13:00 UTC) since the production API deploy; before that the production DB was repriced by hand. Commands: `ops catalog:link`, `ops reprice --feed <csv> [--dry-run] [--accept-moves]`, `ops rebalance`, `ops price:override <key> <usd> <reason>`. Plan: `~/.claude/plans/harmonic-cuddling-robin.md`.

- [ ] **Dropship account** (FragranceX dropship recommended; Perfumebox as a second source). Then write its feed adapter (emits `FeedRow`s) and set `PRICE_FEED` + credentials on the API Worker. Until then the daily run only rebalances on current prices.
- [ ] Production: `wrangler secret put JOB_SECRET` (new value, keep it in `~/.config/wildcard/prod.env`) when the production API is deployed.
- [ ] Price the 29 pulled products: the dropship feed will cover most; vintage Aventus 2010/2014, Dior Homme 2006 (unboxed) and the Le Male tester need `ops price:override`.
- [x] Fixed odds with replacement (decision 2026-11-14, built 2026-11-21): a pull keeps its pool entry and hands the buyer a new unit of the bottle; purchases pin an odds version (`ODDS_CHANGED`).
- [ ] After the API deploys: back up, then `ops pools:restore --dry-run`, `ops pools:restore` and `ops rebalance` on rip_dev and production, to refill the pools the old depleting draw emptied.
- [ ] No repeats (decision 2026-11-14): not built. It changes per-user outcomes and EV and needs a spec (value groups, proof fields) first.

## Vault v4 (built 2026-11-19, branch `feat/vault-v4`, uncommitted)

Web first, then iOS. Plan: `~/.claude/plans/dazzling-tumbling-codd.md`.

Built (web + iOS unless noted):
- Glass bottle: photo lit as glass (lens, tier-lit rim, key light, bending glint, dispersion on epic/legendary), a liquid surface that stays level and sloshes, caustics on the vault floor. Web WebGL (`apps/web/src/art/glass/`), iOS Metal (`GlassShaders.metal`, `GlassMaps.swift`). Liquid only shows on clear/colored juice (about a third of bottles); opaque and dark bottles stay as they are.
- A vault per pack: Deuce steel, Jack bronze, King gold, Ace obsidian (`VaultFinish`, from the pack tier). The explosion itself is unchanged (tested).
- Legendary second vault (flag `secondVault`, ON): an inner gold door unlocks and opens after the tier light has already reached legendary.
- Tell (flag `tell`, OFF): door seams glow in the pull's tier color before the blast, epic/legendary only. **Akash + counsel decide before turning it on** (pre-reveal hints are the slots question).
- Sound: new stems (`tools/sounds/stems.py`), mixed through buses, reverb, EQ, limiter; web schedules every cue ahead on the audio clock (`audio/cues.ts`, `audio/engine.ts`); iOS rebuilt on AVAudioEngine. Quality gates: `node tools/sounds/render.mjs <dir>` then `python3 tools/sounds/check.py <dir> --png` (all pass). Brief for a sound designer: `docs/sound-brief.md`.
- AR: "View in AR" (item sheet) and "Your shelves in AR" (Collection), life-size from the bottle's volume, via AR Quick Look. Web: iPhone/iPad Safari only. iOS: native.

Still open:
- [x] **Image CDN CORS** (2026-11-20): R2 `wildcard-images` allows any origin (GET/HEAD); glass/AR read pixels from a `?cors=1` copy (`corsUrl` in `art/glass/surfaceCache.ts`) because the edge and browser caches hold no-CORS copies of the plain URL; CSP `connect-src` now allows img.ripwildcard.com (it blocked the read before). Verified from app-staging.
- [ ] **AR is OFF** behind a flag (2026-11-20): web `VITE_AR=1`, iOS `DEMO_AR=1` (debug). Turn on after a real-iPhone check.
- [ ] Listen to it: nobody has judged the sound by ear (renders + spectrograms come from `render.mjs` / `check.py`). Taste calls listed in `docs/sound-brief.md`.
- [ ] Real iPhone: AR placement (simulator has no camera), glass frame rate, the iOS Safari switch haptic (`VITE_IOS_SWITCH_HAPTICS=1`, off until felt).
- [ ] Android AR (needs generated models hosted on the CDN for Scene Viewer, or WebXR).
- [ ] Not built: "Replay in AR" (vault on your desk); new frozen states in `apps/web/parity/states-rip.ts`.
- [ ] Re-shoot the promo videos (the opening changed).

## Public launch checklist (written 2026-11-12)

Everything between today's internal TestFlight and a public App Store launch, in rough order. Items marked (→ X) are tracked in detail in section X below; the rest are new here.

**1. Go / no-go gates (nothing else matters until these are yes)**
- [ ] Legal opinion on paid random pulls with cash sell-back: App Store guidelines 5.3 / 3.1.1 and state gambling / sweepstakes law. Output: allowed or not, which states to block, required copy and disclosures. (→ Still blocks App Review)
- [ ] Coinflow merchant account in the company's name (sales call, underwriting, signed MSA with fees), then sandbox keys → end-to-end test → live keys. Payments moved from Stripe to Coinflow on 2026-11-12. (→ TODO-payments.md)
- [ ] Trademark search for "WildCard" in retail / apps (the App Store name "WildCard" was already taken by someone). File if clear, or pick the final name now.
- [ ] Lawyer review of the Terms and Privacy Policy, with the company named as the operator. (→ Legal)

**2. Company and money**
- [ ] 83(b)s, EIN, NC registration, bank account, D-U-N-S, Apple organization account. (→ Company and Apple account)
- [ ] Sales tax: where we must collect it on bottles sold through packs, and how sell-backs are treated. Ask Coinflow what it handles, otherwise an accountant or a tax service.
- [ ] Accounting for user balances (they are liabilities), plus a cash reserve that covers every outstanding sell-back offer.
- [ ] Business insurance (general + product liability; inventory in storage).

**3. Real inventory (the product has to exist)**
- [ ] Buy the bottles that back every pack's pool, from authorized distributors, so each possible pull is in stock before it can be pulled.
- [ ] Authentication process for incoming stock (it backs "authentic" claims in the app and on the site), and the authenticity receipt the app promises. (→ Still blocks App Review)
- [ ] Storage: where the vault physically is, who counts it, and what happens if stock and the app disagree.
- [ ] Shipping ops: the app and API ship now (manual fulfilment, `ops ship:*`), but pick a carrier for flammable liquids (ground only, AK/HI/territories blocked), packaging and insurance before real orders. (→ TestFlight 1.0 feedback)
- [ ] Final retail and cost prices in the catalog. FragranceNet's data can't supply retail (see Retail prices below). (→ TestFlight 1.0 feedback, Retail prices)
- [ ] Licensed photos for every bottle: the app, the site (`apps/site/public/img/dev-*`, `media/dev-the-rip.mp4`), the promo videos and the App Store screenshots. Production intentionally serves the unlicensed ones for now (Akash, 2026-11-20, after a family lawyer said it's okay for the time being; see docs/decisions.md). (→ Marketing site)

**4. Product features still missing**
- [ ] Withdrawals are built and switched off (`WITHDRAWALS_ENABLED=false`): play-through rule, Coinflow KYC, bank/debit-card linking on Coinflow's page, `ops wd:send` payout from the Coinflow balance. Turn on only after the lawyer and Coinflow agree; set `PAYOUTS_PROVIDER=coinflow` and subscribe the webhook to the KYC and Withdraw events. (→ Still blocks App Review, TestFlight 1.0 feedback)
- [x] Forgot password: web and iOS (email, then an 8-digit code and a new password). iOS added 2026-11-21.
- [x] Moderation for usernames and public collections: ops CLI (`pnpm --filter @rip/api ops reports | user:rename | user:clear-username | user:block`), plus email alerts to `ALERT_EMAIL`. A web admin screen can come later. (→ TestFlight 1.0 feedback)
- [ ] Fix the open once-over issues, at least: `DELETE /me` re-auth, purchase-in-flight on close, stale sell offer, 3-D Secure return URL. (→ Once-over of 2026-11-10)

**5. Production backend**
- [ ] Deploy the API (Railway + Postgres), Resend email, Cloudflare headers. (→ Production server) Put it on `api.ripwildcard.com` (that zone is in the ripswildcard Cloudflare account) instead of `wildcard-api.akashsathish.com`, The iOS Release and Beta API URL in `apps/ios/project.yml` is `https://api.ripwildcard.com` (2026-11-21); the Apple notification URL still has to match (see Production server).
- [ ] Database backups (daily, tested restore), error tracking and uptime alerts on the API and the money flows.
- [ ] Production seed with real packs and odds; review account funded from a promo grant, not the fake provider. (→ Once-over)
- [ ] Git remote (private GitHub) so the code isn't only on this Mac. (→ Once-over)

**6. App Store submission**
- [ ] Release build (not Beta) against production, tested end to end on a real iPhone: sign-in (Apple, Google, email), deposit (card + Apple Pay), rip, sell, keep, ship, withdraw, delete account. (→ Sign-in, Production server)
- [ ] App Store Connect listing: name, subtitle, description, keywords, category, screenshots (6.9" and 6.5", licensed photos only), app icon, age rating questionnaire (answer the gambling / contests questions as the lawyer advises), price (free), availability (US only, minus blocked states).
- [x] Privacy policy, support and marketing URLs → ripwildcard.com (2026-11-12).
- [ ] App Privacy nutrition labels (matches `PrivacyInfo.xcprivacy` and the privacy policy).
- [ ] Content rights: declare third-party brand content (fragrance brand names and packaging).
- [ ] Export compliance: set `ITSAppUsesNonExemptEncryption = NO` in Info.plist (standard HTTPS only).
- [ ] Review notes: how packs, odds and sell-back work, the reviewer login (fixed-code account), the legal opinion summary, where bottles are stored.
- [ ] Phased release on, then submit.

**7. Website and launch day**
- [ ] Site: real odds on the odds panel, licensed photos, operator name in the footer, and the App Store button in place of the waitlist form. (→ Marketing site)
- [ ] Google sign-in branding verification: verify ripwildcard.com in Search Console (as the project owner), then "Verify branding", so the sheet shows "WildCard". (→ Marketing site)
- [ ] Email the waitlist when the app is live (Resend from support@ or hello@ripwildcard.com; export the list from KV).
- [ ] Support inbox staffed (support@ripwildcard.com → ripswildcard@gmail.com) with saved replies for: where's my bottle, sell-back, refund / dispute, delete my account.
- [ ] Watch the first day's purchases, sell-backs and stock levels.

## TestFlight (demo build)

App Store Connect app **"Wildcard Rips"** (id 6833111378; renamed from "WildCard Rips" 2026-11-21), bundle `dev.akash.Rip`, SKU `wildcard-ios`.
Internal group "WildCard team" with automatic distribution. Build 1.0 (1) uploaded 2026-11-10; latest 1.0 (9) on 2026-11-22 (design review round 4, branch polish/round-4).
**Build 1.0 (11) (feat/d1, 2026-11-26: browse-first, linked wallets, For Her boxes, every category live, "Not available yet") is archived at `apps/ios/build/Wildcard-Beta-11.xcarchive` but NOT uploaded:** `-exportArchive` fails with "Failed to Use Accounts" (Xcode's Apple ID session expired). Sign in again in Xcode > Settings > Accounts, then run the export command below (or Organizer > Distribute App).

The **Beta** configuration (what Archive builds) runs LIVE against production (api.ripwildcard.com) since 2026-11-23 (from build 8 until then it ran against staging, now removed):
real Apple, Google and email sign-in, open sign-up (`INVITE_ONLY` false; `ops invite:*` only matter if it's switched back on), deposits off until payments are turned on. Builds 1-7 ran the in-app mock server. Release stays prod.
Test pretend-money flows on a local API instead (`PAYMENTS_PROVIDER=fake`).
Internal testers only: the photos are unlicensed, and external testing needs Beta App Review.

To upload a new build: bump `CURRENT_PROJECT_VERSION` in `apps/ios/project.yml`, then
```
cd apps/ios && xcodegen generate
xcodebuild -project Rip.xcodeproj -scheme Rip -configuration Beta -destination 'generic/platform=iOS' \
  -derivedDataPath build-archive -archivePath build/Wildcard-Beta-<n>.xcarchive -allowProvisioningUpdates archive
xcodebuild -exportArchive -archivePath build/Wildcard-Beta-<n>.xcarchive -exportPath build/export \
  -exportOptionsPlist ExportOptions.plist -allowProvisioningUpdates
```
ExportOptions.plist: `method app-store-connect`, `destination upload`, `teamID 6LUH3937N2`, `signingStyle automatic`.
Add testers: App Store Connect → Users and Access → invite their Apple ID (no developer account needed), then add them to the group.
Once the API is deployed, switch Beta to live (drop `RIP_API_MODE: mock`) or archive Release.

## TestFlight 1.0 feedback (Robby, 2026-11-10)

Built on `feat/onboarding`. Build 1.0 (5) uploaded 2026-11-12 with everything below that's checked. Plan and decisions: [docs/plans/testflight-1.0-feedback.md](docs/plans/testflight-1.0-feedback.md).

- [ ] **Ask Robby to re-test build 5.** New since build 4: Ship works (free $100+, else $9.99), "Pay $X and open" on a pack you can't afford, tapping the balance opens Add funds, Profile > Shipments.
- [ ] **Retail prices.** Fill `retail_cents` in `docs/catalog-prices.csv` (MSRP, whole cents), run `python3 tools/catalog/prices.py apply`, reseed. Until then the app still shows FragranceNet's price. `cost_cents` is prefilled from FragranceNet; correct it when you buy for less. Checked 2026-11-12: FragranceNet's product data has a `retailPrice` field, but it is empty for most designer houses (Dior, Creed, Versace, Lancome) and sometimes below FN's own price, so it can't be used. Needs another source (brand sites, Sephora/Ulta list prices) or manual entry for the bottles actually stocked.
- [ ] **Lawyer:** age is now a self-attested switch ("I'm 18 or older and agree to the Terms") instead of a birthday; ID verification checks it at the first withdrawal. Confirm that's enough until KYC.
- [ ] **Lawyer, withdrawals:** Robby's rule "deposits must be spent before withdrawing" is now built (`users.unplayed_deposit_cents`), with Coinflow's KYC before the first withdrawal and a $10 minimum, all switched off. The stolen-card loop (stolen card → top up → rip → sell back → withdraw) is narrowed by ID checks, not closed: ask the lawyer, and consider refund-to-card.
- [x] **Reports:** `pnpm --filter @rip/api ops reports` lists them; `user:rename`, `user:clear-username`, `user:block` act on them (blocked accounts can't sign in). Set `ALERT_EMAIL` in production so reports arrive by email. Ops needs an admin user (`users.role = 'admin'`, `OPS_ACTOR_EMAIL`).
- [ ] **Haptics on Robby's phone.** The vault, count-up, keep and sell already had haptics; build 4 adds a Haptics switch in Profile. If he still feels nothing, check Settings → Sounds & Haptics → System Haptics.
- [x] **Shipping is open** (build 5): `ShipSheet` in `Features/Shipping/ShippingGate.swift`, `POST /pulls/:id/ship`. Fulfil with `ops ship:list`, `ship:mark <id> <carrier> <tracking>`, `ship:delivered`, `ship:cancel` (refunds the fee).

## Marketing site (apps/site): LIVE at https://ripwildcard.com (2026-11-12)

Lives in the **ripswildcard@gmail.com Cloudflare account** (ac70971995455ea013592df704d40a3a), not the akashsathish.com one. Pages project `wildcard` (wildcard-1pl.pages.dev), KV `WAITLIST` 5d1d7dfbaacd47db9f0e21d9c29b14bf. Static files in `apps/site/public`, waitlist function in `apps/site/functions`.
- Deploy: `cd apps/site && npx -y wrangler@4.40.0 pages deploy --branch main` (wrangler must be logged in as ripswildcard@gmail.com).
- **Bump `?v=` before deploying any CSS/JS change.** The zone caches `.css`/`.js` at the edge for 4h (`max-age=14400`, overriding `_headers`) and a Pages deploy does NOT purge it, so old files keep being served next to new HTML. Every page references `/style.css?v=…` (all but 404 also `/site.js?v=…`); change the value in every HTML file (`sed -i '' 's/?v=OLD/?v=NEW/g' public/*.html`). HTML is mostly not cached, but a removed page can keep being served at its exact URL after a deploy: add it to `public/_redirects` (as with `/about`, removed 2026-11-12).
- **Launch switch.** Every page ships `<html data-phase="waitlist">`. To launch: set `data-phase="live"` on `<html>` in every `apps/site/public/*.html`, bump `?v=`, redeploy the site.
  Live (`applyPhase()` in `site.js`): every waitlist CTA (nav, hero, closing, dock) reads "Enter the vault" and links to https://app.ripwildcard.com, the "Rip <pack>" buttons link there too, the waitlist forms and their notes are gone, and any `data-live` text (the closing line) is swapped in.
- Local: `cd apps/site && npx -y wrangler@4.40.0 pages dev --port 8788 --ip 127.0.0.1 --kv WAITLIST` (without `--kv` the binding is undefined locally and the waitlist POST 500s).
- Read the waitlist: https://ripwildcard.com/admin/waitlist (Basic Auth: any username + the `ADMIN_PASSWORD` Pages secret, or a named login from the `ADMIN_USERS` secret (`user:pass` pairs, comma-separated); `?format=csv` downloads it; set the secret with `npx -y wrangler@4.40.0 pages secret put ADMIN_PASSWORD --project-name wildcard`, then deploy). Or the raw keys: `npx -y wrangler@4.40.0 kv key list --namespace-id 5d1d7dfbaacd47db9f0e21d9c29b14bf --remote` (keys `email:<addr>`).
- DNS: ripwildcard.com + www CNAME to wildcard-1pl.pages.dev (proxied); redirect rule www -> apex. buywildcard.com + www: placeholder A 192.0.2.1 (proxied) + redirect rule to https://ripwildcard.com (path + query kept).
- Email: Cloudflare Email Routing, support@ripwildcard.com -> ripswildcard@gmail.com.
- 2026-11-12 pass: copy cut for concision, every section centered (hero stacked: vault, headline, form), tablet breakpoints (4-up packs and 3-up steps until 760px), details as two cards, film centered, highlights strip removed (user). Added `_headers` (fonts 1y immutable, img/media 1d + SWR), robots.txt, sitemap.xml, 404.html. Live Lighthouse mobile ~97/100/100/100. Pre-pass copy in git history is none (site uncommitted); a backup was taken only in a session scratchpad.
- 2026-11-12 mobile pass (deployed): email input was 20px tall on phones (flex-basis bug) and the hero's inline form widened its grid column (fixed with `minmax(0, 1fr)`); hero fits above the fold on iPhone SE Safari (nav 56px, vault sized by `svh`); nav pill hidden while the hero form is on screen; How it works is a scroll-snap swipe row with dots on <=760px; pack descriptions shown on phones; hover gated to mouse; safe-area padding; 44px touch targets; 12px eyebrows; exclusive FAQ (`<details name="faq">`, desktop too). Page at 390px went from 9,070px to 7,077px tall. Desktop at 1440 is pixel-identical to before. Lighthouse mobile 98/100/100/100.
- [ ] Live site shows unlicensed bottle photos (`public/img/dev-*`, `public/media/dev-the-rip.mp4`): the user chose to publish them anyway. Replace with licensed photos.
- [ ] The odds panel says "Example odds" with made-up numbers. Swap in a real pack's odds.
- [x] Old site `wildcard.akashsathish.com` removed 2026-11-12 (domain + CNAME). Still in the akakash Cloudflare account: Pages project `wildcard` (wildcard-1zg.pages.dev, now domain-less) and an unused KV 947130387686478cbd07530aab017cd2; delete both if not needed.
- [x] App Store Connect: privacy policy, support and marketing URLs -> ripwildcard.com (2026-11-12; they were empty before).
- [x] Google consent screen (wildcard-514220): home/privacy/terms + authorized domain -> ripwildcard.com (2026-11-12). Branding still "needs to be verified" (was already pending): needs ripwildcard.com verified in Search Console by the project owner, then "Verify branding".
- [x] iOS `Links.site` -> https://ripwildcard.com (build 5).

## Sign-in: finish and verify

- [ ] **Phone test.** Plug in the iPhone, install the build, sign in with Apple and with Google against the API on the Mac. Then delete the account and confirm WildCard is gone from Settings → Apple Account → Sign in with Apple.
- [ ] **Support mailbox.** Fixed 2026-11-12: the site now lists support@ripwildcard.com, forwarded by Cloudflare Email Routing to ripswildcard@gmail.com. (Old note: the legal pages listed `support@wildcard.akashsathish.com`, which received no mail.) Add a forward in Cloudflare → Email Routing → Routing rules, or pick another address and update `apps/site` (then redeploy).
- [ ] **Back up the Apple key.** `~/.config/wildcard/AuthKey_5T8SY7L7BF.p8` (copy in Downloads). Apple will not let it be downloaded again.

## Production server

- [ ] **Railway account** (paid). Sign up and log in in Chrome.
- [ ] **Resend account.** Sign up and log in in Chrome.
- [ ] Deploy the API to Railway with Postgres (`Dockerfile`, `railway.json`; the Docker build has never been run). Set the production env vars listed in the README, then seed once.
- [ ] Point `wildcard-api.akashsathish.com` at Railway through Cloudflare (proxied).
- [ ] Cloudflare: turn on "Add visitor location headers" and add a Transform Rule that sets `X-Origin-Secret` to `ORIGIN_SECRET`.
- [ ] Resend: verify the sender domain (DNS records in Cloudflare), set `EMAIL_FROM`.
- [ ] Apple Developer → Services → Sign in with Apple for Email Communication: register the sender domain and address, so codes reach Hide My Email users.
- [ ] Apple Developer → App ID → Sign in with Apple: set the server-to-server notification URL to `https://api.ripwildcard.com/auth/apple/notifications` (replace any `wildcard-api.akashsathish.com` URL there; that host no longer serves the API).
- [ ] Release build on the iPhone against production: Apple, Google, email code, reviewer account, delete account.

## Legal

- [ ] Name the operator (company or person) in the privacy policy and terms.
- [ ] Lawyer review of the privacy policy and terms. They are drafts and already public at https://ripwildcard.com.
- [ ] Decide whether your personal Gmail should stay as the support email on Google's consent screen.

## Still blocks App Review (outside sign-in)

- [ ] Legal opinion on paid random pulls with cash sell-back (guidelines 5.3 and 3.1.1, state law).
- [ ] Licensed bottle photos; the current ones are dev placeholders excluded from Release. They now also show on the pack boxes (best bottle on the front), the Collection dresser and the How it works vault; Release falls back to the seal-only box and drawn bottles.
- [ ] Live payments (Coinflow: card + Apple Pay through its hosted checkout). Built against Coinflow's docs, not yet run against their sandbox; what's left is in **[TODO-payments.md](TODO-payments.md)** (account, keys, webhook, sandbox E2E, phone tests).
- [ ] Identity verification (KYC). Sign-up no longer asks for the legal name or birthday: collect them here, before the first withdrawal (`PUT /me/profile` still exists for it).
- [ ] Shipping and withdrawals.
- [ ] Authenticity receipt promised in "How it works".
- [ ] Forgot-password flow.
- [ ] App Store Connect: privacy labels, review notes with the reviewer login. (Privacy policy URL set 2026-11-12.)

## Company and Apple account

- [x] Form the company: Delaware C corp, filed 2026-11-11 (Clerky).
- [ ] **83(b) elections** for every founder stock grant, within 30 days of the grant. Hard deadline, no exceptions.
- [ ] Founder stock with vesting (Akash, Robby), bylaws, board consent, IP assignment (Clerky's package).
- [ ] EIN (free, irs.gov) once Delaware confirms.
- [ ] Register in NC as an out-of-state corp (Certificate of Authority, ~$250; needs a Delaware certificate of good standing).
- [ ] Business bank account (needs the certificate and EIN).
- [ ] Anna's equity (3-5%, 4-year vest, 1-year cliff): board approval, restricted stock or options; her own 83(b) if restricted stock.
- [ ] Delaware franchise tax + annual report every March 1; file with the "assumed par value capital" method or the bill looks huge.
- [ ] Name the company in the privacy policy and terms (see Legal), then redeploy `apps/site`.
- [ ] D-U-N-S number through Apple's lookup tool (free; up to 5 business days, then ~2 for Apple to see it).
- [ ] After the Apple renewal goes through, ask Apple Developer Support to convert the individual membership to an organization (no extra fee listed). MailSentry moves to the company too. Ask whether the team id stays the same: if it does, the "Switching Apple Developer accounts" section below isn't needed.

## Design pass of 2026-11-09 (Collection, packs, How it works)

- [x] **Commit.** Done 2026-11-10 (`cb014b7` server Stripe, `6708227` iOS checkpoint).
- [ ] **Redeploy the site.** `apps/site` now says "collection" instead of "vault"; the live site still says "vault". `cd apps/site && npx -y wrangler@4.40.0 pages deploy . --project-name wildcard --branch main`
- [ ] Legal check of the new explainer line "Real bottles, chance to win big on every pull." (goes with the legal opinion above).
- [ ] Real iPhone pass: shelf carousel swipe and haptics, pack page tilt light, collection shelves scroll, the looping vault on How it works.
- [ ] Reduce Motion pass: shelf carousel, collection shelves, How it works vault.
- [ ] Collection with a big collection: `DEMO_SEED_PULLS=200`, scroll end to end, watch memory (fallback: downsample in `ImagePipeline`).
- [ ] Collection: selling a bottle shifts the bottles after it along the shelves (positions aren't saved). Decide if that's fine.
- [x] Profile: "Home address" opens an editor but has no arrow. Now "Shipping address", with the arrow (11/10).
- [ ] `apps/ios/scripts/sweep.sh` still uses removed rip stages (`sealed`, `tearing`, `building`, `revealed`); update it to `decision|sold|vaulted|error`.

## Switching Apple Developer accounts (planned)

Checklist (team id, bundle id, Google iOS client, Sign in with Apple key) is in [TODO-payments.md §5](TODO-payments.md#5-switching-apple-developer-accounts-planned).

## Once-over of 2026-11-10: still open

Fixed that day: fake payments refused in production, email-code brute force, per-IP sign-in limits,
deposits landing after account deletion (cancel + refund), address required for money routes, DB lock
timeouts (503 BUSY), purchase retry key on unreadable responses, Release "Test mode" line, privacy
manifest, version/build from project.yml, offline launch screen, session expiry, foreground balance refresh,
"Insured" claims removed.

- [ ] **Git remote.** There is none. Create a private GitHub repo and push, so the work lives somewhere besides this Mac.
- [ ] `/vault` and `/pulls` send each pull's full pool snapshot (~25 KB each; ~7 MB for 300 bottles), decoded on the main thread. Drop `poolSnapshot` from list views, serve it from the pull's fairness endpoint.
- [ ] Closing the rip while the purchase is in flight cancels the request; the server may have bought it. Own the purchase Task in the model, refresh balance and collection after close.
- [ ] Sell offer goes stale after its step-down (first Sell fails with PRICE_CHANGED). Re-fetch the pull at `nextChangeAt`.
- [ ] Production seed: the review account's $1,000 goes through the fake provider (no processor ever charged it) and would be withdrawable once withdrawals ship. Fund it with a promo grant account, and block withdrawals for it.
- [ ] Coinflow 3-D Secure and bank redirects happen inside the checkout web view; check them in the sandbox (subtotals ending in 98/97/96).
- [ ] Coinflow webhook key roll: only one `COINFLOW_WEBHOOK_KEY` is accepted, so rotating it can reject good events in between.
- [ ] `DELETE /me` needs no re-auth (a stolen token can wipe balance and collection).
- [ ] Dockerfile `sh -c ... pnpm ... start`: SIGTERM may not reach node; Drizzle migrator has no lock if two replicas boot.
- [ ] Bottle photos aren't downsampled; image cache caps count, not bytes.
- [ ] "Open another" has no double-tap guard.
- [ ] Rate limits are in memory: fine for one API instance, move to Redis before scaling out.
- [ ] VoiceOver: announce the pull when the vault opens; Sell label should include the countdown.

Product (weak or unappealing), biggest first:
- [ ] Show the sell-back rule (100% for 2 min, 90% to 24 h, then 80%) and expected value on the pack page, before paying. Needs the policy in the pack detail response.
- [ ] Collection total is market value, but the offer is based on value at pull; lead with what they'd get.
- [ ] No share card, no recent big pulls, no notification before the offer drops, no multi-open, no chase bottle with odds on the shelf.
- [ ] Wallet rows say only "Pack purchase"/"Sell-back"; add pack/bottle names, tap through to the pull, overall gain/loss.
- [ ] Collection: sort, filter, list view; empty state needs a button to the packs.
- [ ] Odds: per-bottle chance on each row; define Uncommon and Common.
- [ ] Provable Odds screen leads with seeds and HMAC; put the 3 plain steps first, add "Verify this pull" on the pull sheet.
- [ ] Settings (sound switch exists in code but isn't reachable) and an in-app Contact support.
- [ ] Dead buttons: Ship · Soon (twice), Withdraw, Restocking have no ETA or "notify me".
- [ ] Deposit presets ($25/50/100/250) don't fit pack prices ($15, $500): offer "Add $X to open this pack".
