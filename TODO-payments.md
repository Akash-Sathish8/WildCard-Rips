# WildCard payments (Whop)

> **2026-12-07: Whop is the only money rail.** Whop approved Wildcard in writing for deposits and
> payouts (business "Wildcard", `biz_nBo93Zj6DK3APi`). NMI, Coinflow and the Altitude USDC rail
> were removed from the code; their tables and records stay. It's built and tested on branch
> `feat/whop`. **Production still runs USDC until `tools/launch/whop-on.sh` runs** (see Launch).
> Decision log: docs/decisions.md (2026-12-07). Open problems: docs/gaps.md.

## How it works

### Deposits (Add funds)
1. `POST /wallet/deposit` makes the deposit (idempotent per `Idempotency-Key`), then a Whop checkout
   configuration for exactly that amount: `POST /checkout_configurations` with an inline one-time
   plan, `metadata {deposit_id, user_id}`, the payment methods (card, Apple Pay, Google Pay), the
   return URL for the client (web: `WHOP_RETURN_URL_WEB`; app: `WHOP_RETURN_URL`) and the
   idempotency key `deposit:<id>`.
2. Web: `DepositSheet` embeds Whop's checkout (`WhopCheckout.tsx`, `@whop/elements`, sandbox in
   development, production from `VITE_WHOP_ENV`). iOS: `HostedCheckoutSheet` opens the hosted page
   in a web view (no injected scripts, so Apple Pay works) and ends at the return URL.
3. Whop adds sales tax on top where it applies and remits it. Whop sends the browser to
   `/wallet/return?status=succeeded|failed|canceled`; the app then waits for the credit.
4. `POST /webhooks/whop` (Standard Webhooks signature, `WHOP_WEBHOOK_SECRET`, 5-minute tolerance,
   each webhook id handled once):
   - `payment.succeeded`: credits the deposit named in `metadata.deposit_id`, once, on the pre-tax
     subtotal. A wrong amount raises `DEPOSIT_AMOUNT_MISMATCH` and credits nothing.
   - `payment.failed`: records the reason; the deposit stays open, so the same checkout can retry.
   - `refund.*` (succeeded) and `dispute.created`: take the money back out of the balance (a
     receivable if it was already spent) and put the account on hold. Our own refunds are skipped.
     `dispute.updated` won: alert only.
5. Deleting an account closes its open deposits; a payment that lands afterwards is refunded.

### Withdrawals
- The ID check before the first withdrawal is manual (`KYC_PROVIDER=manual`): the API alerts ops,
  who check the ID by email and record it with `ops user:kyc <user> verified`.
- The player then saves their bank once in the app: routing number, account number, checking or
  savings (`PUT /me/payout-account/bank`; re-auth, audited, emailed). The server saves it at Whop
  as a recipient payout method (`POST /payouts/methods`) in the player's legal name and address.
  The player never needs a Whop account. Only Whop's id (`potk_…`) and a label are kept.
- `POST /wallet/withdrawals`: after our checks (KYC, play-through, holds, $10 minimum), the server
  quotes (`POST /payouts/quotes`) and sends (`POST /payouts`, idempotency key `withdrawal:<id>`,
  `metadata.withdrawal_id`) at once. Whop's transfer fee comes out of the amount; the app shows it
  first (`GET /wallet/withdrawals/quote`).
  - Refused by Whop: the withdrawal is rejected and the money returns (`WITHDRAWAL_PAYOUT_REFUSED`).
  - A hiccup: it stays `requested`; the jobs tick retries it (it first looks for a payout Whop
    already made for it), and `WITHDRAWAL_PAYOUT_IN_PROGRESS` (a warning, once every 6 hours per withdrawal) after a day. Players only ever see "Payout in progress".
  - `payout.*` webhooks: reversed, failed, denied or canceled returns the money (`WITHDRAWAL_RETURNED`).
- Payouts come out of Whop's balance for the business. Keep enough there.
- Manual fallback (`PAYOUTS_PROVIDER=manual`): bank details by email, ops pay and run `ops wd:pay <id> <reference>`.

### Settings (apps/api/deploy/wrangler.jsonc)
| | |
|---|---|
| `PAYMENTS_PROVIDER` | `whop` (production after launch), `none` (closed: "Adding funds opens soon"), `fake` (development) |
| `PAYOUTS_PROVIDER` | `whop`, `manual`, `fake` |
| `WHOP_ENV` | `production` or `sandbox` (the API warns when production runs on sandbox) |
| `WHOP_ACCOUNT_ID` | `biz_nBo93Zj6DK3APi` |
| `WHOP_API_KEY`, `WHOP_WEBHOOK_SECRET` | secrets (`tools/launch/whop-on.sh keys`); several webhook secrets can be comma-separated during a rotation |
| `WHOP_RETURN_URL`, `WHOP_RETURN_URL_WEB` | `wildcardrips://wallet/return`, `https://app.ripwildcard.com/wallet/return` |

## Launch (Akash)

1. **Whop dashboard** (Wildcard → Developer):
   - [ ] API key with the checkout-configuration, payment (read, refund), and payout (methods,
     quotes, payouts) permissions.
   - [ ] Webhook to `https://api.ripwildcard.com/webhooks/whop`, events `payment.*`, `refund.*`,
     `dispute.*`, `payout.*`. Keep its signing secret for the next step.
   - [ ] Payouts: Whop balance funded, recipient (bill-pay) payouts on for the business.
   - [ ] Apple Pay: register `app.ripwildcard.com` for Apple Pay on the web, if Whop asks for it.
2. [ ] Start Docker Desktop, then from this branch: `tools/launch/whop-on.sh`. It shows the USDC
   rail's state from the API that's live now and stops unless you type `yes`:
   - no open USDC deposits, nothing unmatched (`ops usdc:credit` / `usdc:ignore` / `usdc:refunded`
     first), no USDC withdrawal waiting (pay it from Altitude, then `ops wd:pay`).
   - Then it stores the two secrets, flips the two providers to `whop`, deploys the API, waits for
     it, and deploys the web app.
3. [ ] The checks the script prints: a test webhook gets a 200, a real $10 deposit, a rip, a
   sell-back, a withdrawal to your own bank (shows the fee, says "Sent"), and a refund of the $10
   from the dashboard.
4. [ ] Commit the `wrangler.jsonc` change, merge `feat/whop`, and upload a new iOS build.
5. Undo: `tools/launch/whop-on.sh off` (deposits close; withdrawals go back to manual).

## Testing

- Server: `apps/api/test/whop-client.test.ts` (the exact requests to Whop),
  `money-integrity.test.ts` (signed webhooks: credit once, duplicates, refunds, disputes, amount
  mismatches), `shipping-withdrawals.test.ts` (bank save, quote, automatic payout, retries,
  refusals, returned payouts). `test/whop-sign.ts` signs test webhooks.
- Web: `test/wallet.test.ts` (the return page's status) and the Playwright run (fake provider).
- iOS: `RipTests` (models, the checkout's return URL).
- **Sandbox end-to-end** (never done): a sandbox business at sandbox.whop.com, a local API with
  `WHOP_ENV=sandbox` and its keys, `WHOP_RETURN_URL_WEB=http://localhost:5173/wallet/return`,
  `cloudflared tunnel --url http://localhost:4000` as the sandbox webhook, then Add funds with a
  test card and a withdrawal to a test bank.

## Still open

- [ ] Counsel: Apple 5.3, state sweepstakes/gaming law, and whether paying cash out of a
  deposit-funded balance is money transmission (Whop pays out, but the balance is ours).
- [ ] Stolen-card loop (stolen card → top up → rip → sell back → withdraw): narrowed by the
  play-through rule and the ID check. Ask Whop about refund-to-card for cash-outs.
- [ ] Switch on Whop's ID check (`KYC_PROVIDER=whop`, built 2026-12-10): API key scopes (sub-accounts, identity read/write) and the `identity_profile.updated` webhook in Whop's dashboard, then `tools/launch/kyc-on.sh` (checks the key's permissions, switches on, deploys) and one live withdrawal end to end. 2026-12-10: LIVE (key permissions + webhook event added, `kyc-on.sh` run, API 5a43464d). Left: one live withdrawal end to end (Whop balance $31.85 settles 2026-12-11; until then a payout waits and retries).
- [ ] After launch: delete the old `USDC_*`, `HELIUS_*`, `NMI_*` and `COINFLOW_*` secrets from the
  API (`npx -y wrangler@4.156.0 secret list` in apps/api/deploy).
- [ ] Close the Stripe sandbox accounts ("Wildcard Rips" `acct_1Ua5ZR1CK1Js6UsH`, old
  `acct_1TGs94BJbhiRrGiv`) and revoke the Stripe Apple Pay certificate on `merchant.dev.akash.Rip`.
- [ ] Shelved 2026-12-10 (Akash): deposit bonus paid as site credit that is never withdrawable
  (Robby's idea). Open when it comes back: size and which deposits (a setting, default off), and
  whether wins with credit stay credit (strict: sell-backs of credit-bought packs pay credit) or
  turn to cash after one play (then the bonus is cash paid out).

## Code
- `apps/api/src/whop.ts`: the Whop client, deposits provider, payouts provider, webhook check.
- `apps/api/src/whop-webhook.ts`: the events. `apps/api/src/payouts.ts`: paying, retrying, the
  fake and manual providers. `apps/api/src/deposit-credit.ts`: crediting and reversing deposits.
- Web: `features/wallet/DepositSheet.tsx`, `WhopCheckout.tsx`, `WalletReturn.tsx`, `Withdraw.tsx`.
- iOS: `Features/Wallet/WalletView.swift` (`DepositSheet`), `HostedCheckout.swift`, `Withdraw.swift`
  (`WithdrawSheet`, `BankFormSheet`).

## Sources
- [Whop API](https://docs.whop.com/api-reference): checkout configurations, payments, refunds,
  payouts (methods, quotes, payouts), webhooks (Standard Webhooks). Embedded checkout:
  [Whop Elements](https://docs.whop.com/elements) (CSP hosts in `apps/web/public/_headers`).
- [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) 3.1.3(e)
  (physical goods use non-IAP payments), 5.3.
