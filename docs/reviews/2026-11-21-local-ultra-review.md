# Local ultra-level review: WildCard (2026-11-21)

Branch `feat/vault-v4` at b16a51d. 13 reviewers (5 on the branch diff against `main`, split into layers; 8 auditing the whole repo for user-experience and profit risks), each followed by an independent skeptic that re-read the code and tried to refute every finding. 26 agents, 1,114 tool calls, all read-only.

**Result:** 58 findings survived verification (36 confirmed, 22 plausible); 8 were rejected by the skeptics. By severity: critical 2, high 7, medium 17, low 32.

Verdicts: **CONFIRMED** = the skeptic verified the path and the harm; **PLAUSIBLE** = likely real, reachability not fully proven. Impact: user / profit / both / security.

## Summary

| # | Severity | Verdict | Impact | Finding | Where |
|---|---|---|---|---|---|
| 1 | critical | confirmed | both | Pools still shrink with every pull and nothing refills them: the $15 minis packs pause for good after about 15 rips, and sold-back bottles never go back into any pack | `packages/core/src/packs/purchase.ts:117` |
| 2 | critical | confirmed | both | Withdrawals are a dead end for every account made through the current sign-up: the ID check needs a legal name, birthday and address that neither app ever asks for | `apps/api/src/routes.ts:579` |
| 3 | high | confirmed | user | iOS Release can't deposit on the production processor (NMI) and tells the user 'Paid' anyway | `apps/ios/Rip/Features/Wallet/WalletView.swift:326` |
| 4 | high | confirmed | both | Pack EV is only centred on its target when weights are solved; after that it drifts across a wide band, the live per-level EV is public, and Wild can reach 97% | `packages/core/src/packs/purchase.ts:161` |
| 5 | high | confirmed | profit | Odds are only re-solved once a day, so payout drifts above target between runs: Classic averages about 92% and Wild about 94%, reaching 97% | `apps/api/src/jobs.ts:75` |
| 6 | high | confirmed | security | A link to /packs/<slug>?resume=open makes a signed-in user buy that pack, with no tap needed | `apps/web/src/features/packs/PackDetailView.tsx:60` |
| 7 | high | confirmed | user | Collection 'View fairness proof' marks every honest pull as failed once the seed is rotated | `apps/ios/Rip/Features/Collection/CollectionView.swift:197` |
| 8 | high | confirmed | both | Release builds point at the retired API host, so a shipped app can't reach production | `apps/ios/project.yml:54` |
| 9 | high | confirmed | user | The withdrawal ID check always fails with 'Finish sign-up first'; legal name and birthday are never collected | `apps/ios/Rip/Features/Wallet/WalletView.swift:137` |
| 10 | medium | plausible | both | Feed coverage guard counts products that are permanently out of the feed, so the daily reprice eventually aborts every day | `packages/core/src/pricing/rebalance.ts:147` |
| 11 | medium | plausible | profit | Refunded or charged-back NMI deposits stay spendable and withdrawable, and ops have no tool to claw them back | `apps/api/src/nmi-webhook.ts:39` |
| 12 | medium | confirmed | user | Site Terms and landing page promise per-bottle odds the apps never show (only odds by tier) | `apps/site/public/terms.html:41` |
| 13 | medium | confirmed | user | iOS Collection 'View fairness proof' shows failed checks for valid pulls once the seed is revealed | `apps/ios/Rip/Core/FairnessVerifier.swift:77` |
| 14 | medium | plausible | profit | The documented margin floor (cost + processor fee + expected shipping) is not built; marginBps only goes into a report, uses Classic odds, and is null with the current feed | `packages/core/src/pricing/rebalance.ts:437` |
| 15 | medium | plausible | profit | Chargebacks, refunds and voids of credited deposits only send an email: no clawback, no freeze, and the user's pending withdrawals and shipments keep going | `apps/api/src/nmi-webhook.ts:57` |
| 16 | medium | confirmed | user | iOS: closing the rip while it is buying cancels the request on the phone, but the server still buys; the balance stays stale and a second tap buys again | `apps/ios/Rip/Features/Rip/RipView.swift:87` |
| 17 | medium | confirmed | user | Web: a background pack refetch silently buys again at different odds after a failed purchase, and the vault stays shut | `apps/web/src/features/rip/RipStage.tsx:84` |
| 18 | medium | confirmed | user | Every screen is a React.lazy chunk with no error boundary, so a failed chunk load (after a deploy, or on a flaky network) blanks the whole app | `apps/web/src/app/App.tsx:12` |
| 19 | medium | confirmed | user | The Withdraw sheet keeps its 'Requested' state, so a second withdrawal is impossible until the user leaves the Wallet tab | `apps/web/src/features/wallet/Withdraw.tsx:85` |
| 20 | medium | confirmed | user | The Packs tab spins forever when the region returns no packs | `apps/ios/Rip/Features/Packs/PacksView.swift:55` |
| 21 | medium | confirmed | user | No 'Forgot password' on iOS: email users who forget their password are locked out of the app | `apps/ios/Rip/Features/Onboarding/AccountStep.swift:209` |
| 22 | medium | plausible | profit | Blocking a user leaves their pending withdrawals and shipments in the ops payout and ship queues, unmarked | `apps/api/src/scripts/ops.ts:192` |
| 23 | medium | confirmed | security | Emailed 6-digit codes can be guessed forever with no account lockout; a password reset needs only the email, so any account can be taken over | `apps/api/src/auth.ts:295` |
| 24 | medium | plausible | security | Per-IP rate limits key on the full IPv6 address, so one /64 gets unlimited budgets, including unlimited argon2 work on the single API container | `apps/api/src/routes.ts:124` |
| 25 | medium | plausible | both | Card-testing cap allows about 960 attempts per account per day and returns NMI's raw decline text | `apps/api/src/routes.ts:136` |
| 26 | medium | confirmed | user | Account deletion forfeits whatever the balance is when the request arrives, not what the user confirmed, and ignores pending withdrawals | `apps/api/src/routes.ts:311` |
| 27 | low | plausible | profit | Price feed freshness is never checked although the job claims to pull bottles 'without a fresh price' | `packages/core/src/pricing/rebalance.ts:116` |
| 28 | low | plausible | both | Items in admin-paused or draft packs are never repriced, so reactivating such a pack sells on stale prices and odds | `packages/core/src/pricing/rebalance.ts:276` |
| 29 | low | plausible | user | Daily reprice of owned items changes the shipping fee after the reveal showed 'Free shipping' | `packages/core/src/shipping/shipments.ts:136` |
| 30 | low | confirmed | user | Old 'drone' loop keeps playing through the reveal when the new score engine takes over mid-opening | `apps/web/src/features/vault/beats.ts:16` |
| 31 | low | confirmed | user | Reveal and decision panel no longer show how full a partial bottle is | `apps/web/src/features/vault/VaultOpening.tsx:1017` |
| 32 | low | confirmed | both | New context docs say packs draw with replacement and never repeat a bottle; the code does neither | `docs/WILDCARD.md:78` |
| 33 | low | confirmed | user | Glass bottle TimelineView never pauses after a slosh kick: the Metal shader runs at the display refresh rate for as long as the bottle is on screen | `apps/ios/Rip/Features/Rip/Art/ItemVisual.swift:199` |
| 34 | low | confirmed | user | ImagePipeline.surfaceMaps keeps every result for the whole session, including failures: unbounded memory, and one network blip disables glass/AR for that photo | `apps/ios/Rip/Features/Rip/Art/ItemVisual.swift:28` |
| 35 | low | confirmed | profit | A player can undo an ops ID-check rejection by asking for the ID check again (manual payouts) | `apps/api/src/routes.ts:592` |
| 36 | low | plausible | profit | NMI refund accounting credits refunds to the first sale on the order, so a webhook retry tries to refund an already-refunded second sale and raises a false 'REFUND FAILED' alert | `apps/api/src/nmi.ts:132` |
| 37 | low | plausible | user | Web card form can be submitted with untouched (empty) card fields, which leaves the Pay button spinning | `apps/web/src/features/wallet/CardFields.tsx:113` |
| 38 | low | plausible | user | DELETE /me forfeits the cash balance with no expected-amount check, while withdrawals are on | `apps/api/src/routes.ts:304` |
| 39 | low | plausible | user | A withdrawal marked paid can never be reversed, so a failed or bounced payout keeps the user's money | `packages/core/src/payments/withdrawals.ts:158` |
| 40 | low | plausible | user | A payment that arrives for a deposit made under the previous provider is silently dropped: not credited, not refunded, no alert | `apps/api/src/deposit-credit.ts:23` |
| 41 | low | plausible | user | Coinflow 'Settled' doesn't re-check who won the providerRef claim, so a second payment for one deposit is kept and never refunded | `apps/api/src/coinflow-webhook.ts:94` |
| 42 | low | plausible | both | Ops cancel or reject after account deletion credits a dead account and strands the bottle outside inventory | `packages/core/src/accounts/closure.ts:28` |
| 43 | low | plausible | user | Neither the pool nor the odds are committed before purchase, so 'locked before you pay' isn't true and the draw can be steered without breaking the proof | `packages/core/src/packs/purchase.ts:105` |
| 44 | low | plausible | profit | The daily reprice never checks a feed's as_of date, so a frozen or stale supplier CSV silently keeps old prices | `packages/core/src/pricing/rebalance.ts:314` |
| 45 | low | confirmed | user | The daily feed reprice ignores condition, vintage and fill, so a tester can automatically get a sealed bottle's price and go back into its pack | `packages/core/src/pricing/rebalance.ts:327` |
| 46 | low | plausible | user | Coinflow deposit stays pending for good after 'Authorized' followed by a decline or fraud flag, and retries tell the user it was paid | `apps/api/src/coinflow-webhook.ts:119` |
| 47 | low | confirmed | both | INSUFFICIENT_FUNDS -> 'Add funds' sizes the payment from the stale client balance (always the $10 minimum), so players pay twice | `apps/web/src/features/packs/PackDetailView.tsx:101` |
| 48 | low | confirmed | user | iOS: a shipment that finishes after the ship sheet is dismissed never reaches the rip, and the old response is applied to the next rip | `apps/ios/Rip/Features/Rip/RipView.swift:175` |
| 49 | low | plausible | user | The documented production web build drops VITE_GOOGLE_CLIENT_ID and VITE_MAPKIT_TOKEN, so Google sign-in and address search silently disappear | `docs/WILDCARD-CONTEXT.md:592` |
| 50 | low | plausible | both | Card deposits go to NMI with no cardholder name, billing address or ZIP: the card form asks for none, and sign-up never collects them | `apps/api/src/nmi.ts:180` |
| 51 | low | confirmed | user | If /me fails right after a successful code check, the user is stuck on the code screen with no message, and retrying fails | `apps/web/src/app/model.tsx:100` |
| 52 | low | confirmed | user | With withdrawals switched off, the wallet tells already-verified users the button 'Opens after ID verification' | `apps/web/src/features/wallet/WalletView.tsx:88` |
| 53 | low | confirmed | user | Shipments list never says which item is in each parcel, and a shipped bottle disappears from the Collection | `apps/web/src/features/shipping/ShipmentsView.tsx:97` |
| 54 | low | confirmed | user | Deposit sheet: amounts over the $2,500 cap just disable the button with no explanation | `apps/web/src/features/wallet/DepositSheet.tsx:207` |
| 55 | low | confirmed | user | 'Try again' after PRICE_CHANGED repeats the same stale price and fails every time | `apps/ios/Rip/Features/Rip/RipModel.swift:61` |
| 56 | low | confirmed | user | The sell button gets stuck on 'Offer updating…' and keeps showing the expired full-value price | `apps/ios/Rip/Features/Rip/DecisionPanel.swift:387` |
| 57 | low | confirmed | user | iOS lets players enter deposits up to $10,000 but the server caps them at $2,500 | `apps/ios/Rip/Core/Money.swift:13` |
| 58 | low | confirmed | security | /auth/email/start reveals whether an email has an account and which kind, despite the stated no-enumeration policy | `apps/api/src/auth.ts:212` |

## Findings

### 1. Pools still shrink with every pull and nothing refills them: the $15 minis packs pause for good after about 15 rips, and sold-back bottles never go back into any pack

**CRITICAL** · CONFIRMED · impact: both · `packages/core/src/packs/purchase.ts:117` · found by: Audit: buyback, reprice, margin

**What goes wrong:** Each purchase marks the drawn pool entry 'pulled'. sellBack only sets the item back to 'available'. No code (API route, ops command or rebalance) ever moves an entry out of 'pulled' or adds a sold-back or forfeited item to a pool. addToPool and activatePack are called only from the seed. I ran an offline simulation of the solver logic on docs/fragrance-catalog.json (the same 2,878 units production was seeded with). Minis ($15) has 327 units but only 27 are below $14.25 (95% of price), and the median bottle is $23.99. The solver piles the odds onto those few cheap units, so they go first. After 13-18 rips the cheapest bottle left is above 95% of the price. solveWeights then returns 'infeasible' and the rebalance pauses the pack (pausedBy='rebalance'). The 5-minute tick retries forever and can never succeed. Her-minis dies after about 23-26 rips. Daily-wear and designer-edit die after about 200-240 rips, niche-reserve after about 78. The cheapest entry packs, the ones most players start with, become unbuyable for everyone. Meanwhile WildCard has paid cash for every sold-back bottle, which then sits 'available' outside every pool. docs/decisions.md 2026-11-14 and WILDCARD.md say packs are 'fixed-odds and drawn with replacement'; that was never built.

**Evidence:**

```
purchase.ts:115-119
  .update(schema.poolEntries)
  .set({ status: 'pulled', pulledAt: now })
  .where(and(eq(schema.poolEntries.id, chosen.entryId), eq(schema.poolEntries.status, 'active')))

buyback/actions.ts:73-76
  await tx.update(schema.items)
    .set({ status: 'available', ownerUserId: null, costBasisCents: offer.cents, updatedAt: now })   // pool entry stays 'pulled'

rebalance.ts:297 (candidates never include pulled entries)
  .where(and(eq(pe.packId, packId), sql`(${pe.status} = 'active' OR (${pe.status} = 'removed' AND ${pe.removedReason} IN ('unpriced','out_of_stock','held')))`))

grep: addToPool/activatePack used only in apps/api/src/scripts/seed.ts; seed skips any pack whose slug exists.
```

**Fix:** Build the decided model: draw with replacement (do not flip the entry to 'pulled'; keep entries active and use an in-stock flag). If depletion stays, then sellBack (and account closure) must put the unit back in its pack's pool in the same transaction, the guard re-runs, and ops needs a restock command (add units, re-pool available items).

**Skeptic's check:** Confirmed in feat/vault-v4. purchase.ts:115-119 sets the drawn pool_entries row to 'pulled'. buyback/actions.ts:73-76 only sets the item back to 'available' and never touches pool_entries. The candidate query in rebalance.ts:297 selects only active entries, or removed ones with reason unpriced/out_of_stock/held, so a 'pulled' entry can never come back. pool_entries inserts happen only in pool.ts:242 (addToPool). That is called only from seed.ts:173, which skips existing slugs, and test helpers. ops.ts:102-350 has no restock or pool command, and routes.ts has no pool admin route. I re-ran the exact solver (volatility.ts solveShape, alpha bisected in [-8,8], weights 1..1e6) with the ev_guard-pause -> tick re-solve loop on docs/fragrance-catalog.json. Results: minis died after 13-16 pulls, her-minis 43, niche-reserve 77, daily-wear 211, designer-edit 244. Classic becomes 'infeasible' and the pack stays paused forever (rebalance.ts:404-425; the jobs.ts:75 tick retries indefinitely). One correction: the real limit is the alpha<=8 bisection range, not 'the cheapest unit above 95% of price'; minis died with a $10.99 unit still in the pool. The outcome is the same. This is also a known open item (TODO.md:67) that contradicts docs/decisions.md:26.

### 2. Withdrawals are a dead end for every account made through the current sign-up: the ID check needs a legal name, birthday and address that neither app ever asks for

**CRITICAL** · CONFIRMED · impact: both · `apps/api/src/routes.ts:579` · found by: Audit: web UX, Audit: compliance & abuse

**What goes wrong:** A new user signs up on the web (state plus the 18+/Terms switch only), deposits, plays and sells back, then taps Withdraw. Production runs PAYOUTS_PROVIDER=manual, so startWithdraw (WalletView.tsx:118-125) calls api.startIdentityCheck(null). POST /me/identity/session throws ONBOARDING_REQUIRED, 'Finish sign-up first.', because legalFirstName, legalLastName, claimedDateOfBirth and the address are null. The user sees that alert, but no screen anywhere collects these fields. PUT /me/profile exists on the API, but apps/web/src/api/client.ts has no method for it and iOS never calls updateProfile. kycStatus therefore never leaves 'none', the KYC_REVIEW_REQUESTED alert never reaches ops, and requestWithdrawal refuses with KYC_REQUIRED. No new user can ever cash out, on web or iOS, even though withdrawals are switched on in production.

**Evidence:**

```
routes.ts:578-581
    const address = await addressFor(ctx.db, user.id);
    if (!address || !user.legalFirstName || !user.legalLastName || !user.claimedDateOfBirth) {
      throw new DomainError('ONBOARDING_REQUIRED', 'Finish sign-up first.');
    }
EligibilityStep.tsx header: "Name, birthday and street address wait until they're needed."
WalletView.tsx:120-124: if (wallet?.payoutMode === 'manual') { ... else await afterIdentity(await api.startIdentityCheck(null)); return; }
rg 'me/profile|updateProfile(' finds only LiveAPIClient/Mock definitions; nothing in apps/web/src calls it.
```

**Fix:** Before the ID check, add a step to the web and iOS withdraw flows that collects the legal name, birthday (PUT /me/profile) and home address (PUT /me/address, reusing AddressForm). Branch on the ONBOARDING_REQUIRED code and open that form instead of showing 'Finish sign-up first.' Also add api.updateProfile to client.ts.

**Skeptic's check:** routes.ts:578-581 throws ONBOARDING_REQUIRED when legalFirstName/legalLastName/claimedDateOfBirth/address are missing. The only writer of legalFirstName is profile.ts:60 (PUT /me/profile, routes.ts:350). apps/web/src/api/client.ts has no profile method, and on iOS updateProfile is declared (APIClient.swift:54, LiveAPIClient.swift:86) but never called. OnboardingModel.swift:29-30 says sign-up no longer asks for a birthday, and the web EligibilityStep defers name, birthday and address. Production config apps/api/deploy/wrangler.jsonc:48-49 sets PAYOUTS_PROVIDER=manual and WITHDRAWALS_ENABLED=true. Both web (WalletView.tsx:123 startIdentityCheck(null)) and iOS (WalletView.swift:142, and the SSN sheet) hit this throw, so kycStatus stays 'none' and the withdrawal is refused. Ops can set KYC by hand with ops user:kyc, but the user gets no path to it in the app.

Also reported as: No client ever collects legal name or birthday, so the ID check always fails and no new user can withdraw

### 3. iOS Release can't deposit on the production processor (NMI) and tells the user 'Paid' anyway

**HIGH** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Wallet/WalletView.swift:326` · found by: Audit: money & ledger, Audit: iOS UX, Branch: older work (NMI, site), Audit: payments & webhooks

**What goes wrong:** Production runs PAYMENTS_PROVIDER=nmi (apps/api/deploy/wrangler.jsonc:47), and Release iOS builds use the live API (AppModel.makeDefault). An iOS user taps Add funds for $50. POST /wallet/deposit creates a pending deposit. NMI's createPayment returns { checkoutUrl: null, cardForm } (nmi.ts:157). The iOS client ignores cardForm. With no checkoutUrl it goes to waitForCredit, polls for 20 s, then sets paidAwaitingCredit and shows 'Paid. Your balance will update shortly.' No card was ever asked for or charged, so no credit ever arrives. iOS users can't fund their account at all, and the app tells them they paid. That sends people to support or chargeback-style complaints, and it creates a pending deposit row on every try.

**Evidence:**

```
WalletView.swift:
```
case "pending":
    guard let link = res.checkoutUrl, let url = URL(string: link) else {
        // Nothing left to pay on this deposit (paid on an earlier try); wait for the credit.
        await waitForCredit(res.deposit.id)
        return
    }
...
paidAwaitingCredit = true
...
Text("Paid. Your balance will update shortly.")
```
nmi.ts:
```
async createPayment() {
  return { providerRef: null, checkoutUrl: null, cardForm, settled: false };
}
```
There is no `cardForm` anywhere under apps/ios/Rip.
```

**Fix:** Until iOS supports NMI card fields: have the server refuse app-client deposits when the provider has only a cardForm (a clear 409/451 such as 'Add funds on the web'). In the iOS client, treat pending + no checkoutUrl + a cardForm (or no providerRef) as 'can't pay here', not as 'Paid'. Long term, add the Collect.js card-fields flow to iOS.

**Skeptic's check:** Production and staging both set PAYMENTS_PROVIDER=nmi (apps/api/deploy/wrangler.jsonc:47,87). nmi.ts:159 createPayment returns { providerRef:null, checkoutUrl:null, cardForm }. startDeposit (packages/core/src/payments/deposits.ts:127-146) passes that back with no check on the client kind, and POST /wallet/deposit (routes.ts:611-634) returns cardForm. iOS DepositResponse (Models.swift:550) has no cardForm field. Release builds use the live API (AppModel.swift:33-39). WalletView.swift:326-329 handles pending with no checkoutUrl by calling waitForCredit. That polls 20 times (lines 356-377) and then sets paidAwaitingCredit, which shows 'Paid. Your balance will update shortly.' (line 256). No card was ever charged, so the deposit stays pending. The only iOS path to /wallet/deposits/:id/pay doesn't exist. iOS users can't deposit in production and are told they paid. Kept at high because this applies only to Release builds pointed at production; TestFlight demo builds use the mock.

Also reported as: With the production NMI provider, iOS 'Add funds' says 'Paid' although nothing was charged; deposits can't be made in the app; iOS app cannot deposit under the NMI provider that this branch deploys, and tells the user "Paid" when no card was charged; iOS Release app can't pay with NMI (production provider): no card form, and after 20 seconds it tells the user 'Paid. Your balance will update shortly.' with nothing charged

### 4. Pack EV is only centred on its target when weights are solved; after that it drifts across a wide band, the live per-level EV is public, and Wild can reach 97%

**HIGH** · CONFIRMED · impact: both · `packages/core/src/packs/purchase.ts:161` · found by: Audit: odds, EV, fairness, Branch: volatility, Audit: purchase & rip flow

**What goes wrong:** Weights are solved once (seed, or the daily reprice). After each pull the code only checks that every level is still inside its band (Classic 85-95%, Steady 83-93%, Wild 87-97%, because bandFor moves the whole band by +/-200). It never re-solves. For a removed entry j, the change in EV is about (w_j/W)(EV - v_j), so the expected drift per pull is about sum(w_j^2 (EV - v_j))/W^2. Under Classic (alpha > 0), the cheap units carry the large weights, so that sum is positive: each common pull raises the remaining pool's EV. A busy pack climbs from 90% toward 95% until a pull crosses the ceiling. The guard then pauses the whole pack ('temporarily unavailable' for every buyer) until the 5-minute tick re-solves it. Wild runs the same way up to 97%, which is above the 95% ceiling set on the pack. GET /packs (no login) returns volatilities[].evRatioBps live for every level. A player can poll it, buy only when, say, Wild shows 96-97%, and sell back within 2 minutes at 100% of FMV. On those rips WildCard keeps about 3% of the price before card processing fees. The pause also triggers when the level a player did not choose drifts (firstLevelFailure checks every offered level), and Steady players can be served down to 83% against an 88% target.

**Evidence:**

```
purchase.ts:160-163
  // The pull changed the pool: re-check EV for the next buyer.
  const remaining = pool.filter((p) => p.entryId !== chosen.entryId);
  const guard = await applyEvGuard(tx, pack, remaining, 'pull', now);

volatility.ts:37-40
  const d = EV_OFFSET_BPS[level];
  return { priceCents: band.priceCents, targetEvBps: band.targetEvBps + d, evBandLowBps: band.evBandLowBps + d, evBandHighBps: band.evBandHighBps + d };

seed.ts: const band = { priceCents: spec.priceCents, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };

views.ts volatilityDto: evRatioBps: ev ? Number((ev.weightedSum * 10_000n) / (ev.totalWeight * pack.priceCents)) : 0,

jobs.ts:75 const resumed = await repriceAndRebalance(ctx, ACTOR, { feed: null, onlyAutoPaused: true }); // only paused packs are re-solved between daily runs
```

**Fix:** Re-solve every level's weights for the remaining pool inside the purchase transaction, right after the pull. The solver is deterministic and cheap (60 bisection steps x N), and the pack lock is already held. Write the new weights so each pull leaves the pack at its target instead of letting it drift to the band edge. Re-solve instead of pausing on above_band. Cap each level's ceiling at the pack's evBandHighBps (or check high + 200 <= the business ceiling in createPack). Publish the target EV per level rather than the live drifting ratio.

**Skeptic's check:** The core claim holds, and the pause effect is worse than reported. The polling/cherry-pick part does not add harm. Checked path: purchase.ts:160-163 calls applyEvGuard on the remaining pool after each pull, and pool.ts applyEvGuard/firstLevelFailure only check bands and pause the pack (any offered level failing pauses the whole pack). Weights are re-solved only in rebalance.ts rebalancePack (solveWeights + solveVolatility at ~381). jobs.ts:75 runs that every 5 min with onlyAutoPaused:true, so active packs are skipped ('not paused by the EV guard'); a full re-solve happens only in the daily run. bandFor (volatility.ts:37-40) gives Wild 87-97% on the seeded 85/90/95 band (seed.ts). views.ts:214 publishes the live evRatioBps per level. I simulated the real solver on docs/fragrance-catalog.json (Classic alpha-solve, then random pulls until any level left its band). Mid packs drift up: average Classic EV served is about 92.3% on daily-wear, designer-edit and her-* packs, against a 90% target. Wild averages about 94%, and nearly every run leaves through the top of the band, so this is a systematic margin leak of about 2-3 points. The $15 Minis pack is worse: one $6.99 unit carries about 21% of the Classic weight, and pulling it leaves the pool at 101.4% EV, which is above band, so the pack auto-pauses. On average Minis/Her Minis pause after about 4 pulls and stay unavailable until the next 5-minute tick, which blocks the entry-level pack for most buyers under load. The cherry-pick angle is weak: the live ceiling (97%) is below 100%, so a player still loses on average. It only shifts margin, which the drift already covers.

Also reported as: Steady/Wild odds are never re-solved after a pull, but every pull's EV guard checks them: whole packs pause about twice as often (mostly Wild going above 97%), and Wild averages about 94% instead of 92%; The 100% sell-back window starts at purchase, not reveal, and the Sell button keeps showing the expired full-value amount

### 5. Odds are only re-solved once a day, so payout drifts above target between runs: Classic averages about 92% and Wild about 94%, reaching 97%

**HIGH** · CONFIRMED · impact: profit · `apps/api/src/jobs.ts:75` · found by: Audit: buyback, reprice, margin

**What goes wrong:** After each pull, applyEvGuard pauses the pack only when a level leaves its band (85-95% Classic, 87-97% Wild, from bandFor's +200 offset). Removing a unit never re-solves the weights. Most pulls take a cheap unit, because that is where the weight sits, so every pull nudges EV up. The 5-minute tick re-solves only packs that are already paused (onlyAutoPaused: true). A full re-solve to 90% happens once a day. My offline simulation of the exact solver on the seeded pools, with buyers alternating Classic and Wild, gave average payout at sale of 91.5-92.5% for Classic and 93.8-94.3% for Wild, with Wild reaching 96.9-97.0% before the guard fires. Every bottle's cost basis equals its shown FMV (catalog-prices cost_cents == catalog value for all 2,687 priced units). So a 2-4 point drift is 20-40% of the house's gross margin.

**Evidence:**

```
jobs.ts:75  const resumed = await repriceAndRebalance(ctx, ACTOR, { feed: null, onlyAutoPaused: true });

purchase.ts:161-163
  const remaining = pool.filter((p) => p.entryId !== chosen.entryId);
  const guard = await applyEvGuard(tx, pack, remaining, 'pull', now);   // only pauses if outside band; never re-solves

volatility.ts:24  export const EV_OFFSET_BPS = { steady: -200, classic: 0, wild: 200 };
seed.ts:153  evBandLowBps: 8500, evBandHighBps: 9500
```

**Fix:** Re-solve every level's weights to target inside the purchase transaction after removing the pulled unit (the solver is deterministic and fast), or draw with replacement so EV never moves. Also narrow the band, for example 89-91%, so drift can't sit at 95-97%.

**Skeptic's check:** purchase.ts:161-163 calls applyEvGuard on the remaining pool. pool.ts:89-98 only pauses when a level leaves its band and never re-solves. jobs.ts:75 re-solves only auto-paused packs, and the full re-solve to target runs once a day (jobs.ts:78-83). volatility.ts:24/38-40 gives Wild a band of 87-97%, and seed.ts:153 sets 85-95%. My re-run of the solver with alternating Classic/Wild pulls and no daily re-solve gave these average payouts at sale: Classic 91.0-91.7% (daily-wear, designer-edit, minis, her-minis); Wild 93.0-94.3%, max 96.9-97.0%. That matches the finding. Caveats: the daily re-solve shrinks the drift when volume is low, and niche-reserve drifts the other way (Classic about 88.3%, Wild about 90.9%). So the margin leak is real for most packs but is not uniform.

### 6. A link to /packs/<slug>?resume=open makes a signed-in user buy that pack, with no tap needed

**HIGH** · CONFIRMED · impact: security · `apps/web/src/features/packs/PackDetailView.tsx:60` · found by: Audit: purchase & rip flow

**What goes wrong:** Someone posts or DMs https://<web-app>/packs/ace-reserve?resume=open&volatility=wild. A signed-in player whose balance covers the pack clicks it. PackDetailView reads resume=open straight from the URL. Once the pack details and /me have loaded, it calls setRipping(true). RipStage then buys the pack the moment it mounts. Real balance is spent at Wild odds (and Wild is saved as their default) without the player ever pressing Open pack. A signed-out player who clicks the link, signs in and lands back on the page gets the same automatic purchase. The URL flag is not tied to any deposit that is actually pending.

**Evidence:**

```
PackDetailView.tsx:60 `const [resume, setResume] = useState(params.get('resume') === 'open');`
:81-88 `if (!resume || !detail || detail.status === 'paused') return; if (app.balance >= price) { setResume(false); clearParam('resume'); setRipping(true); }`
RipStage.tsx:82-88 `// Buy as the stage opens ... useEffect(() => { ...; void buy(); }, [buy]);`
lib/volatility.ts: `/** The remembered choice, with ?volatility=wild as a deep link that also sticks. */ const linked = params.get('volatility');`
The only legitimate source is pendingDeposit.ts (sessionStorage `wallet.pendingDeposit`.resumeTo), and PackDetailView never checks it. WalletReturn's declined-card 'Not now' also navigates to resumeTo, which arms an automatic purchase the player just turned down.
```

**Fix:** Don't trust the query string. When DepositSheet starts a 'Pay and open' checkout, save a one-time token (for example the depositId plus the pack id) in sessionStorage. Only auto-open when WalletReturn hands back a succeeded deposit matching that token, then delete it. Otherwise drop the resume flag and require an Open pack tap. Ignore ?volatility= when it arrives together with resume, or never persist it.

**Skeptic's check:** apps/web/src/features/packs/PackDetailView.tsx:60 seeds `resume` from the query string with nothing else checked. The effect at :81-88 calls setRipping(true) once detail has loaded and app.balance >= price. RipStage.tsx:84-88 then calls buy() on mount (useRipModel.ts:66-82 -> api.purchase). Nothing ties the flag to a real deposit: pendingDeposit.ts is only read by WalletReturn.tsx, and the route (App.tsx:73) has no other guard. A signed-out visitor sees OnboardingFlow at the same URL, so after sign-in MainTabs renders /packs/:slug?resume=open and the purchase fires. ?volatility=wild is applied for that page view (lib/volatility.ts:27-29), so the rip uses Wild odds. One correction: the linked value is NOT written to localStorage (only set() persists it), so 'Wild is saved as their default' is wrong. The 'Not now after a decline' sub-claim is weak, because the balance is still short then, so the effect won't fire. The core one-click, unconsented real-money purchase is real.

### 7. Collection 'View fairness proof' marks every honest pull as failed once the seed is rotated

**HIGH** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Collection/CollectionView.swift:197` · found by: Audit: iOS UX

**What goes wrong:** The player keeps a pull in the vault, then rotates their seed in Profile > Provable Odds, which reveals serverSeed on all past pulls. Collection > bottle > 'View fairness proof' opens PullFairnessSheet with the PullView from GET /vault. LiveAPIClient.vault() calls '/vault' without include=pool, and the server leaves poolSnapshot out of list responses. FairnessVerifier.verify hits `guard let pool = proof.poolSnapshot` and returns hmacMatches/rollMatches/winnerMatches = false. The sheet then shows red xmark.octagon icons for 'Roll recomputed' and 'Roll picks this item' on a pull that is fair. The mock's vault always includes poolSnapshot, so this never shows up in Debug or TestFlight.

**Evidence:**

```
LiveAPIClient.swift:129 `func vault() async throws -> VaultResponse { try await send("GET", "/vault") }`
views.ts: `...(snapshot ? { poolSnapshot: ... } : {})` with includePool false for getVault by default
FairnessVerifier.verify: `guard let pool = proof.poolSnapshot, let d = draw(...) else { return Report(commitmentMatches: commitment, hmacMatches: false, rollMatches: false, winnerMatches: false, recomputed: nil) }`
CollectionView.swift:197 `.sheet(isPresented: $showProof) { PullFairnessSheet(pull: pull) }`
```

**Fix:** Before opening PullFairnessSheet from the collection, fetch the full pull with `app.api.pull(id:)`, since GET /pulls/:id always includes the pool. Alternatively, request `/vault?include=pool`. Also have PullFairnessSheet show 'not loaded' rather than a failure when poolSnapshot is nil.

**Skeptic's check:** The collection list never asks for the pool. LiveAPIClient.swift:129 calls `/vault` without `include=pool`, routes.ts:500 passes `includePool: req.query.include === 'pool'`, and views.ts:354/400 then sets pool to null and leaves out `poolSnapshot`. serverSeed is still filled from fairnessSeeds.serverSeedRevealed (views.ts:358/398), so once the seed is rotated PullFairnessSheet.swift:12-15 runs the verifier. FairnessVerifier.swift:77-79 finds no pool and returns hmac, roll and winner all false, so a fair pull shows red xmark.octagon icons. CollectionView.swift:197 opens the sheet with the vault PullView. The Profile path is fine because pulls() requests include=pool (LiveAPIClient.swift:127). The bug is only in the Collection path.

### 8. Release builds point at the retired API host, so a shipped app can't reach production

**HIGH** · CONFIRMED · impact: both · `apps/ios/project.yml:54` · found by: Audit: iOS UX

**What goes wrong:** A Release (App Store) build reads RipAPIBaseURL = https://wildcard-api.akashsathish.com. Production now runs on https://api.ripwildcard.com (README, docs/WILDCARD.md, decisions.md; the API refuses requests that don't come through Cloudflare carrying the origin secret). TODO.md:121 says the iOS Release URL still has to be moved. As built today, the app sends sign-in, /me and every money call to the old host. Users get 'Can't connect' at launch or failed sign-ins, and the Apple notification URL is stale too. Debug and Beta builds use the in-app mock, so this never shows up in QA.

**Evidence:**

```
project.yml:52-54 `Release:\n  EXCLUDED_SOURCE_FILE_NAMES: ...\n  RIP_API_BASE_URL: https://wildcard-api.akashsathish.com`
README.md:60 `The API runs as one Cloudflare Container behind a Worker on api.ripwildcard.com`
TODO.md:121 `Put it on api.ripwildcard.com ... instead of wildcard-api.akashsathish.com, and update the Release API URL in apps/ios/project.yml`
```

**Fix:** Set RIP_API_BASE_URL to https://api.ripwildcard.com for Release (and Beta). Update the Sign in with Apple server-to-server notification URL to match.

**Skeptic's check:** apps/ios/project.yml:54 (Release) and :59 (Beta) set RIP_API_BASE_URL to https://wildcard-api.akashsathish.com. Info.plist:48 and AppModel.swift:38 read that value. The production Worker serves only `api.ripwildcard.com` (wrangler.jsonc:22, staging api-staging.ripwildcard.com:62), and README.md:60 says the same. TODO.md:121 still lists the Release URL change as open. The API checks an origin secret that only that Worker adds (app.ts:108), so a Release build cannot reach production. Beta uses the mock, so QA never sees it.

### 9. The withdrawal ID check always fails with 'Finish sign-up first'; legal name and birthday are never collected

**HIGH** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Wallet/WalletView.swift:137` · found by: Audit: iOS UX

**What goes wrong:** With withdrawals switched on, a player with kycStatus 'none' taps Withdraw. The IdentitySheet asks for the last 4 of their SSN and says 'Checked by Coinflow'. The server's /me/identity/session then requires address, legalFirstName, legalLastName and claimedDateOfBirth, or throws ONBOARDING_REQUIRED 'Finish sign-up first.' Sign-up no longer asks for name or birthday, and nothing in the app (or on the web) calls PUT /me/profile. The user has nothing to finish, so nobody can verify and cash out. The manual-payouts alert (KYC_REVIEW_REQUESTED) never fires either, because the route throws before calling payouts.verifyIdentity, so ops never hear about it. The production config is PAYOUTS_PROVIDER=manual, yet the sheet still collects SSN digits and names Coinflow. The mock verifies instantly, which hides all of this.

**Evidence:**

```
WalletView.swift:137-139 `case .none, .rejected:\n askingSSN = true`
routes.ts /me/identity/session: `if (!address || !user.legalFirstName || !user.legalLastName || !user.claimedDateOfBirth) { throw new DomainError('ONBOARDING_REQUIRED', 'Finish sign-up first.'); }`
`grep updateProfile apps/ios/Rip` -> only APIClient/LiveAPIClient/Mock, no caller
MockAPIClient.startIdentityCheck: `kyc = .verified; return IdentitySessionResponse(status: "verified", verificationUrl: nil)`
```

**Fix:** Add a step before the ID check that collects legal name, birthday and address (PUT /me/profile and /me/address) when they're missing. Map ONBOARDING_REQUIRED to that step. Read wallet.payoutMode and skip the SSN sheet and the Coinflow wording when payouts are manual.

**Skeptic's check:** routes.ts:579-581 throws ONBOARDING_REQUIRED unless address, legalFirstName, legalLastName and claimedDateOfBirth are all set. It throws before payouts.verifyIdentity, so a manual-mode request never reaches ops. Current sign-up collects only the state and Terms (EligibilityStep.swift:3-5 says name and birthday 'wait until ... ID check at the first withdrawal'), but no iOS or web screen ever sends PUT /me/profile: updateProfile appears only in the APIClient, Live and Mock definitions, and web has no caller either. Withdrawals are on (wrangler.jsonc:49) and payouts are manual (:48). iOS WalletView.swift:137-139 still shows the SSN sheet and never reads payoutMode (grep finds nothing), unlike web WalletView.tsx:120. So no new user can get ID-verified for a withdrawal without ops stepping in by hand.

### 10. Feed coverage guard counts products that are permanently out of the feed, so the daily reprice eventually aborts every day

**MEDIUM** · PLAUSIBLE · impact: both · `packages/core/src/pricing/rebalance.ts:147` · found by: Branch: server layer

**What goes wrong:** The coverage denominator includes every product with an active pool entry plus every 'removed' entry that has a job reason. Nothing ever clears those removed entries; restore is the only thing that changes them. It also includes override-priced products, which tools/catalog/feed_from_harvest.py never puts in the feed on purpose ('vintage batches ... and anything not sealed ... are never matched ... until priced by hand (ops price:override)'). Example: FragranceNet drops 12% of catalog SKUs. Day 1 coverage is 88%, so the run proceeds and pulls those products as 'unpriced'. Their entries stay 'removed/unpriced' forever and stay in `keys`. A few months later another 9% of SKUs churn out (plus the overridden vintage/tester products). Coverage is now below 80% even though the feed quotes every bottle still for sale. `report.aborted` is set, the lease is marked 'aborted' and never retried, and the same thing happens every day after. Prices on every pack and every collection item stop updating, and buybacks, shipping fees and EV run on stale values. The only fix is hand SQL on pool_entries.removed_reason.

**Evidence:**

```
const pooled = await ctx.db.select({ productKey: schema.items.productKey, status: schema.poolEntries.status }) ... sql`(${schema.poolEntries.status} = 'active' OR (${schema.poolEntries.status} = 'removed' AND ${schema.poolEntries.removedReason} IN ('unpriced','out_of_stock','held')))`
...
const keys = new Set(pooled.map((p) => p.productKey!));
const covered = [...keys].filter((k) => feed.has(k)).length;
report.coverageBps = keys.size === 0 ? 10_000 : Math.floor((covered * 10_000) / keys.size);
if (report.coverageBps < MIN_FEED_COVERAGE_BPS) { report.aborted = ...; return finish(); }
```

**Fix:** Compute coverage only over products that are actually for sale: active entries with no fmv_override in active or auto-paused packs. Leave out removed job entries and override-priced items. Optionally age out job-removed entries whose product has been missing for N days.

**Skeptic's check:** The mechanism checks out. rebalance.ts:147-156 builds the coverage denominator from active entries plus 'removed' entries with a job reason, across all packs. Archived packs count too, because the packs query at :143 has no status filter. Nothing clears a job-removed entry: the only writers of removed_reason are rebalance.ts:351/357/364, and removeFromPool (pool.ts:247-257) only acts on active entries. Override-priced items stay active (rebalance.ts:328) and stay in `keys` even though feed_from_harvest.py:54-56 never quotes them. An abort marks the lease 'aborted' and it is never retried (jobs.ts:86, takeLease only retries 'failed'). The ops tools give no way out: price:override keeps the key uncovered, and archiving doesn't remove it. What I could not prove is the 20% threshold. Today only 4 of 1506 catalog products are vintage or unsealed, and PRICE_FEED isn't configured yet (TODO.md:64). Hitting 20% needs months of SKU churn on a real feed. It is not silent either: a critical alert goes out every day (rebalance.ts:168). The harm is real but depends on how fast SKUs churn.

### 11. Refunded or charged-back NMI deposits stay spendable and withdrawable, and ops have no tool to claw them back

**MEDIUM** · PLAUSIBLE · impact: profit · `apps/api/src/nmi-webhook.ts:39` · found by: Branch: older work (NMI, site), Audit: money & ledger (severity adjusted from high)

**What goes wrong:** With WITHDRAWALS_ENABLED=true and manual payouts: a user deposits $2,500 by card. They play it through (unplayed goes to 0), sell back within 2 minutes at 100% FMV (about $2,250 on a 90% EV pack) and request a withdrawal. The card is then refunded from the PayKings/NMI portal (say the customer phoned in), or the cardholder files a chargeback. handleNmiEvent only sends an alert. The alert tells ops to 'debit the balance by hand' or 'consider ops user:block', but no ledger operation or ops command can debit a balance. user:block leaves the requested withdrawal in place. wd:list doesn't show blocked users, and wd:pay doesn't check whether a user is blocked or has an open chargeback, so ops can still send the bank transfer. WildCard loses the payout plus the reversed deposit and the chargeback fee. The same alert code (CREDITED_DEPOSIT_REFUNDED, critical) also fires every time the system voids its own second payment on a deposit, so real refunds get lost among the false alarms.

**Evidence:**

```
nmi-webhook.ts:39-44 `code: 'CREDITED_DEPOSIT_REFUNDED', message: ... If this isn't the automatic refund of a second payment, debit the balance by hand.`
nmi-webhook.ts:60 `message: ... The balance was not clawed back; consider \`ops user:block\`.`
ledger/operations.ts exports only postDepositSettled, postInventoryIntake, postPackSale, postBuyback, postBalanceForfeited, postWithdrawalRequested/Paid/Reversed, postShippingFee(/Refunded): no debit or adjustment.
ops.ts user:block only sets blockedAt and revokes sessions; `async 'wd:pay'(args) { ... markWithdrawalPaid(ctx, await adminActor(), args[0]!, args[1]!)` has no blocked or chargeback check.
```

**Fix:** Add a ledger operation (for example postDepositReversed, with a receivable account when the balance is short) and an ops command that uses it. In the NMI refund/void/chargeback handlers, automatically put the user on hold, which blocks new withdrawals and makes markWithdrawalPaid refuse withdrawals still in 'requested'. Show the blocked/hold status in wd:list. Have refundOrAlert record its own refund/void transaction ids so the webhook can skip them instead of raising CREDITED_DEPOSIT_REFUNDED.

**Skeptic's check:** What is true: nmi-webhook.ts:33-45 and 48-63 only send alerts. packages/core/src/ledger/operations.ts exports no debit or adjustment operation. ops.ts:192-206 user:block sets blockedAt and revokes sessions but leaves requested withdrawals alone. ops.ts:254-265 wd:list doesn't show blocked status, and ops.ts:286-290 wd:pay calls markWithdrawalPaid with no blocked or chargeback check (blockedAt is checked only in auth.ts/community.ts). The false-alarm part is also real: refundOrAlert refunds a second sale on a credited order, the refund.success webhook for that order hits line 36 with status 'succeeded', and CREDITED_DEPOSIT_REFUNDED fires (the comment at 37-38 admits this). What weakens it: every way money leaves is manual. Payouts are manual (manual-payouts.ts:36-38 throws on sendPayout), shipments need ship:mark, and ops can stop a payout with wd:reject (ops.ts:345). A loss needs an operator to pay a withdrawal after a critical alert. The missing tooling makes that error likely, but it isn't automatic, so medium rather than high.

Also reported as: Refunded or charged-back credited deposits stay spendable and withdrawable, and the alert asks for an adjustment no tool can make

### 12. Site Terms and landing page promise per-bottle odds the apps never show (only odds by tier)

**MEDIUM** · CONFIRMED · impact: user · `apps/site/public/terms.html:41` · found by: Branch: older work (NMI, site)

**What goes wrong:** Both apps link to https://ripwildcard.com/terms (apps/web/src/features/auth/links.ts:4). Those Terms say each pack shows 'every bottle it can contain and the odds of each', and the rebuilt landing page repeats it ('Every bottle and its odds are listed before you pay', 'See every bottle inside and its odds'). The pack page only shows 'Odds by tier': per-bottle rows have no probability. A player who reads the Terms and then opens a pack can't find what was promised. This is the misstatement the 2026-11-14 decision ('Terms and site say "odds by tier"') was meant to remove, and it is a real consumer-protection exposure for a real-money product.

**Evidence:**

```
terms.html:41 `<li>Each pack shows its price, every bottle it can contain and the odds of each before you buy.</li>`
index.html:138 `<p class="packs-note reveal">Every bottle and its odds are listed before you pay.</p>`
index.html:150 `<p>See every bottle inside and its odds.</p>`
PackDetailView.tsx:182-186 `<Sheet ... label="Odds by tier"> ... <OddsByTier rows={rarityOddsAt(detail, level)} .../>`; OddsRowView (line 392) shows only title, subtitle and FMV.
docs/decisions.md:28 `Terms and site say "odds by tier" (not per bottle)`
```

**Fix:** Change the Terms and landing copy to 'every bottle it can contain and the odds of each tier' and redeploy the site, or show per-bottle probabilities in both apps.

**Skeptic's check:** apps/site/public/terms.html:41 says 'every bottle it can contain and the odds of each'. index.html says the same at lines 7, 138, 150 and 186. Web PackDetailView.tsx:182-186/298-299 and iOS PackDetailView.swift:149/342 show only 'Odds by tier', and OddsRowView (PackDetailView.tsx:392-407) shows title, subtitle and FMV with no probability. docs/decisions.md (2026-11-14 'Odds copy') records the decision to change this copy and bump TERMS_VERSION, but that was never done: profile.ts:10 TERMS_VERSION is still '2026-11-13', and the last terms.html change is 4820b11. For a real-money product, the published Terms promise odds disclosure the apps don't provide.

### 13. iOS Collection 'View fairness proof' shows failed checks for valid pulls once the seed is revealed

**MEDIUM** · CONFIRMED · impact: user · `apps/ios/Rip/Core/FairnessVerifier.swift:77` · found by: Audit: odds, EV, fairness

**What goes wrong:** A player rotates their seed (Profile > Provable Odds), opens Collection, taps a vaulted bottle, then taps 'View fairness proof'. The Collection's pulls come from GET /vault, which the iOS client calls without include=pool, so fairness.poolSnapshot is nil. FairnessVerifier.verify treats a missing pool as a failed draw and returns hmacMatches/rollMatches/winnerMatches = false. PullFairnessSheet then shows red X-octagon icons on 'Roll recomputed' and 'Roll picks this item' for an honest pull. The web sheet handles the same case: it fetches GET /pulls/:id, and @rip/fairness reports 'incomplete', not 'failed'. On iOS, every vaulted bottle looks like proof of a rigged draw.

**Evidence:**

```
FairnessVerifier.swift:77-79
  guard let pool = proof.poolSnapshot,
        let d = draw(...) else {
      return Report(commitmentMatches: commitment, hmacMatches: false, rollMatches: false, winnerMatches: false, recomputed: nil)
  }

LiveAPIClient.swift:129  func vault() async throws -> VaultResponse { try await send("GET", "/vault") }   // no include=pool

CollectionView.swift:102  let fresh = try await app.api.vault()
CollectionView.swift:197  .sheet(isPresented: $showProof) { PullFairnessSheet(pull: pull) }

PullFairnessSheet.swift:14-15
  VerifyRow(ok: report.hmacMatches && report.rollMatches, text: "Roll recomputed: ...")
  VerifyRow(ok: report.winnerMatches, text: "Roll picks this item ...")
```

**Fix:** In PullFairnessSheet, when poolSnapshot or serverSeed is missing, fetch GET /pulls/:id first, as the web sheet does. Make Report's draw checks optional (nil = not checked) so a missing pool shows as 'not checked' instead of failed. Alternatively, call /vault?include=pool.

**Skeptic's check:** Path confirmed. LiveAPIClient.swift:129 calls GET /vault without include=pool. routes.ts:499-500 passes includePool only when include=pool, and views.ts:354/400 then select null for the pool and leave poolSnapshot out. serverSeed is still returned once the seed is revealed (views.ts:357,397). CollectionView.swift:102 loads from vault(), and :197 passes that pull to PullFairnessSheet. PullFairnessSheet.swift:12-16 runs FairnessVerifier.verify whenever serverSeed is present. FairnessVerifier.swift:77-79 returns hmacMatches/rollMatches/winnerMatches=false when poolSnapshot is nil, so VerifyRow shows a red xmark.octagon for honest pulls. Other paths are fine: ProfileView uses pulls(limit:), which sends include=pool (LiveAPIClient.swift:127), and RipView uses the purchase response, which carries the pool. So only the Collection path is broken, but that is the main place players open proofs after rotating their seed.

### 14. The documented margin floor (cost + processor fee + expected shipping) is not built; marginBps only goes into a report, uses Classic odds, and is null with the current feed

**MEDIUM** · PLAUSIBLE · impact: profit · `packages/core/src/pricing/rebalance.ts:437` · found by: Audit: buyback, reprice, margin (severity adjusted from high)

**What goes wrong:** WILDCARD.md and WILDCARD-CONTEXT.md say every activation and reprice checks a margin floor on real cost. activateLocked checks only the EV band. rebalancePack computes marginBps but never acts on it. That number also has three problems. (1) It uses only p.weight (Classic odds), so Wild's 92% target (up to 97%, see the drift finding) is never measured against cost. (2) It leaves out processor fees and free shipping. (3) It becomes null as soon as one bottle has no feed cost_cents. tools/catalog/feed_from_harvest.py writes cost_cents empty for every row, so production gets no margin number at all. Bottle cost equals shown value (catalog-prices.csv: cost/value = 1.0 for all 2,687 priced products). Take a $500 niche-reserve Wild rip at 94-97% payout: shipping is free (median bottle $230, above $100, about $6-12 ground per the docs) and high-risk card fees run about 4-6%. Expected margin is about 0% to negative, and nothing alerts or blocks it.

**Evidence:**

```
rebalance.ts:437-447
  for (const p of finalPool) {
    ...
    if (!q?.costCents) { known = false; break; }
    total += BigInt(p.weight);
    cost += BigInt(p.weight) * q.costCents;
  }
  if (known && total > 0n) marginBps = Number(((pack.priceCents * total - cost) * 10_000n) / (pack.priceCents * total));

pool.ts:290 activateLocked: const failure = firstLevelFailure(pack, pool);  // EV band only, no cost check
feed_from_harvest.py: w.writerow([key, cents, "", "", "fragrancenet", AS_OF])  // cost_cents always empty
```

**Fix:** Implement the floor in activateLocked and rebalancePack for every offered level (Steady, Classic, Wild weights): expected supplier cost (falling back to item costBasisCents when the feed has no cost), plus expected shipping (fee-free share of pulls times average label cost), plus the processor fee bps. Withdraw a level or pause the pack below the floor, and alert.

**Skeptic's check:** The code facts hold. activateLocked (pool.ts:288-300) checks only firstLevelFailure, which is the EV band. marginBps (rebalance.ts:431-447) is report-only (read only in jobs.ts:120), uses only the Classic p.weight, and becomes null when any quote lacks costCents. feed_from_harvest.py:72 writes cost_cents as ''. So the margin floor in docs/decisions.md:26 is unbuilt. The claimed harm is a business projection, not a demonstrated code path. Card fees are charged on deposits, not on each rip, and rips paid from sell-back balance carry no fee. Shipping and fee figures come from the docs, not the code. A missing check against a documented requirement, with a plausible but unproven negative margin: medium.

### 15. Chargebacks, refunds and voids of credited deposits only send an email: no clawback, no freeze, and the user's pending withdrawals and shipments keep going

**MEDIUM** · PLAUSIBLE · impact: profit · `apps/api/src/nmi-webhook.ts:57` · found by: Audit: payments & webhooks (severity adjusted from high)

**What goes wrong:** Production runs PAYMENTS_PROVIDER=nmi, PAYOUTS_PROVIDER=manual and WITHDRAWALS_ENABLED=true (apps/api/deploy/wrangler.jsonc). A player deposits $2,500 on their own card, which passes the manual ID check. They rip packs, which clears unplayedDepositCents because purchase.ts subtracts the pack price, and sell every bottle back at 100% FMV inside the 2-minute window. That leaves about $2,250 in withdrawable balance, and they request a withdrawal. Ops pays it with `ops wd:pay`. Then the player files a chargeback for the $2,500. The chargeback.batch.complete webhook only emails CHARGEBACK_OPENED. Nothing debits the ledger, marks the user, or holds their requested withdrawals or shipments. Even after `user:block`, the 'requested' withdrawal still shows in `wd:list`, which prints no blocked flag, and `wd:pay`/`wd:send` never check blockedAt. Bottles the player asked to ship still go out. A refund or void of a credited sale made in the NMI portal (transaction.refund/void.success) also leaves the full balance spendable. The alert tells ops to 'debit the balance by hand', but there is no ledger operation or ops command for that, and the ledger tables are append-only through triggers. Result: WildCard loses the payout plus the chargeback fee on every friendly-fraud chargeback.

**Evidence:**

```
nmi-webhook.ts:57-62: `await ctx.alerts.send({ severity: 'critical', code: 'CHARGEBACK_OPENED', message: `NMI: chargeback on a ${usd(dep.amountCents)} deposit. The balance was not clawed back; consider \`ops user:block\`.`` (alert only). Lines 39-44: refund/void alert says `debit the balance by hand` (no ledger op exists: ledger/operations.ts has no chargeback/adjustment posting). coinflow-webhook.ts:143-152: same alert-only path. ops.ts:206: `Blocked ${u.email}. Sessions ended. Balance and bottles are untouched.`; ops.ts 'wd:pay' calls markWithdrawalPaid without checking blockedAt; withdrawals.ts markWithdrawalPaid only checks status.
```

**Fix:** Add a ledger operation for chargebacks and reversals (debit user cash, credit processor_clearing). Let the balance go negative or track it as a debt. Call it from the chargeback, refund and void handlers when the deposit was credited. In the same handler, set users.blockedAt or a payments-hold flag. Refuse markWithdrawalPaid and requestShipment for held or blocked users, and show the hold in wd:list.

**Skeptic's check:** The alert-only handling is real. nmi-webhook.ts:39-44 and 57-62 and coinflow-webhook.ts:143-152 only send alerts. ledger/operations.ts has no chargeback or adjustment posting: the only user-cash debits are postBalanceForfeited (account closure), withdrawals and shipping fees. So the alert's instruction to 'debit the balance by hand' has no tool behind it. ops.ts:254-264 wd:list shows no blocked flag, and wd:pay (ops.ts:286-289) and markWithdrawalPaid (withdrawals.ts:137-151) never check users.blockedAt. But the headline scenario overstates the harm. Its order is: withdrawal paid, then chargeback. Chargebacks usually arrive weeks after the deposit, and none of the proposed fixes (clawback, negative balance, freeze) gets back money already paid out. That loss is ordinary friendly-fraud risk, not a code defect. What the code is actually missing matters only when the chargeback or refund lands while value is still in the account. Even then ops can stop most of it: user:block ends sessions and auth.ts:140-141 refuses blocked users, and wd:reject and ship:cancel exist. The leak is limited to ops paying a blocked user's withdrawal by mistake (no flag in wd:list) and having no way to remove the stale balance. Medium, not high.

### 16. iOS: closing the rip while it is buying cancels the request on the phone, but the server still buys; the balance stays stale and a second tap buys again

**MEDIUM** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Rip/RipView.swift:87` · found by: Audit: purchase & rip flow

**What goes wrong:** The player taps Open pack and changes their mind while the mines arm, so they tap X. onClose dismisses the fullScreenCover. SwiftUI cancels the view's .task, and URLSession aborts the POST /packs/:id/purchase that is already on the server. Fastify still finishes the transaction: the pack is paid for and the bottle goes to the collection. The client gets URLError.cancelled, so onBalance is never called. PackDetailView's onDismiss only reloads the pack, so the pill still shows the pre-purchase balance. The player believes the purchase was cancelled, sees their money untouched and taps Open pack again. That is a second real-money purchase with a new key, or an INSUFFICIENT_FUNDS loop that leads into the $10 Add funds bug above. Web doesn't have this problem because its fetch keeps running after unmount and applies the balance.

**Evidence:**

```
RipView.swift:87 `.task { await start() }` -> :143 `await model?.buy()`
:101 `Button(action: onClose)` (enabled while buying)
LiveAPIClient.swift:223-227 `(data, response) = try await session.data(for: req)` ... `throw APIError.network(error.localizedDescription)`
PackDetailView.swift:86 `.fullScreenCover(isPresented: $ripping, onDismiss: { Task { await load() } })` (detail only, no balance refresh)
```

**Fix:** Run the purchase in an unstructured Task owned by RipModel (like again()/retry()), so dismissing doesn't cancel it and onBalance/holdingsChanged still run. Or disable X while purchase == .buying. Also call app.refresh() in the cover's onDismiss.

**Skeptic's check:** RipView.swift:87 runs `.task { await start() }`, which awaits model.buy() (:137-144). The close button at :101 is enabled at all times. Dismissing the fullScreenCover cancels the .task, and URLSession's async data(for:) honors cancellation (LiveAPIClient.swift:223-227 turns it into APIError.network). The API has no handling for aborted requests (grep shows 'aborted' only in jobs.ts and ops.ts), so the purchase still commits. onBalance (RipModel.swift:63) never runs. PackDetailView.swift:86 onDismiss only reloads the pack, and the balance refreshes only on scenePhase .active (RipApp.swift:47). The pill stays stale and the player thinks the rip was cancelled. The window is the in-flight time of the request, so this is uncommon but plausible on slow networks.

### 17. Web: a background pack refetch silently buys again at different odds after a failed purchase, and the vault stays shut

**MEDIUM** · CONFIRMED · impact: user · `apps/web/src/features/rip/RipStage.tsx:84` · found by: Audit: purchase & rip flow

**What goes wrong:** The player picks Wild and opens the pack using cached pack details. The purchase fails VALIDATION ('Wild odds aren't available for this pack right now') because rebalance withdrew the level. Only Close is shown. The player switches tabs and comes back, and react-query refetches the pack (refetchOnWindowFocus). effectiveLevel now falls back to 'classic', which changes volatility, so useRipModel's buy callback changes identity. RipStage's mount effect `void buy()` runs again, and buy() accepts the 'failed' state. The pack is bought at Classic odds the player never chose, after they were told it failed. The run counter isn't bumped, so VaultOpening keeps the failAt it set earlier. failAt is never cleared, so the timeline takes the 'door stays shut' branch, finish()/onOpened never fire, and skip can't override it. The money is gone, no bottle shows, there is no decision panel, and the only control is X.

**Evidence:**

```
RipStage.tsx:83-88 `const { buy } = model; useEffect(() => { ...; void buy(); }, [buy]);`
useRipModel.ts:68 `if (p.kind !== 'idle' && p.kind !== 'failed') return;` and :82 deps `[pack.id, pack.priceCents, volatility, setPurchase]`
PackDetailView.tsx:50 `const level = detail ? effectiveLevel(detail, chosen) : 'classic';` passed as `volatility={level}`
main.tsx:16 `refetchOnWindowFocus: true`
VaultOpening.tsx:289-291 `if (failed && failAt === null) setFailAt(...)` (never reset); script.ts:472 `if (input.failAt !== null && input.failAt <= (input.skipAt ?? Infinity)) { // ... the door stays shut`
```

**Fix:** Make the mount effect run once (an empty-deps effect with a ref guard) and only buy from 'idle'. Retries should go only through retry(), which bumps run. Freeze pack and volatility in RipStage when it opens, for example `useState(() => volatility)`.

**Skeptic's check:** RipStage.tsx:84-88 re-runs `void buy()` whenever buy's identity changes. useRipModel.ts:82 rebuilds buy when pack.priceCents or volatility changes, and :68 lets it run from the 'failed' state. PackDetailView passes pack={detail} and volatility={level} (:50, :215-217) from a react-query that refetches on window focus with a 15s staleTime (main.tsx:16). A rip that failed PRICE_CHANGED (purchase.ts:79) or a Wild VALIDATION error (:93), followed by a tab switch and refetch, changes priceCents or level and silently buys again with no tap (the key was renewed because 4xx is a definite refusal, client.ts:45). run is not bumped, so VaultOpening (key={run}) keeps failAt set at :290. script.ts:472 then takes the door-stays-shut branch, so the bottle and the decision panel never appear even though the money is spent.

### 18. Every screen is a React.lazy chunk with no error boundary, so a failed chunk load (after a deploy, or on a flaky network) blanks the whole app

**MEDIUM** · CONFIRMED · impact: user · `apps/web/src/app/App.tsx:12` · found by: Audit: web UX (severity adjusted from high)

**What goes wrong:** A user has app.ripwildcard.com open, and a new build is deployed with wrangler. Workers assets serve only the new version's hashed files, and not_found_handling=single-page-application answers the old /assets/WalletView-<oldhash>.js with index.html. The user taps the Wallet tab, the dynamic import fails (wrong MIME type, or a 404), and React.lazy throws during render. There is no ErrorBoundary anywhere in apps/web/src and no 'vite:preloadError' handler, so React unmounts the root and the page goes white. Navigating does not help; only a manual reload recovers. The same happens when a mobile connection drops a chunk request for Pack, Collection, Wallet, Profile or /wallet/return, the page Coinflow returns to after a payment.

**Evidence:**

```
App.tsx:8-15
const OnboardingFlow = lazy(() => import('../features/onboarding/OnboardingFlow'));
const PacksView = lazy(() => import('../features/packs/PacksView'));
...
const WalletView = lazy(() => import('../features/wallet/WalletView'));
const WalletReturn = lazy(() => import('../features/wallet/WalletReturn'));
function Lazy({ children }) { return <Suspense fallback={...}>{children}</Suspense>; }   // no error boundary
deploy/wrangler.jsonc:19 "not_found_handling": "single-page-application"
rg 'ErrorBoundary|componentDidCatch|vite:preloadError' apps/web/src -> no matches
```

**Fix:** Wrap <Lazy> and the root in an error boundary with a 'Reload' fallback. Add window.addEventListener('vite:preloadError', () => location.reload()) with a once-per-session guard. Optionally retry a failed dynamic import once before giving up.

**Skeptic's check:** App.tsx:8-15 lazy-loads every screen, and Lazy at App.tsx:53-55 is only a Suspense. rg for ErrorBoundary, componentDidCatch, getDerivedStateFromError, preloadError and errorElement in apps/web/src finds nothing. Routes are declarative under BrowserRouter (main.tsx:23), so there is no router error element either. A rejected dynamic import therefore unmounts the root. Reachable after a mid-session deploy (wrangler.jsonc SPA fallback, hashed /assets) or when a chunk request fails. It only hits chunks not loaded yet and a reload fixes it, so downgraded from high to medium.

### 19. The Withdraw sheet keeps its 'Requested' state, so a second withdrawal is impossible until the user leaves the Wallet tab

**MEDIUM** · CONFIRMED · impact: user · `apps/web/src/features/wallet/Withdraw.tsx:85` · found by: Audit: web UX, Audit: web UX

**What goes wrong:** A verified user withdraws $20, taps Done, then taps Withdraw again to take out another $30. WithdrawSheet is always mounted in WalletView, and its state lives above <Sheet>, unlike DepositBody, which remounts. done stays true, so the sheet reopens showing 'Requested. We'll send it within a few business days.', the old text, a disabled amount field and only a Done button. There is no way to submit until the user switches tabs or reloads. Stale errors from an earlier attempt also come back.

**Evidence:**

```
Withdraw.tsx:81-86
export function WithdrawSheet({ open, onClose, withdrawable, destination }) {
  const [text, setText] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
...
{done ? (<> <p ...>Requested. ...</p><PrimaryButton type="button" onClick={onClose}>Done</PrimaryButton></>) : ...}
WalletView.tsx renders <WithdrawSheet open={withdrawing} .../> unconditionally while withdrawalsEnabled.
```

**Fix:** Move the sheet's state into an inner body component rendered inside <Sheet> (the DepositSheet/ShipSheet pattern), or key WithdrawSheet on each open so it remounts fresh.

**Skeptic's check:** Withdraw.tsx:80-86 keeps done/text/error state in WithdrawSheet, outside <Sheet>. WalletView.tsx:222-229 keeps it mounted while wallet.withdrawalsEnabled is true, and closeAndReload only reloads the wallet without remounting the sheet. Once done=true, the sheet reopens on the 'Requested' branch (Withdraw.tsx:165-171) with the input disabled (line 150) and no submit button. Leaving the tab fixes it.

Also reported as: Withdraw amount: any text that fails to parse silently becomes the whole withdrawable balance

### 20. The Packs tab spins forever when the region returns no packs

**MEDIUM** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Packs/PacksView.swift:55` · found by: Audit: iOS UX

**What goes wrong:** listPacks returns [] when the request's IP region is blocked (enabledCategoriesFor returns []), when a category is flag-disabled for that state, or when no packs are active. Examples: an onboarded NC user opening the app while in WA, or an App Reviewer whose IP resolves to a disabled region. load() succeeds with packs = [] and error = nil. `current` is nil, so the view falls through to an endless ProgressView. There is no 'not available here' or 'no packs' message.

**Evidence:**

```
PacksView.swift:44-56 `if let error, packs.isEmpty { ErrorState(...) } else if let current { ... } else { ProgressView().tint(Theme.textTertiary).padding(.top, 160) }`
regions.ts `if (r && isRegionListed(snap.blockedRegions, r)) return [];`
```

**Fix:** Track a loaded flag. When the load succeeded but packs is empty, show a ContentUnavailableView ('Not available in your area right now' / 'No packs on sale') instead of the spinner.

**Skeptic's check:** PacksView.swift:44-56: when load() succeeds with an empty list, error stays nil and `current` is nil, so the view falls to the ProgressView branch and spins with no message. The server returns an empty list instead of an error: routes.ts:430-434 calls listPacks with the IP region, and regions.ts:125 returns [] for a blocked region. A per-category flag or restrictedRegions (regions.ts:128) has the same effect. iOS has no app-level REGION_BLOCKED screen outside onboarding (grep finds handling only in AddressStep and EligibilityStep). Pull-to-refresh only reloads the same empty list.

### 21. No 'Forgot password' on iOS: email users who forget their password are locked out of the app

**MEDIUM** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Onboarding/AccountStep.swift:209` · found by: Audit: iOS UX

**What goes wrong:** A user created an email+password account and forgot the password. POST /auth/email/start answers 401 'Wrong email or password.' iOS only offers Continue and 'Other options'. The server has /auth/password/reset/start and /finish, and the web AccountStep has a 'Forgot?' flow, but iOS has neither the APIClient methods nor any UI. Signing in with Apple or Google only helps if that provider's email matches the account. The user can't reach their balance or collection from the app.

**Evidence:**

```
AccountStep.swift emailForm: `Button("Continue") { Task { await sendCode() } }` ... `Button("Other options") { switchTo(.providers) }`; `grep -ri forgot apps/ios/Rip` -> no matches; routes.ts `app.post('/auth/password/reset/start' ...)`
```

**Fix:** Add startPasswordReset/finishPasswordReset to APIClient and LiveAPIClient, and a 'Forgot password?' mode in AccountStep (email -> code + new password) that mirrors the web flow.

**Skeptic's check:** AccountStep.swift:183-213: the email form has only Continue and Other options. A grep for forgot or password/reset in apps/ios/Rip finds nothing. The server routes exist (routes.ts:220, :228), and web has a 'Forgot?' flow (web AccountStep.tsx:238, :379; client.ts:112). TODO.md:116 still lists 'Forgot password.' as open. A player can reset on the web if they know to go there, so the harm is limited to having no way to recover inside the app.

### 22. Blocking a user leaves their pending withdrawals and shipments in the ops payout and ship queues, unmarked

**MEDIUM** · PLAUSIBLE · impact: profit · `apps/api/src/scripts/ops.ts:192` · found by: Audit: compliance & abuse (severity adjusted from high)

**What goes wrong:** A user deposits $2,500 by card, buys packs to clear unplayed deposits, sells each bottle back within 2 minutes at 100% of FMV, and requests a withdrawal of about $2,250. They then file a chargeback. The NMI and Coinflow chargeback alerts tell ops to 'consider `ops user:block`'. user:block only sets blockedAt and revokes sessions ('Balance and bottles are untouched'). The withdrawal stays 'requested'. wd:list prints only id, amount, email and kyc, with no blocked flag. markWithdrawalPaid and wd:pay/wd:send never check users.blockedAt or deletedAt, so ops pays the fraudster during the normal payout run. WildCard loses the payout plus the chargeback. ship:list has the same gap, so bottles a blocked user asked to ship still get packed and sent.

**Evidence:**

```
ops.ts:196-206
      await tx.update(schema.users).set({ blockedAt: now, collectionPublic: false }).where(eq(schema.users.id, u.id));
      await tx.update(schema.sessions).set({ revokedAt: now }) ...
    console.log(`Blocked ${u.email}. Sessions ended. Balance and bottles are untouched.`);
withdrawals.ts:137-142 markWithdrawalPaid: `const row = await lockRequested(tx, id); if (row.status === 'paid') return row; if (row.status !== 'requested') throw ...` (no blockedAt check)
coinflow-webhook.ts:149 message: `...The balance was not clawed back; consider \`ops user:block\`.`
```

**Fix:** In user:block, reject or hold the user's 'requested' withdrawals and hold their 'requested' shipments in the same transaction. Make markWithdrawalPaid, wd:send and markShipmentShipped refuse when the owner is blocked. Show a BLOCKED marker in wd:list and ship:list.

**Skeptic's check:** The code gap is real. user:block (ops.ts:192-207) only sets blockedAt and revokes sessions. markWithdrawalPaid (withdrawals.ts:136-150) checks neither blockedAt nor deletedAt. wd:list (ops.ts:254-264) and ship:list (ops.ts:220-233) show no blocked flag. Chargeback alerts say 'consider `ops user:block`' (nmi-webhook.ts:60, coinflow-webhook.ts:149). However, payouts are manual (manual-payouts.ts:36-37): a person sends every transfer and wd:reject exists. The loss therefore depends on ops paying a user they just blocked without checking. Chargebacks also usually arrive after a payout has already gone out, and blocking cannot help with those. This is a real process gap, but the harm comes from operator error rather than an automatic path, so I lowered it to medium.

### 23. Emailed 6-digit codes can be guessed forever with no account lockout; a password reset needs only the email, so any account can be taken over

**MEDIUM** · CONFIRMED · impact: security · `apps/api/src/auth.ts:295` · found by: Audit: compliance & abuse

**What goes wrong:** An attacker picks a victim's email and loops: POST /auth/password/reset/start (up to 5 codes per 15 minutes per email), then 5 guesses per code on /auth/password/reset/finish. That is 25 guesses per 15 minutes, about 2,400 a day, against a 1-in-1,000,000 code, with no cumulative lockout or alert. Odds are about 0.24% per account per day. Targeting 100 accounts in parallel through rotating IPs (the per-IP limits are the only other bound) gives about 7 takeovers a month. A successful reset revokes the victim's sessions and signs the attacker in. They can then change the address with PUT /me/address (no re-auth, no notification) and POST /pulls/:id/ship to send the victim's bottles to themselves. Apple- or Google-only accounts are also exposed through /auth/email/start, which accepts any password for a passwordless account and saves the attacker's password once the code is guessed.

**Evidence:**

```
auth.ts:23-26
const MAX_CODES_PER_WINDOW = 5;
const CODE_WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
checkCode only spends attempts on the newest live code: `.orderBy(desc(schema.emailLoginCodes.createdAt)).limit(1)` ... `lt(schema.emailLoginCodes.attempts, MAX_ATTEMPTS)`; nothing counts failures across codes or per account.
```

**Fix:** Add a per-account failure budget across all codes, for example lock code sign-in and reset for 24 hours after about 20 failed guesses and alert. Use 8 or more digits or longer reset tokens. Require a recent sign-in (or send a notification) before an address change and the first shipment to a new address.

**Skeptic's check:** auth.ts:23-26 sets 5 codes per 15 minutes and 5 attempts per code. assertCodeBudget (auth.ts:161-169) counts codes per email across all purposes. checkCode (auth.ts:228-257) spends attempts only on the newest live code. Nothing counts failures across codes or per account. startPasswordReset (auth.ts:310-327) needs only the email, and finishPasswordReset (auth.ts:333-357) signs the attacker in. That allows 25 guesses per 15 minutes per email, which fits under the 30-per-15-minute per-IP limits (routes.ts:130-134, 220-236). This gives about a 0.24% chance of success per day per targeted account, with no lockout or alert. The victim does receive a flood of reset emails, which reduces stealth but does not stop the attack.

### 24. Per-IP rate limits key on the full IPv6 address, so one /64 gets unlimited budgets, including unlimited argon2 work on the single API container

**MEDIUM** · PLAUSIBLE · impact: security · `apps/api/src/routes.ts:124` · found by: Audit: compliance & abuse

**What goes wrong:** api.ripwildcard.com is a Cloudflare custom domain, so clients can connect over IPv6, and cf-connecting-ip carries the full /128 address. Every limiter keys on `${name}|${clientIp(req)}`, and /auth/email/start keys on `${ip}|${email}`. An attacker with an ordinary /64 (any VPS or residential IPv6) rotates the source address on every request. That removes the email-start, verify, reset, social and report caps. In particular, unlimited POST /auth/email/start for a known account email makes the server run argon2 verifyPassword on every call. The API is a single 0.5-vCPU container (one named instance, INSTANCE_TYPE standard-1). A few hundred requests per second saturate it, and sign-in, purchases and sell-backs (whose 2-minute 100% offer windows expire) stall for everyone. The same rotation makes the enumeration above unlimited and floods the team's ALERT_EMAIL inbox through /users/:username/report.

**Evidence:**

```
routes.ts:123-124
  const ipLimit = (name: string) => {
    const limiter = app.createRateLimit({ max: emailAuthPerIp, timeWindow: '15 minutes', keyGenerator: (req) => `${name}|${clientIp(req)}` });
routes.ts:186 `keyGenerator: (req: FastifyRequest) => `${clientIp(req)}|${normalizeEmail((req.body as { email: string }).email)}``
providers.ts cloudflareClientIp: `return header(req, 'cf-connecting-ip') ?? req.ip;`
```

**Fix:** Normalize IPv6 addresses to their /64 (or /56) prefix before building limiter keys. Add a global per-target-email cap on password verifies, independent of IP, and consider a Cloudflare WAF rate-limiting rule on /auth/*.

**Skeptic's check:** The limiter keys use the raw client IP: routes.ts:124 `${name}|${clientIp(req)}`, routes.ts:186, and cloudflareClientIp (providers.ts:57-59) returns cf-connecting-ip unmodified. Nothing in apps/api/src normalizes IPv6 to a prefix, and app.ts:162-165 registers no global limit. assertCodeBudget is per email but only counts issued codes. A wrong password inserts no code (auth.ts:192-194), so argon2 verifies are bounded only by the IP keys. The mechanism is in the code. Whether the zone serves IPv6 (Cloudflare's default) is a deploy setting I cannot see in the repo. The DoS impact on the single half-vCPU container (wrangler.jsonc:36-37) is likely but not proven.

### 25. Card-testing cap allows about 960 attempts per account per day and returns NMI's raw decline text

**MEDIUM** · PLAUSIBLE · impact: both · `apps/api/src/routes.ts:136` · found by: Audit: compliance & abuse

**What goes wrong:** The comment says the cap exists 'so the card form can't be used to test stolen cards'. But one deposit stays 'pending' after a decline and can be retried indefinitely with new Collect.js tokens (the tokenization key is public). The limit is 10 per 15 minutes per user, with no daily cap, no limit on distinct cards and no per-IP limit. Every decline returns NMI's responsetext verbatim (for example 'CVV2/CVC2 Mismatch', 'Insufficient funds', 'AVS REJECTED'), which tells a tester exactly which stolen cards are live. One invited account, or one waitlist address that ops bulk-imports with invite:import, can test about 960 cards a day against WildCard's NMI/PayKings merchant account. That brings excessive-decline fines and risks MATCH listing or losing the processor.

**Evidence:**

```
routes.ts:136 `const payLimiter = app.createRateLimit({ max: 10, timeWindow: '15 minutes', keyGenerator: (req) => `deposit-pay|${req.user?.id ?? clientIp(req)}` });`
routes.ts:671-676 decline leaves the deposit pending and `throw new DomainError('PAYMENT_DECLINED', result.reason || 'Card declined', { depositId: dep.id });`
nmi.ts:193 `return { approved: false, reason: r.responsetext || ... }`
```

**Fix:** Return a generic 'Card declined' to the client and log responsetext server-side. Cap declines per user per day (for example 5) and per deposit (for example 3, then close it). Alert ops and auto-block when a user crosses the threshold.

**Skeptic's check:** routes.ts:136 limits payments to 10 per 15 minutes per user, with no daily or per-deposit cap. On decline, routes.ts:671-676 leaves the deposit pending (only failureReason is updated) and returns result.reason. nmi.ts:193 sets that reason to r.responsetext verbatim. One account can therefore retry about 960 tokens a day. Reachability is narrowed by INVITE_ONLY=true (wrangler.jsonc:41), so the attacker needs an invited account (for example from a waitlist import), and NMI or the processor may apply its own velocity filters outside this repo. The mechanism is real, but the volume of abuse depends on those outside factors.

### 26. Account deletion forfeits whatever the balance is when the request arrives, not what the user confirmed, and ignores pending withdrawals

**MEDIUM** · CONFIRMED · impact: user · `apps/api/src/routes.ts:311` · found by: Audit: compliance & abuse

**What goes wrong:** The web dialog builds its 'You'll give up $X' message from the cached app.balance, and DELETE /me takes no body. WILDCARD.md says 'the server answers 409 if those changed', but deleteAccount forfeits `available` at the moment the request is handled. Example: the dialog showed a $0 balance, then a Coinflow 'Settled' webhook or an NMI /pay for a $500 deposit landed before the user tapped Delete. The $500 is posted to platform revenue without being shown. Separately, money in a 'requested' withdrawal is neither shown in the dialog nor forfeited or returned. The account's email is overwritten with deleted+<id>@deleted.invalid, so under manual payouts ops has no way to reach the user. A later wd:reject credits a deleted account that no one can ever use.

**Evidence:**

```
routes.ts:304-311 `app.delete('/me', async (req, reply) => { ... const deleted = await deleteAccount(ctx, user.id);` (no expected values)
closure.ts forfeitHoldings: `const { available } = await lockUserCash(tx, userId); if (available > 0n) await postBalanceForfeited(tx, { userId, amount: available });`
web DeleteAccount.tsx: `message={deleteAccountMessage(app.balance, bottles, noun)}`
```

**Fix:** Have DELETE /me accept expectedBalanceCents and expectedItems and answer 409 PRICE_CHANGED on any mismatch, as documented. Refuse deletion (or list the amount in the dialog and reverse it automatically) while a withdrawal is 'requested'.

**Skeptic's check:** DELETE /me (routes.ts:303-325) takes no expected values. forfeitHoldings (closure.ts:21-23) forfeits whatever `available` balance exists when the request runs. docs/WILDCARD.md:129-131 claims 'the server answers 409 if those changed', which is not implemented. The web dialog uses the cached app.balance (DeleteAccount.tsx:138). Separately, a 'requested' withdrawal is not in `available`, so it is neither forfeited nor returned. deleteAccount (auth.ts:472-500) then overwrites the email with deleted+<id>@deleted.invalid. Under manual payouts, bank details are confirmed by email only (manual-payouts.ts:30-35). 'Cash out, then delete' is a common pattern, and in that case ops has no way to reach the user, so the requested money is stranded. A wd:reject would credit a dead account.

### 27. Price feed freshness is never checked although the job claims to pull bottles 'without a fresh price'

**LOW** · PLAUSIBLE · impact: profit · `packages/core/src/pricing/rebalance.ts:116` · found by: Branch: server layer

**What goes wrong:** Suppose the supplier export behind PRICE_FEED stops updating (a broken cron, or a CDN serving an old CSV). It keeps returning the same file with as_of weeks in the past. Every daily run passes the coverage check, sees no changes, marks the lease 'succeeded' and sends no alert (summary.changed is false). refreshItemPrice also reuses product_prices without checking age. If the market drops 30%, WildCard keeps valuing bottles at the stale higher prices: sell-backs pay 100%/90%/80% of the inflated fmvAtReveal and free shipping applies at stale values. Nobody is told the feed is stale.

**Evidence:**

```
Doc comment: "Bottles without a fresh price, out of stock, or whose price moved over ±50% are taken out of their pack"
Code: else if (!quote) want = 'unpriced'; (only absence is checked; quote.asOf is never compared to now)
feed.ts parseFeedCsv: const asOf = new Date(asOfText); if (!asOfText || Number.isNaN(asOf.getTime())) throw ... (no max-age check)
```

**Fix:** Treat rows with as_of older than a max age (for example 3 days) as unpriced. Abort or alert when the share of stale rows is high, and skip stale product_prices in refreshItemPrice.

**Skeptic's check:** Confirmed that as_of is never checked for age. parseFeedCsv (feed.ts:92-94) only checks that it parses. rebalance.ts:329 treats only a missing quote as unpriced. pricing.ts:30-35 reuses product_prices without an age check. That contradicts the 'fresh price' wording in rebalance.ts:116 and docs/decisions.md. Harm is limited, though. PRICE_FEED isn't configured yet (TODO.md:64, env.ts:68), and a stale feed just holds prices where they are, which is the current no-feed state anyway. Real loss needs both a frozen upstream feed and a large market move.

### 28. Items in admin-paused or draft packs are never repriced, so reactivating such a pack sells on stale prices and odds

**LOW** · PLAUSIBLE · impact: both · `packages/core/src/pricing/rebalance.ts:276` · found by: Branch: server layer

**What goes wrong:** rebalancePack returns before any price update for draft packs and for packs paused by anyone other than ev_guard/rebalance. That includes every pack the 0010 backfill marked 'admin'. repriceUnpooledItems skips any item with an active pool entry, and entries in paused or draft packs are still 'active'. So those bottles keep their old values indefinitely. When the pack is reactivated (activatePack checks EV against the stale prices, or a SQL status flip), it sells for up to a day on stale FMV and odds until the next daily run. Pulls snapshot fmvAtReveal from the stale value, which fixes the sell-back offers at that value.

**Evidence:**

```
if (pack.status === 'archived' || pack.status === 'draft') return { packReport: emptyPackReport(pack, 'skipped', ...) };
if (pack.status === 'paused' && !autoPaused) return { packReport: emptyPackReport(pack, 'skipped', `paused by ${pack.pausedBy ?? 'an admin'}: ...`) };
repriceUnpooledItems: sql`NOT EXISTS (SELECT 1 FROM pool_entries pe WHERE pe.item_id = ${it.id} AND pe.status = 'active')`
```

**Fix:** For skipped packs, still apply item price changes (without touching weights or status), or reprice every item with a product_key in repriceUnpooledItems regardless of pool membership, leaving re-solve to the pack's own run.

**Skeptic's check:** Confirmed that the skip happens. rebalance.ts:275-276 returns early for draft packs and non-auto-paused packs before any price update. repriceUnpooledItems (rebalance.ts:508) excludes items with an active pool entry, so those bottles keep old prices. Reaching harm is a stretch. There is no app path to admin-pause or reactivate a pack: pausePack and activatePack are only called from seed.ts:179. Draft packs are transient: the seed intakes items, which prices them from product_prices via refreshItemPrice (items.ts:93), then activates them immediately. Admin-paused packs come only from the 0010 backfill or SQL, and reactivating one is also SQL. After that, prices are stale for at most one day, until the next daily run.

### 29. Daily reprice of owned items changes the shipping fee after the reveal showed 'Free shipping'

**LOW** · PLAUSIBLE · impact: user · `packages/core/src/shipping/shipments.ts:136` · found by: Branch: server layer

**What goes wrong:** repriceUnpooledItems reprices 'owned' and 'ship_requested' items every day. Both the ship quote and requestShipment compute the fee from the live item.fmvCents, not from pull.fmvAtRevealCents. Example: a player pulls a bottle shown at $120, and the reveal panels on web and iOS show 'Free shipping' (pull.item.fmvCents >= $100). The bottle sits in the vault. The next daily run (or the first --accept-moves run moving list prices to FragranceNet prices) reprices it to $95. When the player ships it, they are charged $9.99. The reverse case costs WildCard the $9.99 for items repriced upward past $100.

**Evidence:**

```
shipments.ts:136: const fee = shippingFeeFor(item.fmvCents ?? pull.fmvAtRevealCents);
rebalance.ts repriceUnpooledItems: inArray(it.status, ['available', 'owned', 'ship_requested', 'shipped'])
apps/web/src/features/rip/DecisionPanel.tsx:116: const ships = cents(pull.item.fmvCents) >= FREE_SHIPPING_FROM_CENTS ? 'Free shipping' : ...
```

**Fix:** Base the free-shipping threshold on pull.fmvAtRevealCents (what the player was shown when they chose), or take the max of reveal and current value. Alternatively stop repricing user-owned items.

**Skeptic's check:** Confirmed that the fee uses the live value. shipments.ts:68 and :136 compute shippingFeeFor(item.fmvCents ?? pull.fmvAtRevealCents). repriceUnpooledItems reprices owned items (rebalance.ts:507), which ops can trigger today with `reprice --feed` (ops.ts:314). The reveal panels decide 'Free shipping' from the item's value at reveal time (web DecisionPanel.tsx:116, iOS DecisionPanel.swift:218). So a bottle repriced across $100 later costs $9.99 after the reveal said 'Free shipping'. The harm is small and disclosed before payment. shipQuote shows the fee, and requestShipment refuses to charge when expectedFeeCents differs (shipments.ts:137-139, PRICE_CHANGED). The collection copy says free on bottles 'worth $100+' (CollectionItemSheet.tsx:138), which fits live value. It is a broken promise on the reveal screen, not a hidden charge.

### 30. Old 'drone' loop keeps playing through the reveal when the new score engine takes over mid-opening

**LOW** · CONFIRMED · impact: user · `apps/web/src/features/vault/beats.ts:16` · found by: Branch: web layer

**What goes wrong:** Cause: once setScoreActive(true) runs, every fireBeat sound call goes to the SILENT stub, including the calls that would stop the drone.

Sequence (first rip of a session, cold audio cache):
1. RipStage mounts. Sounds.prepare() and VaultScore.prepare(cues) start loading in parallel.
2. The first mine beat fires at about 0.79 s. drone.m4a has decoded but the score's stems have not, so scoreActive is false and the old sound bank starts the drone loop: `Sounds.loop('drone', 0.22, 1.2)`.
3. The score's prepare resolves, either on the same timeline or on the rebuild when the purchase lands. VaultOpening calls setScoreActive(true) and schedules the score.
4. The 'countdown' beat (fade drone), the 'hold' beat (stop drone) and the 'hush' beat (stop drone) all reach the SILENT stub.

Result: the drone hums on under the new riser and room loops, through the blast, the reveal and the whole sell/keep/ship decision. It stops only when VaultOpening unmounts, when the stage closes or 'Open another' remounts it, because the cleanup clears scoreActive and then fires 'hush'.

**Evidence:**

```
beats.ts:
```
const SILENT = { prepare: () => Promise.resolve(), play: () => {}, loop: () => {}, fade: () => {}, stop: () => {} };
export function fireBeat(beat: VaultBeat): void {
  const Sounds = scoreActive ? SILENT : Bank;
  ...
    case 'mine': { ... if (beat.index === 0) Sounds.loop('drone', 0.22, 1.2);
  ...
    case 'hold': ... Sounds.stop('drone', 0.08);
  ...
    case 'hush': Sounds.stop('drone', 0.25);
```
VaultOpening.tsx:
```
void VaultScore.prepare(cues).then(() => {
  if (!live || !VaultScore.ready) return;
  setScoreActive(true);
  VaultScore.schedule(cues, vt());
});
```
The score never plays or stops 'drone' (cues.ts has no 'drone' cue), and SoundBank.loop runs until stop() is called.
```

**Fix:** When the score takes over, stop whatever the sound bank is still playing: call Bank.stop('drone') (or Sounds.stopAll()) inside setScoreActive(true). Alternatively, let 'hush'/'hold' always stop the drone on the real bank whatever scoreActive says.

**Skeptic's check:** The mechanism holds in the current tree. beats.ts:17 sends every sound call to SILENT once scoreActive is true, and that includes stop/fade for 'drone' in countdown (beats.ts:35), hold (beats.ts:39) and hush (beats.ts:73). sounds.ts:134-141 starts the drone with source.loop=true, and it plays until Bank.stop or stopAll runs. Nothing else in apps/web/src calls Bank.stop or stopAll except fireBeat. VaultOpening.tsx:422-426 calls setScoreActive(true) whenever VaultScore.prepare resolves, without stopping the bank. cues.ts has no 'drone' cue (it uses room/riser), so the score never stops the drone either. The drone is cleared only on unmount (VaultOpening.tsx:436-440: setScoreActive(false) and then hush). How to reach it: the score effect is keyed on timeline (VaultOpening.tsx:427), so prepare runs again when the purchase rebuilds the timeline. If the first prepare resolves after mine 0 at about 0.79 s (cold cache, about 20 score stems loading next to the bank's 26 files), or if ready was false at first and became true on the rebuild, the bank drone is already looping and keeps looping. It depends on load timing and mostly hits the first rip of a session, so low severity is right.

### 31. Reveal and decision panel no longer show how full a partial bottle is

**LOW** · CONFIRMED · impact: user · `apps/web/src/features/vault/VaultOpening.tsx:1017` · found by: Branch: web layer

**What goes wrong:** A player pulls a partial bottle (condition 'partial', fillPercent 60).

Before this change, the vault caption and the DecisionPanel meta line came from facts and read "Eau de Parfum · 100 ml · Partial, 60% full".

Now metaOf uses display.detail plus badges[0], and the plugin's first badge is just CONDITION_LABEL ('Partial'). The line reads "Eau de Parfum · 100 ml · Partial". ItemFrontCard's highlight also says only 'Partial'.

The player decides to sell (100% offer, 2-minute window), keep, or pay $9.99 to ship a sub-$100 bottle without seeing that it is only 60% full. The fill level is still listed under Condition in the item sheet's facts, which is the full-size collection view, not the panel where the player decides. iOS DecisionPanel.swift builds the same line (`[pull.item.display.detail, pull.item.badges.first]`), so both clients changed.

**Evidence:**

```
VaultOpening.tsx:
```
/** The detail line plus the first badge (for fragrance: "Eau de Parfum · 100 ml · Sealed"). */
export const metaOf = (item: ItemCard) => [item.display.detail, item.badges[0]].filter(Boolean).join(' · ');
```
Old code:
```
export const metaOf = (item: ItemCard) => [fact(item, 'Concentration'), fact(item, 'Size'), fact(item, 'Condition')].filter(Boolean).join(' · ');
```
Fragrance plugin:
```
const badges = [ conditionLabel, ...
{ label: 'Condition', value: a.condition === 'partial' ? `${conditionLabel}, ${a.fillPercent}% full` : conditionLabel },
```
```

**Fix:** For partials, have the fragrance plugin put the fill level into display.detail or into the first badge ("Partial, 60% full"). Alternatively, let metaOf and the iOS DecisionPanel use the Condition fact when there is one.

**Skeptic's check:** VaultOpening.tsx:1017 now has metaOf = [item.display.detail, item.badges[0]]. Before 9bab0ed it used the Condition fact (old line 930). In packages/categories/fragrances/src/plugin.ts:169-173 the first badge is the bare CONDITION_LABEL, and detail (plugin.ts:186,194) is only 'Concentration · Size'. Only the Condition fact (plugin.ts:179) carries `${fillPercent}% full`, and highlightFor (plugin.ts:91) also returns only the bare label. DecisionPanel.tsx:132 shows metaOf, and iOS DecisionPanel.swift:138 builds the same [display.detail, badges.first]. The schema allows partials (schema.ts:20,34-38). For a partial pull, the decision panel no longer shows how full the bottle is. Mitigations: the drawn bottle art reflects fill (hints.fill), but production uses photos where licensed, and the fill level is still in the item sheet facts. This is a real but minor regression in what the player sees, so low.

### 32. New context docs say packs draw with replacement and never repeat a bottle; the code does neither

**LOW** · CONFIRMED · impact: both · `docs/WILDCARD.md:78` · found by: Branch: iOS + docs layer (severity adjusted from medium)

**What goes wrong:** WILDCARD.md and WILDCARD-CONTEXT.md are new in this layer. WILDCARD-CONTEXT.md says it is 'meant to be handed to a new teammate, advisor, or AI session as the single starting point'. Both say: (1) 'a pull never removes a bottle from the pool, so odds and EV are identical on every pull', and (2) a pull that lands on a bottle the user already owns triggers 'a second provably-fair step' that picks a different bottle. In the working tree, purchasePack marks the drawn pool entry 'pulled' and the item 'owned'. loadActivePool only returns entries with status 'active'. So every pull removes a unit and changes the remaining pool's odds and EV until the 5-minute re-solve, or until the EV guard pauses the pack. There is no repeat-avoidance step anywhere in packages/core or packages/fairness (grep finds none), and the published proof covers only one HMAC draw. Example: a player pulls the only Ace chase bottle, and the next player's displayed 'about 90% EV' pool no longer contains it. Counsel, the processor underwriting packet or the Terms (which odds-by-tier copy already tracks) built from these docs would state fairness mechanics the product does not have. TODO.md in the same diff even admits 'Pools still deplete'.

**Evidence:**

```
docs/WILDCARD.md:78-81: "- **Fixed odds, drawn with replacement:** a pull never removes a bottle from the pool, so odds and EV are identical on every pull. ... - **No repeats:** if a pull lands on a bottle the user already owns, a second provably-fair step picks a different bottle..."  (same at docs/WILDCARD-CONTEXT.md:115-118 and :251 "Drop shipping means no inventory to deplete and fixed odds forever.")
packages/core/src/packs/purchase.ts:115-123: `.update(schema.poolEntries).set({ status: 'pulled', pulledAt: now })` ... `.update(schema.items).set({ status: 'owned', ownerUserId: input.userId, updatedAt: now })`
packages/core/src/packs/pool.ts:55: `.where(and(eq(pe.packId, packId), eq(pe.status, 'active')))`
TODO.md: "Fixed odds with replacement (decision 2026-11-14). Pools still deplete: pulls of top bottles drain a pack between runs"
```

**Fix:** Either implement the 2026-11-14 decision (draw without consuming the pool entry, plus the provably-fair repeat-avoidance step and its proof fields), or correct both docs to describe the real depleting pool and remove the 'No repeats' claim, marking them as planned rather than live.

**Skeptic's check:** The docs do contradict the code. docs/WILDCARD.md:78-81 and docs/WILDCARD-CONTEXT.md:115-118 and :251 say pulls are drawn with replacement and never repeat a bottle. In the code, packages/core/src/packs/purchase.ts:114-124 sets the pool entry to 'pulled' and the item to 'owned' under guarded updates, and packages/core/src/packs/pool.ts:55 loads only entries with status 'active', so every pull removes a unit. Grepping packages/core/src and packages/fairness/src for repeat, already-own or reroll logic finds nothing, and TODO.md:67 says 'Pools still deplete'. I lowered severity from medium to low because no player-facing copy repeats the claim: grep finds no 'replacement' wording in apps/web or apps/site. Any harm only happens if someone hands the internal docs to counsel, the processor or the Terms. The fix is to correct the docs.

### 33. Glass bottle TimelineView never pauses after a slosh kick: the Metal shader runs at the display refresh rate for as long as the bottle is on screen

**LOW** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Rip/Art/ItemVisual.swift:199` · found by: Branch: iOS + docs layer

**What goes wrong:** `paused:` is worked out once, when PhotoBottle's body is evaluated. In CollectionItemSheet (ItemFrontCard glass: true, no tilt or glint input), onAppear kicks the liquid 0.38 s in. The body re-renders with since ~= 0, so the timeline unpauses. Nothing re-evaluates the body afterwards, so `since > 4` is never seen again. The same happens on the vault reveal: the glint animation ends about 1 s after the kick, and the reveal then sits under the DecisionPanel for minutes, often through the 2-minute 100% sell-back window. Throughout, the full bottleGlass layerEffect (lens, dispersion, two texture maps) re-renders every frame (120 Hz on ProMotion) even though Slosh.afterKick has decayed to ~0. The result is battery drain and heat whenever an item sheet or reveal stays open.

**Evidence:**

```
let since = kickAt.map { Date().timeIntervalSince($0) } ?? 99
return TimelineView(.animation(paused: reduceMotion || since > 4)) { timeline in ... shape.layerEffect(ShaderLibrary.bottleGlass(...))
...
.onAppear { if glass != nil, glint == nil { kickNow(1.6, after: 0.38) } }
```

**Fix:** Make the pause depend on time from inside the schedule, or schedule a state change, e.g. after kickNow sleep 4 s and set a `settled` @State flag (or set kickAt = nil) so the body re-evaluates and the TimelineView pauses. Alternatively, drive the slosh with a finite keyframe animation instead of an open-ended TimelineView.

**Skeptic's check:** apps/ios/Rip/Features/Rip/Art/ItemVisual.swift:198-199 reads `since` from Date() only when the body is evaluated, so `paused: since > 4` is decided only on body evaluation. The vault path is reachable. VaultOpening.swift:637 animates glint from 0 to 1. Glint is a plain Double, not Animatable, so PhotoBottle gets 1 at once, onChange (ItemVisual.swift:177-178) calls kickNow(2.2), and kickAt is set, which unpauses the TimelineView. After the reveal, the only changes are bob, offset and scale modifiers outside ItemVisual (VaultOpening.swift:310-319 and :701). None of them changes PhotoBottle's inputs, so its body never runs again. The bottleGlass layerEffect then redraws every frame for as long as the reveal stays open, even though the code comment says it is 're-drawn only while the juice moves'. The sheet path the reviewer cites is less reliable. There the kick only fires if the maps exist when onAppear runs (ItemVisual.swift:180-183). On a first open the maps are usually still being computed, because ItemVisual.swift:108-111 builds them after the photo loads, so glass is nil, there is no kick, and the view stays paused. The impact is battery and heat only.

### 34. ImagePipeline.surfaceMaps keeps every result for the whole session, including failures: unbounded memory, and one network blip disables glass/AR for that photo

**LOW** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Rip/Art/ItemVisual.swift:28` · found by: Branch: iOS + docs layer

**What goes wrong:** Each reveal and each opened item sheet stores a SurfaceMaps (two RGBA8 maps up to 256 px on the long side, about 256-512 KB) in an actor dictionary that is never trimmed. Photos themselves sit in an NSCache capped at 120. A player who rips a few hundred packs in one session adds 100+ MB that iOS can't reclaim, which raises jetsam risk during the heavy vault animation. Separately, if image(for:) returns nil once (offline, timeout), the Task's nil result stays cached. image(for:) retries on later calls because it clears inFlight and doesn't cache failures, but surfaceMaps never does. That bottle then shows as a flat photo for the rest of the session, and with AR enabled, 'View in AR' always fails ('Couldn't open AR for this bottle') until the app is relaunched.

**Evidence:**

```
private var maps: [URL: Task<SurfaceMaps?, Never>] = [:]
func surfaceMaps(for url: URL) async -> SurfaceMaps? {
    if let running = maps[url] { return await running.value }
    let task = Task<SurfaceMaps?, Never> {
        guard let image = await self.image(for: url) else { return nil }
        ...
    }
    maps[url] = task
    return await task.value
}
```

**Fix:** Keep only in-flight tasks in the dictionary. Store finished maps in an NSCache with a count or cost limit, as photos already are, and remove the entry when the result is nil so a later request retries.

**Skeptic's check:** apps/ios/Rip/Features/Rip/Art/ItemVisual.swift:19-30 sets `maps[url] = task` and never removes it, so a nil result is cached for good. image(for:) at :36-51 clears inFlight and only stores successes, so it retries. surfaceMaps keeps returning the cached nil for that URL until the app relaunches. The callers are ItemVisual.swift:111, where the bottle stays a flat photo, and Collection/ARBottle.swift:211-216, where `guard ... let maps ... else { continue }` leaves the list empty and file() returns nil, so AR fails for that bottle. Memory is also unbounded. GlassMaps.swift:182-186 builds maps at 256 px on the long side, and SurfaceMaps holds two RGBA8 byte arrays (GlassMaps.swift:9-15), about 128-512 KB per unique photo, with no limit. The NSCache for photos is capped at 120. The memory part needs hundreds of different bottles in one session, so low is the right severity.

### 35. A player can undo an ops ID-check rejection by asking for the ID check again (manual payouts)

**LOW** · CONFIRMED · impact: profit · `apps/api/src/routes.ts:592` · found by: Branch: older work (NMI, site), Audit: payments & webhooks

**What goes wrong:** Ops runs `ops user:kyc bob@x.com rejected` (for example, the ID doesn't match). Bob taps Withdraw in the iOS app, which for `.rejected` opens the SSN sheet and calls POST /me/identity/session. The server only short-circuits 'verified'. manualPayouts.verifyIdentity returns 'pending', and setKycStatus lets rejected change to pending, so the rejection is erased. The audit trail shows a system change, ops get a fresh KYC_REVIEW_REQUESTED alert as if Bob were new, and wd:list shows kyc=pending. A fraudster can keep resetting the check until a different operator approves it. Related: `ops user:kyc <verified user> pending` is a silent no-op (setKycStatus returns early for verified to pending), yet it prints 'ID check pending.', so an operator who thinks they revoked a verification leaves the user able to withdraw.

**Evidence:**

```
routes.ts:577 `if (user.kycStatus === 'verified') return { status: 'verified', verificationUrl: null };` ... routes.ts:592 `await setKycStatus(ctx, user.id, result.status, \`identity:${payouts.name}\`);`
manual-payouts.ts:28 `return { status: 'pending', url: null };`
withdrawals.ts:176 `if (u.kyc === status || (u.kyc === 'verified' && status === 'pending')) return;`
WalletView.swift:137 `case .none, .rejected:
 askingSSN = true`
ops.ts:189 `console.log(\`${u.email}: ID check ${status}.\`);` (printed even when nothing changed)
```

**Fix:** In /me/identity/session, return 'rejected' unchanged when kycStatus is rejected (at least for the manual provider). Make setKycStatus report whether it changed anything, and have ops user:kyc fail loudly on a no-op. Add a way to move a user from verified back to rejected or pending. Teach iOS about payoutMode 'manual': no SSN sheet, no 'Checked by Coinflow' or 'usually takes a few minutes' copy.

**Skeptic's check:** routes.ts:577 short-circuits only 'verified'. Then manual-payouts.ts:28 returns 'pending', and routes.ts:592 calls setKycStatus. withdrawals.ts:176 blocks only same-status and verified->pending changes, so rejected->pending goes through and is audited as a system change. iOS WalletView.swift:137-139 opens the SSN sheet for .rejected, and any client can POST /me/identity/session directly. The ops verified->pending no-op is also real: setKycStatus returns early at withdrawals.ts:176, yet ops.ts:189 still prints 'ID check pending.'. The harm is bounded because a reset user only reaches 'pending' and still needs an operator to mark them verified, so low is right.

Also reported as: With manual payouts, a user ops rejected can put themselves back to 'pending' just by tapping Withdraw

### 36. NMI refund accounting credits refunds to the first sale on the order, so a webhook retry tries to refund an already-refunded second sale and raises a false 'REFUND FAILED' alert

**LOW** · PLAUSIBLE · impact: profit · `apps/api/src/nmi.ts:132` · found by: Branch: older work (NMI, site)

**What goes wrong:** Deposit D gets two approved sales: A is credited, and B is refunded after settlement through refundOrAlert (for example, B's pay request died mid-deploy and its sale.success webhook arrived later). When B's webhook is redelivered or retried, creditDepositPayment calls refundPayment(B). orderFromQuery returns sales [A, B] with refundedCents equal to B's amount. unrefundedSales takes that refund off A, the first sale in the list, so A counts as refunded and B as standing. NMI refuses the second refund and the void (B is settled), so the code throws and sends a critical 'DEPOSIT_PAID_TWICE ... REFUND FAILED: refund it in the nmi dashboard' alert for money that was already returned. An operator following the alert may refund in the portal again, or start distrusting real alerts.

**Evidence:**

```
nmi.ts:132-141 `let left = refundedCents; ... for (const sale of sales) { if (left >= sale.amountCents) left -= sale.amountCents; else out.push(sale); }`
nmi.ts:198-199 `const standing = unrefundedSales(...); if (!standing.some((x) => x.transactionId === transactionId)) return;`
nmi.ts:205 `throw new NmiError(200, \`refund failed (...); void failed (...)\`);`
```

**Fix:** Match refunds to the sale they refund instead of applying them in list order. NMI refund transactions referencing a transactionid can be linked through the query's original transaction id, or WildCard can store its own refund ids on the deposit. Alternatively, treat a refund of `transactionId` as done when the order's total refunds already cover every sale except the credited providerRef.

**Skeptic's check:** The logic flaw exists: nmi.ts:132-141 unrefundedSales applies refundedCents to sales in list order, not to the sale that was refunded. If the credited sale A comes before the refunded sale B, B looks like it is still standing. refundPayment (nmi.ts:196-206) then retries the refund and the void and throws, and refundOrAlert (coinflow-webhook.ts:188-201) sends 'DEPOSIT_PAID_TWICE; REFUND FAILED'. I could not prove it is reachable. It needs a second approved sale on one deposit (only concurrent /pay calls get past chargeToken's existing-sale check at nmi.ts:163-164). It needs that sale refunded after settlement rather than voided (a void changes the condition and drops it from PAID_CONDITIONS). It needs B processed again after that. And it needs NMI's query to list A before B and include the refund transaction under the same order_id. The harm is a false critical alert: NMI won't refund beyond the sale amount, so no money is lost.

### 37. Web card form can be submitted with untouched (empty) card fields, which leaves the Pay button spinning

**LOW** · PLAUSIBLE · impact: user · `apps/web/src/features/wallet/CardFields.tsx:113` · found by: Branch: older work (NMI, site)

**What goes wrong:** In the Add funds sheet, after the card fields appear, the user taps 'Pay $100' without typing a card number. `valid.current` only holds fields that have already fired validationCallback, so it is empty and the pre-check passes. startPaymentRequest() runs on invalid fields: Collect.js validates and doesn't tokenize, so `callback` is never called. The promise stays pending, `working` stays true, and the spinner runs until timeoutCallback (15 s) says 'The card check timed out', which is misleading, or indefinitely if no timeout fires because no request went out.

**Evidence:**

```
CardFields.tsx:87-89 `validationCallback: (field: string, ok: boolean) => { valid.current[field] = ok; }`
CardFields.tsx:113-115 `if (Object.values(valid.current).some((ok) => !ok)) return reject(...); pending.current = { resolve, reject }; collect.startPaymentRequest();`
```

**Fix:** Require all three fields (ccnumber, ccexp, cvv) to be present and true in valid.current before calling startPaymentRequest. Also reject the pending promise from validationCallback when a field fails while a request is pending.

**Skeptic's check:** CardFields.tsx:87-89 records validity only for fields that have fired validationCallback. The pre-check at :113 passes when valid.current is empty or partial (for example, an untouched CVV), and :114-115 calls startPaymentRequest. Nothing in validationCallback rejects pending.current, so the outcome rests on Collect.js. If it fires only validationCallback(false) and never callback, DepositSheet.tsx:109-112 keeps working=true until timeoutCallback (:91-93, 15 s) shows the misleading 'The card check timed out', or longer if no timeout starts. Collect.js isn't in the repo, so I couldn't confirm exactly how it behaves. The user experience degrades but no money moves.

### 38. DELETE /me forfeits the cash balance with no expected-amount check, while withdrawals are on

**LOW** · PLAUSIBLE · impact: user · `apps/api/src/routes.ts:304` · found by: Audit: money & ledger (severity adjusted from medium)

**What goes wrong:** Production has WITHDRAWALS_ENABLED=true. The recorded decision (docs/decisions.md:27) allows deleting with a balance only while withdrawals are off, and says DELETE /me sends the expected amounts so the server can answer 409 if they changed. None of that is built. Example: a user opens the delete dialog on the web, which shows app.balance = $0 and 0 bottles. A pending card payment's NMI webhook, or an ops ship:cancel fee refund, then lands. The user confirms, and forfeitHoldings posts the whole current balance to platform_revenue as balance_forfeited. The user loses money they never saw and could have withdrawn. Pending withdrawals and ship_requested bottles are also left out of the dialog.

**Evidence:**

```
routes.ts:
```
app.delete('/me', async (req, reply) => {
  const user = requireUser(req);
  if (!req.signedInAt || ...) throw ... REAUTH_REQUIRED
  const deleted = await deleteAccount(ctx, user.id);
```
There is no body, no expected amounts and no withdrawalsEnabled check. closure.ts:
```
const { available } = await lockUserCash(tx, userId);
if (available > 0n) await postBalanceForfeited(tx, { userId, amount: available });
```
The web client sends a bare `send('DELETE', '/me')`, and iOS sends `send("DELETE", "/me")`.
```

**Fix:** Accept { expectedBalanceCents, expectedItems } on DELETE /me. Compare them inside the deleteAccount transaction after lockUserCash and the pulls lock, and throw 409 if they differ. When withdrawalsEnabled is true, refuse deletion while withdrawableCents > 0 (ask the user to withdraw first), as the decision says. Have both clients send what they displayed.

**Skeptic's check:** Confirmed that the safeguard described in docs/decisions.md (2026-11-14, 'DELETE /me sends the expected amounts, and the server answers 409') is not built. routes.ts:304-311 takes no body. forfeitHoldings (closure.ts:22-23) forfeits whatever is available at delete time. Both clients send a bare DELETE (web client.ts:119, LiveAPIClient.swift:75) and show the cached app.balance. The bottle count is worse than described: on a failed vault fetch it falls back to 0 (DeleteAccount.tsx:110 catch -> setBottles(0); DeleteAccount.swift:49 `?? 0`), so the dialog can understate what is lost. Harm still depends on a race, such as a credit landing between opening the dialog and confirming, or a transient vault error, and the user did confirm a forfeit. Pending shipments aren't forfeited (closure.ts:28 only touches revealed/vaulted), so leaving them out of the dialog is not a loss. Bounded and narrow, so lowered to low.

### 39. A withdrawal marked paid can never be reversed, so a failed or bounced payout keeps the user's money

**LOW** · PLAUSIBLE · impact: user · `packages/core/src/payments/withdrawals.ts:158` · found by: Audit: money & ledger (severity adjusted from medium)

**What goes wrong:** Ops runs `wd:pay <id> <ref>` (manual mode, which is production) or `wd:send` (Coinflow, which marks it paid as soon as Coinflow accepts it with waitForConfirmation:false). The bank transfer then bounces, for example because the account details from email were wrong, or Coinflow sends 'Withdraw Failure' or 'Withdraw Unclaimed'. The withdrawal is now 'paid' and the user's cash was already debited. rejectWithdrawal refuses anything not 'requested', and no ledger operation or ops command reverses a paid withdrawal. The user's $X sits in WildCard's bank or Coinflow balance while their app balance stays reduced. The only fix is hand-written SQL against an append-only ledger.

**Evidence:**

```
withdrawals.ts rejectWithdrawal:
```
if (row.status === 'rejected') return row;
if (row.status !== 'requested') throw new DomainError('INVALID_STATE', `Withdrawal is ${row.status}`);
```
coinflow-webhook.ts:
```
if (type === 'Withdraw Failure' || type === 'Withdraw Unclaimed' || type === 'Withdraw On Hold') {
  await ctx.alerts.send({ ... message: `... the user's balance was already debited.` ...
```
The ops.ts command list has no reversal or adjustment command.
```

**Fix:** Add a core `reversePaidWithdrawal(ctx, actor, id, reason)` that posts debit processor_clearing / credit pending_withdrawals and then debit pending_withdrawals / credit user cash (or one combined posting) under key `withdrawal:<id>:returned`, sets status 'returned', and is exposed as `ops wd:return`. Call it automatically from the Coinflow 'Withdraw Failure' or 'Unclaimed' webhook.

**Skeptic's check:** Confirmed there is no reversal of a paid withdrawal. rejectWithdrawal and markWithdrawalPaid (withdrawals.ts:137-170) accept only 'requested'. operations.ts has only postWithdrawalRequested, Paid and Reversed. ops.ts has wd:list, wd:send, wd:pay and wd:reject and no adjustment command. Production uses PAYOUTS_PROVIDER=manual (wrangler.jsonc:48), so the Coinflow 'Withdraw Failure' path (coinflow-webhook.ts:31-41) isn't live. In manual mode ops decide when to run wd:pay (manual-payouts.ts:9) and can wait for the transfer to clear. If a transfer bounces, the money is back in WildCard's bank and ops can resend it to corrected details outside the ledger, and the ledger stays right ('paid'). The user is only harmed if ops can't resend and want to credit the balance back, which needs SQL. That is a real tooling gap with a narrow path to harm, so lowered to low.

### 40. A payment that arrives for a deposit made under the previous provider is silently dropped: not credited, not refunded, no alert

**LOW** · PLAUSIBLE · impact: user · `apps/api/src/deposit-credit.ts:23` · found by: Audit: money & ledger

**What goes wrong:** The plan is to launch on NMI and switch PAYMENTS_PROVIDER to Coinflow once it underwrites. A user starts a deposit and pays just before the deploy, or a Coinflow ACH or hosted-checkout payment settles after a switch the other way. The webhook arrives after the provider name changed. creditDepositPayment returns null (NMI), or handleCoinflowEvent returns early (Coinflow), with only a log.info. The card was charged, the balance is never credited, no refund is attempted and no alert fires. If the old provider's webhook key was removed, the route returns 404. closeOpenDeposits on account deletion also only closes deposits for the current provider.

**Evidence:**

```
deposit-credit.ts:
```
const dep = await read();
if (!dep || dep.provider !== payments.name) return null;
```
nmi-webhook.ts: `if (!dep) log.info({ type, depositId }, 'nmi sale for no known deposit');`
coinflow-webhook.ts:52:
```
if (!dep || dep.provider !== payments.name) {
  if (type) log.info({ type, paymentId }, 'coinflow webhook for no known deposit');
  return;
}
```
```

**Fix:** When a known deposit belongs to a different provider than the active one, send a critical alert with depositId and paymentId (or credit it, since the money was captured) instead of a silent log. Keep each provider's webhook route and verification key active while that provider still has pending deposits.

**Skeptic's check:** The code path is real. creditDepositPayment returns null when dep.provider !== payments.name (deposit-credit.ts:22-23), and nmi-webhook.ts:30 then only calls log.info. coinflow-webhook.ts:52-55 does the same. Webhook routes return 404 without their key (app.ts:26-28). But for NMI deposits, /wallet/deposits/:id/pay refuses a deposit whose provider no longer matches before charging (routes.ts:655), so a page left open across a switch can't be charged. The only loss is a sale whose answer was lost just before the deploy, or a Coinflow hosted or ACH payment settling after a switch back to NMI. Both depend on a future provider switch, in a very narrow window.

### 41. Coinflow 'Settled' doesn't re-check who won the providerRef claim, so a second payment for one deposit is kept and never refunded

**LOW** · PLAUSIBLE · impact: user · `apps/api/src/coinflow-webhook.ts:94` · found by: Audit: money & ledger, Audit: payments & webhooks

**What goes wrong:** Two Settled webhooks for different payment ids (A and B) on the same deposit arrive at the same time. Each retry of startDeposit makes a fresh checkout link, and the code itself expects 'a second payment for one deposit' can happen. Both read dep.providerRef = null. Both run the isNull-guarded UPDATE, and A wins. B never re-reads the row, calls settleDeposit (which credits once and returns 'succeeded'), and returns. Payment B is neither credited nor refunded, and no DEPOSIT_PAID_TWICE alert fires, so the user is charged twice for one credit. The NMI path (creditDepositPayment) re-reads and refunds the loser correctly. Coinflow doesn't.

**Evidence:**

```
```
if (dep.providerRef && dep.providerRef !== paymentId) { ...refundOrAlert... return; }
if (!dep.providerRef) {
  await ctx.db.update(schema.deposits).set({ providerRef: paymentId, ... })
    .where(and(eq(schema.deposits.id, dep.id), isNull(schema.deposits.providerRef)));
}
const settled = await settleDeposit(ctx, dep.id)...
```
There is no re-read of providerRef after the guarded update. Compare deposit-credit.ts: `const claimed = (await read())!; if (claimed.providerRef !== p.paymentId) { await refundOrAlert(...) }`.
```

**Fix:** Route Coinflow's Settled branch through creditDepositPayment (which already has the claim, re-read and refund logic), or re-read the deposit after the guarded UPDATE and refund or alert when providerRef !== paymentId.

**Skeptic's check:** Confirmed that the Settled branch (coinflow-webhook.ts:94-104) does the isNull-guarded claim without re-reading the row, unlike deposit-credit.ts:43-47. If two Settled events for different payment ids run at the same moment with providerRef still null, the losing payment is neither credited nor refunded. 'Card Payment Authorized' (lines 66-73) normally sets providerRef first, and a later Settled for a different id then refunds correctly at line 88. The race needs two separate checkout payments, no Authorized event, and both Settled webhooks running at the same time. Coinflow is also not the production provider (wrangler.jsonc:47 = nmi). Real defect, unlikely to be hit today.

Also reported as: Coinflow 'Settled' doesn't re-read the deposit after claiming it, so a second concurrent payment is neither credited, refunded nor alerted

### 42. Ops cancel or reject after account deletion credits a dead account and strands the bottle outside inventory

**LOW** · PLAUSIBLE · impact: both · `packages/core/src/accounts/closure.ts:28` · found by: Audit: money & ledger

**What goes wrong:** forfeitHoldings leaves ship_requested pulls and requested withdrawals alone. Example: a user with a $9.99-fee shipment pending and a $50 requested withdrawal deletes their account. Their email and address are erased, so manual payout can't proceed and ops cancels both. cancelShipment refunds $9.99 to the deleted user's cash account, sets the item back to 'owned' by the deleted user and the pull to 'vaulted'. rejectWithdrawal credits $50 to the same dead account. Nobody can sign in to use or withdraw it. The forfeit posting key `account_closed:<userId>` was already used, so it can never be posted again (postTransaction replays the original). The bottle stays 'owned' forever and is never returned to inventory or packs, and the $59.99 sits as a permanent liability.

**Evidence:**

```
closure.ts:
```
.where(and(eq(schema.pulls.userId, userId), inArray(schema.pulls.status, ['revealed', 'vaulted'])))
```
operations.ts: `idempotencyKey: `account_closed:${p.userId}``
shipments.ts cancelShipment:
```
if (row.feeCents > 0n) await postShippingFeeRefunded(tx, { ... userId: row.userId ... });
await tx.update(schema.items).set({ status: 'owned', ... })
await tx.update(schema.pulls).set({ status: 'vaulted' })
```
Neither cancelShipment nor rejectWithdrawal checks users.deletedAt.
```

**Fix:** In cancelShipment and rejectWithdrawal, check users.deletedAt. For a deleted owner, return the item to inventory (status 'available', no owner, pull 'sold' for 0) and post the refund straight to platform_revenue (or use a per-event forfeit key such as `account_closed:<userId>:<shipmentId>`) instead of crediting the dead cash account.

**Skeptic's check:** Confirmed: forfeitHoldings leaves ship_requested pulls alone (closure.ts:28). cancelShipment (shipments.ts:266-285) refunds the fee to row.userId, sets the item back to 'owned' and the pull to 'vaulted', and never checks deletedAt. rejectWithdrawal (withdrawals.ts:153-170) also ignores deletedAt. The premise is weaker than stated, though. Shipments keep their own copy of the address (schema.ts:597-604), so deleting the account doesn't stop ops from shipping. Manual payout bank details are collected by email outside the DB (manual-payouts.ts:8), so ops can still pay. Harm happens only if ops choose to cancel or reject after deletion. Then the money sits as an unclaimable liability, not cash lost to WildCard, and the bottle row is left owned by a deleted user. Packs draw with replacement per decisions.md 2026-11-14, so odds are unaffected. Minor bookkeeping harm.

### 43. Neither the pool nor the odds are committed before purchase, so 'locked before you pay' isn't true and the draw can be steered without breaking the proof

**LOW** · PLAUSIBLE · impact: user · `packages/core/src/packs/purchase.ts:105` · found by: Audit: odds, EV, fairness (severity adjusted from medium)

**What goes wrong:** Only the server seed's hash is committed. The roll is HMAC mod totalWeight over whatever pool and weights exist when the purchase transaction runs, and the item is then picked by walking entries in itemId order. Between the commitment the player sees (and the odds they read on the pack page) and the draw, the 5-minute rebalance, the daily reprice, admin setPoolWeights, or another buyer's pull can change totalWeight and the entries. That maps the same HMAC to a different bottle. The purchase checks only expectedPriceCents, not an odds or pool version, so odds the player never saw can be drawn silently. Anyone holding SEED_ENCRYPTION_KEY can compute each user's next HMAC: the default client seed is server-generated, and rotateSeed carries it over to the new pair. They could then pick weights before the purchase so the roll lands on a cheap unit, and the published proof (seed, HMAC, snapshot) still verifies. The in-app explainer tells players the opposite.

**Evidence:**

```
purchase.ts:105-111
  const { seed, serverSeed, nonce } = await claimNonce(tx, ctx.seedKey, input.userId);
  const result = draw({ serverSeed, clientSeed: seed.clientSeed, nonce,
    pool: odds.map((p) => ({ entryId: p.entryId, itemId: p.itemId, weight: p.weight })) });   // live pool, uncommitted

purchase.ts:78 only the price is pinned: if (input.expectedPriceCents !== undefined && input.expectedPriceCents !== pack.priceCents)

seeds.ts:152 const next = await insertSeed(tx, ctx.seedKey, userId, old.clientSeed);

FairnessInfoSheet.tsx:23-24
  ['Locked before you pay', "A secret seed fixes your next pull. You see its hash first, so it can't change."],
  ['Your seed counts too', 'Your seed is mixed in, so neither side can steer the result.'],
```

**Fix:** Return an odds version (a hash of the canonical pool snapshot for the chosen level) with the pack detail. Have the client send it with the purchase, refuse on mismatch (like PRICE_CHANGED), and record it in the pull so the proof shows that the drawn pool is the one shown. Generate a fresh client seed on rotate, or ask the player for one, rather than reusing the old one. Reword the explainer so it does not claim the seed alone fixes the pull.

**Skeptic's check:** The code facts are accurate. purchase.ts:105-111 draws over the live pool and weights at transaction time; purchase.ts:78 pins only the price; seeds.ts:152 rotateSeed carries the old clientSeed forward; the 'Locked before you pay' / 'neither side can steer' copy is in apps/web/src/features/fairness/FairnessInfoSheet.tsx:23 and the iOS FairnessInfoSheet.swift. The pool changing between pulls is inherent to a shared physical-inventory pool. The HMAC stays uniform and independent of the weights, so no player is harmed by accident: each draw is fair against the pool snapshot it records. The player-chosen-seed point does not change anything either: setClientSeed exists (seeds.ts:101), but the server always knows the client seed before the draw, so carrying it over on rotate is not what enables steering. The only harm path is a malicious insider who computes the next HMAC and then adjusts weights inside the EV band (setPoolWeights or the reprice) to land on a cheap unit. That makes the explainer's 'can't be steered' claim overstated for a real-money product. It needs deliberate operator abuse rather than a reachable bug, so it is a representation and design gap, not a demonstrated loss.

### 44. The daily reprice never checks a feed's as_of date, so a frozen or stale supplier CSV silently keeps old prices

**LOW** · PLAUSIBLE · impact: profit · `packages/core/src/pricing/rebalance.ts:314` · found by: Audit: buyback, reprice, margin (severity adjusted from medium)

**What goes wrong:** The rebalance doc comment says 'Bottles without a fresh price ... are taken out of their pack'. FeedRow.asOf is parsed but only copied into oracle_fmv_at and price_quotes. Suppose the supplier's CSV URL keeps serving the 2026-11-09 file (a CDN cache, a dead export job). Every daily tick then loads it, passes the 80% coverage check, re-applies the same prices, finishes 'succeeded', and sends no alert (summarize reports changed=false). If real supplier prices rise 15%, packs keep selling at 90% EV on stale values, while each shipped bottle costs WildCard the current, higher supplier price, and the house edge is only 10%.

**Evidence:**

```
rebalance.ts:314-315
  const quote = feed && c.productKey ? feed.get(c.productKey) : undefined;
  const target = quote ? ceilToDollar(quote.retailCents) : null;   // any quote counts, regardless of quote.asOf

jobs.ts:86-88  finishLease(... report.aborted ? 'aborted' : 'succeeded' ...); if (summary.changed) await ctx.alerts.send(...)
```

**Fix:** Treat quotes older than N days (for example 3) as missing ('unpriced'). Abort the run with a critical alert when the feed's newest as_of is stale, and count stale rows against MIN_FEED_COVERAGE_BPS.

**Skeptic's check:** Confirmed that nothing checks staleness. feed.ts:94-96 parses as_of only as a date. rebalance.ts:314-315 uses any quote no matter its asOf. MIN_FEED_COVERAGE_BPS (rebalance.ts:16,164) counts keys only. jobs.ts:86-88 alerts only when summary.changed. The harm depends on an outside failure (the supplier URL serving an old file) plus a real price rise. The effect is that prices freeze at the last values, which is the same as no feed running. The profit loss also depends on the drop-ship cost model rather than on held inventory cost basis. The path is real but speculative and bounded.

### 45. The daily feed reprice ignores condition, vintage and fill, so a tester can automatically get a sealed bottle's price and go back into its pack

**LOW** · CONFIRMED · impact: user · `packages/core/src/pricing/rebalance.ts:327` · found by: Audit: buyback, reprice, margin, Audit: buyback, reprice, margin (severity adjusted from medium)

**What goes wrong:** The rule 'vintage, tester and unboxed bottles only via ops price:override' (decisions 2026-11-20) is enforced only by the offline tool feed_from_harvest.py, which skips non-sealed rows. The daily PRICE_FEED path matches on product_key alone. The 4 tester units of 'jean-paul-gaultier-le-male-edt-75' (condition 'tester' in the catalog) use the plain product key that any supplier adapter maps its sealed Le Male EDT 75 to. Once a supplier feed quotes that key, rebalancePack sets want='active' and restores the units at the sealed retail price. A player pulls a tester shown and counted at sealed value, and Wild/Classic EV are overstated for anyone who ships. refreshItemPrice has the same gap: it ignores fillPercent, so a partial unit is priced as a full bottle.

**Evidence:**

```
rebalance.ts:327-331
  } else if (quote?.inStock === false) want = 'out_of_stock';
  else if (c.overrideCents !== null) want = 'active';
  else if (!quote) want = 'unpriced';
  else if (held) want = 'held';
  else want = 'active';          // no check of item condition / year / fill

pricing.ts:34  ? { cents: ceilToDollar(fed.retailCents), source: `feed:${fed.source}` ... }   // skips plugin.priceOracle's scaleByFill

docs/fragrance-catalog.json: {'key': 'jean-paul-gaultier-le-male-edt-75', 'condition': 'tester', 'units': 4}
```

**Fix:** In rebalance and refreshItemPrice, skip feed prices for items whose attributes are non-sealed, vintage (productionYear set) or partial (fillPercent < 100), and mark them 'unpriced' unless overridden. Better still, let the category plugin decide whether a feed quote applies to an item (or scale it).

**Skeptic's check:** The rebalance branch (rebalance.ts:327-331) and refreshItemPrice (pricing.ts:30-35) do key the feed price on product_key alone, with no condition, year or fill check. The 4 tester units of jean-paul-gaultier-le-male-edt-75 use the plain key. The vintage units have year-suffixed keys (dior-homme-edt-100-2006, creed-aventus-edp-250-2010), so they are not exposed. Today's only feed generator (feed_from_harvest.py:54) skips non-sealed and vintage rows, and there is no supplier adapter in the repo (only csvFeed in jobs.ts). This becomes reachable only when a future supplier CSV quotes that key. fillPercent is always 100 in the catalog (catalog.ts:91), so the partial-fill part cannot happen now. The effect is also more profit (a tester sold back at sealed FMV) than user harm.

Also reported as: A no-feed rebalance puts out-of-stock bottles that have a price override back into packs

### 46. Coinflow deposit stays pending for good after 'Authorized' followed by a decline or fraud flag, and retries tell the user it was paid

**LOW** · PLAUSIBLE · impact: user · `apps/api/src/coinflow-webhook.ts:119` · found by: Audit: payments & webhooks

**What goes wrong:** 'Card Payment Authorized' sets providerRef=P. Coinflow then sends 'Card Payment Suspected Fraud' or 'Card Payment Declined' for P, for example after review. The handler only records failureReason and leaves providerRef=P, so the deposit never settles. When the user taps Add again with the same idempotency key, startDeposit skips createPayment because providerRef is set and returns checkoutUrl null. The iOS and web clients then wait and show 'Paid. Your balance will update shortly.' for a payment that failed. That deposit can never be retried, and no job expires pending deposits.

**Evidence:**

```
coinflow-webhook.ts:119-125: `case 'Card Payment Declined': case 'Card Payment Suspected Fraud': case 'ACH Failed': { await recordAttempt(d.declineDescription ?? d.reason ?? type); return; }` (providerRef not cleared; only 'Card Payment Voided' clears it at 132-139). deposits.ts:127: `if (deposit.status === 'pending' && !deposit.providerRef && ...)` gates new links.
```

**Fix:** On Declined, Suspected Fraud or ACH Failed for the payment in providerRef, clear providerRef as the Voided case does. That re-opens the deposit for another link.

**Skeptic's check:** coinflow-webhook.ts:119-125 only records failureReason on Declined, Suspected Fraud or ACH Failed. Only Voided (132-139) clears providerRef. So if Coinflow sends Authorized (64-72, which sets providerRef) and then a fraud or decline event for the same payment, startDeposit (deposits.ts:127) stops issuing links, and the iOS flow (WalletView.swift:326-330) waits and then claims 'Paid'. The damage is small. The iOS key is per sheet and is regenerated whenever the amount changes (WalletView.swift:222, 282), so the user can start a fresh deposit; only same-key retries get stuck. It's also unproven that Coinflow sends Declined or Fraud after Authorized, and Coinflow isn't the production payments provider.

### 47. INSUFFICIENT_FUNDS -> 'Add funds' sizes the payment from the stale client balance (always the $10 minimum), so players pay twice

**LOW** · CONFIRMED · impact: both · `apps/web/src/features/packs/PackDetailView.tsx:101` · found by: Audit: purchase & rip flow (severity adjusted from medium)

**What goes wrong:** The rip only starts from 'Open pack', which only shows when the client balance >= price. So a rip that fails INSUFFICIENT_FUNDS always means the client balance is stale and too high. Common causes: an earlier purchase whose response was lost (the web user pressed Close after the NETWORK error, or iOS closed mid-buy, see the separate finding) or spending on another device. Example: client shows $60, server holds $20, pack is $50. The player taps Add funds. payAmount = max(50-60, $10) = $10, and the note says '$10 stays in your balance'. They pay $10, the box re-opens, and it fails INSUFFICIENT_FUNDS again ($30 < $50). Only then are they asked for the real $20. That is two card charges (two processor fees for WildCard) and a misleading note. The server already returns the true available balance in the error details, but neither client uses it.

**Evidence:**

```
purchase.ts:98-102 `throw new DomainError('INSUFFICIENT_FUNDS', ..., { availableCents: cash.available.toString(), priceCents: ... })`
PackDetailView.tsx:101-104 `const short = price - app.balance; return short > MIN_DEPOSIT ? short : MIN_DEPOSIT;`
:223-226 `onNeedFunds={() => { setRipping(false); window.setTimeout(() => setPaying(true), 450); }}` (no balance refresh)
iOS PackDetailView.swift:88-91 `onAddFunds: { ripping = false; ... paying = true }` and :222-224 `let short = d.priceCents - app.balance`. iOS APIError.server drops `details` entirely.
```

**Fix:** On INSUFFICIENT_FUNDS, set app balance from error.details.availableCents (web), or call app.refresh()/GET /me before opening the pay sheet (both apps). On iOS, carry `details` through APIError.server, or refresh the balance in onAddFunds.

**Skeptic's check:** PackDetailView.tsx:101-104 sizes payAmount from app.balance, and onNeedFunds (:223-226) opens the pay sheet without refreshing it. iOS does the same: PackDetailView.swift:88-91 and :222-225, and APIError.server (APIClient.swift:5) carries no details. The server does return availableCents (purchase.ts:99). A stale-high client balance is reachable: on a NETWORK failure after the server committed, the user presses Close, and RipStage's onClose only refetches the pack, not /me. Finding 2's iOS path also gets there. Web refreshes on visibilitychange (app/model.tsx:79), which limits the cross-device case. The harm is a second $10 checkout (extra processor fee) and a misleading note. The deposited money stays in the balance, so I lowered severity to low.

### 48. iOS: a shipment that finishes after the ship sheet is dismissed never reaches the rip, and the old response is applied to the next rip

**LOW** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Rip/RipView.swift:175` · found by: Audit: purchase & rip flow (severity adjusted from medium)

**What goes wrong:** The player taps 'Ship it'. The request is slow, so they tap Cancel or swipe the sheet down (neither is disabled while working). onDismiss runs afterShipping while shippedResponse is still nil, so nothing happens. The unstructured ship Task then completes: the pull becomes ship_requested and the fee is charged, but the panel still offers Sell/Keep/Ship for an item that is now on its way. Sell or Keep fail with INVALID_STATE, and Ship lets them try again. shippedResponse now holds the late result and again() never clears it. If the player gets past A (for example Keep raced ahead and committed first) and taps 'Open another', the next ship-sheet dismissal on pull B runs markShipped(resA). The stage then shows bottle A as 'On its way soon' instead of B, and the balance is reset to the snapshot taken before B was bought (too high by B's price).

**Evidence:**

```
RipView.swift:92-94 `.sheet(isPresented: $shipping, onDismiss: { Task { await afterShipping() } }) { ... ShipSheet(pull: pull) { res in shippedResponse = res } }`
:175-181 `guard let model, let res = shippedResponse else { return }; shippedResponse = nil; model.markShipped(res)`
:194-201 again() resets model/showPanel/exit/run but not shippedResponse
ShippingGate.swift:59 `Button(shipped == nil ? "Cancel" : "Done") { dismiss() }` and :122 `Button("Ship it") { Task { await ship(quote) } }` (no interactiveDismissDisabled(working))
RipModel.markShipped: `purchase = .bought(res.pull); decision = .shipped; onBalance(res.balanceCents)`
```

**Fix:** Do what web does: have onShipped call model.markShipped(res) right away (and start the exit animation when the sheet closes). At minimum, check res.pull.id == model.pull?.id before applying it, clear shippedResponse in again(), and add .interactiveDismissDisabled(working) to ShipSheet.

**Skeptic's check:** ShippingGate.swift:122 starts ship in an unstructured Task, and Cancel (:59) and swipe-to-dismiss are not disabled while it runs. RipView.swift:92-93 onDismiss runs afterShipping (:175-181) while shippedResponse is still nil. The late onShipped then sets shippedResponse, but nothing applies it, so the panel keeps offering Sell/Keep/Ship. Sell and keep are refused with INVALID_STATE (buyback/actions.ts:55, :98). again() (:194-201) does not clear shippedResponse. The cross-pull misapply needs Keep to commit before the slow ship. That is possible because shipments.ts:122 accepts 'vaulted' pulls, but the race is narrow. Effects are client-side only (wrong pull shown, stale balance until refresh), and the server state stays correct, so low.

### 49. The documented production web build drops VITE_GOOGLE_CLIENT_ID and VITE_MAPKIT_TOKEN, so Google sign-in and address search silently disappear

**LOW** · PLAUSIBLE · impact: user · `docs/WILDCARD-CONTEXT.md:592` · found by: Audit: web UX (severity adjusted from medium)

**What goes wrong:** Production web still serves the old Whop build, so the next production deploy is pending. The deploy commands in WILDCARD-CONTEXT.md and WILDCARD.md build production with only VITE_API_BASE_URL. GOOGLE_CLIENT_ID is then undefined, GoogleButton returns null, and 'Continue with Google' vanishes for every user. addressSearchAvailable is false, so the shipping form loses its suggestions. Nothing fails at build or runtime, and the environment table in the same doc says production has 'Google sign-in, MapKit: On'. Only the comment in apps/web/deploy/wrangler.jsonc lists the two variables.

**Evidence:**

```
docs/WILDCARD-CONTEXT.md:591-593
# Production web: no team-login vars, ever
VITE_API_BASE_URL=https://api.ripwildcard.com pnpm --filter @rip/web build
cd apps/web/deploy && npx -y wrangler@4.156.0 deploy
GoogleButton.tsx: if (!GOOGLE_CLIENT_ID) return null;
addressSearch.ts: export const addressSearchAvailable = TOKEN !== undefined;
wrangler.jsonc comment: production: VITE_API_BASE_URL=... VITE_GOOGLE_CLIENT_ID=... VITE_MAPKIT_TOKEN=...
```

**Fix:** Make the docs match wrangler.jsonc, or better, commit a non-secret apps/web/.env.production holding the public Google client id and API URL. Add a build-time assert that fails a production build when VITE_GOOGLE_CLIENT_ID or VITE_API_BASE_URL is missing.

**Skeptic's check:** docs/WILDCARD-CONTEXT.md:591-592 builds production with only VITE_API_BASE_URL. google.ts:11 and addressSearch.ts:8 read VITE_GOOGLE_CLIENT_ID and VITE_MAPKIT_TOKEN, and GoogleButton.tsx:145 returns null when the id is unset. Vite's envDir defaults to apps/web, which has no .env, and the root .env/.env.example define no VITE_ vars. The wrangler.jsonc comment lists both variables correctly. The claim that WILDCARD.md has the same command is false (grep finds it only in WILDCARD-CONTEXT.md). This is a docs defect that only bites if an operator follows that doc, so low.

### 50. Card deposits go to NMI with no cardholder name, billing address or ZIP: the card form asks for none, and sign-up never collects them

**LOW** · PLAUSIBLE · impact: both · `apps/api/src/nmi.ts:180` · found by: Audit: web UX (severity adjusted from medium)

**What goes wrong:** A new web user (state plus Terms only; no address until they ship) adds funds. CardFields configures only the card number, expiry and CVV fields. chargeToken then posts the sale with first_name/last_name taken from the null legal name and address1/zip from the null address. If the PayKings/NMI account's fraud settings require an AVS match or a ZIP (typical for high-risk card-not-present merchants), every first deposit is declined and the user just sees the processor's decline text. Even if it is approved, the sale carries no AVS data, which weakens WildCard's position in chargebacks.

**Evidence:**

```
CardFields.tsx:81-85
          fields: {
            ccnumber: { selector: '#card-number', ... },
            ccexp: { selector: '#card-exp', ... },
            cvv: { display: 'show', selector: '#card-cvv', ... },
nmi.ts:171-181
          first_name: payer.firstName,
          last_name: payer.lastName,
          ...
          address1: payer.address?.line1,
          zip: payer.address?.postalCode,
routes.ts /wallet/deposits/:id/pay: firstName: user.legalFirstName, lastName: user.legalLastName, address: address ? {...} : null
```

**Fix:** Collect the cardholder name and billing ZIP in the deposit sheet next to the NMI fields and send them with the pay request, then pass them to NMI as first_name/last_name/zip. Fall back to the saved address only when one exists.

**Skeptic's check:** Confirmed facts: CardFields.tsx:81-85 configures only ccnumber, ccexp and cvv. routes.ts:663-667 passes user.legalFirstName/legalLastName (null for new sign-ups) and the shipping address, if any. nmi.ts:173-180 forwards those values. The harm depends on the PayKings/NMI account being set to reject on AVS or missing ZIP, which nothing in the repo shows. The chargeback-evidence point is real but has no concrete failure path.

### 51. If /me fails right after a successful code check, the user is stuck on the code screen with no message, and retrying fails

**LOW** · CONFIRMED · impact: user · `apps/web/src/app/model.tsx:100` · found by: Audit: web UX

**What goes wrong:** A user enters their 6-digit code, and /auth/email/verify succeeds and sets the session cookie. The /me call inside didSignIn then hits a network blip or a 5xx. refresh() only moves to 'unreachable' while the phase is 'launching', so the phase stays 'signedOut'. AccountStep stops its spinner, shows no error, and leaves the user on 'Check your email'. Tapping 'Sign in' again resubmits a code that has already been used and fails. Only a manual reload, which picks up the cookie, gets them in.

**Evidence:**

```
model.tsx:61-70
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) clearSession();
      else setPhase((p) => (p === 'launching' ? 'unreachable' : p));
    }
model.tsx:100-103
      async didSignIn(u) {
        setUser(u);
        await refresh();
      },
```

**Fix:** In didSignIn, move straight to phaseFor(u) using the user the sign-in call returned, then refresh in the background. Alternatively, make refresh throw so AccountStep can show 'Couldn't finish signing in. Try again.' and retry /me rather than the code.

**Skeptic's check:** model.tsx:61-70: refresh() moves to 'unreachable' only from 'launching'. didSignIn (model.tsx:100-103) sets the user and awaits refresh, and a non-401 failure leaves phase 'signedOut', so OnboardingFlow keeps rendering AccountStep (OnboardingFlow.tsx:37,47) with no error. The visibilitychange refresh (model.tsx:77-80) or a reload recovers it, so low.

### 52. With withdrawals switched off, the wallet tells already-verified users the button 'Opens after ID verification'

**LOW** · CONFIRMED · impact: user · `apps/web/src/features/wallet/WalletView.tsx:88` · found by: Audit: web UX

**What goes wrong:** Ops flips WITHDRAWALS_ENABLED=false (the kill switch). A user who is already ID-verified and has winnings opens Wallet and sees a greyed-out Withdraw row captioned 'Opens after ID verification.' Every ID-check endpoint returns FEATURE_DISABLED, so there is nothing for them to do. They are told the wrong reason their money is locked, which leads to support tickets and lost trust. The same caption also shows while the wallet is still loading or failed to load (wallet === null).

**Evidence:**

```
WalletView.tsx:87-88
  const withdrawFooter = (() => {
    if (wallet?.withdrawalsEnabled !== true) return 'Opens after ID verification.';
```

**Fix:** Say 'Withdrawals are paused right now.' when withdrawalsEnabled === false, and show nothing or a spinner while the wallet is null.

**Skeptic's check:** WalletView.tsx:88 returns 'Opens after ID verification.' whenever wallet?.withdrawalsEnabled !== true. That covers the kill switch for already-verified users and also wallet === null (loading or failed). The withdraw row is disabled in those cases (WalletView.tsx:199-209), so the caption gives the wrong reason.

### 53. Shipments list never says which item is in each parcel, and a shipped bottle disappears from the Collection

**LOW** · CONFIRMED · impact: user · `apps/web/src/features/shipping/ShipmentsView.tsx:97` · found by: Audit: web UX

**What goes wrong:** A user ships three bottles. Each leaves the Collection, because the vault lists only 'revealed' and 'vaulted' pulls. Profile > Shipments shows three rows of status, date and the same address, plus a tracking number once one exists. Nothing says which bottle a row is, so the user can't tell which one was delivered, cancelled or is still 'Getting ready'. The Shipment DTO carries only pullId, and the web app never resolves it.

**Evidence:**

```
ShipmentsView.tsx:95-101
            <div className="shipment-head">
              <span className="t-subheadline">{STATUS[s.status]}</span>
              <time ...>{monthDay(s.createdAt)}</time>
            </div>
            <span className="t-footnote secondary">{addressOneLine(s.address)}</span>
views.ts:346 const LIVE_STATUSES: PullStatus[] = ['revealed', 'vaulted'];
```

**Fix:** Add the item title and thumbnail to shipmentDto (join pulls and items) and show them on each row.

**Skeptic's check:** shipmentDto (routes.ts:72-85) carries only pullId, and ShipmentsView.tsx:95-110 renders status, date, address and tracking with no item. The vault lists only 'revealed' and 'vaulted' pulls (packages/core/src/views/views.ts:346,425), so shipped items leave the Collection and can't be matched to a parcel. This is a UX gap, not a money issue.

### 54. Deposit sheet: amounts over the $2,500 cap just disable the button with no explanation

**LOW** · CONFIRMED · impact: user · `apps/web/src/features/wallet/DepositSheet.tsx:207` · found by: Audit: web UX

**What goes wrong:** A user types 3000 into 'Other amount'. The big figure reads $3,000.00 and the button 'Add $3,000.00' is disabled (amountAllowed fails at MAX_DEPOSIT = $2,500), but the only hint branch covers amounts under the $10 minimum. Nothing tells the user why they can't continue.

**Evidence:**

```
DepositSheet.tsx:203-209
        {error ? (...) : custom !== '' && amount < MIN_DEPOSIT ? (
          <p className="ios-sheet-note">Minimum {formatMoney(MIN_DEPOSIT)}</p>
        ) : null}
const amountAllowed = amount >= MIN_DEPOSIT && amount <= MAX_DEPOSIT;
```

**Fix:** Add an 'Up to $2,500 at a time' note when amount > MAX_DEPOSIT.

**Skeptic's check:** DepositSheet.tsx:67 amountAllowed caps at MAX_DEPOSIT, and the button is disabled at :221. The only hint branch is :207-208, for amount < MIN_DEPOSIT, so amounts over $2,500 get no explanation.

### 55. 'Try again' after PRICE_CHANGED repeats the same stale price and fails every time

**LOW** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Rip/RipModel.swift:61` · found by: Audit: iOS UX

**What goes wrong:** Ops reprices a pack while a player has its page open. 'Open pack' sends expectedPriceCents equal to the old price, and the server answers 409 PRICE_CHANGED. PurchaseErrorView offers 'Try again' for PRICE_CHANGED. retry() calls buy() with the same `let pack` and therefore the same stale pack.priceCents, so the server refuses again on every tap. Recovery requires Close, which reloads the pack detail. The new price is never shown in the rip screen.

**Evidence:**

```
RipModel.swift:61 `api.purchase(packId: pack.id, expectedPrice: pack.priceCents, ...)` with `let pack: PackSummary`; RipView.swift:225 `} else if error.code == nil || error.code == "PRICE_CHANGED" || error.code == "BUSY" { Button("Try again", action: onRetry)`
```

**Fix:** On PRICE_CHANGED, don't offer a blind retry. Close the rip (the detail reloads) or refetch the pack and ask the player to confirm the new price before buying.

**Skeptic's check:** RipModel.swift:61 always sends `expectedPrice: pack.priceCents` from `let pack: PackSummary`, which never changes. RipView.swift:204-207 retry() only bumps `run` and calls the same model.buy(). PurchaseErrorView (RipView.swift:225) offers 'Try again' for PRICE_CHANGED. purchase.ts:79 throws PRICE_CHANGED whenever the expected price doesn't match, so every retry fails the same way. The error text does show the new price, and Close works, so the harm is small.

### 56. The sell button gets stuck on 'Offer updating…' and keeps showing the expired full-value price

**LOW** · CONFIRMED · impact: user · `apps/ios/Rip/Features/Rip/DecisionPanel.swift:387` · found by: Audit: iOS UX

**What goes wrong:** A player waits more than 2 minutes on the decision panel. When nextChangeAt passes, the caption changes to 'Offer updating…', but nothing refetches the pull. The button keeps saying 'Sell for <100% amount>' indefinitely. Tapping it sends the stale expectedOffer, the server refuses with PRICE_CHANGED, and the player sees an error before they can confirm the 90% offer.

**Evidence:**

```
DecisionPanel.swift:387 `if remaining <= 0 { return "Offer updating…" }`; the button label is `Text("Sell for \(offer.offerCents.formatted)")`; neither RipView nor DecisionPanel refreshes the pull when the timer runs out.
```

**Fix:** When remaining reaches 0, call api.pull(id:) (or recompute from nextBps) and update the PullView, so the button shows the new offer before the player taps.

**Skeptic's check:** DecisionPanel.swift:351 always labels the button with `offer.offerCents`, and :387 shows 'Offer updating…' once `remaining` hits 0. Nothing refetches the pull when the timer runs out (no api.pull call in DecisionPanel or RipView). RipModel.sell (RipModel.swift:84-88) refetches only after a PRICE_CHANGED refusal and sets decision to .failed, so the player sees an error before they can confirm the lower offer. The server enforces the price, so no money is at risk; the stale full-value label is purely a UX problem.

### 57. iOS lets players enter deposits up to $10,000 but the server caps them at $2,500

**LOW** · CONFIRMED · impact: user · `apps/ios/Rip/Core/Money.swift:13` · found by: Audit: iOS UX

**What goes wrong:** A player types $3,000 in 'Other amount', or uses 'Pay $X and open' on a pack whose shortfall is over $2,500. The button is enabled because amountAllowed uses Cents.maxDeposit = $10,000. The server rejects the request with VALIDATION 'Deposit must be between $10.00 and $2,500.00'. The mock uses the $10,000 limit, so QA never sees the refusal.

**Evidence:**

```
Money.swift:12-13 `/// Deposit limits, matching the server ... static let maxDeposit = Cents(1_000_000)`; deposits.ts:16 `export const MAX_DEPOSIT_CENTS = 250_000n;`
```

**Fix:** Set Cents.maxDeposit to Cents(250_000), and match it in the mock, so the sheet disables the button and shows the limit.

**Skeptic's check:** Money.swift:11-13 says 'matching the server' but sets maxDeposit to Cents(1_000_000), which is $10,000. The server's MAX_DEPOSIT_CENTS is 250_000n, $2,500 (packages/core/src/payments/deposits.ts:16), and it is checked at deposits.ts:95. WalletView.swift:227 enables the button using the $10,000 limit, and MockAPIClient.swift:472 uses it too. An amount between $2,500.01 and $10,000 gets a server VALIDATION refusal after the tap. The error message is clear and no money is at risk.

### 58. /auth/email/start reveals whether an email has an account and which kind, despite the stated no-enumeration policy

**LOW** · CONFIRMED · impact: security · `apps/api/src/auth.ts:212` · found by: Audit: compliance & abuse (severity adjusted from medium)

**What goes wrong:** POST /auth/email/start {email: target, password: 'x'} gives a different answer for each case. No account and not invited: 409 INVITE_REQUIRED. Account with a password: 401 'Wrong email or password.' Apple or Google account: 200 {newAccount:false}, and a code is emailed to the victim. Invited but no account: 200 {newAccount:true}. Anyone can therefore check whether a specific person (an employer, a partner, a public figure) has an account on a real-money rip app. The password-reset endpoint was written to avoid exactly this ('the endpoint doesn't reveal who has an account'). The only bound is 30 requests per IP per 15 minutes, and that limit is keyed on the full client IP (see the IPv6 finding).

**Evidence:**

```
auth.ts:190 `if (!user && (opts.policy ?? OPEN_SIGNUP).inviteOnly && !(await hasInvite(db, email))) throw inviteRequired();`
auth.ts:194 `throw new DomainError('UNAUTHENTICATED', 'Wrong email or password.');`
auth.ts:212 `return { email, code, newAccount: !user };`
routes.ts:200 `return deps.exposeDevCodes ? { ok: true, newAccount, devCode: code } : { ok: true, newAccount };`
```

**Fix:** Return the same 200 {ok:true} for every case on /auth/email/start. Only send a code when one could work, and report a wrong password or a missing invite in the emailed message or at the verify step. Drop newAccount from the response.

**Skeptic's check:** auth.ts:190 returns INVITE_REQUIRED when there is no account (INVITE_ONLY is true, wrangler.jsonc:41). auth.ts:192-194 returns 401 'Wrong email or password.' for a password account. auth.ts:212 returns newAccount (sent back at routes.ts:200) for social-only or invited emails. The four outcomes are distinct, which contradicts the no-enumeration intent stated at auth.ts:304-306. Harm is limited to disclosing that a person has an account. It is bounded by 10 checks per IP+email and 30 per IP per 15 minutes (routes.ts:181-191), so I lowered it to low.

## Rejected by the skeptics

- 5-minute tick automatically lifts every EV-guard pause, including price-anomaly pauses and packs paused before this deploy, and admins have no way to hold a pack (`packages/core/src/pricing/rebalance.ts:274`, Branch: server layer): Auto-resuming EV-guard pauses is the documented design, not a defect. jobs.ts:5-6 says the tick puts EV-guard-paused packs back on sale, and docs/decisions.md (2026-11-20 entry) says 'the same tick puts packs the EV guard paused back on sale within 5 minutes ... Manual pauses (paused_by = admin) are never lifted.' The rebalance.ts:21 AUTO_PAUSES set implements exactly that. Sub-point (1) is operator error. Overrides are treated as the price of record, and ops.ts:342 tells the operator to run `rebalance` right after an override. That re-solves every active pack around the override whether or not the tick exists (rebalance.ts:369-405), so a $3 typo hurts identically without auto-resume. Sub-point (2): the 0010 backfill (0010_product_prices.sql:29) maps ev_guard pauses to 'ev_guard' on purpose, matching the decision. Sub-point (3) is a real gap but not a defect with a harm path: pausePack (pool.ts:314-327) is not exposed by any route or ops command, so admin holds need SQL.
- Daily reprice writes feed price straight into oracle_fmv_cents, skipping the plug-in's valueFloor and per-unit adjustments the core promises to apply (`packages/core/src/pricing/rebalance.ts:315`, Branch: server layer): Neither example can happen in the current tree. (a) Only the fragrances category is installed, and it has no valueFloor (fragrances/src/plugin.ts:143: 'No valueFloor'). A future category with a floor is hypothetical. (b) Partials can't be created. intakeItem (inventory/items.ts:51) is only called from the seed (seed.ts:139). Seed units come from the catalog with fillPercent fixed at 100 (fragrances/src/catalog.ts:90), and the catalog has only sealed, unboxed and tester entries, none partial. The contrast the finding draws is also wrong. refreshItemPrice uses the unscaled ceilToDollar(fed.retailCents) whenever product_prices has a row (pricing.ts:30-35) and skips the oracle's fill scaling. So the intake path and the rebalance path behave the same for fed products.
- Web app breaks with no fallback if it is deployed before the API: blank Packs tab and item screens crash (`apps/web/src/lib/categories.ts:22`, Branch: web layer): This is a hypothetical about deploy order, not a code defect that users can reach in the current tree. The web app and the API are built from the same commit on this branch. The documented deploy procedure (docs/WILDCARD.md:282-287, README.md:67-70) deploys the API first and then builds and deploys the web app against it. The API in this tree returns categories and display (apps/api/src/routes.ts, registry.ts, catalog.ts). The harm only happens if an operator deploys out of order or rolls back just the API, which is an operational mistake, not a path a user can trigger. Production is also not live on this code yet (docs/WILDCARD.md:296-300: the production API won't boot and the production web app runs an old build). The finding itself says it is 'Suppose...' speculation. There is no path to harm without operator error.
- Unstructured 'settle' task from a finished opening silences the room bed of the next 'Open another' vault (`apps/ios/Rip/Features/Vault/VaultOpening.swift:697`, Branch: iOS + docs layer): The mechanism is real but in practice can't be reached. finish() (VaultOpening.swift:697-702) starts a 1.5 s task that is never cancelled and then fires .settle, which calls sounds.stop(.room) (VaultBeat.swift:90). The new quick opening starts its room loop at mine(0) (VaultBeat.swift:44), about 0.65 s after it appears: pause 0.05, plus 0.5*0.72, plus 0.24 (VaultOpening.swift:482-500). So the old task can only hit the new loop if, within about 0.85 s of finish(), the decision panel slides in (RipView.swift:146-147), the player taps Sell or Keep, the sell or vault network call returns, and the panel switches to the outcome view. Only that view shows 'Open another' (DecisionPanel.swift:82-90 and :252/:261). Then the player has to tap it. That means two deliberate taps around a network round trip while the value count-up is still running (DecisionPanel.swift:57-69). Ordinary use, fast repeat players included, doesn't fit in that window. The old view's onDisappear hush (VaultOpening.swift:215-217) fires before the new room starts, so it is harmless.
- Rounding up to the dollar makes $99.01-$99.99 bottles ship free (`packages/core/src/shipping/shipments.ts:136`, Audit: buyback, reprice, margin): shipments.ts:22-23 and :136 compare the item's current FMV against $100. Under docs/decisions.md:36 (2026-11-20), market value is the source price rounded UP to the dollar, and bottle tiers follow that rounded value. A $99.99 supplier price is therefore shown and valued at $100, which meets the 'worth >= $100' rule as designed and disclosed. Using the live value instead of the reveal value is also deliberate (rebalance.ts:495-497 reprices owned items 'for the shipping fee threshold'), and it can move either way. This is a business-rule choice, not a defect.
- Production env check allows sandbox payment gateways, so test cards can create real, withdrawable balance (`apps/api/src/env.ts:134`, Audit: payments & webhooks): This is speculative hardening against an operator misconfiguration, not a reachable defect. Production wrangler.jsonc:47-50 sets PAYMENTS_PROVIDER=nmi, COINFLOW_ENV=production and no NMI_GATEWAY_URL, so it gets the env.ts:17 default https://secure.nmi.com. For harm, someone would have to copy the staging NMI_GATEWAY_URL into production and also swap the production NMI_SECURITY_KEY/NMI_TOKENIZATION_KEY secrets for sandbox ones. A production key sent to sandbox.nmi.com is rejected, so deposits would just fail rather than credit test cards. Coinflow isn't the production payments provider, and server.ts already warns when it is in sandbox. No path to harm without several deliberate config mistakes.
- Sell-back pays a percentage of the value at pull while the daily reprice moves owned items, giving players a free put option (`packages/core/src/buyback/actions.ts:58`, Audit: purchase & rip flow): Basing the offer on value at pull is the documented design: docs/WILDCARD.md:103 'Offer = value at pull × a decaying rate: 100% for 2 minutes, 90% until 24 hours, 80% after', docs/api-contract.md:87 (fmvAtRevealCents 'snapshot every buyback offer is computed from') and :315. TODO.md:283 notes the UI wording issue, not a pricing bug. buybackOfferAt (policy.ts:52-71) implements exactly this. Daily reprice moves are also capped by movedTooFar/MAX_MOVE_BPS (rebalance.ts:99-103, :518) unless acceptMoves is set, so a sudden 40% drop like the example would not apply automatically. This is a business-policy trade-off, not a defect.
- Coinflow decline then 'Not now' still lands on ?resume=open, so a later unrelated deposit opens and buys the pack automatically (`apps/web/src/features/wallet/WalletReturn.tsx:82`, Audit: web UX): The scenario needs PAYMENTS_PROVIDER=coinflow. In that mode the plain 'Add funds' DepositSheet on the pack page (PackDetailView.tsx:200, no resumeTo) always gets a checkoutUrl (coinflow.ts:103-128) and does window.location.assign with resumeTo '/wallet' (DepositSheet.tsx:139-140). The browser leaves the pack page and comes back to /wallet, so PackDetailView's resume state (line 60) is gone before the balance rises. The resume effect cannot fire on an unrelated deposit as described.

## Coverage

- **Branch: server layer** (6 raw findings): Read the full `git diff review/0-base..review/1-server`, starting with --stat and then per-file: packages/core (pricing/rebalance.ts, feed.ts, pricing.ts, packs/solve.ts, pool.ts, money.ts, categories/catalog.ts, manifest.ts, plugin.ts, registry.ts, views.ts, shipping/shipments.ts, inventory/items.ts, testing/plugin-contract.ts), packages/db (schema.ts, migrations 0010/0011, plus 0012 for context), apps/api (jobs.ts, catalog.ts, registry.ts, app.ts, server.ts, env.ts, routes.ts, scripts/ops.ts, scripts/seed.ts, deploy/src/index.ts), packages/categories/fragrances (plugin.ts, catalog.ts, providers.ts guide), and tools/catalog/feed_from_harvest.py. Also read the later changes in review/1-server..HEAD to these files (volatility.ts, purchase.ts, rebalance.ts and pool.ts updates), so every finding is checked against the current feat/vault-v4 tree. Traced callers across packages: purchasePack, applyEvGuard/enforceEvBand, refreshItemPrice/setPriceOverride, intakeItem, buyback (which uses fmvAtReveal, so it isn't affected), shipping fee, inTransaction/createDb timeouts, the Dockerfile and .dockerignore, Worker header stripping and the /internal block. Checked web (lib/categories.ts, DecisionPanel) and iOS (Models.swift, MockAPIClient free shipping, shelf fields) for mismatches with the server. Considered and dropped as not real or not reachable: solver monotonicity and clamping, the restore/unique-index race, the dry-run rollback path, the BOM in the CSV header, the param limit (the feed holds catalog keys only), the /internal path-encoding bypass (the secret is still required and the Worker strips the header), and partial intake via an API (no route exists).
- **Branch: web layer** (3 raw findings): Read the full `git diff review/1-server..review/2-web`: stat first, then the diff for every web source file. That covers api/client.ts, api/types.ts, lib/categories.ts, lib/noun.ts, AccountStep (the TeamLogin path), HowItWorks, OnboardingChrome, showcase, PacksView, PackDetailView, packs shared/theme/css, ShipSheet, AddressForm, ShipmentsView, the collection files (CollectionView, CollectionItemSheet, ShelfScene, shelfLayout), CollectorSearch, the profile copy and DeleteAccount, RipStage, VaultLoop and the rip preview, VaultOpening, vault script.ts, beats.ts, flags.ts, metrics.ts (finishes), haptics.ts, shaders.ts, sounds.ts and draw.ts, audio/cues.ts and audio/engine.ts, the art files (ItemVisual, Cards, ObjectArt, PackBox, bottle.ts, packTheme, products/productSpec + ProductArt, preview/legacy), glass/useGlass, surfaceCache, GlassLayer (setup and dispose), slosh and the maps worker, ar/quicklook, public/_headers (CSP), and the site FAQ change. I also read the later web changes on feat/vault-v4 (Segmented, volatility picker, RipStage) to confirm the current tree.

Followed calls into the server and checked them against the web: the routes.ts handlers for /categories, /packs, the email auth start/verify routes (REVIEW_ACCOUNT fixed code), ship-quote, and the app.ts hooks. Also views.ts (itemCard, display, shelfOf, listPacks, listCategories), categories/manifest.ts (itemDisplay, defaultShelf), the fragrance plugin (manifest, presentItem display, hints, highlightFor, shippingRules), shipQuote/requestShipment, buyback policy timing (window counted from pull.createdAt), pool.ts shelf validation, migration 0011, and the web deploy config (wrangler.jsonc).

Checked iOS parity for the decision-panel meta line in DecisionPanel.swift.

I did not deep-read ar/model.ts, contour.ts or maps.ts. AR ships behind VITE_AR, which is off, and canQuickLook checks that flag. I also did not deep-read the art preview pages, which are not in the production build. The diff introduced no money or odds-math changes on the web side. Sell, ship and purchase still take their amounts from the server and send expected-price checks.
- **Branch: iOS + docs layer** (4 raw findings): Read the full `git diff review/2-web..review/3-ios-docs` (stat and per-file), then the changed files in the current feat/vault-v4 tree: Core/Models.swift, Core/Categories.swift, App/AppModel.swift, Networking/MockAPIClient.swift, MockCatalog.swift, LiveAPIClient.swift (categories/packs/purchase), DesignSystem/Sounds.swift and Haptics.swift diff, Features/Vault (VaultOpening.swift lifecycle, sequence, skip/finish; VaultBeat.swift; InnerVault.swift with VaultFlags; VaultArt.swift finishes; VaultEffects.swift; VaultShaders.metal), Rip/Art (ItemVisual.swift with ImagePipeline, GlassMaps.swift, GlassShaders.metal signature, ProductArt.swift, BottleArt.swift, Cards.swift, PackArt.swift), Collection (CollectionView, ARBottle, ShelfLayout, ShelfScene), Packs (PacksView, PackDetailView, including the later volatility picker), Rip (RipView, DecisionPanel), Shipping/ShippingGate.swift, Profile/Onboarding copy changes, Demo.swift. Checked server counterparts: packages/core views.ts (ItemCardDto, PackSummaryDto, shelfOf, listCategories/listPacks), categories/manifest.ts and plugin.ts (ItemDisplay, hints types), the fragrances plugin (display hints, shipping rules), shipping/shipments.ts (quote, blockedMessage, hazmat), the /packs and /categories routes, the web vaultFinishFor, packs/purchase.ts and pool.ts (to check what the docs claim), buyback policy, deposit limits, the WITHDRAWALS_ENABLED default, and seed tiers. Verified bundled WAV formats are uniform (mono 44.1 kHz Int16), so the shared player format can't mismatch. Also reviewed the iOS volatility follow-up (b16a51d) in Models, VolatilitySolver, the mock, RipModel and PackDetailView for parity with the server; found nothing reportable there. Docs: WILDCARD.md, WILDCARD-CONTEXT.md (core rules sections), decisions.md and the TODO.md diff. Not reviewed in depth: tools/sounds Python and JS scripts and docs/sound-brief.md (offline tooling), RipTests and GlassTests.
- **Branch: volatility** (1 raw findings): Read the full `git diff review/vol-base..feat/vault-v4`. Server side: packages/core packs/volatility.ts, solve.ts, pool.ts, purchase.ts, ev.ts, pricing/rebalance.ts, views/views.ts and idempotency.ts; packages/db schema.ts and migration 0012 plus the journal; apps/api routes.ts, jobs.ts (5-minute resume tick and daily reprice), seed.ts and ops.ts (rebalance and price:override). Web: api/client.ts, api/types.ts, lib/volatility.ts, PackDetailView.tsx, Segmented.tsx, RipStage.tsx, useRipModel.ts and PullFairnessSheet.tsx. iOS: Models.swift, VolatilitySolver.swift, PackDetailView.swift, RipModel.swift, RipView.swift, APIClient.swift, LiveAPIClient.swift, MockAPIClient.swift and PullFairnessSheet.swift. I also traced every caller of the code that changes pool_entries, runs the EV guard or starts a purchase (there are no admin or ops pool-edit paths besides seed, purchase and rebalance).

To check the odds math, I copied the solver and the EV check into a standalone Node script in the scratchpad. I ran it against docs/fragrance-catalog.json, simulating pulls without re-solving the odds, since only the rebalance re-solves them. Nothing touched the database, and I did not run any tests, servers or migrations.

Checked and found fine:
- The idempotency hash for Classic is unchanged, and keys replay only for the same level.
- The draw uses the chosen level's weights, and the snapshot and verifier are consistent.
- Steady/Wild fall back gracefully, and every catalog pack solves at full shape.
- The migration and the NOT NULL default are correct.
- Web and iOS default to Classic when talking to an older server.
- The Classic-only fallback for a level that isn't offered works on both clients.
- Unavailable levels are refused with 400 VALIDATION.

The rest of the diff looked correct. The only real defect I found is the one below.
- **Branch: older work (NMI, site)** (6 raw findings): Read the full `git diff main..site/holo-landing` (12 commits). site/holo-landing is an ancestor of feat/vault-v4, and every file below was read at the current working tree: apps/api/src/nmi.ts, nmi-webhook.ts, deposit-credit.ts, manual-payouts.ts, coinflow-webhook.ts (refundOrAlert, closeOpenDeposits), routes.ts (wallet, deposit, /wallet/deposits/:id/pay, identity/session, payout-account, withdrawals, /webhooks/nmi, DELETE /me, email auth/review-account), app.ts (raw body, CORS, origin secret, rate-limit), env.ts, server.ts, web-session.ts, scripts/ops.ts (user:kyc/identity/block, wd:*), scripts/seed.ts (SEED_DEMO), deploy/src/index.ts and wrangler.jsonc (prod and staging provider config, version replacement). Core: payments/deposits.ts (startDeposit, settleDeposit), payments/withdrawals.ts (limits, requestWithdrawal, markWithdrawalPaid, setKycStatus), accounts/closure.ts, ledger operation list, fairness/seeds.ts, packages/fairness verifyPull changes. Tests: apps/api/test/nmi-client.test.ts. Web: wallet/CardFields.tsx, DepositSheet.tsx, WalletView.tsx, Withdraw.tsx, api client/types, money.ts, public/_headers CSP, auth/AccountStep.tsx (staging TeamLogin), fairness PullFairnessSheet/verify.ts, PackDetailView odds display, HowItWorks. iOS: WalletView.swift (deposit and withdraw/KYC flows), Models.swift DepositResponse, AppModel API mode, project.yml configs. Site: functions/api/waitlist.ts, functions/admin/waitlist.ts, scripts/seed-targets.mjs, public/site.js, index.html copy, terms.html, draft refunds.html and shipping.html, checked against docs/fragrance-catalog.json and docs/decisions.md. Docs: TODO-payments.md, WILDCARD.md and WILDCARD-CONTEXT.md (staging login, environment state). Nothing was run: no tests, servers or database access.
- **Audit: money & ledger** (7 raw findings): Read in full: packages/core/src/ledger/ledger.ts, ledger/operations.ts, money.ts, idempotency.ts, json.ts, context.ts (retry/deadlock), audit.ts, errors.ts (status map), payments/deposits.ts, payments/withdrawals.ts, accounts/closure.ts, buyback/actions.ts, buyback/policy.ts, packs/purchase.ts, shipping/shipments.ts, plus lockPack (pool.ts) and claimNonce (fairness/seeds.ts). Migrations: 0000_init (money constraints, unique indexes), 0001_ledger_guards (balance, append-only and guard triggers), 0003, 0004, 0006 (shipments/withdrawals, unplayed backfill), 0007, 0009, 0010, 0011, 0012, and meta/_journal. API: routes.ts in full (DELETE /me, purchase, sell, vault, ship, wallet, withdrawals, deposit, deposits/:id/pay, webhooks), app.ts error handler and session hook, auth.ts deleteAccount and sessionForToken, deposit-credit.ts, nmi.ts, nmi-webhook.ts, coinflow.ts, coinflow-webhook.ts, manual-payouts.ts, providers.ts, env.ts gating, jobs.ts, scripts/ops.ts (ship and withdrawal commands), seed.ts deposit/intake, and deploy/wrangler.jsonc (prod is NMI + manual payouts + WITHDRAWALS_ENABLED=true). Clients: web api/client.ts, lib/money.ts, useRipModel.ts, CollectionItemSheet.tsx, DepositSheet.tsx, Withdraw.tsx, DeleteAccount.tsx, profile/copy.ts. iOS: RipModel.swift, CollectionView.swift sell, WalletView.swift deposit, AppModel.swift API mode, LiveAPIClient deleteAccount, and the IdempotencyKey sites. Docs: decisions.md, api-contract.md (sell-back, deletion, withdrawals), TODO-payments.md. Checked and found sound: ledger balance triggers and overdraft CHECK; idempotency claim, replay and rollback; per-user cash-lock serialization of purchase/sell/ship/withdraw/forfeit; sell and ship on the same pull; NMI duplicate-sale refund; deposit settled after deletion being refunded; play-through math (purchases use up unplayed, sell-back proceeds withdrawable, as documented). Purchase updates the users row before lockUserCash, while settleDeposit and deleteAccount lock in the opposite order. That can deadlock, but inTransaction retries, so it isn't reported. Not covered: EV solver and odds, fairness verifier, and region/age gating internals, which belong to other areas.
- **Audit: odds, EV, fairness** (3 raw findings): Read in full: packages/core/src/packs/{ev,solve,volatility,pool,purchase}.ts; packages/core/src/fairness/{fairness,seeds,crypto}.ts; packages/fairness/src/index.ts; packages/core/src/views/views.ts; packages/core/src/pricing/{rebalance,pricing}.ts; packages/core/src/buyback/{actions,policy}.ts (offer path); packages/core/src/accounts/closure.ts; ledger postPackSale; apps/api/src/jobs.ts; the purchase, fairness, pulls and vault routes in apps/api/src/routes.ts; apps/api/src/scripts/seed.ts and the ops.ts command list; the pool, seed, pull and item parts of the db schema plus migrations 0000 (constraints) and 0012; fragrance plugin pricing and the catalog pack/pool sizes. Web: features/fairness/* (verify.ts, PullFairnessSheet, ProofRow, FairnessInfoSheet), profile/FairnessView, lib/volatility.ts, packs/PackDetailView level and odds wiring, rip/useRipModel, api/client.ts pulls and vault calls, the rip preview (dev-only guard). iOS: Core/FairnessVerifier.swift, Models.swift proof, pack and volatility types, LiveAPIClient pulls and vault, Profile FairnessView, Fairness/PullFairnessSheet, Collection sheet, RipModel, PackDetailView picker and odds, MockAPIClient purchase (demo only). Checked and found sound: commit-reveal hashing, HMAC message format, modulo roll, canonical itemId order (JS and Swift UTF-16 match), nonce claim and rotate races under READ COMMITTED, unique active seed and seed/nonce indexes, the idempotency hash including volatility, the EV precheck covering every offered level, empty and unpriced pool handling, rarity thresholds matching the UI copy, and per-level odds DTOs indexing the right rows.
- **Audit: buyback, reprice, margin** (7 raw findings): I read all of: packages/core/src/buyback/policy.ts and actions.ts; pricing/pricing.ts, feed.ts, rebalance.ts; money.ts; packs/purchase.ts, pool.ts, ev.ts, solve.ts, volatility.ts; inventory/items.ts; ledger/operations.ts; shipping/shipments.ts; views/views.ts (pack summary, odds, pull and vault views, buyback DTO); apps/api/src/jobs.ts, scripts/seed.ts, scripts/ops.ts, catalog.ts; the routes.ts purchase/sell/vault/ship handlers; categories/fragrances plugin.ts, catalog.ts, providers.ts; migrations 0010 and 0012; tools/catalog/feed_from_harvest.py; docs/decisions.md and the WILDCARD/WILDCARD-CONTEXT margin and odds sections. I also checked the web sell flows (useRipModel, CollectionItemSheet, DecisionPanel, lib/rules) and the iOS sell and shipping display (CollectionView, DecisionPanel, MockAPIClient). I analysed the catalog data (cost vs value, units below the price band, bottles at $99.99). In my scratchpad I wrote and ran a Python re-implementation of the solver and guard over docs/fragrance-catalog.json to measure pool depletion and payout drift; nothing in the repo was run or changed. I did not cover: fairness HMAC internals, payments and withdrawal code beyond the play-through decrement in purchase, or the site.
- **Audit: payments & webhooks** (6 raw findings): Read in full: apps/api/src/nmi.ts, nmi-webhook.ts, coinflow.ts, coinflow-webhook.ts, deposit-credit.ts, manual-payouts.ts, providers.ts, env.ts, app.ts, server.ts, jobs.ts; the payment, withdrawal, identity and webhook sections of routes.ts; scripts/ops.ts (wd:*, user:kyc, user:block); deploy/src/index.ts and deploy/wrangler.jsonc (production and staging vars). Core: payments/deposits.ts, payments/withdrawals.ts, idempotency.ts, the deposit/withdrawal/forfeit postings in ledger/operations.ts, lockUserCash/postTransaction in ledger.ts, accounts/closure.ts, and where unplayedDepositCents is used (purchase.ts). Ledger trigger migration 0001 (grep). Web: DepositSheet.tsx, CardFields.tsx, pendingDeposit.ts, Withdraw.tsx, api/client.ts. iOS: WalletView.swift deposit sheet, AppModel.swift API mode and watchDeposit, the DepositResponse model, and a grep of the withdraw/KYC code. Also checked CHANGELOG and TODO-payments to see which provider production uses (NMI plus manual payouts, withdrawals on). Did not run tests, servers or migrations.
- **Audit: purchase & rip flow** (7 raw findings): Read in full: apps/web/src/features/rip/{useRipModel.ts, RipStage.tsx, DecisionPanel.tsx, VaultLoop.tsx}; apps/web/src/features/packs/PackDetailView.tsx; apps/web/src/features/shipping/ShipSheet.tsx; apps/web/src/features/wallet/{pendingDeposit.ts, WalletReturn.tsx}; apps/web/src/lib/volatility.ts; apps/web/src/api/client.ts (send, ApiError, money calls); apps/web/src/app/model.tsx (balance/refresh); web Sheet component; VaultOpening.tsx (timeline/onOpened/failAt/skip), script.ts (fail/skip/finish branches), demo.ts, flags.ts, shaders.ts AirLayer; collection CollectionItemSheet sell. iOS: Features/Rip/{RipModel, RipView, DecisionPanel}.swift, Features/Packs/PackDetailView.swift, Features/Shipping/ShippingGate.swift (ShipSheet), Features/Vault/VaultOpening.swift (sequence/finish/standDown/skip), InnerVault VaultFlags, Networking/{APIClient, LiveAPIClient}.swift (errors, send, purchase/sell), AppModel (makeDefault, apply balance, didBecomeActive), RipApp onOpenURL, Collection sell. API/core: apps/api/src/routes.ts (purchase/pulls/sell/vault/ship/wallet), app.ts error handler, deploy worker proxy, providers emailAlerts; packages/core packs/purchase.ts, idempotency.ts, errors.ts, buyback/{actions,policy}.ts, shipping/shipments.ts, views/views.ts (pull views, vault), ledger lockUserCash/getUserCashBalance, context.inTransaction, packs/pool.ts (loadActivePool, createPack), packs/volatility.ts poolAt, pricing/{pricing.ts, rebalance.ts repriceUnpooledItems}, compliance assertRegionAllows, api profile requireProfile. Checked recent commits (volatility, vault v4) for rip-flow changes. Not covered in depth: the fairness verifier internals, ledger postings, the iOS mock server, and the web DepositSheet card flow.
- **Audit: web UX** (11 raw findings): Read in full: apps/web/src/api/client.ts; app/App.tsx, model.tsx, parity.ts, main.tsx; features/auth (AccountStep, GoogleButton, GoogleCallback, google.ts, nonce.ts, links.ts); onboarding (OnboardingFlow, EligibilityStep, OnboardingChrome, copy scan of HowItWorks); wallet (DepositSheet, CardFields, Withdraw, WalletView, WalletReturn, pendingDeposit, ui.tsx); packs (PackDetailView, PacksView top and middle, shared.tsx); rip (RipStage, useRipModel, DecisionPanel); shipping (ShipSheet, AddressForm, addressSearch head, ShipmentsView); collection (CollectionView, CollectionItemSheet); collectors (CollectorSearch, UsernameEditor); profile (ProfileView, FairnessView, DeleteAccount, copy.ts); lib (money, rules, volatility, categories); design/components Sheet, PrimaryButton and scroll lock; vault sounds/audio and glass surfaceCache fetch paths; index.html; public/_headers (CSP); deploy/wrangler.jsonc; vite.config.ts; vite-env.d.ts. Followed calls into the API: app.ts (CORS, cookie CSRF, error handler), web-session.ts, routes.ts (auth, eligibility/profile/address, delete account, wallet/withdraw/identity/payout/deposit/pay, ship, sell), profile.ts, manual-payouts.ts, nmi.ts (chargeToken), env.ts, api deploy/wrangler.jsonc (prod and staging vars). Core: purchase.ts price check, buyback policy and actions, shipping/shipments.ts, payments/withdrawals.ts, accounts/closure.ts, views getVault/LIVE_STATUSES. Checked iOS for any profile/legal-name collection (none) and the deploy docs (WILDCARD-CONTEXT.md, WILDCARD.md). Not read in depth: art/*, vault animation internals, iOS UI beyond grep, apps/site.
- **Audit: iOS UX** (9 raw findings): Read in full: apps/ios/Rip Core/Models.swift, Money.swift, Categories.swift, FairnessVerifier.swift, Username.swift; Networking/APIClient.swift, LiveAPIClient.swift, Keychain.swift, MockAPIClient.swift (all); App/RipApp.swift, AppModel.swift, Demo.swift, Links.swift; Features: Packs/PacksView, PackDetailView; Rip/RipModel, RipView, DecisionPanel; Wallet/WalletView, CoinflowCheckout, Withdraw; Shipping/ShippingGate; Collection/CollectionView, ShelfLayout; Vault/InnerVault plus the VaultOpening sequence and failure paths; Profile/ProfileView, DeleteAccount; Onboarding/OnboardingFlow, OnboardingModel, EligibilityStep, AccountStep, AddressStep; Auth/SocialAuth; Collectors/CollectorSearch, UsernameEditor; Fairness/PullFairnessSheet; parts of Art/ProductArt; project.yml, Info.plist, Rip.entitlements, PrivacyInfo.xcprivacy. I grepped the iOS sources for force unwraps and indexing. Cross-checked against the server: packages/core/src/views/views.ts, categories/manifest.ts, buyback/actions.ts + policy.ts, shipping/shipments.ts, payments/deposits.ts, errors.ts, compliance/regions.ts, fairness/fairness.ts and packages/fairness; apps/api/src/routes.ts (all), app.ts, auth.ts (userDto, startEmailLogin, deleteAccount), web-session.ts, profile.ts, community.ts, manual-payouts.ts, nmi.ts createPayment, coinflow.ts createPayment, identity.ts, env.ts, providers.ts; the DB enums in packages/db/src/schema.ts; docs/WILDCARD.md, README/TODO/CHANGELOG host and provider notes; the web client for parity (password reset, include=pool, payoutMode). JSON shapes for User, PullView, PackSummary/Detail, Category, Wallet, Shipment, Withdrawal, ShipQuote and PublicCollection all decode correctly against the live DTOs; I found no enum drift. Not deeply audited: animation and art files (VaultEffects, VaultArt, PackArt, BottleArt, GlassMaps, ARBottle, which is flag-off) and the tests.
- **Audit: compliance & abuse** (7 raw findings): Read in full: packages/core/src/compliance/regions.ts; apps/api/src/app.ts, auth.ts, routes.ts, identity.ts, invites.ts, profile.ts, community.ts, web-session.ts, providers.ts, env.ts, server.ts, main.ts, manual-payouts.ts, deposit-credit.ts, scripts/ops.ts; apps/api/deploy/src/index.ts and wrangler.jsonc (prod and staging vars, header stripping, /internal guard); packages/core/src/payments/withdrawals.ts, accounts/closure.ts, shipping/shipments.ts. Read in part: payments/deposits.ts (settleDeposit), coinflow.ts, coinflow-webhook.ts, nmi.ts (chargeToken), views.ts (getVault/itemCard), fairness/seeds.ts (setClientSeed). Also read apps/site/functions (waitlist and admin waitlist), the web client (api/client.ts, WalletView, DeleteAccount, Google OIDC flow) and iOS Networking (LiveAPIClient, MockAPIClient, OnboardingModel). Checked docs/WILDCARD.md, api-contract.md, decisions.md and migrations for blocked_regions. Checked and found sound: Cloudflare geo header trust (Worker strips and resets headers, origin secret), Tor/unknown handling, signup region check, blocked-user session filtering, the CSRF origin check, /internal/jobs/tick protection, Apple/Google nonce and authoritative-email linking, deposit crediting after deletion, and waitlist admin escaping.
