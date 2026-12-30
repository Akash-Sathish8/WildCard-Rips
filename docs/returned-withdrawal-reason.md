# Why a withdrawal came back: what the web needs from the API

2026-12-28. When a withdrawal comes back, Activity says "Returned" (or "Declined"), where the
money is and what to do next, and nothing about why. The player tries the same bank again and it comes back again. They also get no email about it.

**The API doesn't send a reason, so the web can't show one.** `withdrawalDto` (`apps/api/src/routes.ts`) has the status, the
bank (`destination`) and the dates. The reason exists, but only for us:

| How it ends | Where the reason is now |
| --- | --- |
| `returned`: sent, then Whop reversed, failed or canceled it (`applyPayoutState`, `payout-watch.ts`) | Whop's `failure.code` and `failure.message`, joined into one text in `PayoutState.failure`, then `audit_log.reason` and the ops alert |
| `rejected`: Whop refused it (`payWithdrawal`, `payouts.ts`) | The same places |
| `returned` or `rejected` by ops (`wd:return`, `wd:reject`) | What ops typed, in `audit_log.reason` |

## What to add

1. **`PayoutState.failureCode: string | null`**: Whop's `failure.code` on its own, before it is joined with the message.
2. **`withdrawals.return_reason`** (text, null), written in the same transaction that puts the money back
   (`reversePaidWithdrawal`, `rejectWithdrawal`), so it is never missing for a return that happened.
3. **`returnReason` on `Withdrawal`**, in `POST /wallet/withdrawals`, `GET /wallet` and `GET /wallet/transactions`. Null unless
   the status is `returned` or `rejected`. Absent or null, the web shows what it shows today, so either side can ship first.

`returnReason` is one of a short list, never Whop's text or what ops typed:

| Value | When | What the web will say |
| --- | --- | --- |
| `account_closed` | The bank says the account is closed | That bank account is closed. Add another bank. |
| `bank_details` | The routing or account number is wrong | The bank details didn't work. Check them and try again. |
| `name_mismatch` | The account isn't in the player's name | The account has to be in your name. |
| `other` | Any other code, or none | Your bank didn't take it. Try another bank, or contact support. |

- **Map by Whop's code, never by words in its message** (CLAUDE.md, money rule 1). Our tests use `account_closed` and
  `invalid_account`; the real list has to come from Whop. A code we don't know is `other`, and ops hear the code.
- **`other` must not blame the bank when Whop or ops stopped it.** `denied`, `canceled` and ops' own returns need a fifth value,
  `stopped`: "This withdrawal was stopped. Contact support."
- **Ops pick one:** `wd:return` and `wd:reject` take `--reason <value>`, `stopped` when they don't.
- **Older rows stay null.** Don't guess from the audit text.
- **Worth deciding with it:** an email when money comes back. Someone who isn't in the app doesn't know.

## The web's part, once that is live

One line under Status in the activity detail (`TransactionDetail.tsx`), and the same line in the Withdraw sheet when it is
refused on the spot. Nothing is built yet: no screen should wait on a field that doesn't exist.
