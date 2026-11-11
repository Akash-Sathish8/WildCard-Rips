# WildCard to-do

Open items after the sign-in work of 2026-11-09 (commits `50b03aa`, `a0d00c9` on `feat/onboarding`).

## TestFlight (demo build)

App Store Connect app **"WildCard Rips"** (id 6833111378; "WildCard" was taken), bundle `dev.akash.Rip`, SKU `wildcard-ios`.
Internal group "WildCard team" with automatic distribution. Build 1.0 (1) uploaded 2026-11-10.

The **Beta** configuration (what Archive builds) runs the in-app mock server: fake money, $1,000 start, email code
autofills, placeholder photos included, everything resets on a cold launch. Release stays live-only.
Internal testers only: the photos are unlicensed, and external testing needs Beta App Review.

To upload a new build: bump `CURRENT_PROJECT_VERSION` in `apps/ios/project.yml`, then
```
cd apps/ios && xcodegen generate
xcodebuild -project Rip.xcodeproj -scheme Rip -configuration Beta -destination 'generic/platform=iOS' \
  -derivedDataPath build-archive -archivePath build/WildCard-Beta-<n>.xcarchive -allowProvisioningUpdates archive
xcodebuild -exportArchive -archivePath build/WildCard-Beta-<n>.xcarchive -exportPath build/export \
  -exportOptionsPlist ExportOptions.plist -allowProvisioningUpdates
```
ExportOptions.plist: `method app-store-connect`, `destination upload`, `teamID 6LUH3937N2`, `signingStyle automatic`.
Add testers: App Store Connect → Users and Access → invite their Apple ID (no developer account needed), then add them to the group.
Once the API is deployed, switch Beta to live (drop `RIP_API_MODE: mock`) or archive Release.

## TestFlight 1.0 feedback (Robby, 2026-11-10)

Built on `feat/onboarding`, build 1.0 (4), not uploaded yet. Plan and decisions: [docs/plans/testflight-1.0-feedback.md](docs/plans/testflight-1.0-feedback.md).

- [ ] **Upload build 4** (TestFlight section above) and ask Robby to re-test.
- [ ] **Retail prices.** Fill `retail_cents` in `docs/catalog-prices.csv` (MSRP, whole cents), run `python3 tools/catalog/prices.py apply`, reseed. Until then the app still shows FragranceNet's price. `cost_cents` is prefilled from FragranceNet; correct it when you buy for less.
- [ ] **Lawyer:** age is now a self-attested switch ("I'm 18 or older and agree to the Terms") instead of a birthday; ID verification checks it at the first withdrawal. Confirm that's enough until KYC.
- [ ] **Lawyer, withdrawals:** Robby's proposal "deposits must be spent before withdrawing" (and Withdraw kept away from Add funds, done). Also the stolen-card control (stolen card → top up → rip → sell back → withdraw). Not built.
- [ ] **Reports have no admin screen.** `POST /users/:username/report` writes an audit row (`user.reported`) and a `USER_REPORTED` alert. Someone has to read them and act (rename or block a username by hand in the DB). App Review expects a working report path for user-generated content (guideline 1.2).
- [ ] **Profile pictures: skipped.** They're user-generated images: need moderation, reporting and blocking first (guideline 1.2).
- [ ] **Haptics on Robby's phone.** The vault, count-up, keep and sell already had haptics; build 4 adds a Haptics switch in Profile. If he still feels nothing, check Settings → Sounds & Haptics → System Haptics.
- [ ] **When shipping opens:** set `Shipping.isOpen = true` (`Features/Shipping/ShippingGate.swift`) and start the shipment in the `shippingAddressPrompt` closures (Collection item sheet, rip decision panel). The street address is asked there the first time.

## Sign-in: finish and verify

- [ ] **Phone test.** Plug in the iPhone, install the build, sign in with Apple and with Google against the API on the Mac. Then delete the account and confirm WildCard is gone from Settings → Apple Account → Sign in with Apple.
- [ ] **Support mailbox.** The legal pages list `support@wildcard.akashsathish.com`, which receives no mail yet. Add a forward in Cloudflare → Email Routing → Routing rules, or pick another address and update `apps/site` (then redeploy).
- [ ] **Back up the Apple key.** `~/.config/wildcard/AuthKey_5T8SY7L7BF.p8` (copy in Downloads). Apple will not let it be downloaded again.

## Production server

- [ ] **Railway account** (paid). Sign up and log in in Chrome.
- [ ] **Resend account.** Sign up and log in in Chrome.
- [ ] Deploy the API to Railway with Postgres (`Dockerfile`, `railway.json`; the Docker build has never been run). Set the production env vars listed in the README, then seed once.
- [ ] Point `wildcard-api.akashsathish.com` at Railway through Cloudflare (proxied).
- [ ] Cloudflare: turn on "Add visitor location headers" and add a Transform Rule that sets `X-Origin-Secret` to `ORIGIN_SECRET`.
- [ ] Resend: verify the sender domain (DNS records in Cloudflare), set `EMAIL_FROM`.
- [ ] Apple Developer → Services → Sign in with Apple for Email Communication: register the sender domain and address, so codes reach Hide My Email users.
- [ ] Apple Developer → App ID → Sign in with Apple: set the server-to-server notification URL to `https://wildcard-api.akashsathish.com/auth/apple/notifications`.
- [ ] Release build on the iPhone against production: Apple, Google, email code, reviewer account, delete account.

## Legal

- [ ] Name the operator (company or person) in the privacy policy and terms.
- [ ] Lawyer review of the privacy policy and terms. They are drafts and already public at https://wildcard.akashsathish.com.
- [ ] Decide whether your personal Gmail should stay as the support email on Google's consent screen.

## Still blocks App Review (outside sign-in)

- [ ] Legal opinion on paid random pulls with cash sell-back (guidelines 5.3 and 3.1.1, state law).
- [ ] Licensed bottle photos; the current ones are dev placeholders excluded from Release. They now also show on the pack boxes (best bottle on the front), the Collection dresser and the How it works vault; Release falls back to the seal-only box and drawn bottles.
- [ ] Live payments (Stripe + Apple Pay). Built and tested in test mode; what's left is in **[TODO-payments.md](TODO-payments.md)** (Stripe's written OK, live account, webhook, disputes, phone tests).
- [ ] Identity verification (KYC). Sign-up no longer asks for the legal name or birthday: collect them here, before the first withdrawal (`PUT /me/profile` still exists for it).
- [ ] Shipping and withdrawals.
- [ ] Authenticity receipt promised in "How it works".
- [ ] Forgot-password flow.
- [ ] App Store Connect: privacy labels, review notes with the reviewer login, privacy policy URL.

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

Checklist (team id, bundle id, Google iOS client, Apple Pay merchant id and certificate, Sign in with Apple key) is in [TODO-payments.md §5](TODO-payments.md#5-switching-apple-developer-accounts-planned).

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
- [ ] Production seed: the review account's $1,000 goes through the fake provider (Stripe owes money it never charged) and would be withdrawable once withdrawals ship. Fund it with a promo grant account, and block withdrawals for it.
- [ ] Stripe 3-D Secure / redirect methods: no `returnURL` or URL callback for PaymentSheet.
- [ ] Stripe signature header: only the last `v1=` is checked; a webhook secret roll can reject good events.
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
