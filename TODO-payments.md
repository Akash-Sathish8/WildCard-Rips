# WildCard payments to-do (Coinflow)

> 2026-11-15: back on Coinflow after Whop suspended the account for a prohibited business category. The Whop integration is in git (commit d1aa457 on feat/whop-payments). The underwriting packet for Coinflow's sales call is the Claude doc "WildCard: Coinflow underwriting packet".

Everything about money in and out: what was decided, what's built, accounts, how to test, and what's left. **Switched from Stripe to Coinflow on 2026-11-12.** Stripe's restricted list prohibits "entry or player fee that promise ... prize of value"; Coinflow works with pack-rip businesses (it names Courtyard as a customer).

The code follows Coinflow's docs (docs.coinflow.cash, read 2026-11-12) but **has not run against Coinflow yet**: there is no merchant account. Server tests mock Coinflow's HTTP API and webhooks.


## Altitude USDC (built 2026-11-24; the launch path now)

Money in: players send **USDC on Solana** to Wildcard Inc.'s Altitude account (Account 1). Money out: we send USDC (or a bank transfer) by hand from Altitude. Nothing in the code can move money.

| | |
|---|---|
| Altitude owner (what players see) | `RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu` (a Squads vault: off-curve) |
| Its USDC token account (what the watcher reads) | `EURU1frrsam7reAP6ugpAgEakri9YTMVzkiEEJ3Cw7TX` |
| Mint | Circle USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| Pinned in | `packages/core/src/payments/solana.ts`, `apps/api/deploy/wrangler.jsonc`, `apps/web/src/lib/usdc.ts`, `apps/ios/Rip/Features/Wallet/UsdcDeposit.swift` (the API won't start, and the apps won't show it, if they differ) |
| Never use | Altitude's other networks (Arbitrum, Base, …: separate bridged addresses), its USD/ACH details for pack money (Bridge AUP) |

**How a deposit works.** Add funds → USDC → $50 → the API makes a deposit for a unique exact amount (e.g. 50.37: the dollar above the request plus 1–99 cents, never .00, reserved 72 h) and shows the address. The watcher (`apps/api/src/usdc-watcher.ts`, in the API container: every 10 s while a USDC deposit is open, 60 s otherwise, plus every cron tick) reads every transaction on the token account at *finalized* commitment, records it in `chain_transfers` first, then credits it through `creditDepositPayment` (signature = payment id, exact amount, once) only if it is: Circle's USDC, a whole number of cents, from a sender not in `USDC_IGNORE_SENDERS`, and the exact amount of exactly one open deposit made in the 72 h before it. Anything else is `unmatched` and emails `USDC_UNMATCHED`. "I've sent it" makes the server look right away. A player can have 5 USDC deposits open at once (each reserves an amount; amounts are never limited). Credited money counts as unplayed (must be ripped before it can be withdrawn), like card deposits.

**Linked wallets (no exact amount).** A player with a self-custody wallet (Phantom, Solflare, …) links it once from Add funds by signing a message (`/link-wallet`); after that any amount sent from it is credited to them. Cash App / exchange senders can't sign, so they keep the exact amount. Ops: a transfer from a linked wallet that is also another player's exact open amount, or has more than one sender, or is over $2,500, arrives as `USDC_UNMATCHED` like any other.

**Ops** (`OPS_URL=https://api.ripwildcard.com OPS_SECRET=… pnpm --filter @rip/api ops …`: the command runs inside the API, the database's only writer; `SOLANA_RPC_URL` optional, else the public RPC):
- `usdc:status`, `usdc:list [unmatched|all|<status>]`, `usdc:reconcile` (read-only from ops: it never credits; on-chain balance = recorded in − out; credited deposits = matched transfers; no USDC in another token account of ours). It also runs daily in the tick and emails `USDC_RECONCILE_MISMATCH`.
- Unmatched transfer (wrong amount, late, no deposit): find the player (support email, the amount they were shown), then `usdc:credit <signature> <email>` (credits exactly what arrived, once). Not a player's money (ours, a test): `usdc:ignore <signature> <reason>`. Sending it back: Altitude → Account 1 → Pay → USDC on Solana to the address the player gives you (Cash App's sending address is Cash App's, not theirs), then `usdc:refunded <signature> <refund signature>` (checked on-chain: same amount, out of our account, never a withdrawal payout, one refund per transfer; add `--to-other-address` when it went to an address the player gave you).
- Withdrawal in USDC: `wd:list` shows it with the address it was requested to. Altitude → Account 1 → Pay → USDC on **Solana** → that address → exactly the amount. Then `wd:pay <id> <signature>`: refused unless the transaction is finalized, came out of our account, and sent exactly that amount to exactly that address (always pay from Altitude Account 1). Bank withdrawals: `wd:pay <id> <bank reference>` as before.
- Alerts that matter: `USDC_UNMATCHED`, `USDC_WATCHER_STALLED` (no pass for 5 min: deposits aren't being credited; check Helius), `USDC_ACCOUNT_WARNING` (USDC landed in another account of ours, or a fake token arrived), `USDC_SENT` (money left the account: link it with `wd:pay` if it paid a withdrawal), `DEPOSIT_REFUND_FAILED` (money for a deleted account: send it back by hand).

**Launch (in order).**
1. The database is D1 since 2026-11-25 (Neon's free quota ran out on 11/24). Time Travel keeps 30 days; `ops db:verify` compares D1 with the API's copy.
2. (Optional) Helius: without a key the API reads Solana's keyless public endpoints (`PUBLIC_SOLANA_RPCS`, with failover). To add one later: free account at helius.dev, rerun the script and paste the URL (stored as `SOLANA_RPC_URL` = Helius, then the public ones).
3. `tools/launch/usdc-on.sh`: checks the four pinned copies agree, asks for an RPC URL (Enter = public endpoints; a pasted one must answer as mainnet), flips `USDC_DEPOSITS`/`USDC_PAYOUTS` on, deploys (migration 0015 runs on boot), waits for `/health/usdc` ok on `EURU1frr…`.
4. `tools/deploy/web.sh` (web after the API). iOS: next TestFlight build.
5. Akash: $10 through the app from Cash App. **First transfer creates the token account.** If Cash App refuses the address (some wallets won't create a token account for a vault owner), set `USDC_DISPLAY=ata` (shows `EURU1frr…`), redeploy, retry.
6. `ops usdc:reconcile` → OK. Then a $10 USDC withdrawal to your own Cash App address → `wd:pay` → reconcile again.

**Coinflow later.** Ask Coinflow which wallet its settlements come from; set it in `USDC_IGNORE_SENDERS` (the API refuses `PAYMENTS_PROVIDER=coinflow` with USDC on until then); set Coinflow's settlement wallet to the Altitude owner above. Card and USDC then sit side by side in Add funds (`depositMethods`).

**Mainnet replay (no money):** `USDC_MAINNET_REPLAY=1 pnpm --filter @rip/api exec vitest run test/usdc-mainnet.test.ts` runs the real watcher on real recent USDC transfers into a Squads vault (off-curve, like ours) with deposits for those amounts. Run it after any change to the watcher or parser. It found on 11/24 that v1 transactions (Solana's 2026 format) were being refused by `getTransaction`; fixed (every version fetched; legacy/0/1 parsed, anything newer stops the watcher with an alert).

**Tested 2026-11-24.** Unit + API (fake chain): 22 USDC tests; parser on 3 real mainnet transactions (legacy transfer, Squads vault payout with lookup tables, failed v0). End to end on a local Solana validator with a test mint (no real value): vault-style (off-curve) receiving owner, deposit credited in 18 s, wrong amount not credited then credited once by ops, real payout verified by `wd:pay` (wrong amount refused), reconcile OK; web (Playwright, 3 sizes) and iOS (`RipUITests/UsdcDepositUITests`) credited from the chain. Read-only against the real Altitude address on mainnet: empty, reconcile OK.

**Counsel / risk (not code).** Money transmission (balances + USDC payouts), NC G.S. 14-306.4, Cash App/Coinbase user terms, refunds to exchange addresses, tax treatment of USDC receipts.

## 0. Launch path: NMI card deposits (PayKings) + manual withdrawals

Built on branch `feat/nmi-cards` (2026-11-15) so WildCard can launch before Coinflow underwrites. Deposits: NMI's Collect.js card fields in the Add funds sheet → single-use token → `POST /wallet/deposits/:id/pay` charges it (`apps/api/src/nmi.ts`) and credits the balance from the answer; NMI's `transaction.sale.success` webhook credits one whose answer was lost (`/webhooks/nmi`). Withdrawals: `PAYOUTS_PROVIDER=manual` (`apps/api/src/manual-payouts.ts`), ID checks `KYC_PROVIDER=manual` (`apps/api/src/kyc.ts`; unset follows `PAYOUTS_PROVIDER`). The first deposit collects the legal name, birthday and home address, so NMI gets the cardholder's name and address.

- [ ] **PayKings application** (the underwriting packet covers it). Disclose cash withdrawals. Get the reserve %, release schedule and termination fee in writing.
- [ ] **NMI sandbox** (free, self-serve: nmi.com → Developers → Explore Sandbox): security key, tokenization key, webhook signing key → a local API (`PAYMENTS_PROVIDER=nmi`, `PAYOUTS_PROVIDER=manual`). Test cards: 4111 1111 1111 1111 (exp 10/29); an amount under $1.00 declines (our minimum is $10, so test declines with an invalid card instead).
- [ ] **Live keys** from PayKings' NMI portal: `NMI_SECURITY_KEY`, `NMI_TOKENIZATION_KEY`, `NMI_WEBHOOK_SIGNING_KEY` as API secrets. If the gateway is white-labelled (not secure.nmi.com), set `NMI_GATEWAY_URL` and change the host in `apps/web/public/_headers`.
- [ ] **NMI webhook** (Settings > Webhooks) to `https://api.ripwildcard.com/webhooks/nmi`: `transaction.sale.success`, `transaction.refund.success`, `transaction.void.success`, `chargeback.batch.complete`.
- [ ] Not built yet: Apple Pay / Google Pay through Collect.js (enable in the NMI portal, then add the wallet fields), 3-D Secure (Gateway.js), and the iOS app (still Coinflow).
- **Manual ID checks:** a `KYC_REVIEW_REQUESTED` alert arrives by email. Ask the person for a photo ID, compare with `ops user:identity <email>`, then `ops user:kyc <email> verified` (or `rejected`).
- **Manual payouts:** a `WITHDRAWAL_REQUESTED` alert arrives. Get bank details by email (the app's Withdraw sheet sends people to support@), send the transfer from the company account, then `ops wd:pay <id> <reference>`. `ops wd:reject <id> <reason>` returns the money to the balance. Counsel to confirm paying users from the company account is fine.

---

## 1. Before taking real money (blockers)

- [ ] **Coinflow merchant account** in the Delaware C corp's name. Book the sales call (sales@coinflowlabs.app), go through underwriting, and sign the MSA. Fees aren't published: the site says "2.75% starting rate", and payout fees per speed are "defined in your MSA". Ask about rolling reserves.
- [ ] **Ask Coinflow these, in writing:**
  1. Does Apple Pay show inside our in-app web view (WKWebView) on the checkout link? Their docs only promise Safari 17+. If not, use the native route: our merchant ID plus a processing certificate made from Coinflow's CSR, and `POST /checkout/v2/apple-pay/{merchantId}` (see §4).
  2. Does the checkout `idempotencyKey` (we send `deposit:<id>`) still allow a retry after a **declined** card? We rely on it to stop double charges.
  3. The `endUserDeviceIpAddress` rule (the link only opens from that IP): what happens with IPv4/IPv6 differences, Wi-Fi ↔ cellular switches and iCloud Private Relay?
  4. Webhook auth: the docs give two schemes (the validation key in `Authorization`, or the `Coinflow-Signature` HMAC). We accept both. Confirm which one they send.
  5. The default `settlementType` for a USD-only merchant (we leave it unset).
  6. **Fees:** by default the customer pays the fees on top of the subtotal (`total = subtotal + fees`). Decide whether we absorb them (fee payer `merchant`, changed by Coinflow's team) or show them.
  7. Chargeback protection: price, and whether we need their native Fraud SDK (CocoaPods only, `x-device-id`). The hosted checkout collects its own signals.
  8. Payouts: whether production allows a bank account added by routing number, or only Plaid-linked ones (we use their hosted linking page, which uses Plaid).
- [ ] **Counsel's opinion** (already on `TODO.md`): Apple 5.3, state sweepstakes/gaming law, and whether paying cash out of a deposit-funded balance is money transmission. Coinflow's payouts may change that answer.
- [ ] **Dashboard setup:**
  - API key → `COINFLOW_API_KEY`; merchant ID → `COINFLOW_MERCHANT_ID`.
  - Developers → Webhooks → `https://wildcard-api.akashsathish.com/webhooks/coinflow` → generate the Webhook Validation Key → `COINFLOW_WEBHOOK_KEY`. Subscribe to: Settled, Card Payment Authorized, Card Payment Declined, Card Payment Suspected Fraud, Payment Pending Review, Card Payment Voided, Card Payment Chargeback Opened/Won/Lost, Refund, KYC Created/Success/Failure, Withdraw Pending/Success/Failure/On Hold/Unclaimed.
  - Allow-list the return URL `wildcardrips://coinflow/return` (dashboard → redirect URLs / frame ancestors).
  - Payment methods: card + Apple Pay. ACH is off on purpose (it clears days later and can be reversed).
- [ ] **Disputes:** `Card Payment Chargeback Opened` raises a critical alert. Nothing is clawed back automatically, so block the user (`ops user:block`) and debit by hand. Proper clawback needs a receivable account (the ledger forbids negative balances).
- [ ] **Refunds from the dashboard** of a credited deposit raise `CREDITED_DEPOSIT_REFUNDED`. The balance is NOT debited; do it by hand. Same plumbing as disputes.
- [ ] Remove the "Test mode. No real card is charged." line in `DepositSheet` once live (it only shows in Debug builds).

## 2. Production wiring

- [ ] Railway env: `PAYMENTS_PROVIDER=coinflow`, `COINFLOW_ENV=production`, `COINFLOW_API_KEY`, `COINFLOW_MERCHANT_ID`, `COINFLOW_WEBHOOK_KEY`, `SUPPORT_EMAIL`. Do a sandbox run first on a local API with `COINFLOW_ENV=sandbox` and sandbox keys (the API logs a warning when production runs on sandbox).
- [ ] Cloudflare: Coinflow's webhooks pass through Cloudflare like any request (the origin-secret rule covers them). Make sure Bot Fight Mode/WAF don't challenge them, then resend a test event from the dashboard and check it gets a 200.
- [ ] Cloudflare passes the visitor IP (`cf-connecting-ip`) that the checkout link is bound to. If phones reach the API over IPv6 but Coinflow over IPv4, links won't open. Test on cellular; if it breaks, turn off IPv6 for the API hostname or ask Coinflow (§1, question 3).
- [ ] Release build on a real iPhone against production: Add funds with a card and with Apple Pay.

## 3. Sandbox end-to-end (as soon as there are sandbox keys)

- [ ] Put the sandbox keys in `~/rip-platform/.env`, set `PAYMENTS_PROVIDER=coinflow`, and expose the local API for webhooks (`cloudflared tunnel --url http://localhost:4000`, or ngrok) with that URL as the sandbox webhook endpoint.
- [ ] Run the app with `RIP_API_MODE=live`, then Wallet → Add funds:
  - card `4242 4242 4242 4242`, CVV 123, any ZIP: credited;
  - ZIP `99999`: declined, the deposit stays open, another card pays it;
  - subtotal ending in `.98` / `.97` / `.96`: 3-D Secure success / failure / rejection (code `1234` passes);
  - close the checkout before paying, then Add again: a fresh link for the same deposit;
  - pay and close the sheet before the success message: the balance updates by itself (`watchDeposit`).
- [ ] Check that the checkout's `success` message (handler `ReactNativeWebView`) and the redirect to `wildcardrips://coinflow/return` both end the sheet. Neither has been seen live.
- [ ] Apple Pay in the web view on a real iPhone (sandbox needs a real card; Coinflow says it won't charge it).
- [ ] Chargebacks: force one from the dashboard's Purchases page and check the alert.
- [ ] ID checks on Coinflow without its payouts: `KYC_PROVIDER=coinflow` (needs the `COINFLOW_*` keys; payouts can stay `manual`). Another ID vendor later is one more provider in `apps/api/src/kyc.ts` plus a name in `env.ts`.
- [ ] Withdrawals (with `WITHDRAWALS_ENABLED=true`, `PAYOUTS_PROVIDER=coinflow`): SSN last four → KYC (sandbox), link a bank on Coinflow's page (Plaid sandbox) or the test debit card `4169 0500 0000 0004` 12/29 CVV 123, fund the sandbox balance from the dashboard's `/faucet`, request a withdrawal, then `pnpm --filter @rip/api ops wd:send <id>`.

## 4. Related work

- [ ] **Native Apple Pay** (only if the web view can't do it, §1, question 1): register a processing certificate from Coinflow's CSR on `merchant.dev.akash.Rip`, put the `in-app-payments` entitlement back, collect the PKPayment in the app and send it to a new server route that calls `POST /checkout/v2/apple-pay/{merchantId}` (session-key auth). The merchant ID still exists in Apple Developer; the Stripe certificate on it should be revoked.
- [ ] **Fraud SDK** (`CoinflowFraud`, CocoaPods only, Xcode 26+) if Coinflow requires it for chargeback protection. The project uses SPM today, so this adds CocoaPods.
- [ ] **Stolen-card loop** (stolen card → top up → rip → sell back → withdraw): narrowed by the play-through rule plus KYC before cash-out. Ask counsel and Coinflow about refund-to-card.
- [ ] **Saved cards:** Coinflow's checkout remembers cards per `x-coinflow-auth-user-id` (our user id). Nothing to build; check that it shows them.
- [ ] **Close the Stripe sandbox accounts** ("Wildcard Rips" `acct_1Ua5ZR1CK1Js6UsH`, old `acct_1TGs94BJbhiRrGiv`) and revoke the Stripe Apple Pay certificate on `merchant.dev.akash.Rip` (Apple Developer → Identifiers → Merchant IDs). The test keys were commented out of `.env`.

## 5. Switching Apple Developer accounts (planned)

With Coinflow's hosted checkout the app no longer has an Apple Pay entitlement or merchant ID, so there's less to move. Still tied to team 6LUH3937N2: `DEVELOPMENT_TEAM`, bundle ID `dev.akash.Rip` (new ID or app transfer; a new ID also means a new Google iOS OAuth client and `APPLE_BUNDLE_ID` on the API), and the Sign in with Apple key. If the native Apple Pay route (§4) is ever built, the merchant ID and certificate move too. If the membership is converted to an organization and the team ID stays the same, none of this applies.

## 6. How it works now

### Deposits
1. `POST /wallet/deposit` creates the deposit (idempotent per `Idempotency-Key`), then asks Coinflow for a checkout link (`POST /api/checkout/link`). The request carries:
   - the subtotal in cents;
   - the payer's name, email and address;
   - `webhookInfo {depositId, userId}`;
   - `idempotencyKey: deposit:<id>`;
   - a 30-minute expiry;
   - `standaloneLinkConfig {callbackUrl: COINFLOW_RETURN_URL, endUserDeviceIpAddress}`.
2. The app opens the link in `CoinflowCheckoutSheet` (WKWebView, no injected scripts, a `ReactNativeWebView` message handler, and interception of `wildcardrips://`).
3. Coinflow's webhooks arrive at `POST /webhooks/coinflow`:
   - `Card Payment Authorized` records the payment ID, so retries stop making new links.
   - `Settled` credits the deposit if the subtotal and currency match, otherwise raises a critical alert. A second payment for one deposit is refunded.
   - `Declined` / `Suspected Fraud` keep the deposit open and record the reason.
   - `Voided` makes the deposit payable again.
   - Chargebacks and dashboard refunds raise alerts.
   - Replays are no-ops.
4. Account deletion fails every open deposit. A payment that lands afterwards is refunded; refunds check the payment first, so a webhook retry can't refund twice.

### Withdrawals (switched off)
- `POST /me/identity/session {ssnLast4}` runs `POST /api/withdraw/kyc` with the legal name, DOB, address and email from sign-up. A 451 response returns Coinflow's ID + selfie page, which the app opens in Safari. Later calls without the SSN re-check with `GET /api/withdraw`. The KYC webhooks set `kycStatus`.
- `POST /me/payout-account/link` returns Coinflow's hosted bank/debit-card page (session key + `/solana/withdraw/{merchantId}`), opened in Safari. `GET /me/payout-account` shows the linked one.
- `POST /wallet/withdrawals` needs KYC and a linked account (`PAYOUT_ACCOUNT_REQUIRED`).
- `ops wd:send <id>` pays out with `POST /api/merchant/withdraws/payout/delegated` from the Coinflow balance. The idempotency key is `withdrawal:<id>`; a bank account goes at `standard` speed, a debit card at `card` speed. Coinflow's 503 is retried. Withdraw Failure, On Hold and Unclaimed webhooks raise alerts.

### Code
- `apps/api/src/coinflow.ts`: the client, payments provider, payouts provider (link, account, payout) and webhook verification.
- `apps/api/src/kyc.ts`: ID check providers (`coinflow` KYC, `manual`, `fake`), selected by `KYC_PROVIDER`.
- `apps/api/src/coinflow-webhook.ts`: the event handling.
- `apps/api/src/env.ts`: the `COINFLOW_*` settings, `PAYMENTS_PROVIDER`, `PAYOUTS_PROVIDER`, `KYC_PROVIDER`.
- `apps/ios/Rip/Features/Wallet/CoinflowCheckout.swift`: the checkout sheet.
- `WalletView.swift`: `DepositSheet`, and the withdraw flow.
- `Withdraw.swift`: `IdentitySheet` (the SSN's last four) and `WithdrawSheet` (with a "Change" link to the bank page).
- The URL scheme `wildcardrips` is registered in `project.yml`.

### Tests
- `apps/api/test/coinflow-webhook.test.ts`: deposits, webhook auth, decline/void/duplicate/chargeback, account deletion.
- `apps/api/test/coinflow-client.test.ts`: the exact requests sent to Coinflow.
- `apps/api/test/shipping-withdrawals.test.ts`: KYC, payout account, withdrawals.
- Run everything with `pnpm -w test`; the iOS unit tests are `RipTests`.
- The Stripe UI test (`CardDepositUITests`) and `tools/payments/stripe_e2e.py` were removed. There is no Coinflow UI test yet, because the checkout is Coinflow's web page.

### Sources
- [Coinflow docs](https://docs.coinflow.cash). Pages read: checkout link, mobile app payments (browser redirect, Swift WKWebView messages), checkout webhooks, withdraw webhooks, verifying webhook signatures, refund payment, get payment, KYC (register user), get withdrawer, bank authentication UI, delegated payout, testing cards.
- [Coinflow: payment providers for pack ripping](https://coinflow.cash/blog/best-payment-providers-for-online-pack-ripping/) (vendor-written)
- [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) 3.1.3(e) (physical goods use non-IAP payments), 5.3.
