# "Before you pay": what it says, why it is true, and what a lawyer should read

The sheet is `apps/web/src/features/trust/BeforeYouPay.tsx`: on every pack page when signed out, and in Add funds.
The offer clock follows the existing Terms. No new acceptance is needed for that clock.

| Line | Source |
|---|---|
| Every item and its odds are on the pack's page | Pack page; Terms, "Packs and pulls" |
| Many pulls are worth less than the pack | Each pack's published odds ("Below pack price", 57% to 77% on the packs checked) |
| The draw is locked before you pay, and can be checked | Seed hash shown before purchase; Profile, Provable Odds |
| An opened pack is final; sell it back instead | Terms; Help, "Refunds" |
| Full value 2 minutes, 90% for the next 24 hours, then 80% | `packages/core/src/buyback/policy.ts` |
| $9.99 an item, US only, usually 5–10 business days | Terms; Help, "Shipping" |
| Sold out: we buy it from another store and ship it | Akash, 2026-12-27; [#43](https://github.com/Akash-Sathish8/WildCard-Rips/pull/43), in `overnight/integration` |
| From $10, US bank in your name, ID check, packs first | Terms, "Your balance"; `packages/core/src/payments/withdrawals.ts` |
| Wildcard Inc., Wilmington, Delaware; two business days | Terms; Help |

**Before launch:** the API with #43 is deployed before this page is (`docs/launch-release.md`). Someone has to read that inbox daily for the reply time to be true.

## For the lawyer

1. **Sold-out items.** The Terms don't say what happens. Is there a limit (a price, a time), and what if no store has it?
2. **"Every item comes from a US retailer", "Brand new".** How it works says both. Buying a sold-out item from "another store" keeps
   them true only if that store is a US retailer selling it new, not a reseller.
3. **Refunds.** The live pages say only that opened packs are final. A fuller policy (damaged or wrong item, a charge that never
   reached the balance) is in `docs/legal-drafts/refunds.html`, never published. Should it be, and does "final" hold in every state?
4. **"Money you add has to be used on packs first."** Is it clear enough before paying, and what happens to money someone adds and never uses?
5. **Offers.** A noon pull gets full value until 12:02 and 90% until 12:02 the following day, measured in elapsed time.
6. **"Wilmington, Delaware"** is the address in the Terms. If it is only the registered agent, is it right to show as who we are?
7. **Category names.** LEGO and other brand names head our packs. The Terms disclaim affiliation; is that enough there?
8. **Random items for money**, 18+, state by state: does this sheet need to say anything more?
9. **Creator links.** We keep which creator's link someone came by in their browser, and save it with the account (`docs/creator-links.md`).
   The privacy page now says so in one line, which only describes what the code does. **Still open:** is that wording enough, does it need
   to say what we use it for (counting sign-ups by creator), must players who already have an account be told, and is it right that
   the creator's name stays on the record after an account is deleted?
