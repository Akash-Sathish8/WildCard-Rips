# CEO Review: Wildcard launch readiness for the creator post (Fri 2026-12-19)

- Reviewed: 2026-12-15, `/plan-ceo-review`, mode **HOLD SCOPE**
- Product state: production `main` at b7580ab (code at 228760d). API version 7a562a35, web version 2d771c18.
- Source of truth for the problem: the office-hours memo
  `~/.gstack/projects/Akash-Sathish8-WildCard-Rips/akashsathish-t3-verify-github-live-status-memo-20261215-111840.md`
  (repo copy `docs/memos/creator-launch.md`, uncommitted).
- Evidence: six read-only auditors (money-in, game engine, money-out, auth/legal, scale/ops, UX walk
  on iPhone and desktop). I re-checked their key claims myself against code, the production DB
  (read-only) and the Whop account. File:line receipts are inline.
- What the user asked: "birds eye view of the product and then dig into every single nook and
  cranny" and "launch readiness needs to make sure the site is perfect as well."

---

## Birds-eye view

Wildcard sells $15 to $250 packs. Each rip gives a random real item: fragrance, makeup, Tech, Golf,
LEGO, wallets. The player sells it back (100% for 2 minutes, then a decaying share) or ships it, and
withdraws the balance. Whop is the only payment rail for card, Apple/Google Pay, bank, Plaid and Venmo.

The engine is sound. Odds are solved per pack to a target EV, money is integer cents, the ledger
is double-entry, and every Whop refusal already alerts. The 2026-12-11 and 2026-12-13 incidents
produced good rules (CLAUDE.md), and the code mostly follows them.

What isn't ready is everything **around** the engine for the moment a few hundred strangers arrive
at once:

1. **Cash goes out faster than it comes in.** A card deposit can be withdrawn the same day, before
   Whop settles it. The account has $48.92 available. Instant-style payouts to a fresh bank
   account are the classic stolen-card cash-out.
2. **One container serves everything.** A signed-in shelf view fans out to about 36 requests, and
   the edge cache skips anyone with a cookie. The estimated ceiling is about 13 signed-in shelf
   views per second. Nothing pages a person when it falls over.
3. **Sign-in and alerts share one Resend key.** A launch-day alert flood can block sign-in codes.
4. **The first 30 seconds don't explain the product.** There is no headline, the sell-back promise
   doesn't appear before payment, the first rip has no confirmation, and the reveal reads like a
   casino.
5. **Several hand-offs are silent:** refunds and chargebacks whose webhook never arrives, KYC
   rejections, waiting shipments, sold-out prizes, and EV drift.

Not proven live (CLAUDE.md rule 5): Plaid, Venmo, sub-account transfers, shipments, and Apple/Google
Pay deposits. Only one real outside user (robby, the cofounder) has moved money.

---

## Step 0

### 0A. Premise challenge

- **Real problem:** strangers don't pay yet. There are 3 real users, and the only one who moved
  money is the cofounder. The memo picks one test: the creator posts by Fri 2026-12-19 with a
  tracked link, aiming for 25 strangers depositing within 72h. The kill line is 2027-01-09: if
  fewer than 25 strangers deposit, or fewer than 10 deposit a second time, change direction.
- **Does this plan hit the pain directly?** Yes. The creator post is the demand test. Launch
  readiness exists so the test measures demand, not outages, fraud losses or a confusing first
  screen.
- **Cost of doing nothing:** the spike lands on a site that can cash out stolen cards same-day,
  stalls near 13 shelf views per second, and can lose sign-in emails under its own alert load.
  One bad night burns the only distribution angle.
- **Premises found wrong in office hours:** "we have users" (no strangers yet), and "the product
  sells itself" (the distribution is one creator whose reach is unknown).

### 0B. Existing code leverage

| Sub-problem | Existing code | Plan |
|---|---|---|
| Provider errors alert | `whopClient` + `whopErrorAlerts` | Reuse; replace the message regex at whop.ts:1031/1033 with error codes |
| Unpaid withdrawals | `WITHDRAWALS_NOT_PAID` (30 min) | Reuse; add sub-account reclaim (`wd:reclaim`) |
| Uncredited deposits | `deposit-watch.ts` (10 min) | Extend to refunds and disputes (deposit-watch.ts:55 blind spot) |
| Pack odds | `packs/solve.ts`, `pool.ts:400` band | Tighten tolerance and re-solve on price change |
| Kill switches | `ops flag:set`, MODE | Rehearse; fix the curl recipe's missing actor |
| Withdrawal approval | `ops wd:approve` exists | Reuse for each account's first withdrawal (D4) |
| Wallet button test | `pnpm --filter @rip/web paycheck` | Reuse after D17 changes |
| Sign-in live check | `tools/deploy/web.sh` live sign-ins | Reuse unchanged |
| Edge cache | deploy/src/index.ts:262 | Make pack fetches cookie-less so it serves them |

Nothing gets rebuilt. Every fix extends an existing path.

### Reality rows

`gstack-plan-reality` could not run because Bun is not installed (`env: bun: No such file or
directory`). I wrote the rows by hand:

```
REALITY: premise-table pass 4 premises, unverified=2 (creator reach; stranger deposit rate) docs/memos/creator-launch.md
REALITY: already-done pass Plaid/Venmo withdrawals shipped and live-flagged (PAYOUT_LINKING=true) commit 228760d
REALITY: surface-check finding docs say a person approves every withdrawal; code pays inline WILDCARD.md:152 vs apps/api/src/routes.ts:850
REALITY: binding-decisions pass money rules 1-6, deploy-from-main, no spending limits, 2-min 100% buyback CLAUDE.md:1-60
REALITY: numbers finding EV accepted within target +/-5 points; one-deposit margin ~3.5% on $15/$25 packs packages/core/src/packs/pool.ts:400
REALITY: deferred-asks pass no linked issue
REALITY: pr-count pass work lands directly on main, no open PRs git log b7580ab
PLAN_REALITY: unavailable (gstack-plan-reality needs Bun); 7/7 rows written by hand
```

### 0C. Dream state

```
  CURRENT STATE                    THIS PLAN                         12-MONTH IDEAL
  3 real users, 1 moving money --> creator spike survives: settled  --> thousands of repeat
  engine sound, edges silent       cash-out, cached shelves, quiet      players; every money
  single container, shared key     alerts, a clear first screen,        path proven live and
  Plaid/Venmo/ApplePay unproven    every money path proven once         watched; multi-instance
                                                                         API; counsel-cleared terms
```

The plan moves straight toward the ideal. It hardens the core loop without adding features.

### 0E. Mode

HOLD SCOPE (user's answer). No expansions proposed. Every finding below is a fix to existing
scope.

### 0G. HOLD SCOPE checks

- Every money path traced for its silent failures (Sections 2 and 4).
- Every hand-off to ops checked for an alert (Section 8).
- Load and deploy outage checked against the spike (Sections 7 and 9).
- The first-screen walk on iPhone and desktop (Section 11).

### 0I. Temporal interrogation

| When | What breaks first |
|---|---|
| Hour 0 to 1 of the post | Shelf fan-out and the cookie edge-cache skip hit the single container. Alert emails flood the shared Resend key. Whop quote calls double on every deposit-sheet change. |
| Day 1 | First stolen-card deposits try to cash out the same day. Float runs short ($48.92 available). The first KYC rejections strand balances silently. |
| Week 1 | First shipments: the ship email links FragranceNet even for LEGO. Sold-out prizes get canceled at the decayed value. Refunds whose webhook never arrives aren't noticed. |
| Month 1 | EV drift from price refreshes eats margin. Chargebacks land (90-day reserve). Terms acceptance is stale (TERMS_VERSION 2026-11-21). |

---

## Decision ledger

| ID and owner | Contract and evidence | Current | Proposed | Status | Exact approval and scope |
|---|---|---|---|---|---|
| D2 founder | Launch shape (memo) | Creator post is a plan | Full launch through the creator's audience now | approved | "B) Full launch now" |
| D3 founder+eng | Float: payouts fail when the Whop balance is short ($48.92 available) | No pre-fund, no waiting message | Pre-fund the float plus a player waiting message | approved | "A" |
| D4 eng | Same-day card cash-out; routes.ts:850 pays inline | Inline payout | Clearing until Whop settles + `wd:approve` on each account's first withdrawal + player messaging | approved | "A" |
| D5 eng | Shipping has no fraud check | As is | Leave as is | declined | "C) Leave as is" |
| D6 founder | Legal gate: only US-WA blocked, no counsel | As is | Leave as is | declined | "C) Leave as is" |
| D7 eng | One Resend key for sign-in and alerts; failed sends burn codes | Shared key | Plan/rate limit, separate alert key, keep codes on failed send, alert on send failure, Turnstile on email start/reset, lockout keyed by email+IP | approved | "A" |
| D8 eng | 36-request prefetch; edge cache skips cookies; no statement timeout; no overload alert | As is | Visible-only prefetch, cookie-less pack fetches, 10s statement timeout, 15s client timeout + /me retry on 503, external uptime + SMS, 5xx/p95 alerts, DOWN-check timeout, pinned Neon compute, deploy freeze | approved | "A" |
| D9 design | First look (UX walk) | No headline, no sell-back promise before pay | Headline + trust labels, sell-back by Rip and in How It Works, pack category/description, "Most likely" line, confirm first rip and any over $50, per-pack OG, in-app "Open in Safari" banner | approved | "A" |
| D10 design | Reveal tone (badges.tsx:11, DecisionPanel.tsx) | Multipliers, BIG W / KING PULL, "Rip another" primary | Retail tone: no multipliers or stamps, "Worth $X, $Y more than the pack", "Done" primary, "1 in N" under 0.1%, value-based tier names | approved | "A" |
| D11 eng | Money fixes (whop.ts:1031/1033, deposit-watch.ts:55, TERMS_VERSION) | As is | Error-code classification, refund/dispute watch, `deposit:credit` + `deposit:restore`, one-at-a-time check in the transaction, alert digest with Whop refusals never capped, TERMS_VERSION bump; tests for each | approved | "A" |
| D12 eng+founder | Plaid/Venmo not proven live | Live flag on | One real $10 test each this week, `wd:reclaim`, 48h hold after a destination change, alert on a destination shared across accounts; flag off before Friday if a test fails | approved | "A" |
| D13 ops | No runbook; kill switches unrehearsed; launch-day bugs untraceable | As is | Runbook, rehearse `flag:set`/MODE + fix the curl actor, Whop 2FA, request ids in errors, 4xx logged with user id, browser error reports, deploy freeze T-2h to T+4h | approved | "A" |
| D14 eng | Steady/Classic/Wild trim half done (server only, uncommitted) | Partial | Finish: server, web copy, docs, tests | approved | "A" |
| D15 eng | EV band target +/-5 (pool.ts:400); overrides don't re-solve (pricing.ts:56-57); sold-out stays in packs; ship:cancel pays decayed value | As is | Re-solve on price change, >10 bp off target fails the solve, refuse EV >= 100%, alert at 50 bp drift; stock-check job; `ship:cancel --refund-value` pays 100% of value at pull | approved | "A) Fix both now" |
| D16 eng | Ship email (shipments.ts:213-215), waiting shipments, deletion cancels, KYC (kyc.ts:137-148, 248-264) | Silent | Retailer link + spec; SHIPMENTS_NOT_SENT after 24h + player emails on ship/cancel; alert on deletion with pending shipments; KYC_REJECTED/action-required money alerts + Whop link for the player | approved | "A) Fix all four" |
| D17 eng | Apple/Google Pay unproven; 2 quote calls per change; quoteId cap 200 (routes.ts:1124) | As is | Real $10 Apple Pay deposit; real shapes into the fake + fix the cap; one shared quote; quiet card fallback on 429 | approved | "A) Prove + harden" |
| D18 eng | P2 backlog (privacy text, Venmo vs terms, /ops/run exposure, Apple email trust, demo guard, GET /wallet inline Whop, collection page, session extension, sell-back accounting, fairness commitment, watch window) | Unrecorded | Each written into TODO.md as P2; privacy/terms wording flagged for counsel | approved (deferred to TODO.md) | "A) Add all to TODO.md" |

Approval readiness: PASS. Rows checked: D2 (B), D3 (A), D4 (A), D5 (C, declined), D6 (C, declined),
D7 (A), D8 (A), D9 (A), D10 (A), D11 (A), D12 (A), D13 (A), D14 (A), D15 (A), D16 (A), D17 (A),
D18 (A, deferred). Accepted work below comes only from these answers.

---

## Section 1: Architecture

- **One Durable Object, one container** (`idFromName('api')`). Every request and every deploy goes
  through one instance, so every deploy is an outage. D8 covers the load side and D13 the deploy
  freeze. A multi-instance API is out of HOLD scope (long-term, Section 10).
- **Edge cache skips any request with a session cookie** (deploy/src/index.ts:262). Signed-in
  players never hit the cache. Fix: cookie-less pack fetches (D8).
- **Inline payouts** (routes.ts:850) contradict the docs (WILDCARD.md:152). D4 adds clearing and a
  first-withdrawal approval. Update the doc in the same change.
- **Shared Resend key** couples sign-in to alerting (D7).

## Section 2: Errors and rescue

See the Error & Rescue Registry below. Main gaps: message-regex classification (whop.ts:1031/1033,
breaks CLAUDE.md rule 1), refund/dispute webhooks that never arrive, Resend send failures that burn
codes, and a 429 on wallet quotes that makes the wallet buttons vanish.

## Section 3: Security and threat model

| Threat | Severity | Status |
|---|---|---|
| Stolen card, deposit, same-day withdrawal | High | D4 approved |
| Inbox takeover, then instant cash-out to a new destination | High | D4 + D12 (48h hold after a destination change) approved |
| Withdrawal destination not tied to the KYC identity | High | D12 shared-destination alert approved |
| Shipping fraud (no check on address or velocity) | Medium | D5 declined by the user |
| Legal/processor exposure (only WA blocked, no counsel, no free-entry path) | High | D6 declined by the user. Whop suspended this account once (2026-11-15, WILDCARD.md:164) |
| Sign-in abuse (no CAPTCHA, 24h lockout griefing) | Medium | D7 approved |
| `/ops/run` reachable from the internet behind one secret | Medium | D18, TODO.md |
| Apple sign-in trusts any email | Low | D18, TODO.md |
| Demo accounts used by a creator would be deceptive | Medium | Noted. The creator must use a real, funded account on camera |

## Section 4: Data flow and interaction edge cases

- Double tap on Rip: guarded server-side (idempotent purchase). The approved D9 confirmation adds a
  client step for the first rip and any over $50 (a confirmation, not a limit).
- Amount changes in the deposit sheet: 2 Whop quote calls per change (DepositSheet and WalletPay).
  D17 makes it one shared quote.
- Two withdrawals racing: the one-at-a-time check runs outside the transaction. D11 moves it inside.
- Sold-out product won: canceled at the decayed sell-back value. D15 pays 100%.
- Add funds shows the wrong balance (UX walk). Part of the D9 first-look pass.
- In-app browsers (Instagram/TikTok) find out late that Apple Pay doesn't work there. D9 adds an
  "Open in Safari" banner.
- Back button during a reveal, and a slow network on reveal: covered by existing e2e. No new gap.

## Section 5: Code quality

- whop.ts:1031/1033: classifies errors by message words (rule 1). D11.
- Steady/Classic/Wild leftovers in the UI, docs and tests. D14.
- Docs drift: WILDCARD.md:152, the "verified by Whop" check uses the wrong test, the Whop account
  description still says "Fragrance packs". Fix the docs in the D4 change; the Whop description is a
  one-line founder task.

## Section 6: Tests

```
  MONEY PATH                 UNIT/INTEGRATION   FAKE MATCHES REAL   LIVE PROVEN
  card deposit               yes                yes                 yes (robby)
  Apple/Google Pay deposit   yes                NO (quote id size)  NO  -> D17
  bank withdrawal            yes                yes (634-char tok)  yes (robby)
  Plaid withdrawal           yes (16/16)        partial             NO  -> D12
  Venmo withdrawal           yes                partial             NO  -> D12
  sub-account reclaim        no command         n/a                 NO  -> D12 wd:reclaim
  refund/chargeback          yes                yes                 partial; missing-webhook path untested -> D11
  shipment                   yes                n/a                 NO  (zero shipments)
  EV re-solve on reprice     NO                 n/a                 n/a -> D15
```

Gaps: 5 (Apple Pay fake shapes, Plaid/Venmo live, reclaim, refund watch, re-solve on reprice).
Every approved fix ships with its tests (D11 states it explicitly; the same applies to all).

## Section 7: Performance

- About 450 to 550 req/s on one container, which works out to roughly 13 signed-in shelf views per
  second at 36 requests each. A creator post can produce hundreds of arrivals in a minute.
- No `statement_timeout` (it is 0 in prod) and no queue cap, so one slow query can pin the pool.
- The public collection page is uncached and heavy (D18, TODO.md).
- GET /wallet waits on Whop with 20s timeouts (D18, TODO.md).
- D8 handles the launch-critical items.

## Section 8: Observability

| Signal | Today | After approved work |
|---|---|---|
| Site down | DOWN check, can hang | External uptime + SMS, DOWN-check timeout (D8) |
| 5xx rate / p95 | None | Alerts (D8) |
| Alert flood | Capped at 12 texts/h, 40 emails/h; WITHDRAWAL_REQUESTED texted | Digest; Whop refusals never capped (D11) |
| Refund/dispute webhook missing | Silent | Watch (D11) |
| KYC rejected / needs a document | Silent | Money alerts (D16) |
| Waiting shipments | Silent | SHIPMENTS_NOT_SENT after 24h (D16) |
| EV drift | Silent inside +/-5 | Alert at 50 bp (D15) |
| Launch-day bug tracing | No request ids, 4xx not logged, no browser errors | All three (D13) |
| Resend send failure | Silent, code burned | Alert, code kept (D7) |

## Section 9: Deployment and rollout

- Every deploy is an outage on one container. D13 freezes deploys from T-2h to T+4h around the post.
- Kill switches depend on the container being up, and the curl recipe sends no actor. D13 rehearses
  and fixes this.
- `PAYOUT_LINKING` is the rollback for Plaid/Venmo. D12: switch it off before Friday if a live test
  fails.
- The web deploy already runs paycheck and the live sign-ins on 4 browsers. Keep it. D17 touches
  `features/wallet`, so paycheck must run (rule 4).
- Roll forward only on the API (CLAUDE.md).

## Section 10: Long-term trajectory

- Reversibility: 4/5. Every approved fix is additive and flag- or config-gated. Clearing (D4) and
  the reveal copy (D10) are product changes, but each reverses in one deploy.
- Debt items: 13 (the D18 list of 11, plus the declined D5 and D6 risks, which stay real).
- 6-month risk: legal. D6 left only WA blocked with no counsel. Whop already suspended the account
  once as `mystery_box_gambling_site`. This is the risk most likely to end the business, and it is
  the user's informed call.

## Section 11: Design and UX (UI scope: yes)

From the iPhone and desktop walk (screenshots in the scratchpad `ux-audit/shots/`):

1. No headline on the landing page. D9.
2. The sell-back promise is missing before payment. D9.
3. One-tap spend of up to $2,000 with no confirmation. D9 confirms the first rip and any over $50.
4. Pack pages have no context ("Deuce" seven times). D9.
5. The item list leads with unlikely items, while 76% of pulls are $11 to $14. D9 adds a
   "Most likely" line.
6. Gambling-style reveal. D10.
7. Generic OG previews, and the post's link preview is the first impression. D9.
8. Tech, Golf and LEGO appear only under "Vault". Not approved as a change; noted for
   `/plan-design-review`.
9. Add funds shows the wrong balance. D9.
10. In-app browsers find out about limitations too late. D9.

The path to the first rip is about 13 taps and 8 fields. `/plan-design-review` should own the count.

---

## Error & Rescue Registry

| Method / codepath | Failure | Rescued? | Action today | User impact | Fix |
|---|---|---|---|---|---|
| `whopClient.*` | 4xx/5xx/timeout | Y | `whopErrorAlerts` | Depends on caller | D11: classify by code, not message (whop.ts:1031/1033) |
| Deposit webhook (payment succeeded) | Never arrives | Y | deposit-watch alerts after 10 min | Balance late | none |
| Refund/chargeback webhook | Never arrives | N | Nothing | Player keeps money we lost | D11 watch |
| Wallet quote (DepositSheet + WalletPay) | 429 | N | Buttons vanish | No Apple Pay, no reason given | D17 shared quote + card fallback |
| Wallet confirm | quoteId > 200 chars | Partial | 400 | Error after the player authorized | D17 real shapes + cap |
| Payout create | Whop refuses | Y | Alert, withdrawal waits or declines | Waits | none |
| Payout create | Float short | Partial | Alert per attempt (flood) | Waits, no message | D3 pre-fund + message |
| Withdrawal unpaid 30 min | Stuck | Y | WITHDRAWALS_NOT_PAID | Waits | none |
| Sub-account transfer done, payout fails | Money in sub-account | Partial | Alert, manual SQL | Waits | D12 `wd:reclaim` |
| Resend send (sign-in code) | Fails / rate-limited | N | Code burned | Can't sign in | D7 |
| Postgres query | Slow / pinned | N | No timeout | Site hangs | D8 10s timeout |
| Container | Overload | N | No alert | Site down | D8 uptime + SMS |
| KYC webhook | Rejected / needs a document | N | Nothing | Balance stuck | D16 |
| Price refresh | EV drifts inside +/-5 | N | Nothing | none (house loses margin) | D15 |
| Shipment fulfil | Product sold out | Partial | ship:cancel at decayed value | Short-changed | D15 100% refund |
| Account deletion | Pending shipments | N | Silently canceled | Lost prize | D16 alert |
| Browser JS | Exception | N | Nothing | Broken screen | D13 browser error reports |

## Failure Modes Registry

```
  CODEPATH                 | FAILURE MODE                 | RESCUED? | TEST? | USER SEES?          | LOGGED?
  -------------------------|------------------------------|----------|-------|---------------------|--------
  refund/dispute webhook   | never arrives                | N        | N     | Silent              | N   CRITICAL GAP
  EV after reprice         | drifts inside +/-5 pts       | N        | N     | Silent              | N   CRITICAL GAP
  KYC webhook              | rejected / action_required   | N        | N     | Silent (stuck bal.) | Y   CRITICAL GAP
  account deletion         | cancels pending shipments    | N        | N     | Silent              | N   CRITICAL GAP
  shipment queue           | waits for days               | N        | N     | Silent              | N   CRITICAL GAP
  container                | overload, DOWN check hangs   | N        | N     | Site down           | N   CRITICAL GAP
  Resend sign-in send      | fails, code burned           | N        | N     | Silent (no email)   | N   CRITICAL GAP
  wallet quote             | 429, buttons vanish          | N        | N     | No Apple Pay        | Y
  payout                   | float short                  | partial  | Y     | Waits, no message   | Y
  Plaid/Venmo payout       | fails after transfer         | partial  | Y     | Waits               | Y
  card deposit             | same-day cash-out            | n/a      | N     | n/a (fraud loss)    | Y
  postgres                 | slow query, no timeout       | N        | N     | Hang                | N
  browser                  | JS exception                 | N        | N     | Broken screen       | N
  sold-out prize           | canceled at decayed value    | partial  | N     | Short-changed       | Y
```

Total 14 rows, **7 critical gaps** in production code today. All 7 have an approved fix (D7, D8,
D11, D15, D16). They stay open until those fixes ship.

---

## Diagrams

### 1. System architecture

```
  Player (Safari / Chrome / in-app browser)
      |
      v
  Cloudflare edge worker (apps/api/deploy/src/index.ts)
      |   edge cache: skips any request with a cookie (D8: cookie-less pack fetches)
      v
  ONE Durable Object  idFromName('api')
      |
      v
  ONE Container: Fastify (apps/api) ---- Neon Postgres (drizzle, statement_timeout 0 -> 10s D8)
      |            |              \
      |            |               `-- Resend (sign-in codes + ALL alerts; D7 splits the key)
      |            `-- Whop API (payments, payouts, transfers, KYC, permissions)
      `-- jobs: deposit-watch, WITHDRAWALS_NOT_PAID, reprice, (new) refund watch, stock check,
                SHIPMENTS_NOT_SENT, EV drift
```

### 2. Money data flow (with shadow paths)

```
  DEPOSIT
  card/ApplePay --> Whop checkout --> webhook payment.succeeded --> ledger credit --> balance
        |                 |                   |  (missing) --> deposit-watch 10 min --> ALERT
        |                 |                   `-- refund/chargeback webhook missing --> SILENT (D11)
        |                 `-- quote 429 --> wallet buttons vanish (D17)
        `-- (D4) balance marked "clearing" until Whop settles --> then withdrawable

  RIP
  balance --> purchase (idempotent) --> seeded draw --> item
        --> sell back (100% for 2 min, then decays) --> balance
        --> ship --> ops buys item --> ships  (sold out --> D15 100% refund)

  WITHDRAW
  balance --> (D4) first withdrawal? --> ops wd:approve
          --> bank:        Whop payout --------------------------> paid
          --> Plaid/Venmo: transfer to sub-account --> payout ---> paid
                              |                         `-- fail --> money in sub-account --> D12 wd:reclaim
                              `-- (D12) destination changed < 48h --> hold
          unpaid 30 min --> WITHDRAWALS_NOT_PAID ALERT
```

### 3. Withdrawal state machine (after D4/D12)

```
  requested --(first ever / destination changed <48h)--> awaiting_approval --wd:approve--> approved
  requested --(else)--> approved
  approved --claim--> sending --(bank)--> payout_created --webhook--> paid
                         |--(Plaid/Venmo)--> TRANSFER_STARTED --> payout_created --> paid
                         |                         `--payout refused--> reclaim --> refunded to balance
                         `--Whop refuses--> ALERT --> waiting | declined --> refunded to balance
  any state > 30 min unpaid --> WITHDRAWALS_NOT_PAID
```

### 4. Error flow

```
  provider error --> whopClient --> whopErrorAlerts (never capped, D11)
                          `--> classify by Whop error CODE (D11; never message words)
                                  |-- retryable --> retry with same idempotency key
                                  |-- player fix --> plain message to player
                                  `-- ours --> ALERT + hold money, never silent
  alert --> router (D11): money alerts immediate; noisy alerts batched into a digest
        --> separate Resend key from sign-in (D7) + SMS for DOWN (D8)
```

### 5. Deployment sequence (launch week)

```
  Mon-Wed: merge fixes to main --> tools/deploy/api.sh --> tools/deploy/web.sh
           (paycheck + live sign-ins on 4 browsers) --> LOOK: alert emails, ops wd:list, live pay sheet
  Wed:     real $10 Plaid, $10 Venmo, $10 Apple Pay --> check Whop payment/payout ids
  Thu:     rehearse flag:set / MODE; runbook dry run; uptime monitor live
  Fri:     FREEZE T-2h --> creator posts --> watch --> FREEZE ends T+4h
```

### 6. Rollback flowchart

```
  Problem after deploy?
    |-- web --> tools/deploy/web.sh rolls back on a failed live sign-in; else redeploy the previous main commit
    |-- API --> NEVER wrangler rollback --> fix forward on main --> tools/deploy/api.sh
    |-- Plaid/Venmo failing --> PAYOUT_LINKING=false (bank only)
    |-- a category misbehaving --> ops flag:set <category> off
    `-- money bleeding / site melting --> MODE kill switch (rehearsed, D13)
```

### Stale diagram audit

No ASCII diagrams exist in the files these fixes touch. WILDCARD.md:152 is a prose claim, not a
diagram, and it is stale: it says a person approves every withdrawal. D4 makes it true for first
withdrawals; reword it in that change.

---

## NOT in scope

**Declined by the user (not added to TODO.md):**
- D5 shipping fraud check: "C) Leave as is". Risk accepted: an attacker ships prizes bought with
  stolen cards.
- D6 legal gate (US-only flag, counsel, free-entry path): "C) Leave as is". Risk accepted: the
  processor or a state treats packs as gambling. Whop suspended the account for this once.

**Deferred (written to TODO.md, P2):**
- D18: privacy policy errors, Venmo vs the terms' "US bank account in your name", `/ops/run`
  exposure, Apple email trust, demo guard in core, GET /wallet inline Whop, collection page cache,
  session extension, sell-back booked as inventory, fairness commitment over values, deposit watch
  window of 2,000.

**Out of HOLD scope (not proposed):** multi-instance API, a free-entry sweepstakes path,
Tech/Golf/LEGO outside "Vault" (for `/plan-design-review`).

## What already exists

whopClient alerts, deposit-watch, WITHDRAWALS_NOT_PAID, the idempotent purchase, the odds solver,
`ops wd:approve`, `ops flag:set` and MODE, paycheck, the live sign-in deploy gate, PAYOUT_LINKING,
the 634-char token fake, and the 2-minute 100% buyback. Every approved fix extends one of these.

## Dream state delta

After this plan: one creator spike can land without fraud cash-outs, silent money, or a melted
container, and every money path has moved real money once. Still missing for the 12-month ideal:
a multi-instance API, counsel-reviewed terms and region policy (D6 declined), shipping fraud
controls (D5 declined), and proof that strangers come back.

---

## Implementation Tasks

Synthesized from this review's findings. Each task comes from an approved decision above. P1 blocks
the Friday post. Effort assumes features ~30x, bug fixes ~20x and tests ~50x faster with CC. Founder
tasks are marked (founder) and have no CC estimate.

- [ ] **T1 (P1, founder)**: Whop: pre-fund the float (D3)
  - Verify: Whop available balance covers the expected day-1 withdrawals
- [ ] **T2 (P1, human: ~3h / CC: ~10min)**: api: a payout short on float waits with a player message and one alert, not a flood (D3)
  - Files: apps/api/src/routes.ts, withdrawal job
  - Verify: test with the fake returning insufficient funds, then `ops wd:list`
- [ ] **T3 (P1, human: ~1d / CC: ~30min)**: api+web: deposits clear until Whop settles them; clearing money can't be withdrawn; the wallet shows "clearing" (D4)
  - Files: packages/core ledger, apps/api/src/routes.ts, apps/web/src/features/wallet
  - Verify: tests for deposit, then withdraw before and after settlement; paycheck (rule 4)
- [ ] **T4 (P1, human: ~4h / CC: ~15min)**: api: an account's first withdrawal waits for `ops wd:approve`, with player copy; update WILDCARD.md:152 (D4)
  - Verify: test; live `ops wd:list` shows the waiting row
- [ ] **T5 (P1, founder + CC ~10min)**: Resend: confirm the plan and rate limit; create a second key for alerts (D7)
- [ ] **T6 (P1, human: ~3h / CC: ~10min)**: api: alerts use the alert key; a failed sign-in send keeps the code and alerts (D7)
  - Verify: test with the Resend fake failing
- [ ] **T7 (P1, human: ~4h / CC: ~20min)**: api+web: Turnstile on email start and reset; lockout keyed by email+IP (D7)
  - Verify: tests; `tools/deploy/web.sh` live sign-ins pass on 4 browsers
- [ ] **T8 (P1, human: ~3h / CC: ~10min)**: web: prefetch only visible packs (prefetch.ts, PacksView.tsx:145) (D8)
- [ ] **T9 (P1, human: ~4h / CC: ~15min)**: api+edge: pack fetches go without cookies so the edge cache serves them (deploy/src/index.ts:262) (D8)
  - Verify: a `cf-cache-status: HIT` header on a signed-in shelf
- [ ] **T10 (P1, human: ~2h / CC: ~10min)**: api: 10s statement timeout; client 15s timeout plus a /me retry on 503 (D8)
- [ ] **T11 (P1, founder + CC ~20min)**: external uptime monitor with SMS; 5xx and p95 alerts; a timeout on the DOWN check; pin Neon compute (D8)
  - Verify: stop the container in a dry run and confirm the SMS arrives
- [ ] **T12 (P1, human: ~1d / CC: ~40min)**: web: landing headline + trust labels, sell-back promise by Rip and in How It Works, pack category/description, "Most likely" line, confirm the first rip and any over $50, fix the Add funds balance (D9)
  - Files: apps/web/src/features (landing, packs, rip, wallet)
  - Verify: e2e on 4 browsers; walk on iPhone
- [ ] **T13 (P1, human: ~4h / CC: ~15min)**: web+edge: per-pack OG previews; in-app browser "Open in Safari" banner (D9)
  - Verify: link preview in iMessage and Instagram DM
- [ ] **T14 (P1, human: ~4h / CC: ~15min)**: web: retail reveal: no multipliers or stamps (badges.tsx:11, DecisionPanel.tsx), "Worth $X, $Y more than the pack", "Done" primary, "1 in N" under 0.1%, value-based tier names (D10)
- [ ] **T15 (P1, human: ~4h / CC: ~20min)**: api: classify Whop errors by code, not message (whop.ts:1031/1033) (D11)
- [ ] **T16 (P1, human: ~4h / CC: ~20min)**: api: refund/dispute watch (reads both nested and top-level payment ids); `ops deposit:credit` and `deposit:restore` (D11)
- [ ] **T17 (P1, human: ~2h / CC: ~10min)**: api: one-at-a-time withdrawal check inside the transaction (D11)
- [ ] **T18 (P1, human: ~3h / CC: ~15min)**: api: alert router: digest for noise, Whop refusals never capped, WITHDRAWAL_REQUESTED off SMS (D11)
- [ ] **T19 (P1, human: ~30min / CC: ~5min)**: api+web: bump TERMS_VERSION so players re-accept (D11)
- [ ] **T20 (P1, founder + CC)**: one real $10 Plaid and one $10 Venmo withdrawal; check the Whop transfer and payout ids; if either fails, PAYOUT_LINKING=false before Friday (D12)
- [ ] **T21 (P1, human: ~4h / CC: ~20min)**: api: `ops wd:reclaim`; 48h hold after a destination change; alert when a destination is shared across accounts (D12)
- [ ] **T22 (P1, human: ~3h / CC: ~30min)**: ops: runbook; rehearse `flag:set`/MODE; fix the curl actor (D13)
- [ ] **T23 (P1, founder)**: enable Whop 2FA (required for payouts and transfers) (D13)
- [ ] **T24 (P1, human: ~4h / CC: ~20min)**: api+web: request ids in error responses, 4xx logged with user id, browser errors reported (D13)
- [ ] **T25 (P1, founder)**: deploy freeze T-2h to T+4h around the post (D13)
- [ ] **T26 (P1, human: ~1d / CC: ~30min)**: core+api: re-solve after any price change; >10 bp off target fails the solve; refuse EV >= 100%; alert at 50 bp drift (D15)
  - Files: packages/core/src/packs/pool.ts, solve.ts, pricing (pricing.ts:56-57)
  - Verify: property test over all live packs
- [ ] **T27 (P1, human: ~1d / CC: ~30min)**: api: scheduled stock check removes sold-out products; `ship:cancel --refund-value` pays 100% of the value at pull (D15)
- [ ] **T28 (P1, human: ~4h / CC: ~20min)**: api: ship email retailer link + spec (shipments.ts:213-215); KYC_REJECTED and action-required money alerts + Whop link for the player (kyc.ts:137-148, 248-264) (D16)
- [ ] **T29 (P2, human: ~4h / CC: ~20min)**: api: SHIPMENTS_NOT_SENT after 24h; player emails on ship and cancel; alert on deletion with pending shipments (D16)
- [ ] **T30 (P1, founder + CC)**: one real $10 Apple Pay deposit on an iPhone; record the real quote and payment shapes into the fake (rule 3) (D17)
- [ ] **T31 (P1, human: ~4h / CC: ~20min)**: web+api: one shared quote per amount; quiet card fallback on 429; set the quoteId cap from the real size (routes.ts:1124) (D17)
  - Verify: paycheck (rule 4); e2e wallet on 4 browsers
- [ ] **T32 (P2, human: ~1d / CC: ~30min)**: web+docs+tests: finish the Steady/Classic/Wild trim to one odds type (D14)
- [ ] **T33 (P1, CC)**: docs/gaps.md: list Plaid, Venmo, sub-account transfers, shipments and Apple/Google Pay as "not proven live" until T20/T30 pass (rule 5)

Not persisted as JSONL: `gstack-tasks` needs Bun. The markdown list above is the task record.

**Order for the week:** Mon T1, T5, T15-T19, T23. Tue T3, T4, T8-T11, T26. Wed T20, T30, T21,
T27, T28, T31. Thu T12-T14, T22, T24, T33, then deploy and look. Fri T25 and the post. T29 and
T32 after the post.

---

## Completion Summary

```
  +====================================================================+
  |            MEGA PLAN REVIEW — COMPLETION SUMMARY                   |
  +====================================================================+
  | Mode selected        | HOLD SCOPE                                  |
  | System Audit         | engine sound; edges silent; 1 container;    |
  |                      | shared Resend key; docs drift (WILDCARD:152)|
  | Step 0               | HOLD; full launch via creator (D2)          |
  | Section 1  (Arch)    | 4 issues found                              |
  | Section 2  (Errors)  | 17 error paths mapped, 9 GAPS               |
  | Section 3  (Security)| 9 issues found, 4 High severity             |
  | Section 4  (Data/UX) | 7 edge cases mapped, 6 unhandled            |
  | Section 5  (Quality) | 3 issues found                              |
  | Section 6  (Tests)   | Diagram produced, 5 gaps                    |
  | Section 7  (Perf)    | 4 issues found                              |
  | Section 8  (Observ)  | 9 gaps found                                |
  | Section 9  (Deploy)  | 4 risks flagged                             |
  | Section 10 (Future)  | Reversibility: 4/5, debt items: 13          |
  | Section 11 (Design)  | 10 issues                                   |
  +--------------------------------------------------------------------+
  | NOT in scope         | written (15 items)                          |
  | What already exists  | written                                     |
  | Dream state delta    | written                                     |
  | Error/rescue registry| 17 rows, 9 GAPS (all with approved fixes)   |
  | Failure modes        | 14 total, 7 CRITICAL GAPS                   |
  | TODOS.md updates     | 11 items written to TODO.md (D18)           |
  | Scope proposals      | 0 proposed, 0 accepted (HOLD)               |
  | CEO plan             | skipped by mode (HOLD)                      |
  | Outside voice        | codex: unavailable (not installed); native  |
  |                      | fallback disallowed by host                 |
  | Lake Score           | 13/15 recommendations chose complete option |
  | Diagrams produced    | 6 (arch, data flow, state, error, deploy,   |
  |                      | rollback)                                   |
  | Stale diagrams found | 0 (1 stale prose claim: WILDCARD.md:152)    |
  | Unresolved decisions | 0                                           |
  | Reality rows         | 7/7 rows (by hand; PLAN_REALITY needs Bun), |
  |                      | 2 unverified                                |
  +====================================================================+
```

### Unresolved Decisions

None. Every question (D2 to D18) was answered.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 1 (not yet logged) | ISSUES OPEN | mode: HOLD_SCOPE, 7 critical gaps (all with approved fixes, not yet built) |
| Outside Review | codex (`/codex review`) | Independent 2nd opinion | 0 | unavailable | codex not installed; native fallback disallowed by host; no completed external review |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 0 | not run | none |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | not run | none |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | not run | none |

- **OUTSIDE COVERAGE:** codex, outside-voice phase: unavailable (CLI not installed). The native
  subagent fallback was not allowed by this host. Six independent read-only auditors ran inside the
  review as a cross-check; they are native, not external coverage.
- **VERDICT:** no reviews CLEAR yet. CEO review has issues open until the 7 critical gaps ship;
  eng review required.

NO UNRESOLVED DECISIONS
