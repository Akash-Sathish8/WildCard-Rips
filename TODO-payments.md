# WildCard payments to-do (Whop)

Everything about money in and out: what was decided, what's built, accounts, how to test, and what's left. **Switched from Coinflow to Whop on 2026-11-15** (Coinflow never got past sales; the Whop business account `biz_nBo93Zj6DK3APi`, "Ripwildcard", already takes cards). The Coinflow code is gone from the API and web app; the iOS app still has its Coinflow checkout sheet (see §5).

The code follows Whop's docs (docs.whop.com, read 2026-11-15) and is covered by tests with Whop's HTTP API and webhooks mocked. **It has not run against Whop yet.**

Decisions (2026-11-15): checkout embedded in the web app; users can withdraw at launch; sales tax added on top of a deposit (the credit is the amount asked for); the user bears Whop's payout fee; deposits are $10 to $2,500.

---

## 1. Whop dashboard setup (before taking real money)

- [ ] **Verify the business**: Dashboard → Balances → Set up Whop Payments: KYB for the Delaware C corp, KYC for the owner, link the company bank. Payouts (ours and users') stay off until this is done.
- [ ] **Require 2FA** for the team (Dashboard → Team). Whop requires it for payouts and outgoing transfers.
- [ ] Store page basics: legal business name and address, logo, Terms / Privacy / Refund / Shipping policy links.
- [ ] **API key** (Dashboard → Developer → API keys, company key) → `WHOP_API_KEY` secret on the production API. It needs: checkout configurations (create, read), plans/products (create), payments (read, refund), accounts (create subaccounts), verifications (identity read/write), account links, transfers (`payout:transfer_funds`), payouts and payout methods. A missing scope shows up as a 403 naming it.
- [ ] **Two webhooks** to `https://api.ripwildcard.com/webhooks/whop`, both `api_version` v1, `api_version_date` pinned to `2026-11-03` (matches `WHOP_API_VERSION` in `apps/api/src/whop.ts`):
  1. Our account: `payment.succeeded`, `payment.failed`, `refund.created`, `dispute.created`, `dispute.updated`, `dispute_alert.created`, `transfer.failed`.
  2. Subaccounts (`child_resource_events: true`, which sends only subaccount events): `identity_profile.updated`, `verification.succeeded`, `payout.updated`, `payout.reversed`.

  Put both signing secrets (`ws_…`) in `WHOP_WEBHOOK_SECRETS`, comma-separated. Then send a test event from each and check it gets a 200 (this also confirms the signature check: `verifyWhopWebhook` uses the `ws_…` string itself as the HMAC key).
- [ ] **Apple Pay on app.ripwildcard.com**: the domain file is in `apps/web/public/.well-known/` (Whop's, unmodified). After deploying the web app, check `https://app.ripwildcard.com/.well-known/apple-developer-merchantid-domain-association` returns that file (not `index.html`), then register the domain (`POST /domains` with `apple_pay: {}`, or the dashboard).
- [ ] Payment controls (Dashboard → Settings → Payments): dispute alerts under $500 are auto-refunded by default ($29 per alert). An auto-refund raises `CREDITED_DEPOSIT_REFUNDED` and the balance is NOT debited (§3). Decide whether to keep that threshold.

## 2. Deploy

- [ ] API (`apps/api/deploy/wrangler.jsonc`): production already says `PAYMENTS_PROVIDER/PAYOUTS_PROVIDER=whop`, `WITHDRAWALS_ENABLED=true`, `WHOP_ENV=production`, `WHOP_ACCOUNT_ID=biz_nBo93Zj6DK3APi`, `WHOP_RETURN_URL_WEB`. Set the secrets `WHOP_API_KEY` and `WHOP_WEBHOOK_SECRETS`, then deploy again (the container keeps its old env until it restarts).
- [ ] Database migration `0009_payout_provider_account` (adds `users.payout_provider_account_id`).
- [ ] Web: build with `VITE_WHOP_ENV=production` for app.ripwildcard.com (staging builds without it use Whop's sandbox).
- [ ] Cloudflare: webhooks pass through the origin-secret rule like any request; make sure Bot Fight Mode / WAF don't challenge Whop's POSTs.

## 3. Known manual work

- **Disputes**: `CHARGEBACK_OPENED` / `CHARGEBACK_LOST` alerts. Nothing is clawed back automatically: block the user (`ops user:block`) and debit by hand. Proper clawback needs a receivable account (the ledger forbids negative balances).
- **Refunds of credited deposits** (dashboard, or an auto-refunded dispute alert) raise `CREDITED_DEPOSIT_REFUNDED`; the balance is not debited. Same plumbing as disputes.
- **Payout problems** (`PAYOUT_PROBLEM`): the user's WildCard balance was already debited and the money is in their Whop subaccount (or still ours, if the transfer failed). Fix it in the Whop dashboard; `ops wd:reject` returns the money to the balance if it never left.
- **Cash on hand**: transfers to users come from our *available* Whop balance. A new account's reserve and settlement delay hold money back, so the first withdrawals may need a top-up of our Whop balance.

## 4. Testing

### Staging (Whop sandbox)
- [ ] Make a sandbox account at sandbox.whop.com: its `biz_…`, a sandbox API key and the two webhooks pointing at `https://api-staging.ripwildcard.com/webhooks/whop`. Then in the staging vars: `PAYMENTS_PROVIDER` and `PAYOUTS_PROVIDER` `whop`, `WHOP_ACCOUNT_ID`, and the secrets.
- [ ] Add funds on app-staging:
  - `4242 4242 4242 4242`, any future expiry, any CVC: credited by the webhook.
  - `4000 0000 0000 0002`: declined in the checkout; the deposit stays open and another card pays it.
  - `5385 3083 6013 5181`: 3-D Secure (`Checkout1!`), back on `/wallet/return`, credited.
  - Close the sheet before paying, then Add again with the same amount: the same checkout.
  - The browser console shows no CSP violations (`apps/web/public/_headers`).
- [ ] Withdraw: the first tap makes the Whop subaccount and opens the hosted ID check; the payout portal opens after it. **Payouts don't exist in Whop's sandbox**, so `ops wd:send` stops at the payout there.

### Production smoke test (real card, small amounts)
- [ ] $10 deposit by card, and by Apple Pay on an iPhone.
- [ ] Play it through (rip, sell back), request a $10 withdrawal, `ops wd:send <id>`.
- [ ] Check the transfer response's `fee`: the account lists a 3% "transfers" fee, and it isn't clear whether it applies to platform → subaccount transfers. If it does, it's a cost on every withdrawal.
- [ ] The payout arrives, the withdrawal is `paid`, the ledger is balanced (`checkLedgerInvariants`).

## 5. Related work

- [ ] **iOS**: still has `CoinflowCheckout.swift` and the SSN-last-four identity sheet. The API now returns `checkoutId` plus `checkoutUrl` (Whop's hosted checkout) for a deposit and no longer takes an SSN. Move the app to Whop's Swift elements (or the hosted checkout in a web view) before the iOS release, and remove the Coinflow files and the `wildcardrips://coinflow/return` path.
- [ ] **Stolen-card loop** (stolen card → top up → rip → sell back → withdraw): narrowed by the play-through rule plus Whop's ID check before cash-out, not closed. Refund-to-card for unplayed deposits would close more of it.
- [ ] **Saved cards**: Whop's checkout recognizes returning Whop buyers by email; nothing to build.
- [ ] Close the old Stripe sandbox accounts ("Wildcard Rips" `acct_1Ua5ZR1CK1Js6UsH`, old `acct_1TGs94BJbhiRrGiv`) and revoke the Stripe Apple Pay certificate on `merchant.dev.akash.Rip`.

## 6. How it works now

### Deposits
1. `POST /wallet/deposit` creates the deposit (idempotent per `Idempotency-Key`), then `POST /checkout_configurations` on Whop: an inline one-time USD variant at the deposit amount, `metadata {depositId, userId}`, card / Apple Pay / Google Pay only, `redirect_url` = `WHOP_RETURN_URL_WEB`, `Idempotency-Key: deposit:<id>` (a retry gets the same configuration). The API returns `checkoutId` (and `checkoutUrl`, the same checkout hosted by Whop).
2. The web app's Add funds sheet grows to full height and mounts Whop's `CheckoutElement` for that configuration (`WhopCheckout.tsx`, lazy-loaded, Whop pixel skipped). Paying, or a 3-D Secure step, sends the tab to `/wallet/return` with `status`.
3. `POST /webhooks/whop` (Standard Webhooks signature, any of `WHOP_WEBHOOK_SECRETS`):
   - `payment.succeeded`: credits the deposit if the pre-tax `subtotal` is exactly the amount in USD (otherwise a critical alert), claims it for that `pay_…` id, and refunds a second payment for the same deposit.
   - `payment.failed`: records the reason; the deposit and its checkout stay open.
   - `refund.created`, `dispute.*`, `dispute_alert.created`: alerts (§3).
   - Redeliveries are no-ops.
4. Account deletion fails every open deposit; a payment that lands afterwards is refunded (`POST /payments/:id/refund`, keyed `refund:<pay id>`, skipped if already refunded).

### Withdrawals
- `POST /me/identity/session`: the first call makes the user a Whop subaccount (`POST /accounts`, `external_id` = our user id, stored in `users.payout_provider_account_id`), then starts or re-reads Whop's ID check (`POST /verifications`, prefilled with legal name, birthday and address). While unfinished it returns Whop's hosted page, which the web app opens in a new tab. `identity_profile.updated` / `verification.succeeded` update `kycStatus`.
- `POST /me/payout-account/link`: Whop's hosted payout portal (`POST /account_links`, `use_case: payouts_portal`). `GET /me/payout-account` shows the default usable payout method.
- `POST /wallet/withdrawals`: unchanged (verified ID, a payout method, play-through rule, $10 minimum).
- `ops wd:send <id>`: `POST /transfers` from our account to the subaccount (`withdrawal:<id>`), then `POST /payouts/quotes` and `POST /payouts` (`withdrawal:<id>:payout`, standard speed, user bears the fee), then marks the withdrawal paid with reference `whop:<payout id>`.

### Code
- `apps/api/src/whop.ts`: the client, payments provider, payouts provider and webhook verification.
- `apps/api/src/whop-webhook.ts`: the event handling.
- `apps/api/src/payout-accounts.ts`: where a user's Whop subaccount id is kept.
- `apps/api/src/env.ts`: `WHOP_*`, `PAYMENTS_PROVIDER`, `PAYOUTS_PROVIDER`.
- `apps/web/src/features/wallet/`: `DepositSheet.tsx`, `WhopCheckout.tsx`, `WalletReturn.tsx`, `Withdraw.tsx`, `WalletView.tsx`.

### Tests
- `apps/api/test/whop-client.test.ts`: the exact requests sent to Whop.
- `apps/api/test/whop-webhook.test.ts`: deposits, tax on top, signatures, failures, duplicates, disputes and refunds, payout alerts, account deletion.
- `apps/api/test/shipping-withdrawals.test.ts`: ID check, payout method, withdrawals, the KYC webhooks.
- Run everything with `pnpm -w test`; web end-to-end with `pnpm --filter @rip/web e2e` (fake provider).

### Sources
- [Whop docs](https://docs.whop.com): embed a checkout, checkout configurations, payments and refunds, webhooks, sandbox, accounts (subaccounts), verifications, account links, transfers, payouts and quotes, Elements CSP table, Apple Pay domains.
