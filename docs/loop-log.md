# Launch-hardening loop

Started 2026-12-15 evening, for the creator post on Fri 2026-12-19. Each iteration takes one angle,
has a fresh reviewer (no earlier conclusions) look at it read-only, verifies every finding against the
code, fixes what matters with a test that fails without the fix, then ships through CI and the
guarded deploy scripts. Stops after two iterations in a row from different angles find nothing
material, or when every angle has been covered and re-checked.

Angles: money paths; sign-in and sessions; security and abuse; load and failure modes; mobile web
UX; accessibility; observability and alerts; data integrity and the ledger; deploy and rollback
safety; first-time player journey; legal and compliance copy; performance.

## Iteration 1: the review of today's release (d98d64d..074722d)

Findings (from the senior review of the day's commits, each checked against the code):
1. Fixed. The 15 s client read timeout cut off reads that wait on Whop (server: 20 s per Whop
   call, some reads make two in a row: the withdrawal fee, where withdrawals go, a pending ID
   check), so a slow Whop showed "Can't connect" and asked again. Now 15 s for the catalog and
   /me only, 45 s for other reads.
2. Fixed. Signed-in players now get edge copies of packs (up to 60 s old) and the API keeps its own
   10 s copy, never dropped on a reprice; "Back to pack" after PRICE_CHANGED / ODDS_CHANGED /
   PACK_UNAVAILABLE could show the same stale pack again. Now the API drops its copy of that pack
   on such a refusal (forgetCatalog) and the web asks for the catalog with the cookie (past the
   edge) for a minute. The edge-cache note that said signed-in players never get edge copies is
   corrected.
3. Fixed. Deploy guard: CI wait 45 -> 90 minutes (45 ran out today); the waiting line lost the CI
   link (an unfinished run's conclusion is "", which jq's `//` keeps); after the wait it now
   refuses if main moved on, instead of deploying the older commit.

Not fixed here (carried to their angles):
- Errors the Worker answers itself (503 busy, 429 rate limits) are not counted by API_ERRORS
  (observability angle).
- The load test ran without the Worker's per-IP limits, with fake payments, and without odds
  versions on purchases (load angle).
- No test that the catalog is asked again when /me changes catalogShared (sign-in angle).
- The Vault tab prefetches the first 6 packs overall, not the category on screen (performance).

Shipped: 59d8f0e (deploy: API, then web, through the guard; see below).

## Iteration 2: money paths

A fresh reviewer read the money paths (deposits, wallet pay, withdrawals, refunds, webhooks).
Each finding was checked against the code, the live Whop API (read-only) and Whop's docs:
1. Fixed (M10). Two withdrawals sent at once to the player's own Whop account both went through:
   the one-at-a-time check ran outside the transaction. Now checked under the per-player lock.
   Test: two in parallel make one (failed before the fix).
2. Fixed. A Whop webhook can carry a player sub-account's events (Whop's `child_resource_events`;
   our ID-check events already arrive that way), and nothing checked whose account a payment,
   refund or dispute was on: a player paying their own sub-account with their deposit's id in the
   metadata would have been credited. Now an event on any account but ours changes no balance and
   alerts (critical when it names a deposit). Real payments carry `account_id` (checked live on
   pay_dda0tItWnoRyl6). Disputes also read a top-level `payment_id` (M5, part).
3. Fixed. Whop answers the same Idempotency-Key with the same 4xx for 24 hours, even once the cause
   is gone (Whop's docs). A transfer into a sub-account refused outright kept its key, so it would
   have stayed refused for a day after the cause was fixed. Now the next try takes a new key, only
   after a definite refusal. The fake Whop now replays 4xx answers per key. Test failed before.
4. Fixed. A held player's withdrawal whose money already sits in their Whop sub-account (where they
   can reach it) now alerts ops at once (critical), with the steps, not 30 minutes later.
5. Fixed (M4, part). Idempotency answers are read by Whop's documented codes, not message words.
   Carried: the typed-in bank payout's "insufficient balance" is still read from the message
   (Whop documents no code for it and none has been seen live; both outcomes are safe).
6. Fixed (M1). Card deposits clear before they can be withdrawn: `deposits.clears_at` is Whop's
   `settlement_time_at` (a live Google Pay payment settled in about 4 days), else 5 days, never
   over 14. Held back: the larger of unplayed and clearing. The wallet says "$25.00 clears Wed,
   Dec 16". Tests: before and after settlement, no settlement time, the cap, older money beside a
   clearing deposit, a refund and a dispute while clearing.
7. Fixed (M8). TERMS_VERSION was 2026-11-21 while the terms page says December 13: players who
   accepted before never saw the Dec 13 terms. Now 2026-12-13; everyone is asked once more
   (buying and adding funds wait for it; selling, shipping and withdrawing don't).
8. Checked, nothing to fix: transfer list answers do carry metadata (seen live), so finding a
   withdrawal's transfer by metadata works.

Carried (not fixed in this iteration):
- A Plaid or Venmo payout reversed more than 7 days after it arrived is not watched
  (`payout-watch.ts` stops watching then). Whop's late returns are rare; the money comes back to
  the player's sub-account, not ours.
- `ops wd:reclaim` (M11): today ops move sub-account money back in Whop's dashboard and record it
  with `wd:returned`.
- Account deletion while money is clearing says "withdraw first", and the withdrawal says when it
  clears: not a dead end, but two steps.
- e2e: "the Vault tab: everything in one place" failed once on chromium-phone in the full run
  (23 s, the All chip not found) and passed 4 of 4 alone: flaky under load, not from this change.

Checks: lint, typecheck, unit tests (api 247, web 177, core 117), e2e 573 of 574 (the flake above).
Iteration 1 deployed 2026-12-15 ~20:00 ET: API deec5df3, web d7282245; pay check and sign-in on
four browsers passed before and after; health ready, no requested withdrawals, no Worker errors.

## Iteration 3: security and abuse

A fresh reviewer read auth, sessions, ops and jobs, rate limits, injection, IDOR, webhooks and the
web's headers. No auth bypass, IDOR or injection found (who-sees-what, sessions, ops secrets,
webhook signatures, SQL and the web were each checked and fine). Verified and fixed:
1. Fixed. A wallet (Apple Pay / Google Pay) quote wasn't tied to what it paid: the app could pay
   a $2,500 deposit with a $10 quote, and crediting checks only the deposit's subtotal. Quotes are
   now Whop's id signed (HMAC) with the amount and the player; paying takes only a quote made for
   that deposit's amount and that player. Stateless, survives restarts; the web and iOS apps treat
   the string as opaque. Test: a $10 quote, a bare id, a changed amount, a forged signature and
   another player's quote are all refused, and nothing reaches Whop.
2. Fixed. Anyone could use up the hour's alert texts (12) with wrong sign-in codes for made-up
   addresses (AUTH_CODES_LOCKED was critical, so texted). Now a warning: emailed, not texted.
3. Fixed. Starting an ID check (each can open a new check at Whop) and asking for a withdrawal
   (asks Whop for the fee before the balance check) had no per-player limit. Now 20 and 30 per
   15 minutes. Test: the 21st and 31st are refused.
4. Fixed. Resend refuses an Idempotency-Key over 256 characters and ours held the whole address
   (up to 254) plus the subject: every sign-in email to a long address would fail. Now a hash.
5. Fixed. The Worker picked its per-IP limit from the raw path, so /auth/email/%73tart (which the
   API routes to /auth/email/start) counted against the general limit. Now the decoded path.
6. Fixed. Whoever controls the inbox could reset the password and add a first bank or Venmo with
   no email to the player. Now both send one (the first destination has no 48-hour wait, as planned).

Carried (tracked in the plan): sign-in email bombing and the per-address code budget that lets
someone keep a chosen person (say, the creator) from getting codes (S2 Turnstile, S3); Apple
sign-in joining an existing account by email (S5); demo logins can be guessed (play money only).

Checks: lint 0, typecheck 0, API 251, Worker limits 2, e2e 574 passed (0 failed). Commit c8c0ae3; to
be pushed once iteration 2's deploy is done (the deploy guard refuses if main moves while it waits).

## Needs Akash
- Expected peak traffic for Friday, for the load bar (3x peak).
- Real-money checks only you can do: Robby's Plaid retry, a $10 Apple Pay deposit, a $10 Venmo
  withdrawal; then check the alert mailbox after deploys.
- The clearing wait's fallback when Whop gives no settlement time: 5 days (cap 14). Say if you
  want another number.
- Live check after the deploy: make a small card deposit and see "clears" with a date in the wallet.
- After iteration 3's deploy: one real Apple Pay or Google Pay deposit, to see a signed quote pay.
