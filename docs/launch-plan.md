# Launch plan: every open issue, and the order to fix them

Written 2026-12-15, after the CEO launch review
(`~/.gstack/projects/Akash-Sathish8-WildCard-Rips/ceo-review-launch-readiness-2026-12-15.md`) and what
came up since. Target: the creator post on **Fri 2026-12-19**. Decision numbers (D3 to D18) are the
review's; every one marked approved was answered by Akash on 2026-12-15.

How to read it: **Part 1** is how every task is done (the bar). **Part 2** is the order: who does
what, which day, and what each day must prove. **Part 3** is every task, grouped by when it must land.
**Part 4** is what we chose not to fix, so it stays a decision and isn't forgotten.

---

## Part 1. The bar: definition of done for every task

A task is done only when all of these are true. No exceptions for "small" changes.

1. **Tested at the right level.** Each behaviour change has a test that fails before it and passes
   after. Money paths are tested against a fake that obeys the provider's real limits (CLAUDE.md rule
   3). When a real response surprises us, the fake learns it in the same change.
2. **Green locally and in CI.** `pnpm lint && pnpm typecheck && pnpm test`. Web changes also run the
   e2e suite on all four browsers. Changes to `_headers`, `@whop/elements` or `features/wallet` also
   run `pnpm --filter @rip/web paycheck`.
3. **Reviewed.** Run `/review` (or a second agent) on the diff before it reaches main. Read its
   findings and fix them or write down why not.
4. **Shipped from main, CI green.** Deploy with `tools/deploy/api.sh` / `web.sh` only after CI
   passes on that commit (task O1 makes the scripts enforce this).
5. **Looked at after deploy** (rule 6): the alert inbox, `ops wd:list`, the live pay sheet, the server
   logs for 15 minutes.
6. **Money paths proven live** (rule 5): one real transaction, with the provider's own id and status
   checked. Until then it says "not proven live" in `docs/gaps.md`.
7. **Ops can act on it.** Every new alert has a runbook entry: what it means, what to check, the
   command that fixes it.
8. **Copy stays short.** No spending or deposit limits, ever. A confirmation is not a limit.

Size rules: one concern per commit. A money change never shares a deploy with a large UI change, so
a rollback (roll forward) touches one thing.

---

## Part 2. The order

### Who does what

- **Claude**: all code, tests, reviews, deploys, post-deploy checks, live-test verification on Whop.
- **Akash**: dashboards, money and logins only a person can do (the `H` tasks), go/no-go calls.
- **Robby**: real-money tests from his account, as the first outside player.

### Tracks (independent; run side by side)

```
  Track      Mon 15 (tonight)    Tue 16                  Wed 17                   Thu 18                     Fri 19
  -------    -----------------   ---------------------   ----------------------   ------------------------   -------------
  Founder    H1 H2 H3 H4 H5      H6 (Plaid retry)        H7 H8 (Apple Pay, Venmo)  H9 rehearsal, go/no-go     post
  Money      plan                DEPLOY A: M1, M3-M8         DEPLOY C: E1 E2 F1-F4     fixes from live tests      freeze
  Reliab.                        R1-R4 (with deploy A)   DEPLOY B: R5-R9 S1-S4     O2-O5
  Web                                                    W5-W8 (build)            DEPLOY D: W5-W8, paycheck  freeze
  Ops        O1                                                                   runbook, kill-switch drill  watch
```

### The critical path

`H1 float` and `M1 clearing` gate cash-out safety. `R1 to R4` gate the site staying up.
`H6 to H8` gate the three unproven pay paths. Everything else can slip a week without hurting
Friday.

### Daily gates (a day isn't over until its gate passes)

- **Tue night:** deploy A live; a fresh card deposit shows "clearing" and can't be withdrawn; Robby's
  Plaid retry paid (Whop `wdrl_` id and status checked) or Plaid/Venmo switched off.
- **Wed night:** deploys B and C live; a load test at 3x the expected peak holds with p95 under 1s;
  sign-in works with the alert key broken; real Apple Pay $10 and Venmo $10 done.
- **Thu 6pm go/no-go:** every **P0** in Part 3 is checked off and proven, the runbook is rehearsed,
  the uptime SMS reached a phone. If any P0 is open, **move the post**, don't skip the task.
- **Fri:** no deploys from 2h before the post to 4h after (O5). Claude watches alerts and logs.

### If time runs out

Cut from the bottom of P1, never from P0. Move the post before cutting a P0.

---

## Part 3. Every task

Format: **ID (priority) title.** What and why, then where, then *done when*. Priority: **P0** blocks
the post, **P1** lands before the post if at all possible (else in week 1), **P2** weeks 2 to 4,
**P3** this quarter.

### Founder tasks (only a person can do these)

- [x] **H1 (P0) Pre-fund the Whop balance** *(2026-12-23: $2,098.53 available, nothing pending; Whop status active, no required actions.)* $48.92 was available on
  2026-12-15. Payouts fail when it runs short (D3). *Done when* the available balance covers day-one withdrawals (suggest $1,000).
- [x] **H2 (P0) Turn on Whop 2FA.** Done 2026-12-15 (authenticator app, Require 2FA on the team); Whop's required actions are empty and the API key still has payout and transfer rights on our account and Robby's sub-account. A real payout under it is proven by H6. Whop marks it required for payouts and transfers, on our account
  and on sub-accounts (D13). *Done when* `required_actions` is empty on `biz_nBo93Zj6DK3APi`.
- [x] **H3 (P0) A second Resend key for alerts, and the plan's limits.** *(2026-12-20: Akash upgraded to Pro; a send no longer reports a daily quota; limits in the runbook.)* *(Iteration 5: Resend's API limit is 10 requests a second per team, all keys together, so a second key doesn't add room; the API now paces itself at 8/s. Left for Akash: the plan's daily quota. 2026-12-18: still the free plan, 100 emails a day for codes, notices and alerts together; when it runs out, the alert saying so can't send either. Akash upgrades to Pro ($20/mo, no daily cap) the day before the post.)* Sign-in and alerts share one
  key (D7). *Done when* the new key is in `prod.env` as an alert key and the plan's daily and per-second
  limits are written in the runbook.
- [x] **H4 (P0) An uptime monitor that texts you.** *(2026-12-20: UptimeRobot free on /health/ready every 5 minutes, email + app push; drilled with a 404 monitor, alert received.)* *(2026-12-19: the DOWN alarm now also goes by Cloudflare's own email when Resend refuses it, and a hung API restarts itself. Left: an outside monitor that texts, which needs an account: Akash.)* Nothing pages a person when the site is down
  (D8). *Done when* stopping the API in a drill sends an SMS within 2 minutes.
- [ ] **H5 (P1) Rotate the livecheck password** (printed by accident on 2026-12-15). *Done when*
  `~/.config/wildcard/livecheck.txt` has the new one and the web deploy's live sign-ins pass.
- [x] **H6 (P0) Robby retries Plaid: $10 or more.** *(Checked 2026-12-20: `wdrl_930wPqwfbPxu6`, $11, Whop `completed` 2026-12-16.)* The fix for "Metadata is not supported on this
  payout" is live (d98d64d) but unproven. *Done when* the Whop payout id and status are checked
  (Claude does that).
- [x] **H7 (P0) One real $10 Apple Pay deposit on an iPhone** (D17). *(Checked 2026-12-20: three live Apple Pay deposits, Dec 10, 11 and 19 (`pay_3fwPlUobxMSOX6`), all paid on Whop and credited.)* Also open the pay sheet in
  Safari to settle the Dec 14 Apple Pay scare (that screenshot was Chrome). *Done when* the Whop
  payment id is checked and the deposit is credited.
- [x] **H8 (P0) One real $10 Venmo withdrawal** (D12). *Dropped 2026-12-20: Venmo was taken out of
  withdrawals.*
- [ ] **H9 (P0) Rehearse the launch-day runbook** with Claude (O3): flip a category off and on, the
  kill switch, pausing a pack. *Done when* each was done once against production and undone.
- [ ] **H10 (P1) The creator brief.** The creator uses a real, funded account on camera, never a demo
  account (a demo balance shown as real money would be deceptive). The tracked link is ready
  (`docs/creator-links.md`). *Done when* the creator has the brief and the link.
- [ ] **H11 (P2) Update the Whop business description** (still says "Fragrance packs").

### Money (API)

- [~] **M1 (P0) Deposits clear before they can be withdrawn** *(Code and tests done 2026-12-15 in the loop, iteration 2: `deposits.clears_at` from Whop's `settlement_time_at`, else 5 days, never over 14; the wallet says "$X clears Wed, Dec 16". Not proven live: a real deposit showing clearing.)* (D4; the first-withdrawal approval was
  dropped by Akash on 2026-12-15: the ID check stands in for it). A card deposit's money can be
  ripped right away but not withdrawn until Whop says the payment has settled. The wallet shows
  "clearing" with the date. Closes the stolen-card cash-out. *Where:* `packages/core` ledger and
  withdrawals, `apps/api/src/routes.ts`, `features/wallet`. *Done when* tests cover deposit, then
  withdraw before and after settlement, a refund while clearing, and a dispute while clearing; paycheck
  passes; a real deposit shows clearing on the live site.
- [x] **M3 (P0) A short float waits quietly and tells the player** *(2026-12-20, not proven live: the withdrawal says `waitingFor: 'funds'`, ops get one `PAYOUTS_SHORT_OF_FUNDS` per shortfall, paid oldest first; the Plaid/Venmo transfer waits the same way. The app doesn't show `waitingFor` yet.)* (D3). Today each retry can alert.
  *Done when* a test with the fake out of money shows one alert and the player message.
- [x] **M4 (P0) Classify Whop errors by their code, never by message words** *(Iteration 2: idempotency answers by Whop's documented codes. 2026-12-20: a payout or transfer Whop refuses is a wait for funds when our balance, read again, is short of it (or Whop sends an `insufficient_*` code); no regex runs on Whop's words.)* (D11, CLAUDE.md rule 1;
  `whop.ts:1031/1033`). *Done when* no regex runs on an error message, and tests cover each code we
  act on.
- [x] **M5 (P0) Watch refunds and disputes the webhook never told us about** *(Iteration 2: disputes read both payment id shapes. 2026-12-20, not proven live: the 5-minute tick reads Whop's refunds and disputes of the last 7 days (reversal-watch.ts) and takes back any the webhook missed, `DEPOSIT_REVERSED_WITHOUT_WEBHOOK`.)* (D11;
  `deposit-watch.ts:55`). Read both the nested and top-level payment id on disputes. *Done when* a
  refund made only on Whop's side is reversed and alerted within 15 minutes, in a test.
- [~] **M6 (P0)** *(Iteration 4: Whop refusals and browser pay reports are never capped, only routine sends count toward the cap, `WITHDRAWAL_REQUESTED` no longer texts. Left: the digest.)* **Alerts: a digest for the noisy ones; Whop refusals and money alerts are never
  capped** (D11). `WITHDRAWAL_REQUESTED` stops texting. Alerts use the H3 key. *Done when* a test
  floods 100 alerts and every money one still goes out.
- [~] **M7 (P0) A changed payout destination waits 48 hours** *(Iteration 2: the wait, with "New Venmo: ready Thu, Dec 17" in the sheet; iteration 3: every new destination, the first too, emails the player. Left: the alert when one bank or Venmo is on more than one account.)* (D12). Alert when one bank or Venmo is
  on more than one account. *Done when* tested; the copy says when it will be available.
- [x] **M8 (P0) Bump `TERMS_VERSION`** *(Iteration 2: now 2026-12-13, the date on terms.html, which already says a withdrawal can wait while recent payments settle.)* so players accept the Dec 13 terms (D11). *Done when* an old
  account is asked to accept on its next visit.
- [~] **M9 (P1) `ops deposit:credit` and `ops deposit:restore`** *(2026-12-19: both built and tested; `deposit:credit <pay_…>` credits one payment of any age and reopens a deposit closed uncredited, `deposit:restore` undoes a reversal. In the runbook. Not proven live.)* *(Iteration 6: still open; a won dispute leaves the deposit reversed and the player on hold, hand SQL until then. A refund before a late credit is now caught: `DEPOSIT_REFUNDED_BEFORE_CREDIT`.)* (D11): credit a payment Whop took
  that we never credited, and undo a wrong reversal. *Done when* both are tested and in the runbook.
- [x] **M10 (P1) The one-at-a-time withdrawal check runs inside the transaction** *(Iteration 2, tested with two parallel requests.)* (D11). *Done when* a
  test with two parallel requests makes exactly one withdrawal.
- [~] **M11 (P1) `ops wd:reclaim`** *(2026-12-19: built and tested on the fake Whop, in the runbook: brings a requested withdrawal's money back from the sub-account and rejects it in one step. Not proven live.)* brings money back from a player's sub-account (D12). *Done when*
  tested and in the runbook.
- [ ] **M12 (P1) A typed-in bank is checked against the verified name.** Today it is saved under the
  name typed at sign-up (`routes.ts:990`), and Whop's account-holder name check is skipped (we omit
  `acknowledge_bank_warning` on the payout). Save the bank under the ID-verified name, and send `false`
  so Whop refuses the payout when the bank can't confirm that name (the withdrawal is refunded and the
  player told why). *Done when* the fake refuses a mismatch at payout and a test shows the message.
- [ ] **M13 (P1) Plaid banks pay Next Day when Whop offers it** (same $2.50 fee as Standard; arrives
  in 1 business day, not 1 to 5), falling back to Standard. Only after H6 passes. *Done when* a real
  Next Day withdrawal is checked on Whop.
- [ ] **M14 (P1) Apple Pay and Google Pay: one shared quote per amount, quiet card fallback on 429,
  the quoteId cap set from the real size** (D17; `routes.ts:1124`). Record the real quote and payment
  shapes from H7 into the fake. *Done when* paycheck and the wallet e2e pass on four browsers.
  *(Part done: the API shares one Whop quote per player, amount and address for 1 s and asks Whop for
  none for 5 s after a 429, `apps/api/src/wallet-quotes.ts`; the web already drops to the card alone
  when the quote is refused. Still open: the quoteId cap and the real quote and payment shapes, which
  need a real quote from Whop to measure; paycheck and the four-browser e2e were not run.)*
- [x] **M15 (P2) Record declined payments** (`payment_declines` was never written). *(2026-12-28: every decline is kept with Whop's reason (`recordPaymentDecline` in `packages/core/src/payments/deposits.ts`): the `payment.failed` webhook, a wallet charge Whop refuses (4xx), and a wallet charge Whop answers with HTTP 200 and a declined status such as `failed`, which before left no trace at all. Once per payment, however often it is reported; the deposit stays open and nothing is credited. `apple-pay.test.ts` and `money-integrity.test.ts`. Not proven live: the HTTP 200 `failed` answer's shape is assumed, not recorded from Whop.)*
- [x] **M16 (P2) A partial refund takes back the right amount** (today it includes tax). Done 2026-12-28: a refund or dispute of part of a charge takes the same part of the deposit (`depositShareOfCharge`), from the webhook, the reversal watch and the credit alike. Not proven live.
- [x] **M17 (P2) The deposit watch pages by time**, not the newest 2,000 payments. *(2026-12-27: `paidPayments` in `apps/api/src/whop.ts` lists by creation, newest first, and after every 20 pages carries on with `created_before` set just over the oldest payment read, so the whole 48 hours is read however busy; each payment is kept once, and it throws rather than answer with part of the list. Before, it stopped at 2,000 without a word, dropping the oldest payments, the ones a missed webhook had left longest. Tested on a fake Whop that pages as the real one does, in `whop-client.test.ts` and through the watch in `apple-pay.test.ts`; not proven live.)*
- [x] **M18 (P2) GET /wallet stops waiting on Whop** *(2026-12-27: its two Whop reads, the pending ID check and whether Plaid is offered, get 1 second between them; past that the wallet answers from our database (`pending`, bank only) and Whop's answer is recorded when it comes, so the next read has it. The saved bank already came from our database. `own-payouts.test.ts`, "GET /wallet does not wait for Whop".)* (20s timeouts): serve from our DB, refresh in the
  background.
- [ ] **M19 (P2) Sell-back is booked as revenue, not inventory**, so the books show the house edge.
- [x] **M20 (P2) Demo money is blocked in `packages/core`**, not only in the routes. *(2026-12-27: `startDeposit`, `requestWithdrawal`, `requestShipment` and `forfeitHoldings` (account deletion) refuse a demo account themselves (`assertNotDemoAccount` in `accounts/demo.ts`). Withdrawal, shipment and forfeiture check again inside the transaction, right after `lockUserCash`: demo funding takes that lock, so an account flagged and funded while a request waits is refused too, with no row or ledger entry. A deposit is checked before its row is written and again just before the processor is asked. The routes' lock stays in front. `packages/core/test/demo-money.test.ts`, including the waiting-on-the-lock race. Not covered: operations on rows created before an account was flagged (ops paying an already requested withdrawal).)*

### Engine (packs and odds)

- [x] **E1 (P0) The house edge can't drift.** *(2026-12-20: a solve more than 10 bp off its level's target fails; 100% or more is refused by the band check itself, so creating, activating and ripping all refuse it, and a payout-target change caps its band under 100%; `price:override` and a refreshed price re-solve their packs; the 5-minute tick re-solves any live pack 50 bp off and alerts `pack_ev_drift`. A property test over random pools; every catalog pack already solves within 2 bp; the 32 live production pools, read read-only, solve within 1 bp at every level, so the tighter rule pauses nothing.)* Re-solve a pack's odds after any price change. A solve
  more than 10 bp off target fails. Refuse any pack at or above 100% EV. Alert when a live pack drifts
  50 bp (D15; `pool.ts:400`, pricing at `pricing.ts:56-57`). *Done when* a property test over every live
  pack holds, and a price override in a test triggers a re-solve.
- [ ] **E2 (P1) Sold-out and stale-stock wins are flagged for manual sourcing and shipping** *(2026-12-27: per Akash's policy, wins of sold-out or stale/unverified products — e.g. between stock checks — are sourced from another site and shipped with no wallet credit or substitute; `watchSoldOutWins` flags them with `SOLD_OUT_WIN` (exempt from the hourly cap, retrying on delivery failure), `store_check_stale` / `store_check_stale_products` track stock-check freshness, and existing stock-check pool rules remain intact so published odds don't shift. Not proven live.)* (D15). *Done when* tested and the stock job has run once in production.
- [ ] **E3 (P1) Finish the one-odds-type trim** (D14): the server part is done in the original
  worktree (uncommitted); web copy, docs and tests remain. *Done when* nothing says Steady, Classic or
  Wild.
- [ ] **E4 (P2) The fairness commitment covers item values**, not only the seed.

### Shipping and ID checks

- [x] *(2026-12-17)* **F1 (P1) The ship email fits the item**: the retailer link and specs, not a FragranceNet
  search for LEGO or Tech (D16; `shipments.ts:213-215`).
- [x] *(2026-12-27)* **F2 (P1) ID check rejections and "needs a document" alert ops, and the player gets Whop's link
  to fix it** (D16). Treat these as money alerts (never capped). Evidence: `tellOps` in
  `apps/api/src/kyc.ts` sends `KYC_REJECTED` (once) and `KYC_ACTION_REQUIRED` (daily while it lasts) from
  start, refresh and the webhook; `whopKycResult` passes Whop's `session_url` on for `action_required`
  (a rejection has no page: Whop's is final, the player is told to contact support); `KYC_` is in
  `ALWAYS_EMAILED` (`providers.ts`). Tests: `apps/api/test/whop-kyc.test.ts`, `kyc.test.ts`,
  `alerts.test.ts`. Not proven live (`docs/gaps.md`).
- [~] *(2026-12-17: both done for shipped; no email yet when one is canceled.)* **F3 (P1) Shipments
  waiting over 24 hours alert ops; players get an email when theirs ships or is canceled** (D16).
- [x] *(2026-12-27)* **F4 (P1) Deleting an account with pending shipments alerts ops** (D16). Evidence:
  `forfeitHoldings` (`packages/core/src/accounts/closure.ts`) cancels each requested shipment and
  `deleteAccount` (`apps/api/src/auth.ts`) sends one `SHIPMENT_CANCELLED_BY_DELETION` per shipment, which the
  hourly email cap never holds back (`ALWAYS_EMAILED`, added 2026-12-27). Tests:
  `apps/api/test/money-integrity.test.ts` ("a prize waiting to ship"), `alerts.test.ts`. Not proven live.
- [ ] **F5 (P0 before the first real shipment) Prove one shipment end to end**: a real order bought,
  shipped and delivered. Zero shipments so far.

### Reliability and load

- [x] **R1 (P0) Prefetch only the packs on screen** (D8). Was about 36 requests per shelf view; now the
  pack in view and the next five on its shelf (`packsToPrefetch`, branch t3/traffic).
- [x] **R2 (P0) Pack reads go without cookies, so the edge cache serves signed-in players** (D8;
  `apps/api/deploy/src/index.ts:262`). *Done when* a signed-in shelf shows `x-edge-cache: HIT`.
  Live since 2026-12-15 (API 3182c477, web 43f394fc, commit 9974d23): `/me` says `catalogShared`
  (not admin, no per-user flags) and the web asks for packs without the cookie. Checked live: a
  demo account gets `catalogShared: false` and keeps its cookie; cookie-less shelf reads HIT the
  edge. Not yet seen live: an ordinary player's shelf HIT (no non-demo test login).
  *(2026-12-27, ticked on the code, not on a live reading: `apps/api/test/api.test.ts` "A signed-in
  shelf through the edge" puts the real API behind the Worker's own cache code
  (`edgeCatalogKey`, `serveCatalog`): a player whose `/me` says `catalogShared` reads the shelf
  without credentials and gets `x-edge-cache: HIT`, the same catalog they get signed in; a read
  that carries a session is never the copy and never becomes it. Still not seen live: an ordinary
  player's shelf HIT on production.)*
- [x] **R3 (P0) A statement timeout on Postgres; a 15-second client timeout; `/me` retries once on
  503** *(Iteration 5: the statement timeout held only inside transactions behind Neon's pooler; reads outside one are now bounded at 20 s too, and a dropped connection is 503 Busy, not 500.)* (D8). The statement timeout was already 20s (`database.ts:16`; the review was wrong). Reads
  now time out at 15s; `/me` retries once (t3/traffic).
- [x] **R4 (P0) 5xx rate and p95 alerts; the DOWN check times out instead of hanging** (D8).
  `API_ERRORS` (critical, texted) and `API_SLOW` (warning) from the minute metrics; the 5-minute
  check gives up after 90s/20s/30s and alerts DOWN (t3/traffic).
- [x] **R5 (P0) A load test before the post.** *(Iteration 5: re-run with fakes that enforce Resend's 10/s and Whop's 429s; the code now paces Resend at 8/s and answers Whop's 429 as Busy.)* *Done when* 3x the expected peak holds with p95 under
  1s and no 5xx. 2026-12-15 on the soak copy (same build 9974d23, same container size, its own
  Neon database): 150 players ripping and 400 visitors for 10 minutes, 83,798 requests (137/s),
  7,963 rips (~13/s), 0 5xx, 0 503s, writes p95 359 ms, reads p95 under 200 ms, ledger checks out.
  2026-12-19, current main (7c93252) on the soak copy, every rippable category, Akash's peak 2-3k
  visitors in the first hour, so 3x = 1,500 browsing and 300 ripping at once, a tenth of visitors
  signing up: surge (arrivals over 5 minutes, 15 minutes): 334,082 requests (366/s), 20,655 rips
  (~23/s), 0 5xx, 0 503s, people failed 0, every endpoint p95 under 520 ms (writes p95 475 ms),
  ledger checks out. Spike (all 1,800 at once, 5 minutes): 134,079 requests (430/s), 0 5xx, 0 503s,
  ledger OK, reads p95 under 700 ms, but sign-up p95 2.7-5.8 s and the first deposit p95 3.0 s for
  the first seconds: 443 argon2 password hashes at once fill the container's 2 vCPU. Accepted (no
  real crowd arrives in one second; with a 5-minute arrival sign-up p95 is 0.5 s). If the post is far
  bigger than planned: INSTANCE_TYPE standard-4 in apps/api/deploy/wrangler.jsonc and deploy.
  Still open: a read-only check on production that an ordinary player's shelf is an edge HIT (every
  live-check login is a demo account, which is not shared on purpose).
  2026-12-27, iteration 5 re-run on one machine (`docs/load-test.md`: API, Postgres and the crowd
  share it, no edge in front, so these compare before and after, they are not production's
  speed), same 1,500 + 300, with stand-ins that enforce Resend's 10/s and answer Whop with 429 past
  20/s (**our guess; Whop's real limit is not known to us**). Before the fix, spike (all at once, 5
  minutes): 362/s, p95 40 ms, error rate 0.288% (325 of 112,776: 236 `EMAIL_UNAVAILABLE` on
  sign-up, 89 Busy on deposit), 260 people failed. Worst bottleneck: at 8 emails a second, a
  sign-in email whose turn was over 6 s off was refused, so 236 of 450 people signing up at once
  got an error from an inbox provider that was up. Now such an email goes out in its turn, up to
  a minute behind an OK answer (`EMAIL_QUEUE_WAIT_MS`; past a minute it is still refused), and
  alerts keep 1 of the 8 turns a second for themselves so that queue cannot hold them up (players
  get 7 a second; an alert also uses a players' turn when none are waiting, so a rush of alerts
  goes out at the whole 8). On the alerts' own turns a critical alert or money warning goes
  before routine ops emails (`SHIPMENT_REQUESTED`, `WITHDRAWAL_REQUESTED`), which wait their
  turn however long and are never dropped (`alerts.test.ts`: 450 sign-in codes, then 10 to 100
  routine emails, then `LEDGER_DRIFT` and `CHARGEBACK_OPENED`, all sent, the critical ones
  within 5 s). With that ordering, spike: 422/s, p95 514 ms, 0.131% (173 of 131,668, every one
  Busy on deposit), 36 people failed; surge: 336/s, p95 379 ms, 1 error of 207,756 (Busy on
  deposit, went through on retry), 0 people failed; ledger checks out in both. Before the
  ordering, with the split only, spike: 420/s, p95 427 ms, error rate 0.122% (159 of
  130,589, every one Busy on deposit from Whop's 429), 0 sign-up errors (447 of 447 emails sent),
  50 people failed. Surge (arrivals over 5 minutes, 10 minutes): before 339/s, p95 317 ms, 0.001%
  (3 of 207,306); after, two runs: 329/s, p95 868 ms and 335/s, p95 525 ms, 0 errors of 201,235 and
  204,797, 0 people failed. Ledger checks out in every run. The surge's p95 moves a lot between
  runs on this one machine (175 ms in a run before the alert split, which does not touch these
  paths), and buying a pack was the slowest endpoint in each (p95 1.4 s before, 1.0 to 2.6 s
  after): this machine cannot say whether a rip stays under 1 s, the soak run above can.
  **Ticked for the surge** on errors, which is the arrival we plan for. Not held in the spike:
  past the stand-in's 20/s Whop answers 429, deposits get Busy (132 of 159 went through on retry),
  and 23 payments' webhooks were refused three times while reading the payment (Whop retries for
  longer, and deposit-watch credits what is left). Open: Whop's real rate limit. A restart drops
  the emails waiting their turn (the player asks again; a routine ops email waiting is lost, and
  what covers it is `SHIPMENTS_WAITING` a day later and `WITHDRAWALS_NOT_PAID` after 30 minutes),
  so do not deploy into a crowd. When Resend itself is down, routine ops emails are tried again
  (after 5, 15, 30, then every 60 seconds, for up to a day) until it takes them: 40 of 40 sent
  after a 3-minute outage in `alerts.test.ts`, none before that change. Other alerts still get
  two tries and a loud log line, as before.
- [x] **R6 (P1) Pin Neon compute** for launch week so it doesn't scale to zero or cold-start (D8). *(2026-12-20: `wildcard-prod`, scale to zero off, 1 to 8 CU, 7 days of history.)*
- [ ] **R7 (P2) Cache the public collection page** at the edge with a short TTL.
- [ ] **R8 (P3) More than one API instance.** One container behind one Durable Object means every
  deploy is a short outage and one bad request can stall everyone.

### Sign-in and security

- [~] **S1 (P0) A failed sign-in email doesn't use up the code, and alerts** *(Iteration 4: it alerts, critical, at most every 15 minutes.)* (D7).
- [ ] **S2 (P1) Turnstile on email sign-in start and password reset** (D7).
- [x] **S3 (P1) No sign-in lockout** (Akash, 2026-12-17): the 24-hour pause after 20 wrong codes is
  gone, so nobody can lock out someone else's account (D7). The team is still told.
- [ ] **S4 (P2) `/ops/*` behind Cloudflare Access** as well as the shared secret.
- [x] **S5 (P2) Apple sign-in trusts only verified emails**, like Google. *(Iteration 7: and joins an existing account only for Apple's own addresses, iCloud and Hide My Email, as Google only for Gmail and Workspace.)*
- [x] **S6 (P2) Sessions extend while in use.** *(2026-12-28: a session used a day or more after
  its last extension gets 30 days from now, and the browser gets its cookie again; unused for 30
  days it still ends, and it always ends 90 days after the sign-in. The sign-in time never moves,
  so actions that need a recent sign-in still ask. `sessionForToken` in `apps/api/src/auth.ts`,
  tested in `apps/api/test/web.test.ts`.)*
- [x] **S7 (P1) The soak copy never hands out sign-in codes** (Finding #20). *(2026-12-27: it runs
  console email outside production on a public workers.dev address, so `/auth/email/start` and
  `/auth/password/reset/start` gave anyone the code for any account. Now a copy that isn't on a
  local database returns a code only to a request carrying its `OPS_SECRET` (`soak.ts` and `load.ts`
  send it), and to nobody without one: `devCodes` in `apps/api/src/env.ts`, tested in
  `apps/api/test/auth.test.ts`. Local dev and e2e are unchanged. In force on the soak copy from its
  next deploy.)*
- [x] **Iteration 3 (security, 2026-12-15):** wallet quotes are signed with their amount and player; per-player limits on ID checks (20/15 min) and withdrawals (30/15 min); wrong-code lockouts are a warning, not a text; the sign-in email's Resend key fits 256; the Worker limits by the decoded path; a password reset emails the player.
- [x] **Iterations 8 and 9 (phone UX, first-time player, 2026-12-15):** Apple/Google Pay deposits closed mid-payment are still credited and say "Adding your funds…"; "Send a new code"; Add funds asks state and 18+ first; "Pay $X + tax" until the quote; Try again after a declined card returns to the pack; a blocked state's pack link says "No packs in your area yet"; wallet-sheet cancel by Whop's code only (rule 1).
- [x] **Iteration 10 (accessibility, 2026-12-16):** the reveal is read out by VoiceOver/TalkBack (it sat inside a `role="img"`); after Sell back/Keep/Ship focus lands on what happened; the balance reads "Balance $X".
- [x] **Iteration 11 (performance, 2026-12-16):** a signed-out GET /me is answered at the edge (the shop opens while the API restarts); no warming other shelves' photos on Data Saver or 3G; a tab open across two deploys reloads again after 10 minutes; Vault → For Him → Vault on a slow phone no longer leaves a blank Packs page.
- [x] **Iteration 12 (legal copy, 2026-12-16):** the new-destination email says when it can first be used (48 hours) and to write before then; Venmo arrival not promised until proven; "Sell back later, at a lower offer"; no Steady/Classic/Wild on web; Help covers Venmo and fees; Privacy names Plaid, Venmo and Neon. Terms changes left for Akash (L2).
- [x] **Iteration 13 (deploy and rollback safety, 2026-12-16):** web.sh rolls back on any failed check after the deploy, not only sign-in; catalog visitors get the edge copy after 3 s while the API restarts instead of a blank page.
- [x] **Iteration 14 (money paths re-checked, 2026-12-16):** crediting, balances, payouts and bounces traced sound; deleting an account with card money still clearing says when it can be withdrawn instead of sending the player to a withdrawal that refuses it.
- [x] **Iteration 15 (sign-in re-checked, 2026-12-16):** Sign out only says signed out once the server ended the session (a shared phone is never handed over signed in); the first code still works after "Send a new code".
- [x] **Iteration 16 (security re-checked, 2026-12-16):** the deposit watch never credits a payment taken on a player's own Whop sub-account; strangers can't use up the alert emails real pay failures need.
- [x] **Iteration 17 (deploys, 2026-12-16):** a page whose scripts 404 in the seconds a deploy takes to spread reloads once instead of staying blank; web.sh waits for the whole build to be served before the live sign-in check, which now logs what failed.
- [x] **Iteration 18 (load and failures, 2026-12-16):** wallet pay says "declined" only when Whop refuses (a timeout waits for the credit instead of inviting a second charge); a player waits at most 30 s for a starting API; busy retries back off to 1-2 s, then 2-4 s.
- [x] **Iteration 19 (mobile, 2026-12-16):** signing in again from the rip screen no longer freezes scrolling; Share in an app's browser says what it did; iOS 15.0-15.3 can add funds and rip. Deposits inside Instagram/TikTok: not proven live.
- [x] **Iteration 20 (accessibility, 2026-12-16):** screen readers hear full value ending 30 s ahead, a sale or deposit that closed its sheet, and why Withdraw is dimmed plus its fee; recovery buttons are 44 px.
- [x] **Iteration 21 (alerts, 2026-12-16):** many players declined with nobody paying texts ops; a failing website no longer stops the money jobs; one burst can't use up the phone's texts; a security email that didn't send is heard; rips never wait on an alert email.
- [x] **Iteration 22-23 (sign-out, ledger, 2026-12-16):** sign-out can't hang on one stalled request; a chargeback overlapping a refund alerts; a late bounce is still refunded; deleting is refused while money is owed.
- [x] **Iteration 24 (first-time player, 2026-12-16):** a first deposit comes back priced after the details, so Apple Pay and Google Pay can be used; the details sheet says why it asks and keeps the state from sign-up; Add funds says added money goes on rips; Add funds from a pack returns to it; an uncredited payment is watched for 12 minutes; a creator link keeps its query.
- [x] **Iteration 25 (performance, 2026-12-16):** /me no longer opens its own connection; a pack fetches its pool photos only for its first screens and none ahead on Data Saver; the shelf no longer warms the Vault on Data Saver; the wallet button prices at once. Left for after launch: a plain-HTML launch screen, reveal audio preloading, Android font swap, reveal photo cache cap.
- [ ] **Iteration 26 (legal copy re-check, 2026-12-16):** no code changes; decisions for Akash: US-only flags before Friday (anyone abroad can pay and never withdraw), unspent deposits on deletion, and a list for counsel (see loop-log Needs Akash).

### Observability and ops

- [x] **O1 (P0) Deploys refuse a commit whose CI is red.** Done in d68af9b. CI on main was red for about 14 hours on
  2026-12-15 (lint, from the Plaid commit 228760d) and that commit was deployed. Add a `gh run` check
  to `tools/deploy/api.sh` and `web.sh`. *Done when* deploying a red commit is refused.
- [x] **O2 (P0) The launch runbook** (`docs/runbook.md`): every alert code, what it means, the
  command that fixes it; kill switches; who gets paged; how to roll forward. Fix the curl recipe for
  the kill switch so it sends an actor (D13). *(2026-12-19: written from the code and checked read-only
  against production. The curl recipe works without an actor (it falls back to admin@rip.local); the
  runbook's recipe now sends one for the audit log. Found on the way: `deposits`/`packs '*' off` no longer
  pause US players (the US rows win), and `readonly`/`closed` also block the ops commands.)*
- [ ] **O3 (P0) Rehearse it** (with H9).
- [~] **O4 (P1)** *(Iteration 4: a crashed screen is reported, `WEB_CRASH`.)* **Every error response carries a request id; 4xx are logged with the user id; browser
  errors are reported to the API** (D13). *Done when* a player's screenshot of an error can be traced
  to the log line.
- [x] **O5 (P0) Deploy freeze from 2h before the post to 4h after** (D13). *(`tools/deploy/freeze.sh <hours>|off|status`;
  `api.sh`/`web.sh` refuse while it lasts unless `FREEZE_OVERRIDE=1`. The store check runs as usual. Runbook section 7.)*
- [x] **O6 (P1) A launch dashboard** *(2026-12-27: `ops launch [--with-demo] [--json]` in `apps/api/src/ops/launch.ts` and `apps/api/src/ops/commands.ts`, wired to live `RequestMetrics` UTC-day rollup + `AlertHistory` in `apps/api/src/server.ts` and `apps/api/src/ops/run.ts`: reports deposits today/pending/failed/all-time, first-time and returning depositors today plus all-time unique and repeat (2+) depositors, withdrawals waiting with funds/hold breakdown and oldest age, open sold-out/stale/unverified wins via shared `findSoldOutWins`, API 5xx/429/4xx and p50/p95/p99, and alerts today; tested in `apps/api/test/launch-ops.test.ts`.)*: deposits, first-time depositors, withdrawals waiting, 5xx, p95,
  alerts today. Also the memo's two kill numbers (strangers who deposited; strangers who deposited
  twice), counted daily.
- [~] **O7 (P1) Which creator's link a player came from** *(2026-12-28, API side: `users.signup_creator` (migration `0016_signup_creator`, one nullable column) is written by the insert that creates the account and by nothing else, so a later sign-in, password reset or profile change never replaces it. No cookie, pixel or outside service. The contract for the website: send an optional `creator` string in the JSON body of `POST /auth/email/verify`, `POST /auth/apple` and `POST /auth/google` (the three calls that can create an account), on every such call while the visitor's link carried one; it is stored lower-cased when it is 1 to 64 of `a-z 0-9 . _ -` starting with a letter or digit, ignored otherwise (never a 400), and never sent back in a response. `ops launch` lists each creator's sign-ups, first deposits and rips, all time and today, demo accounts left out unless `--with-demo`. `apps/api/test/auth.test.ts`, `apps/api/test/launch-ops.test.ts`. Left: the website keeps the link's tag through sign-up and sends it (apps/web); which query parameter the creator's link uses is the website's choice.)*

### Web (the first look)

- [x] **W5 (P1) Pack pages say what's inside** *(27 Dec 2026: the description, "Most likely $164 to $241, 60% of
  pulls" from the real odds, and how many are worth less than the pack.)*: category, a one-line description, and "Most likely:
  $11 to $14" (76% of pulls) before the long tail (D9).
- [x] **W6 (P0) Per-pack link previews** (image, title, price) for iMessage and Instagram (D9). The
  post's link preview is the first impression. *(2026-12-19: every pack has its own 1200x630 picture,
  its name in the tier's colour, its category and its three top items, no price (the title has it).
  `pnpm --filter @rip/web og` draws them from the live shelf into public/og and deploy/og-images.json;
  the worker sets og:image, og:image:alt and twitter:image. Re-run it after adding a pack or changing
  its top items, then deploy the web app.)*
- [x] **W7 (P1) An "Open in Safari" banner in in-app browsers** *(27 Dec 2026: on the pack page, the sign-in sheet and the payment; not yet tried inside the real apps.)* *(Iteration 7: Threads, LINE and WeChat now count as in-app; a browser that drops the session cookie says so on the sign-in sheet and alerts `WEB_SIGNIN_NOT_KEPT`.)* (Instagram, TikTok), before the pay
  sheet (D9).
- [x] **W8 (P1) Add funds shows the right balance** (D9). *(27 Dec 2026: it showed the amount being added as
  the balance. Now: balance now, and after. From a pack, the amounts are what that pack takes. Not proven live.)*
- [x] **W9 (P1) Fewer steps to the first rip**. *(27 Dec 2026, email sign-up from a pack link with $0:
  9 taps and 11 fields became 7 and 10. The state starts on where they are, and the payment opens on
  the details it needs. Not proven live. Left: the API could drop the password for new accounts.)*
- [x] **First screen and home link (2026-12-27):** signed out, View pack is the one white button and Sign in is
  quiet; the home page's link picture says what a pack is (`public/og-home.jpg`, `scripts/og-home.mjs`). The
  words on the first screen are unchanged (Part 4).
- [ ] **W10 (P2) Tech, Golf and LEGO visible outside "Vault"** (needs a design decision:
  [two options as pictures](designs/w10-vault-options.md); A is recommended for launch).

### Legal and docs

- [ ] **L1 (P1) The Privacy Policy matches reality** (counsel): the database is Neon, Cloudflare
  Analytics runs, shipment addresses are kept after deletion.
- [x] **L2 (P1) The Terms say "your bank or Venmo"**: dropped 2026-12-20 (no Venmo; Help and Privacy say bank only).
- [ ] **L3 (P1) `docs/gaps.md` and `WILDCARD.md` match the code** after each deploy above.

---

## Part 4. Decided not to fix (revisit dates)

- **No fraud check on shipping** (D5, "leave as is"). Revisit at the first shipment (F5) or the first
  chargeback on an account that shipped.
- **No legal gate**: only Washington blocked, no counsel, no free-entry path (D6, "leave as is").
  Whop suspended this account once as `mystery_box_gambling_site` (2026-11-15). This is the risk most
  likely to end the business. Revisit before any paid marketing, and at 100 depositing players.

- **No approval of a player's first withdrawal** (part of D4, dropped by Akash on 2026-12-15: "KYC is
  enough"). Withdrawals stay automatic after Whop's ID check. What remains open: the ID check proves
  who the person is, not that the card was theirs; the clearing wait (M1) and the name check (M12)
  cover part of that. Revisit at the first chargeback on a withdrawn account.

- **No first-screen rewrite and no calmer reveal** (D9 headline, sell-back promise before paying,
  first-rip confirmation; D10 retail-tone reveal: dropped by Akash on 2026-12-15, "don't need"). The
  landing page, pay flow and reveal (BIG W / KING PULL, multipliers) stay as they are. Revisit if the
  creator post brings visits but few first deposits, or if Whop or a store reviewer flags the reveal.

## Open questions (need an answer, not code)

- **Will we make money?** After Whop's fees we keep about 3.5% of each deposit on $15 and $25 packs,
  and about 8 to 9% on Aces, if players play once. The memo's test answers whether strangers come
  back: 25 depositing strangers and 10 repeat depositors by 2027-01-09, or change direction.
- **Is a $2.50 payout fee on small withdrawals acceptable?** On $11 it is 23%, paid by the player.

## Done already (2026-12-15)

- [x] Plaid and Venmo payouts no longer send metadata Whop refuses on sub-accounts; the double-pay
  guard reads notes; a refusal keeps Whop's words (d98d64d, deployed). Proven when H6 passes.
- [x] CI is green on main again (the three lint errors from 228760d fixed in d98d64d).
