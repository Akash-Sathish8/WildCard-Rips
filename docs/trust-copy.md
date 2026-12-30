# "Before you pay": what it says, why it is true, and what a lawyer should read

The sheet is `apps/web/src/features/trust/BeforeYouPay.tsx`: on every pack page when signed out, and in Add funds.
The offer clock follows the existing Terms. A noon pull gets full value until 12:02 and 90% until 12:02 the following day, measured in elapsed time.
The shipping and closure wording changed on 2026-12-30, and how item values are described on 2026-12-31. The Terms version moved each time: the app shows the new Terms once and asks each player to accept them.

| Line | Source |
|---|---|
| Every item and its odds are on the pack's page | Pack page; Terms, "Packs and pulls" |
| Many pulls are worth less than the pack | Each pack's published odds ("Below pack price", 57% to 77% on the packs checked) |
| The draw is locked before you pay, and can be checked | Seed hash shown before purchase; Profile, Provable Odds |
| An opened pack is final; sell it back instead | Terms; Help, "Refunds" |
| Full value 2 minutes, 90% for the next 24 hours, then 80% | `packages/core/src/buyback/policy.ts` |
| $9.99 an item, US only, usually 5–10 business days. Fragrance goes by ground in the contiguous US | Terms and Help, Shipping. See `AIR_ONLY_REGIONS` |
| Try another store. If none can ship, tell the player and credit shipping plus full pull value to the balance | [Runbook §5.2](runbook.md#52-a-prize-is-sold-out-at-its-store-or-cant-be-shipped) |
| From $10, US bank in your name, ID check, packs first | Terms, "Your balance"; `packages/core/src/payments/withdrawals.ts` |
| Wildcard Inc., Wilmington, Delaware; two business days | Terms; Help |

Check the support inbox daily to meet the reply time.

## For the lawyer

1. Confirm when sourcing ends and how to notify the player before the fee refund and buyout.
2. Confirm that alternate suppliers can deliver the exact item, new, from a US retailer.
3. Approve remedies for damaged or wrong items and missing credits. Help asks for the item name, and the tracking number and a photo if there are any. The [refund draft](legal-drafts/refunds.html) is unpublished.
4. Confirm how support resolves unused funds and small balances when closing an account.
5. Review state eligibility, brand names and the company address.
6. Confirm notice and retention periods for financial, audit, support and provider records. See [creator links](creator-links.md) for how attribution ends.
