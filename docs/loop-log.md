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

## Needs Akash
- Commit `docs/launch-plan.md`? (now committed with this log, as the loop keeps it current)
- Expected peak traffic for Friday, for the load bar (3x peak).
- Real-money checks only you can do: Robby's Plaid retry, a $10 Apple Pay deposit, a $10 Venmo
  withdrawal; then check the alert mailbox after deploys.
