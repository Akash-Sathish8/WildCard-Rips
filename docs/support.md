# Support cases

How a message to support@ripwildcard.com is answered. It lands in the alert inbox (runbook, section 2).
Commands are explained in the runbook; its section 1 has the setup. When this disagrees with the code,
the code wins: fix this file in the same change.

The only promise players see is on the Help page: **we usually reply within two business days.** The times
below are proposed targets for us, not promises. Don't quote them to players.

## Every case

1. **Label it.** In the inbox: `Support/Us` (we owe the next step) or `Support/Player` (they do). Move it each
   time that changes; take the label off when it's closed. Alerts (`[Wildcard`) never get these labels.
2. **Find the record** and put its ID in the first reply. That is the case's reference: the Whop payment
   (`pay_…`), the withdrawal, shipment or deposit ID. No record (sign-in, accessibility, privacy): the email thread is the reference.
3. **Say who has it and when they'll hear next**, with a day. Write again by that day, even with no news.
4. **Hand over by forwarding** inside the team: the reference, what was done, what is needed, the day promised.
   The person who took the message still owns the reply.

**Every working day:** open `Support/Us` and go to the oldest message. Anything that reaches two business days
today is answered first. **Every Monday:** count last week's cases, and how many first replies took
longer than two business days. Write both numbers in the thread the team uses.

**Never ask for, by email:** a full card or bank number, a photo of an ID, a Social Security number, a password or a
sign-in code. If a player sends one, don't forward or quote it: delete the message and ask again without it.
ID checks happen only on Whop's page, opened from Withdraw in the app.

**Before talking about an account,** the message must come from the account's own email address. If it doesn't, ask them to
write from it. Say nothing about whether the account exists.

## Who and how fast

*Support* answers the inbox. *Money* can use Whop's dashboard and the ops commands. *Tech* can change the code.
Who holds each role is in `docs/gaps.md`. One person can hold several.

| Case | Owner | First reply | Next update | Pass it on |
|---|---|---|---|---|
| Paid, not in the balance | Money | same business day | daily | Tech, if `deposit:check` can't credit it |
| Charged twice | Money | same business day | daily | Tech, if Whop and our record disagree |
| Refund asked for | Support | 2 business days | 2 business days | Money, before any refund |
| Withdrawal late or missing | Money | same business day | every 2 business days | Whop, once it is past Whop's window |
| ID check | Support | 2 business days | 2 business days | Money, to read Whop's dashboard |
| Account on hold or blocked | Money | 1 business day | every 2 business days | Akash, if the player disputes it |
| Parcel late | Support | 2 business days | every 2 business days | Money, if the carrier calls it lost |
| Parcel damaged or wrong | Support | 1 business day | every 2 business days | Akash, for the remedy |
| Can't sign in | Support | 1 business day | daily | Tech, if codes aren't arriving for others too |
| Account taken over | Money | at once | daily | Tech, the same day |
| Accessibility | Support | 2 business days | weekly | Tech |
| Privacy: copy, correct, delete | Support | 2 business days | weekly | Tech, the same day |

## What to do

### Paid, not in the balance
1. Ask for the amount, the day and the last four digits of the card at most.
2. `ops deposit:check --dry-run`, then runbook 4.1. Crediting can't happen twice.
3. Close when the deposit shows in their balance.

### Charged twice
1. Find both payments in Whop. One of them may be a bank's pending line that drops off by itself: Whop shows one payment.
2. Two payments, one credited: read the alert (`DEPOSIT_PAID_TWICE`, runbook 4.4). "Refunded" means it's done; tell them.
3. Both credited: both are in the balance. If they want one back and haven't used it, Money decides and refunds it in Whop.
   The refund comes off the balance and holds the account by itself: check, then `ops user:release <email>`.

### Refund asked for
1. Opened packs are final (Terms; Help). Point to the sell-back offer on the item in Collection.
2. Money added and not used, or a payment they don't recognize: pass to Money. Never promise a refund first.
3. A refund is made in Whop, never with `deposit:reverse` alone: that command only changes our record.
4. If they say they'll dispute it with the bank, tell Money the same day (runbook 4.4).

### Withdrawal late or missing
1. `ops wd:list all`: requested, paid, arrived or returned. Bank transfers take 1 to 5 business days.
2. Requested: runbook 4.5. Paid and past its date: `ops wd:check --dry-run`, 4.6, and give them the bank's trace number.
3. Never pay by hand while Whop has a payout for it.

### ID check
1. `ops user:kyc-sync <email>` reads the result back from Whop.
2. More needed: tell them what, and that they do it from Withdraw in the app. Rejected: runbook 5.4.
3. Their balance stays theirs, and they can still play and ship.

### Account on hold or blocked
1. Read the reason in the alert that placed it (`DEPOSIT_REVERSED`, or whoever ran `user:hold` or `user:block`).
2. Say a payment is under review and when they'll hear next. Don't say how it was noticed.
3. A mistake: `ops user:release <email>` or `ops user:unblock <email>`, then say sorry and that it's open again.

### Parcel late
1. `ops ship:list`: not sent yet. Say so, with the day it goes (runbook 5.2).
2. `ops ship:list shipped`: follow the tracking on the carrier's site and send them what it says. Delivery is usually 5 to 10 business days.
3. Arrived: `ops ship:delivered <id>`, or it never counts as delivered in `ops stats`.
4. No scan for 7 days, or marked delivered and not there: check the address with the player, open a claim with the carrier or store, pass to Money.

### Parcel damaged or wrong
1. Ask for a photo of the item and of the box and label, and ask them to keep both.
2. Compare with the shipment: `ops ship:list shipped` (or `delivered`).
3. Open the claim with the store or carrier the same day: they have deadlines.
4. Don't promise a replacement or money. Akash decides each one until a policy is published.
   `ship:cancel` and `pull:buyout` don't work once a parcel has left.

### Can't sign in
1. Ask how they signed up. Apple or Google: the same button again. Email: "Forgot password" sends a code; check spam.
2. With Hide My Email the account's address is Apple's relay one: Sign in with Apple is the way in.
3. Several people at once: runbook 5.3.
4. Lost the email address itself: pass to Tech. Support never moves an account to another address.

### Account taken over
1. `ops user:hold <email> <reason>` first. It stops withdrawals, payouts and shipments. Then ask questions.
2. `ops wd:list` and `ops ship:list`: anything the player didn't ask for goes to Money.
3. Have them reset their password. Release the hold only once they're back in and the bank and address are theirs.

### Accessibility
Ask what they were doing, on what device and with what assistive tool. Do the task for them if ops can, and pass the problem to Tech.

### Privacy: copy, correct, delete
1. Only from the account's own address. Address: they change it in the app.
2. Delete: Profile, then Delete account. Tell them first what they give up (Help says it). If they can't use the app, pass to Tech the same day.
3. A copy or a correction: pass to Tech. Send it only to the account's address.
