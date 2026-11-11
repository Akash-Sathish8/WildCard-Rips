# WildCard payments to-do (Stripe + Apple Pay)

Everything about adding money: what was decided, what's built, accounts and IDs, how to test, and what's left. Last updated 2026-11-09. Work is on `feat/onboarding` (uncommitted).

---

## 1. Before taking real money (blockers)

- [ ] **Get Stripe's OK in writing.** Stripe's prohibited list (updated 2026-09-22) includes "Games of chance including … sweepstakes and contests" and "Payments of an entry or player fee that promise the entrant or player will win a prize of value." A paid random pull with an instant cash sell-back can be read that way. Going live without a yes risks the account being closed with funds held. Arguments for WildCard: every pack always delivers a real bottle (no losing outcome), and the balance is store credit issued by WildCard itself (Stripe only restricts stored value "issued by anyone other than the seller"). Draft to send from the Stripe dashboard (Help → Contact support):
  > We run WildCard, an iOS app that sells sealed mystery fragrance gift boxes ($15 to $500). Every box contains a real, authenticated bottle shipped to the buyer or held for them. Odds for each box are shown before purchase. After opening, the buyer can keep the bottle (we ship it) or sell it back to us for a published share of its market value, credited to their WildCard balance. Customers pay by card and Apple Pay through PaymentIntents to top up that balance, which can only be spent on WildCard. Can Stripe process payments for this business model? If parts of it need changes or prior approval, which ones?
- [ ] **If Stripe says no:** use a processor that works with pack-rip businesses, behind the same `PaymentsProvider` interface (only a new provider class in `apps/api/src/providers.ts`). Candidates: Coinflow (bundles payouts to users, takes chargeback liability, says Courtyard is a customer; its comparison article is self-promotional), PaymentCloud, PayKings (interchange-plus, no setup fee, ~24 h approval), Soar Payments, RoxPay. None publish prices; expect a sales call, a business entity, and possibly a rolling reserve.
- [ ] **Counsel's opinion** (already on `TODO.md`). Should cover Apple 5.3, Stripe's prohibited list, state law, and whether paying out cash from a balance that was funded by deposits counts as money transmission (Stripe prohibits peer-to-peer money transmission and restricts money services businesses).
- [ ] **Activate the live Stripe account.** Business details, legal entity, bank account. The Delaware C corp (filed 2026-11-11) and EIN from `TODO.md` → "Company and Apple account" come first, so the account is in the company's name. Then:
  - [ ] put the live keys (`sk_live_…`, `pk_live_…`) in Railway's env (the API refuses to start if the two keys are from different modes);
  - [ ] make sure the live account has the Apple Pay certificate (sandbox settings are separate; if missing, see "Apple Pay certificate" in §6);
  - [ ] create the live webhook endpoint (§2).
- [ ] **Disputes.** Handle `charge.dispute.created`: freeze the user's buying and selling, claw the disputed amount back from the balance, and raise an alert. Each dispute costs $15, plus $15 to contest it (refunded if you win).
- [ ] **Refunds you issue in the Stripe dashboard.** `charge.refunded` isn't handled, so a refunded deposit stays spendable. Until it is, don't refund from the dashboard; or debit the balance by hand first. Needs a receivable account for when the user has already spent it (the ledger forbids negative user balances). Same plumbing as disputes.
- [ ] **Decide on Link and Bank.** Stripe's sheet currently shows Apple Pay, Link (Stripe's saved-card button), Card, and Bank (Stripe's instant bank payments, 2.6% + 30¢). Turn off what you don't want in Dashboard → Settings → Payment methods.
- [ ] **Remove the "Test mode. No real card is charged." line** in `DepositSheet` (`apps/ios/Rip/Features/Wallet/WalletView.swift`). Alternative: show it only when the publishable key starts with `pk_test_`.

## 2. Production wiring (after the API is on Railway)

- [ ] Railway env: `PAYMENTS_PROVIDER=stripe`, `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` (the endpoint's `whsec_…` from the Dashboard, **not** the `stripe listen` one).
- [ ] Stripe Dashboard → Developers → Webhooks → add endpoint `https://wildcard-api.akashsathish.com/webhooks/stripe` with events `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`. Do this in the sandbox first (test keys on a staging deploy), then on the live account.
- [ ] Cloudflare: Stripe's webhook calls go through Cloudflare like any other request, so the origin-secret Transform Rule covers them. Check that Bot Fight Mode or WAF rules don't challenge Stripe; it can't solve challenges. Verify by sending a test event from the Dashboard and checking that it got a 200.
- [ ] Release build on the iPhone against production: Add funds with a card and with Apple Pay.

## 3. Phone and app checks not done yet

- [ ] **Apple Pay on a real iPhone** in test mode (the sandbox doesn't charge real cards in Apple Pay). Only cards have been paid end to end so far; Apple Pay has been set up but not used.
- [ ] **3D Secure card in the app:** `4000 0027 6000 3184` should show the bank check, then credit. Only tested on the server.
- [ ] **Light mode** of Stripe's sheet. Only dark was checked (`CardPayment.swift` maps the app's colors).
- [ ] The "Paid. Your balance will update shortly." fallback after ~20 s without a webhook. Not exercised.

## 4. Related work that touches payments

- [ ] **Withdrawals and KYC.** Main fraud loop to close: stolen card → top up → rip → sell back → withdraw. Options: hold cash-outs until deposits have cleared, send money back to the original card where possible, verify identity before the first cash-out. Costs: Stripe Identity about $1.50 per ID + selfie check (check current pricing); payouts are free on the standard schedule, instant payouts 1.5% (50¢ minimum), debit-card payouts 0.75% + $1.50, ACH payouts after the first 50 a month $0.50 next-day / $1 same-day, real-time payments $2.50.
- [ ] **Bank top-ups (ACH), later.** Cheapest for big amounts (0.8%, $5 cap; $1.50 per instant bank link). Money takes ~4 business days and can be reversed for up to 60 days, so those deposits should only become spendable after they clear. `allowsDelayedPaymentMethods` is `false` in `CardPayment.swift` today.
- [ ] **Saved cards**, later: a Stripe Customer per user plus a CustomerSession, so returning users don't retype cards.
- [ ] **Receipts:** Stripe can email a receipt for each successful payment (Dashboard → Settings → Customer emails). Decide on or off.
- [ ] **Optional review** against Stripe's best practices. The Stripe plugin is installed; connecting Stripe's MCP server needs you to sign in when prompted.

## 5. Switching Apple Developer accounts (planned)

Everything here is tied to the current team (6LUH3937N2). Before launch there are no real users, so this is setup only.

**May not be needed:** `TODO.md` → "Company and Apple account" plans to ask Apple to convert the individual membership to an organization. If the team ID stays the same, none of this section applies. The merchant ID, certificate and App ID just carry over.

- [ ] `DEVELOPMENT_TEAM` in `apps/ios/project.yml`.
- [ ] **Bundle ID** `dev.akash.Rip` belongs to the current team and can only live in one team. Either register a new bundle ID in the new team, or create the app in App Store Connect and use its app transfer. A new bundle ID also means a new Google iOS OAuth client (`GOOGLE_IOS_CLIENT_ID` / `GOOGLE_REVERSED_CLIENT_ID` in project.yml, `GOOGLE_IOS_CLIENT_ID` on the API) and `APPLE_BUNDLE_ID` on the API.
- [ ] **Apple Pay:** register a merchant ID in the new team and make a new certificate (§6), upload it to Stripe (Stripe keeps several), enable Apple Pay on the new App ID with that merchant ID, and set `APPLE_MERCHANT_ID` in project.yml. Then revoke the old certificate in Apple Developer and delete it in Stripe.
- [ ] **Sign in with Apple:** new key in the new team (`APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` on the API), the server-to-server notification URL, and the email relay sender registration. Apple user IDs are per team, so test accounts made with Apple under the old team will look like new users. After launch this would need Apple's user migration (part of app transfer).
- [ ] Device build with `-allowProvisioningUpdates`, then the phone tests (sign-in, Add funds with Apple Pay).

## 6. How things are set up now

### Decision
- **Stripe's payment sheet in the app** (Apple Pay + cards), not Apple in-app purchase. Guideline 3.1.3(e): physical goods or services consumed outside the app must use payment methods other than in-app purchase (e.g. Apple Pay), so Apple takes no cut. Guideline 5.3.3: in-app purchase can't be used to buy credit or currency for real-money gaming. Guideline 5.3.4 covers licensing and geo-restriction for real-money gaming; that's for counsel. Guideline 3.1.1 requires odds to be shown before buying randomized virtual items; the pack page shows odds.
- **Top-up wallet** (add money, then buy packs from the balance), so the fixed 30¢ is paid once per top-up instead of on every pack.

### Fees (Stripe US list prices, checked 2026-11-09)

| Top-up | Card / Apple Pay (2.9% + 30¢) | Bank ACH (0.8%, $5 cap) |
|---|---|---|
| $15 | $0.74 (4.9%) | $0.12 |
| $25 | $1.03 (4.1%) | $0.20 |
| $100 | $3.20 (3.2%) | $0.80 |
| $500 | $14.80 (3.0%) | $4.00 |

Extra: +0.5% manually entered cards, +1.5% international cards, +1% currency conversion. Instant bank payments 2.6% + 30¢.

### Accounts and IDs
- **Stripe:** sandbox **Wildcard Rips** (`acct_1Ua5ZR1CK1Js6UsH`), on the Google account you picked when you switched. The older sandbox "New business sandbox" (`acct_1TGs94BJbhiRrGiv`) is unused and only held test payments; close it or ignore it. The Stripe CLI is installed via Homebrew (`stripe`).
- **Keys:** test keys and the local `stripe listen` webhook secret are in `~/rip-platform/.env` (gitignored). `PAYMENTS_PROVIDER` is still `fake` there; set it to `stripe` to use them.
- **Apple** (team 6LUH3937N2):
  - merchant ID `merchant.dev.akash.Rip`, named "WildCard Apple Pay" (Apple's form adds the `merchant.` prefix itself);
  - Apple Pay Payment Processing certificate, Active, expires **2028-12-08** (renew before then: new certificate from a new Stripe CSR);
  - Apple Pay enabled on App ID `dev.akash.Rip`;
  - Stripe's CSR and `apple_pay.cer` are in `~/Downloads`. Neither is secret; the private key stays with Stripe.
  - Not accepted: the Apple Pay *web* merchant terms banner. It's only needed for Apple Pay on websites.
- **Apple Pay certificate steps** (renewal, live account, or new team):
  1. Stripe → Settings → Payment methods → Apple Pay → iOS certificates → Add new application → download the CSR.
  2. Apple Developer → Identifiers → Merchant IDs → the merchant ID → Apple Pay Payment Processing Certificate → Create Certificate → "China mainland only?" No → upload the CSR → download the `.cer`.
  3. Back in Stripe, upload the `.cer` and Submit.

### Code
- **Server:**
  - `packages/core/src/payments/deposits.ts`: `PaymentsProvider` (with `publishableKey` and `resumePayment`), `startDeposit`, `settleDeposit`, `failDeposit`. Deposits must be $10 to $10,000; $10 keeps the fixed 30¢ near 3%.
  - `apps/api/src/providers.ts`: `stripePayments(secretKey, publishableKey)` creates PaymentIntents over REST, and `resumePayment` re-reads an open intent's client secret. Also `verifyStripeSignature`.
  - `apps/api/src/env.ts`: all three Stripe vars are required in stripe mode, and the two keys must be from the same mode.
  - `apps/api/src/routes.ts`:
    - `POST /wallet/deposit` returns `clientSecret` + `publishableKey` while a payment is open; the same idempotency key resumes the same payment.
    - `GET /wallet/deposits/:id` is what the app checks after paying.
    - `POST /webhooks/stripe`, described below.
- **Webhook rules:**
  - credits only an exact amount and USD match; otherwise it raises a critical `DEPOSIT_AMOUNT_MISMATCH` alert and credits nothing;
  - `payment_failed` keeps the deposit pending and records the reason, because a retry on the same intent can still succeed;
  - `canceled` fails the deposit for good;
  - replays are no-ops.
- **iOS:**
  - `apps/ios/Rip/Features/Wallet/CardPayment.swift`: builds the PaymentSheet, Apple Pay config, and WildCard colors.
  - `WalletView.swift` `DepositSheet`: presents the sheet, then checks until the balance is credited (~20 s).
  - Stripe SDK via SPM: `stripe-ios-spm` 26.16.x, product `StripePaymentSheet`.
  - `APPLE_MERCHANT_ID` in `project.yml` feeds both `Rip.entitlements` and Info.plist `AppleMerchantID`.
- **Docs:** `docs/api-contract.md`, README "Payments".

### Tests
- **Server:** `apps/api/test/stripe-webhook.test.ts` (11 tests: pending + secret, resume, status endpoint, $10 floor, bad signature, settle once, amount/currency mismatch, decline then retry, cancel, unknown intent, ledger balanced). Run `pnpm -w test`.
- **iOS:** `RipUITests/CardDepositUITests` pays $25 with 4242 in Stripe's sheet and checks the Wallet. It skips unless `TEST_RUNNER_RIP_E2E_API_BASE_URL` is set.
- **Real Stripe from the command line:** `tools/payments/stripe_e2e.py` (card, decline + retry, cancel, $5 rejected).

### Run it locally
```sh
# 1. API in Stripe mode (port 4001 here; an older dev server may be holding 4000)
cd ~/rip-platform/apps/api && PAYMENTS_PROVIDER=stripe API_PORT=4001 pnpm start
# 2. Forward Stripe's events to it (the secret it uses is already in .env)
stripe listen --api-key "$(grep ^STRIPE_SECRET_KEY= ~/rip-platform/.env | cut -d= -f2-)" \
  --events payment_intent.succeeded,payment_intent.payment_failed,payment_intent.canceled \
  --forward-to localhost:4001/webhooks/stripe
# 3a. Server checks against real Stripe
python3 -I ~/rip-platform/tools/payments/stripe_e2e.py http://localhost:4001
# 3b. App check in the simulator
cd ~/rip-platform/apps/ios && TEST_RUNNER_RIP_E2E_API_BASE_URL=http://localhost:4001 xcodebuild test \
  -project Rip.xcodeproj -scheme Rip -destination 'platform=iOS Simulator,id=C10B9FB0-3DCD-4B7A-BB0C-6D89833D4C5E' \
  -derivedDataPath build -clonedSourcePackagesDirPath build/SourcePackages -only-testing:RipUITests/CardDepositUITests
```
To try it by hand: run the app with `RIP_API_MODE=live RIP_API_BASE_URL=http://localhost:4001`, sign in with `user` / `pwd` (Debug only), then Wallet → Add funds.

**Test cards:**
- `4242 4242 4242 4242`: succeeds
- `4000 0000 0000 0002`: declined
- `4000 0027 6000 3184`: 3D Secure

Use any future expiry, any CVC, and any ZIP.

### Gotchas found along the way
- Stripe's SwiftUI `.paymentSheet(isPresented:)` only opens on a false → true change *after* it's on screen. `DepositSheet` flips the flag in `.onAppear` and gives each new sheet a fresh presenter with `.id(ObjectIdentifier(sheet))`.
- `PaymentSheet.Appearance.sheetCornerRadius` is SPI (not public) in 26.16.
- iOS shows a "Save Password?" prompt after the dev login that covers the tab bar; the UI test dismisses it.
- Build into `-derivedDataPath build`; the screenshot scripts read `build/Build/Products`.

### Sources
- [Stripe pricing](https://stripe.com/pricing)
- [Stripe prohibited and restricted businesses](https://stripe.com/legal/restricted-businesses)
- [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [Coinflow: payment providers for pack ripping](https://coinflow.cash/blog/best-payment-providers-for-online-pack-ripping/) (vendor-written)
