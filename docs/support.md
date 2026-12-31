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

**Never ask for, by email:** card details (not even the last digits), a bank account number, a photo of an ID, a Social Security number, a password or a
sign-in code. If a player sends one, don't forward or quote it: delete the message and ask again without it.
ID checks happen only on Whop's page, opened from Withdraw in the app.

**Before talking about an account,** the message must come from the account's own email address. If it doesn't, ask them to
write from it. Say nothing about whether the account exists.

## Who and how fast

*Support* answers the inbox. *Money* can use Whop's dashboard and the ops commands. *Tech* can change the code.
The owner decides who holds each role. One person can hold several.

| Case | Owner | First reply | Next update | Pass it on |
|---|---|---|---|---|
| Paid, not in the balance | Money | same business day | daily | Tech, if `deposit:check` can't credit it |
| Charged twice | Money | same business day | daily | Tech, if Whop and our record disagree |
| Refund asked for | Support | 2 business days | 2 business days | Money, before any refund |
| Withdrawal late or missing | Money | same business day | every 2 business days | Whop, once it is past Whop's window |
| ID check | Support | 2 business days | 2 business days | Money, to read Whop's dashboard |
| Bank couldn't confirm the name | Support | 1 business day | every 2 business days | Money, if our name for them is wrong |
| Account on hold or blocked | Money | 1 business day | every 2 business days | The owner, if the player disputes it |
| Username removed | Support | 2 business days | 2 business days | The owner, if the player disputes it |
| Parcel late | Support | 2 business days | every 2 business days | Money, if the carrier calls it lost |
| Parcel damaged or wrong | Support | 1 business day | every 2 business days | The owner, for the remedy |
| Can't sign in | Support | 1 business day | daily | Tech, if codes aren't arriving for others too |
| Account taken over | Money | at once | daily | Tech, the same day |
| Accessibility | Support | 2 business days | weekly | Tech |
| Privacy: copy, correct, delete | Support | 2 business days | weekly | Tech, the same day |

## What to do

Every reply about money must include three things:

1. **The last confirmed state**, matching the labels shown in **Wallet → Activity**:
   - Withdrawals: `Processing`, `Waiting to send`, `On hold`, `On its way` (or `Sent` for manual payouts), `Arrived`, `Returned`, `Declined`, `Being checked`.
   - Deposits: `Deposit` (once credited in Activity), `Payment processing`, or no completed payment on record.
2. **What the player should do** (for example: check Activity, wait without submitting again, update bank details in Withdraw, or reply with details).
3. **When the next update comes**, with a `[day, time, and time zone]` placeholder until a person fills it in.

### Paid, not in the balance
1. Ask for what Help asks for: the amount, the date and the payment reference. Tell them not to pay again.
2. `ops deposit:check --dry-run`, then runbook 4.1. Crediting can't happen twice.
3. Close when the deposit shows in their balance.

Replies:
- **Need details / not credited yet:** "We don't see a `Deposit` row in your Activity yet (last confirmed state: no credited deposit on record for that payment). Please reply with the amount, date, and payment reference, and don't pay again or send card details. We'll send the next update by [day, time, and time zone]."
- **Paid at Whop, still waiting to credit:** "Our last confirmed state shows your payment [pay_…] was received by our payment processor, and the deposit is not credited to your Wildcard balance yet. Please don't submit another payment. We're checking it now and will send the next update by [day, time, and time zone]."
- **Credited:** "Our last confirmed state shows payment [pay_…] ([amount]) is credited to your Wildcard balance as a `Deposit` in Wallet → Activity. Please refresh Wallet to check your balance, and reply if anything looks off. If you still need help, we'll follow up by [day, time, and time zone]."
- **Declined or no payment found:** "Our last confirmed state shows no completed charge on your account for that attempt. Please check your card statement to see if a pending hold drops off, and don't send card details by email. If a charge posts, reply with the amount, date, and reference; otherwise you can try again in Add funds. We'll follow up if needed by [day, time, and time zone]."

### Charged twice
1. Find both payments in Whop. One of them may be a bank's pending line that drops off by itself: Whop shows one payment.
2. Two payments, one credited: read the alert (`DEPOSIT_PAID_TWICE`, runbook 4.4). "Refunded" means it's done; tell them.
3. Both credited: both are in the balance. If they want one back and haven't used it, Money decides and refunds it in Whop.
   The refund comes off the balance and puts the account on hold by itself. Lift that with "Lifting a hold" below.

Replies:
- **One payment at Whop (bank pending hold):** "Our last confirmed state shows one payment ([pay_…], [amount]) on our side, credited once as `Deposit` in Wallet → Activity. A second pending hold on your statement usually drops off on its own. Please don't pay again or send card details; reply without card numbers if both charges post. We'll check again if needed and update you by [day, time, and time zone]."
- **Two payments for one deposit:** "Our last confirmed state shows one [amount] `Deposit` credited to your balance and the second payment ([pay_…]) [refunded / being refunded] on [date]. Please check Wallet → Activity and your bank statement, and don't submit another payment. We'll send the next update if needed by [day, time, and time zone]."
- **Two separate deposits both credited:** "Our last confirmed state shows both [amount] deposits ([pay_1] and [pay_2]) credited as `Deposit` rows in Wallet → Activity. Please leave the extra funds unused if you want us to review a refund, and reply with the payment ID you'd like reviewed (a refund also puts a temporary hold on the account while it settles). We'll send the next update by [day, time, and time zone]."

### Refund asked for
1. Opened packs are final (Terms; Help). Point to the sell-back offer on the item in Collection.
2. Money added and not used, or a payment they don't recognize: pass to Money. Never promise a refund first.
3. A refund is made in Whop, never with `deposit:reverse` alone: that command only changes our record.
4. If they say they'll dispute it with the bank, tell Money the same day (runbook 4.4).

Replies:
- **Opened pack:** "Our last confirmed state is that the pack was opened and the item is in your Collection. Opened packs are final and can't be refunded, so please check the Sell back offer on the item in Collection. Reply if you have questions, and we'll follow up if needed by [day, time, and time zone]."
- **Unused funds or unrecognized payment:** "Our last confirmed state shows [deposit status / `Deposit` in Activity]. Please don't spend those funds while Money reviews your request. We'll send the next update by [day, time, and time zone]."

### Withdrawal late or missing
1. `ops wd:list all`: check the state shown in Wallet → Activity (`Processing`, `Waiting to send`, `On hold`, `On its way` or `Sent`, `Arrived`, `Returned`, `Declined`, `Being checked`). Bank transfers usually take 1 to 5 business days once sent.
2. Requested: runbook 4.5. Paid and past its date: `ops wd:check --dry-run`, 4.6. If it shows a bank trace, give it to them; not every payout has one.
3. Never pay by hand while Whop has a payout for it.

Replies:
- **Delayed (`Processing` or `Waiting to send`):** "Your withdrawal [REF] for [amount] is currently in `[Processing / Waiting to send]` and hasn't been sent to your bank yet. Please don't submit the same withdrawal again, and check Wallet → Activity for the latest status. We'll send the next update by [day, time, and time zone]."
- **Delayed (`On its way`, or `Sent` if paid by hand):** "Your withdrawal [REF] for [amount] is currently `[On its way / Sent]` (sent on [date][, bank trace: <trace> if shown]). Bank transfers usually take 1 to 5 business days once sent, and yours is taking longer than usual. Please check Activity for updates, share the trace number with your bank if shown, and don't submit the same withdrawal again. We'll send the next update by [day, time, and time zone]."
- **Delayed (`Being checked`):** "Your withdrawal [REF] for [amount] is currently `Being checked` while we confirm its status with our payment processor. Please wait for our check and don't submit another withdrawal for this amount. We'll send the next update by [day, time, and time zone]."
- **Delayed (`On hold`):** "Your withdrawal [REF] for [amount] is currently `On hold` because your account is under review, so it hasn't been sent. Please wait for our review and don't submit new withdrawals right now; reply if you have questions about recent account activity. We'll send the next update by [day, time, and time zone]."
- **Shows `Arrived`, not in bank:** "Our last confirmed state for withdrawal [REF] ([amount]) is `Arrived` on [date][, bank trace: <trace> if shown]. Please check your bank account using that trace number and confirm your bank details in Withdraw. Reply if your bank can't locate it, and we'll follow up by [day, time, and time zone]."
- **Returned (`Returned`):** "Your withdrawal [REF] for [amount] shows as `Returned`, and [amount] is back in your Wildcard balance. Please check or update your bank details in Withdraw (never send bank numbers by email) and submit a new withdrawal when ready; replacing your bank starts a 48-hour wait before you can withdraw to it. Reply if you don't see the funds in your balance, and we'll follow up by [day, time, and time zone]."
- **Returned linked-bank payout still returning (`Being checked`):** "Your withdrawal [REF] for [amount] came back from the bank and is currently `Being checked` while the funds return to your Wildcard balance. Please wait and don't submit a new withdrawal or change your bank yet. We'll send the next update by [day, time, and time zone]."
- **Submitted twice (only one created):** "Our last confirmed state shows only one withdrawal ([REF] for [amount]), currently in `[state]`. No duplicate withdrawal was created. Please check Wallet → Activity and don't submit another request unless you mean to withdraw more. We'll follow up if needed by [day, time, and time zone]."
- **Submitted twice (two created):** "Our last confirmed state shows two withdrawals in Activity: [REF 1] ([amount], currently `[state]`) and [REF 2] ([amount], currently `[state]`). [If one was canceled before sending: We canceled [REF 2] and returned [amount] to your balance. / If both are `On its way`: Both have already been sent to your bank and can't be canceled.] Please check Wallet → Activity and don't submit another request. We'll send the next update by [day, time, and time zone]."

### ID check
1. `ops user:kyc-sync <email>` reads the result back from Whop.
2. More needed: tell them what, and that they do it from Withdraw in the app. Rejected: runbook 5.4.
3. Their balance stays in their account; an unverified check only blocks withdrawals (unless a hold or region block applies). Give the last confirmed ID check status, what they should do next, and `[day, time, and time zone]` for the next update.

### The bank couldn't confirm the name
Withdraw asks "Is this account in the name …?". Nothing was sent; the money is in their balance (shown as `Declined` in Activity).
Only the website asks, for a bank typed in, and only while the check is on (runbook 4.5). The iPhone app and a page opened before
the check can't ask, so those withdrawals go without it, as they always did: a payout sent doesn't mean the bank confirmed the name.
1. The name is right (a joint account, a short form at the bank): they tap "Yes, send" themselves. Never tell them to when the account is someone else's.
2. The account isn't theirs: they add one that is ("No, fix it").
3. The name we show is wrong: they can't change a verified one. Pass to Money: "Correct a verified name", below, and tell the player the withdrawal is `Declined` in their balance, to wait while Money checks it, and that the next update comes by `[day, time, and time zone]`.

### Account on hold or blocked
These are two restrictions, and an account can have both. *On hold*: no withdrawals, payouts, shipments or card charges;
they can sign in and play. *Blocked*: no sign-in at all, and blocking adds a hold too.

1. `ops user:identity <email>` says whether it's blocked, and lists every reason it's on hold.
2. Tell them the last confirmed state (account under review, and `On hold` for any waiting withdrawals), what to do (wait for our review and don't submit new requests), and when they'll hear next (`[day, time, and time zone]`). Don't say how it was noticed.
3. Blocked by mistake: `ops user:unblock <email>`. **The hold stays.** Lift it separately, below.
4. Check with `ops user:identity <email>`: "Not blocked" and "No payments hold". Only then say it's open again.

**Lifting a hold.** `ops user:release <email> <code>` lifts the whole hold, whatever it was placed for. The code names the
hold you checked: if anything was added or released since, it's refused.
1. Read every reason in `ops user:identity <email>`, and settle each one: a refund or dispute (runbook 4.4), a suspicion
   (whoever ran `user:hold`), a block. One still open: leave the hold on and tell the player it's still under review.
2. A hold placed before the API with hold codes was deployed lists only its first reason: look through the player's payments in Whop for refunds and disputes too.
3. It prints the withdrawals and shipments waiting, which go ahead once it's lifted. All settled: run it with the code from step 1. Refused: read the list again from the start, don't just paste the new code.

### Username removed
Help says to email us to appeal. The app only tells them that the name isn't available: they can't take it back themselves.
1. `ops reports`: why it was reported. Other names stay open to them meanwhile.
2. It was fine: `ops user:rename <email> <the old name>`. Refused if someone else has it now: tell them to choose another.
   Their collection is still private if the name was cleared: they turn it on again in Profile.
3. It wasn't: say that it stays removed and that they can choose another.

### Parcel late
1. `ops ship:list`: not sent yet. Marked `HOLD` or `BLOCKED`: it can't be sent, so don't buy it or promise a day; settle the
   hold first (above). Otherwise say so, with the day it goes (runbook 5.2).
2. `ops ship:list shipped`: follow the tracking on the carrier's site and send them what it says. Delivery is usually 5 to 10 business days.
3. Arrived: `ops ship:delivered <id>`, or it never counts as delivered in `ops stats`.
4. No scan for 7 days, or marked delivered and not there: check the address with the player, open a claim with the carrier or store, pass to Money.

### Parcel damaged or wrong
1. Ask for a photo of the item and of the box and label, and ask them to keep both.
2. Compare with the shipment: `ops ship:list shipped` (or `delivered`).
3. Open the claim with the store or carrier the same day: they have deadlines.
4. Don't promise a replacement or money. The owner decides each one. Then: "Commands for four cases", below.

### Can't sign in
1. Ask how they signed up. Apple or Google: the same button again. Email: "Forgot password" sends a code; check spam.
2. With Hide My Email the account's address is Apple's relay one: Sign in with Apple is the way in.
3. Several people at once: runbook 5.3.
4. Lost the email address itself: pass to Tech ("Commands for four cases", below).

### Account taken over
1. **At once:** `ops user:block <email> <reason>`. It ends every session and holds payouts and shipments. `user:hold` is not
   enough: whoever is in stays signed in and can open packs and sell items. Ask questions after.
2. `ops wd:list` and `ops ship:list`: anything the player didn't ask for goes to Money (`wd:reject`, `ship:cancel`).
3. Have the owner secure their email first (or their Apple or Google account, if they sign in with it): new password, other devices
   signed out. Until they say that's done, keep the block. If they've lost that email:
   "Move an account to a new email", below, while it's still blocked.
4. While blocked they can't reset their password: no code is sent. So agree a time, run `ops user:unblock <email>`, and have them
   use "Forgot password" right then. That ends every session again. Old sessions don't come back, and the hold stays.
   With Apple or Google they just sign in.
5. Something moves on the account that isn't them: block again and pass to Tech.
6. They're in, and the bank, the address and what's waiting are theirs: lift the hold, above.

### Accessibility
Ask what they were doing, on what device and with what assistive tool. Do the task for them if ops can, and pass the problem to Tech.

### Privacy: copy, correct, delete
1. Only from the account's own address. Address: they change it in the app.
2. Delete: Profile, then Delete account. Tell them first what they give up (Help says it). If they can't use the app, pass to Tech the same day.
3. A copy or a correction: pass to Tech. Send it only to the account's address.

## Commands for four cases

Money paths unchecked in [gaps.md](gaps.md) are **not proven live**.

Run each with `--dry-run` first: it checks everything, says what it would do, does nothing, and prints the line to run next.
That line has a code for exactly what you were shown. If it's refused, something changed or it's another account or parcel:
read a new dry run from the start. Don't paste what these commands print outside the team. An account on hold or blocked can only be moved to a new email, not closed or credited.

### Close an account
Same rules as Delete account in the app, and any unused added funds are in the way too. If something is, it says what.
1. `ops user:close <email> --dry-run`. **Unused added funds aren't $0.00:** stop and ask the owner, who has them refunded or lets the
   player play them first (runbook, section 6). A refund puts the account on hold: lift that ("Lifting a hold", above), then start again.
2. Tell the player what they give up, and wait for their yes in writing.
3. Run the line it printed, with how they asked. If it refuses: start again, and tell them the new figures.
4. Tell them it's closed.

### Make a parcel right
The owner decides: credit it or send another. Never both; the commands refuse the second one.
- **Credit:** `ops ship:credit <shipment id> <lost|damaged|wrong> --dry-run`, then the line it printed, with the reason.
  Pays the item's value at the pull plus the shipping fee into the balance, once, and emails the player. Reply on the thread confirming the credit is in Wallet → Activity, what they can do next (use it on packs or withdraw if eligible), and when we'll follow up if anything looks off (`[day, time, and time zone]`).
- **Another one sent:** `ops ship:replaced <shipment id> <lost|damaged|wrong> --dry-run` before you send it (an account on hold is
  refused: settle that first), and the line it printed the same day you do. Email them the new tracking yourself; a closed account has no address, so use the support thread.

### Correct a verified name
Only to match the ID Whop already checked, never to match a bank account.
1. `ops user:identity <email>` shows our name for them and the check's ID (`idpf_…`). Open that check in Whop's dashboard and read the name
   on the ID. Never ask for a photo of it by email.
2. The ID says what we have: don't change it. They use an account in that name.
   Their name has changed since that ID, or Whop doesn't show it: stop and ask the owner.
3. `ops user:legal-name <email> <first> <last> --dry-run`, with quotes around a name of two words. Check it letter by letter, then run the line it printed.
   Say what you compared, with no names (refused if there's one) and never an ID number. Blocked, on hold, or a withdrawal waiting to
   go to their typed-in bank: refused, settle that first.
4. A bank they typed in is removed, because Whop has it under the old name. Tell them it's fixed: open Withdraw and enter the bank
   again. It can be used 48 hours later. A bank linked by signing in to it stays.

### Move an account to a new email
Only when the old address is really gone. A person asking for this may be trying to take the account.
1. They write from the new address. Hold the account first: `ops user:hold <email> <reason>`. Signs of a takeover: block it instead,
   move it while it's blocked, and unblock only after.
2. Write to the old address too, and wait two business days for an objection.
3. Go through the private identity checklist (the owner has it). Unsure: don't move it.
4. `ops user:move-email <old> <new> --dry-run`. Check the new address letter by letter, then
   run the line it printed. Say that the checklist matched, never the answers.
5. Both addresses are emailed, and the account is blocked and on hold. Wait two more business days. If the old address objects,
   leave it that way and pass to Tech (undoing a move: runbook 5.8).
6. No objection: first go through what is waiting on the account with the player: `ops wd:list` and `ops ship:list` (the move printed
   it too). It goes ahead once the account is open. Anything that isn't theirs: `ops wd:reject <id> <reason>` or `ops ship:cancel <id> <reason>`.
   Then "Lifting a hold", above (the move is one of the reasons listed), then `ops user:unblock <new email>`. Write to them that it's open.
7. They sign in with the new address and choose a password. The old password, Google and Apple sign-ins are gone;
   Google or Apple works again if it uses the new address. The old one would open a new, empty account.
