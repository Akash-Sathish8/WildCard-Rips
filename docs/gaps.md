# Live checks still to record

Unchecked money paths are **not proven live**. Tick one only after real money has gone through it in production and
someone has checked the provider's own record, its id and status (CLAUDE.md, money rule 5). Keep the evidence private.
Add a line when a new money path ships. A tick says it worked once: after a change to that path, check it again.

## Deposits

- [x] Card, on the web
- [x] Apple Pay, on the web
- [ ] Google Pay, on the current web flow
- [ ] Apple Pay in the iOS app
- [ ] Deposits from inside the Instagram and TikTok browsers
- [ ] First payment with the details step
- [ ] A payment whose answer from Whop was unclear (a timeout or an error after it was taken)
- [ ] An Apple Pay or Google Pay charge across a reload: declined, and paid
- [ ] A wallet charge settled by Whop's `payment.failed` and `payment.succeeded` webhooks (`charge_id`)
- [ ] A deposit credited by the deposit watch, without its webhook
- [ ] A wallet charge whose connection to our API was lost: the app says "couldn't confirm", and offers no second payment
- [ ] A wallet charge the bank wants another step for, in the iOS app (Whop's own checkout opens for the same deposit)
- [ ] Clearing dates
- [x] The recorded deposit cost, against Whop’s payment record (2026-12-31: every credited deposit matched)

## Refunds and disputes

- [ ] A full refund and a partial one
- [ ] A partial refund of a taxed payment
- [ ] A payment refunded in part before its credit
- [ ] A dispute, and one that is won
- [ ] A dispute listed in whole dollars
- [ ] A refund or dispute whose webhook never came

## Withdrawals

- [x] Bank typed in the app: arrived
- [x] Bank linked with Plaid
- [ ] A withdrawal once its deposit has cleared
- [ ] A withdrawal that waits for funds, and a smaller one behind it that we can cover going out meanwhile
- [ ] A payout whose answer from Whop was unclear: the same key and quote sent again return the first payout
- [ ] The same for a transfer to or from a player's Whop sub-account
- [ ] `wd:unresolved`, after looking in Whop's dashboard
- [ ] A linked bank's money moved back by hand, `wd:returned`, then `wd:reject`
- [ ] `wd:return`: for a payout Whop says came back, and with `--bank-sent-back` for one it finished
- [ ] A payout made in Whop's dashboard and recorded with `wd:pay`: what Whop's record of it says, and its return
- [ ] A linked bank's payout refused: the money back from the sub-account, then the refund
- [ ] A transfer's record as Whop's docs give it: both accounts and our metadata on every one, its amount once it succeeded
- [ ] What Whop's docs leave out: how long a payout quote lasts, the code for one that ran out, how soon a new payout
  is on its list, and which account a sub-account payout's webhook names
- [ ] A returned payout
- [ ] A payout the bank sends back late, without a webhook
- [ ] A replaced bank's wait
- [ ] The state, fee and net amount shown in Activity, against Whop's record
- [ ] A payout to a typed-in bank with `bank_name_check` on: `acknowledge_bank_warning` false, and one the player confirmed (true)
- [ ] A payout Whop refuses with `bank_warning_not_acknowledged`: its docs give the code, not the HTTP status, and
  don't say whether a payout record is left behind at Whop. Check that none is, or that it never pays
- [ ] `user:legal-name` on a real account, then their bank saved again and paid

## Everything else

- [ ] A shipment, from order to delivery, in each category
- [ ] The hosted ID check end to end
- [ ] Account deletion with a small balance
- [ ] Sell-back across the 24-hour boundary
- [ ] The ops commands `deposit:credit`, `deposit:restore`, `dispute:round-back`, `wd:reclaim`, `pull:buyout`, and the payouts switch
- [ ] `ship:credit`: the balance, the two wallet rows, the email and `ops db:verify`; then a withdrawal of that money
- [ ] `user:close` and `user:move-email` on a real account
- [ ] Favorites, signed in

## Site security

- [ ] RSA key transport refused on every host. It needs Cloudflare's Advanced Certificate Manager ($10 a month), left
  for now on 2027-01-02. Then `tools/deploy/edge-tls.sh`, and take `knownGap` out of `apps/web/paycheck/live-tls.mjs`
