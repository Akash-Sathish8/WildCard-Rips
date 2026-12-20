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

## Iteration 4: observability and alerts (2026-12-15)

A fresh reviewer asked of every failure: does a person hear it, promptly, once? 10 findings plus
4 lower; each checked against the code. Fixed (each with a test that fails without it):
1. Fixed. The hourly cap on routine alert emails could hold back Whop's refusals (`WHOP_REFUSED`,
   `WHOP_ERROR`, `WHOP_NO_ANSWER` were "routine" warnings), against CLAUDE.md rule 1, and money
   and critical sends counted toward the cap, so a busy money hour silenced everything routine
   after it. Now Whop's and the browser's pay reports always go out, and only routine sends count.
2. Fixed. `WITHDRAWAL_REQUESTED` was texted for every withdrawal: 12 in an hour used up the texts
   and a real critical alert got only "paused". Now emailed only.
3. Fixed. A Whop webhook failing its signature check (a rotated secret) answered 401 silently;
   deposits then waited for the 10-minute watch. Now ops hear it, at most hourly.
4. Fixed. Wallet pay turned every error into "didn't go through", so an answer we can't read or
   our own bug was silent. Whop's refusals are still told by whopClient; anything else alerts
   (`DEPOSIT_WALLET_PAY_FAILED`). The player's message is unchanged.
5. Fixed. Sent payouts that can't be read were only logged; bounces and late payouts would go
   unseen. Three ticks running now alerts (`WITHDRAWAL_WATCH_FAILING`), then hourly.
6. Fixed. The pricing part of the jobs tick (resuming paused packs) wasn't a `step`, so its
   failures never reached `JOBS_FAILING`. (server.ts, no unit test: the tick isn't built in tests.)
7. Fixed (S1, part). A sign-in email that can't be sent was a 503 and a log line. Now a critical
   alert, at most every 15 minutes.
8. Fixed (O4). A screen that crashed in a player's browser was only in its console. Now reported
   (`WEB_CRASH`, one per kind of crash a day, within the browser reports' 6 an hour).

Carried:
- Every alert, every text and the Worker's DOWN email go through the one Resend key that also
  sends sign-in codes. If Resend is down or the key is revoked, nobody is told (Needs Akash: a
  second channel).
- M6 digest: a burst of one money code (say, the webhook down: one critical per deposit) is still
  one email each. Never dropped; a digest would be kinder to the mailbox and to Resend's quota.
- Worker 503s (container unreachable) and 429s aren't counted or alerted; restarts aren't told.
  For the load angle.
- Per-route failure rates (email sign-in failing 100% in a quiet minute stays under the 5% API-wide
  bar); Apple/Google sign-in failures don't log their cause.
- Unsure, for the load angle: the 5-minute rebalance locks every pack before checking if it is
  paused (`rebalance.ts:156`); under heavy rips a lock timeout alerts per pack.
- Lower: the DOWN alarm sends no "back up"; frozen mode skips the uptime check; `/health/ready` only
  runs `select 1`; whether the carrier's email-to-text gateway still delivers (the H4 drill shows it).

Checks: lint 0, typecheck 0, API 255, web 178, core 117, e2e 574 passed (0 failed). Commit 9ed488d.

## Iteration 5: load and failure modes (2026-12-15)

A fresh reviewer asked what a few thousand arrivals in ten minutes, a slow or restarting database,
and a slow or limiting Whop or Resend would break. 7 findings plus 2 smaller; each checked against
the code (the live database was checked read-only: it is on Neon's pooler, and the app role has
no statement_timeout). Fixed (each with a test that fails without it):
1. Fixed. Reads outside a transaction had no time limit in production: behind the pooler the
   timeouts are set per transaction, and postgres.js queues reads without one. A slow or cold
   database would pile reads (the session lookup on every request) onto all 40 connections. Now
   bounded at 20 s, waiting included, and the statement is cancelled.
2. Fixed. A dropped or refused database connection (a Neon restart, a cold start) answered 500
   "Something went wrong"; the app only retries a 503. Now 503 Busy, like a busy database.
3. Fixed. The Durable Object in front of the API ran the start-and-health check before every
   request (a /health round trip each, with a 1 s timeout that a GC pause could trip, holding every
   request behind it). Now once, and again only after a forward fails or the container stops.
4. Fixed. Every visitor on a stale catalog copy started its own refresh: with the API slow, one API
   call per visitor. Now one per copy at a time; and when the API fails, a copy up to 10 minutes
   old is shown instead of an error page (nothing can be bought on it).
5. Fixed. Sign-in emails: Resend allows 10 requests a second per team (its docs), shared with every
   alert. A burst failed at once with "couldn't send", each tap wrote a new code, and the sixth tap
   said "too many codes" even after Resend recovered. Now every call to Resend is paced (8 a
   second, `RESEND_PER_SECOND`), a burst waits up to 6 s for its turn, a 429 is retried after
   Resend's retry-after with jitter, and a code never sent doesn't count toward the five.
6. Fixed (money). The 100% sell-back was judged when the sale committed, not when the player
   tapped: waiting for a connection, busy-retries or a deploy could turn a tap at 1:55 into a
   refusal. An offer live up to 15 s before the sale is honoured now.
7. Fixed. Whop rate limiting (429; 600 a minute per operation for the whole business) answered 500.
   Now 503 Busy.

Carried:
- Apple Pay / Google Pay: after a 20 s Whop timeout the player is told it didn't go through; a
  second tap with a new token can charge again (refunded by `DEPOSIT_PAID_TWICE`, but seen twice).
  Better: "checking your payment" and poll the deposit.
- M14: the deposit sheet and the wallet button each ask Whop for a quote per amount change; 150
  players on the pay sheet in a minute can reach Whop's 600.
- Per request, a pack read and a rip re-read the compliance tables 2 to 4 times, and a rip reloads
  the whole pool under the pack's lock: a 10 s in-process cache would help.
- R5 (load test) ran with console email and a fake Whop: re-run with fakes that enforce Resend's
  and Whop's 429s.
Checked and fine: no hot ledger rows (house accounts have no stored balance), no network call inside
a money transaction, withdrawals survive a restart mid-send, in-memory maps are bounded.

Checks: lint 0, typecheck 0, API 262, web 178, core 118, db 12, e2e 574 passed (0 failed). Commit 9f4c9e9.


## Iteration 6: data integrity and the ledger (2026-12-15)

A fresh reviewer asked whether money or items can be created, lost, counted twice or stuck. The
ledger's own rules hold, enforced by the database: every transaction balances (checked at commit),
balances move only by trigger, entries can't be edited, no player goes below zero, money is integer
cents, and one item can't have two live pulls. 8 findings; each checked. Fixed (each with a test that
fails without it):
1. Fixed (money). Whop retries a missed `payment.succeeded` for days, and the event carries the
   payment as it was when paid. If the first delivery was missed (a deploy) and ops refunded the
   player meanwhile, the retry credited the deposit too: the player kept both. Now Whop is asked
   whether any of the payment was refunded before it is credited; if so the deposit is closed, ops
   get one critical alert (`DEPOSIT_REFUNDED_BEFORE_CREDIT`), and later retries are quiet.
2. Fixed (money). The 48-hour wait on a replaced bank or Venmo could be skipped: the change time was
   written after the destination, and withdrawals read it from the session's copy. A withdrawal in
   between paid the new destination at once. Now the time is written first (put back if saving
   fails), and withdrawals read it from the database after the destination.

Carried:
- The daily ledger check only checks the ledger against itself: no cross-check that pending
  withdrawals equal requested ones, each credited deposit has one posting, a sold pull has its
  buyback posting, or that the books match Whop's balance.
- A ledger key reused with different lines replays the old posting silently. Not changed: the
  dispute path relies on a replay with nothing left to reverse, so a strict check would make Whop's
  redeliveries fail.
- M9 (`ops deposit:restore`): a won dispute leaves the deposit reversed and the player on hold, with
  no command to undo it. Hand SQL until then.
- Demo play money posts to the same house accounts as real money (tagged `demo` only); turning
  `demo_account` off makes a play balance ordinary (the ID check still guards withdrawal).
- M19: sold-back items sit in inventory at the offer price and in no pool; inventory and profit
  will read high from day one.
- M16: a partial refund reverses Whop's amount including tax against a deposit credited without it.
- Deleting an account with money still clearing says "withdraw first" for money that can't go yet
  (it waits; nothing is lost).

Checks: lint 0, typecheck 0, API 264, web 178, core 118, db 15, e2e 574 passed (0 failed). Commit cb6f77d.

## Deploy note: iterations 3 and 4 (2026-12-15 evening)

The API for 8b99d80 went live (version 83c6ef4a; health 200, `ops wd:list` empty, no errors or 5xx
in the Worker logs). The web deploy went out, failed the after-deploy sign-in check on Android
Chrome, and rolled itself back; the retry was stopped by the before-deploy check, again on Android.
Both ran while the full e2e suite was running on the same machine, which slowed the emulated Pixel
past its 20 s waits. With nothing else running the new build passed the Android check 3 times in a
row and the live site 2 of 2. Rule from now on: no e2e or other heavy job during a deploy.

## Deploy note: iterations 3 to 6 are live (2026-12-15, 22:04 ET)

b0fea10 deployed: API 1c18e26e, web 150b2bea. All four browsers passed the sign-in check before and
after. Health 200, `ops wd:list` empty, no errors or 5xx in the Worker logs. The third web attempt
before this (8b99d80) was refused by one iPhone page error, "The provided value is non-finite",
not seen again in ~40 iPhone runs; the check now prints where a page error threw, so the next one
can be traced.

## Iteration 7: sign-in and sessions (2026-12-15)

A fresh reviewer asked how sign-in, sessions and their edges hold up for a wave of new players,
many arriving inside Instagram or TikTok. No quick takeover and nothing that stops sign-in on
Friday. 9 findings; each checked. Fixed (each with a test that fails without it):
1. Fixed. A browser that doesn't keep the session cookie (cookies blocked, an in-app browser, a
   Safari change like 2026-12-13) signed in, showed the app for a moment, then went back to Sign in
   without a word, and nobody heard. Now the sign-in asks /me before the sheet closes: if the
   session didn't stick, the sheet says "Couldn't keep you signed in. Allow cookies, or open this
   in Safari or Chrome." and ops get `WEB_SIGNIN_NOT_KEPT` (once a day per browser family).
2. Fixed (privacy). Forgot password answered later for an address with an account (it waited on
   the email), or "couldn't send" during a Resend problem, so timing it told whether an address
   gambles here. Now the answer never waits on the email; a failed send is logged, alerts
   (`EMAIL_UNAVAILABLE`) and doesn't count toward the five codes.
3. Fixed (security). Sign in with Apple joined an existing account on any email domain. An Apple
   ID made with an address someone once controlled (a recycled work address) could open the
   account its owner made later. Now only for Apple's own addresses (iCloud, Hide My Email), as
   Google is only for Gmail and Workspace; others are told to sign in the way they did before.
4. Fixed. Five wrong passwords (each spends a sign-in code) also refused "Forgot password?" for
   15 minutes: a dead end. Each now has its own five.
5. Fixed. In read-only mode the Worker refused Sign out, and the app showed signed out anyway: on
   a shared phone the next person was signed back in. Sign out now goes through in read-only.
6. Fixed. Threads, LINE and WeChat weren't recognised as in-app browsers: Apple and Google were
   offered there and fail. Email is offered, as in Instagram and TikTok.

Dropped: Safari capping the cookie at 7 days because the site and the API sit on different IPv6
prefixes. Both names resolve to the same addresses now.

Carried:
- No "sign out other devices" and no list of sessions; a password reset ends them all (works for
  Apple-only accounts too).
- No email when a new sign-in method (Apple, Google) is added to an account.
- Apple- or Google-only accounts have only the 6-digit code as a factor (20 guesses a day per
  address, owner emailed each code); Turnstile (S2) would cut it further.

Checks: lint 0, typecheck 0, API 270, web 180, core 118, db 15, e2e 578 passed (0 failed).

## Iteration 8: mobile web UX on iPhone Safari and Android Chrome (2026-12-15)

A fresh reviewer read every screen as a first-time player on a phone (inputs and keyboards, the
notch and home indicator, sheets, Back, dead ends, copy). 8 findings and 2 unsure; each checked.
Fixed (each with a test that fails without it):
1. Fixed (money). Apple Pay / Google Pay in "Add funds" or "Add funds and rip": while the payment
   went through, the sheet showed nothing but greyed-out buttons, and closing it (tap outside,
   swipe down, Back) dropped the deposit: the pack still said "Balance too low" until the app was
   reopened, inviting a second payment. Now the sheet says "Adding your funds…", and a deposit
   still in flight when the sheet closes is handed to the app's own watch, so the balance updates.
2. Fixed. The code screen had no way to get another code: only "Change email", which also cleared
   the password. On launch day some codes will land in spam or late. Now "Send a new code" sends
   another (the newest works) and says "New code sent. Check spam too."
3. Fixed (trust). Withdraw said "Sell-backs can be withdrawn right away" while card money was
   still clearing; after ripping and selling back, the player was told to wait for the card to
   clear. The promise is now made only when nothing is clearing.
4. Fixed. Typing a Venmo @username kept "Save Venmo" grey with no reason. Now: "Use the phone
   number or email on your Venmo, not your @username."
5. Fixed (money rule 1). A closed Apple Pay / Google Pay sheet was recognised by the word "cancel"
   anywhere in an error, so a refusal like "card canceled" did nothing and wasn't reported. Now
   only Whop's documented code (`payment_request_cancelled`) or an AbortError counts as a close.
6. Fixed. Whop's checkout step in the tall sheet had no bottom padding: its Pay button sat on the
   iPhone home indicator, where a swipe switches apps.

Carried:
- Sheets close on a tap outside, a swipe or Back even mid-request (Withdraw, Ship). Nothing is
  lost (the request finishes; the deposit case is fixed above), but the player misses "On its
  way". A `busy` sheet that ignores those is a change to every sheet: after Friday.
- Share from the rip result draws the card before calling the share sheet; Safari may refuse the
  share once the tap is that old, and the icon-only button shows no message. Needs a real iPhone.
- ID check inside Instagram/TikTok: Whop's page may not get the camera and nothing brings the
  player back (W7 covers the pay sheet only). Needs a real phone.
- Closing the rip on slow 3G before the purchase lands may not show "your item is waiting".
- Minor: Withdraw greyed out with no reason when the wallet fails to load; clearing Other amount
  leaves the old amount; the Provable Odds chip on the result is ~28px tall.

Checks: lint 0, typecheck 0, all unit tests, e2e 588 passed (0 failed), pay check passed.

## Deploy note: iteration 7 is live (2026-12-15, 23:25 ET)

API 122b77ea went live first (health 200, `ops wd:list` empty, no errors or 5xx). The first web
deploy (d2bfccb8) passed every check before it, then failed the after-deploy check on Mac Safari
with "ResizeObserver loop completed with undelivered notifications" and rolled itself back. That
notice is the browser saying a resize callback ran late, not an error in our code; the check now
ignores exactly that message (2b040fc). The redeploy (web e424548c) passed all four browsers
before and after. Health 200, `ops wd:list` empty, no errors or 5xx in the Worker logs.

## Iteration 9: first-time player journey (2026-12-15)

A fresh reviewer walked a creator's follower from the link to their first rip and back: landing,
sign-up, state and 18+, Add funds, paying, the rip, selling back, the wallet. 11 findings; each
checked. Fixed (1, 3, 4 and 6 each with a test that fails without it; 2, 5 and 7 are copy):
1. Fixed. Wallet's "Add funds" (and `/wallet?sheet=deposit`) opened the payment before the state
   and 18+ step, which the packs ask first; a player in a state we don't serve could pay and then
   find nothing to rip. Now Add funds asks "Before you rip" first, like the packs.
2. Fixed. Inside Instagram or TikTok the "open in your browser" hint didn't say to sign in again
   there: "…(tap ••• then Open in browser), then sign in with the same email."
3. Fixed (money, trust). "Add funds and rip" said "Pay $20.00" before the tax quote arrived, then
   charged more once tax was added. Until the quote is in it says "Pay $20.00 + tax".
4. Fixed. "Try again" after a declined card (3-D Secure) on a pack sent the player to the wallet,
   losing the pack. Now it reopens that pack's pay sheet.
5. Fixed. "Your balance updates when the payment clears" sat next to a wallet line saying a card
   payment "clears" in days, so a player read it as days without funds. The balance updates in a
   minute or two; the copy now says so.
6. Fixed. The creator's pack link opened from a state we don't serve said "Pack not found". It
   now says "No packs in your area yet", as the packs page does.
7. Fixed. The ID check prompt now says "Have your photo ID ready."

Carried:
- Profile shows the ID check as "In review" for an account that hasn't started it (an API
  change).
- A Whop checkout that ends in another tab or browser lands on the wallet without "Adding your
  funds…"; the balance appears on the next refresh.
- The clearing line on Withdraw can promise more than ripping unlocks when part of a deposit is
  already used.
- `docs/gaps.md` says deposits are tax-inclusive since 12/10; the pay sheet adds tax on top.
  Which is right is a money question for Akash.

Checks: as iteration 8 (one run for both). The first e2e run timed out on every WebKit test: the
Mac's display had gone to sleep, and headless WebKit stops drawing then (a bare test page failed
the same way). With the display kept awake (`caffeinate -d -i -u`) it passed. Overnight deploys
need the same, since web.sh signs in through WebKit.

## Deploy note: iterations 8 and 9 are live (2026-12-16, 00:41 ET)

a30aaaa deployed (web only): 7339f4e2. All four browsers passed before and after; the deploy ran
with the display kept awake. Health 200, `ops wd:list` empty, no errors or 5xx in the Worker logs.

## Iteration 10: accessibility (2026-12-16)

A fresh reviewer read the money and sign-in screens and the rip as a VoiceOver/TalkBack, keyboard,
large-text and reduced-motion player. Already fine: zoom allowed, reduced motion honoured, sign-in
fields labelled, Escape and focus return on every sheet, error and hint contrast over 5:1.
9 findings; each checked. Fixed (1 to 3 each with a test that fails without it):
1. Fixed. The reveal was never read out: "Vault open. <item>, <rarity>" was a live region inside
   the vault's `role="img"`, and screen readers skip everything inside an image. A blind player
   paid, heard "Opening <pack>", then silence while the 2-minute sell-back clock ran.
2. Fixed. After Sell back, Keep or Ship the tapped button vanished and focus fell to the page:
   nothing said whether the money moved. Focus now lands on "Sold back for $X" (or "In your
   collection", "On its way soon"), which is read out.
3. Fixed. "Balance" was an `aria-label` on a plain span, which screen readers ignore: the pill
   read as a bare "$12.00". It is now hidden text, read as "Balance $12.00".
4. Fixed (small). The Add funds amount was a live region, so typing "125" read three amounts;
   the summary below already says it. "Processing…" after a wallet payment is now announced.

Carried (not blocking a sighted or screen-reader player from finishing; after Friday):
- Steps inside a sheet (amount → card form, Withdraw's amount → choice → form) don't move focus
  to the new step.
- A greyed money button doesn't say why to a screen reader ("More than you can withdraw" isn't
  tied to the field).
- The rip's S / K / P keys act without a modifier on desktop (WCAG 2.1.4). Selling back in the
  window pays full price, so nothing is lost, but it is an unasked action.
- Busy buttons use `disabled`, which can drop keyboard focus.
- A deposit credited later isn't announced (an app-level announcer).
- `text-size-adjust: 100%` may block text scaling on older Android Chrome: needs a device.

Checks: lint 0, typecheck 0, web 190, e2e 588 passed (0 failed).

## Deploy note: iteration 10 held by CI (2026-12-16, 01:20 ET)

The web deploy for 3306596 refused to start: CI's e2e had failed (the Vault race in iteration 11,
item 4). Nothing went out; it ships with iteration 11.

## Iteration 11: performance on a phone (2026-12-16)

A fresh reviewer measured what a phone visitor from the creator's link waits on: source, plus
plain curl against the live site and API (no load). Already fine: hashed assets immutable,
index.html revalidated, brotli over HTTP/3, the catalog an edge HIT (16 KB), WebP photos, fonts
swap, 123 KB gzip of entry JS, no service worker, the vault's WebGL capped and idle when still.
7 findings; each checked. Fixed (each with a test that fails without it):
1. Fixed (the big one). Nothing showed until GET /me answered, and with no cookie that still went
   to the API's one container: during an API deploy or overload a first-time visitor got
   "Something went wrong" instead of the shop, and every visitor spent the container. A GET /me
   with no session cookie and no Authorization header is now answered at the edge with the API's
   own 401 (same body, no-store, CORS for our origins); anything that might be signed in still
   goes to the API.
2. Fixed. Two seconds after the shelf showed, ~28 product photos (1.2 MB) for other shelves
   downloaded whatever the connection, competing with the pack on screen. Skipped on Data Saver
   or 3G and slower (Chrome and Android report it; Safari doesn't, and warms as before).
3. Fixed. A tab left open across two deploys showed the error screen on its next screen: the
   "reload once for a new build" flag was never cleared. It may reload again after 10 minutes,
   still never in a loop.

4. Fixed (found by CI, not the reviewer). Iteration 10's deploy was refused: CI's e2e failed
   "the Vault tab" twice on desktop Chrome, with a blank page under the Vault switch. Real, and
   older than iteration 10: Vault → For Him → Vault quickly on a slow device (here after opening a
   pack and coming back) let the Vault's fade-out end just as it returned and remove it, and the
   stage was left empty: a blank Packs page until another tap. Reproduced locally at 6x CPU (4 in
   6 runs); the on-screen shelf can no longer be removed, and an empty stage puts it back. A new
   e2e test (Chromium, 6x CPU, three rounds) fails 3 of 3 without the fix.

Dropped: "the wallet button pushes Add $X down under the thumb". The buttons are pinned to the
sheet's bottom, so the wallet button appears above and the main one stays put (it becomes "Pay by
card", which is what it did anyway).

Carried (after Friday):
- A shared pack link waits for the whole catalog, then the pack's details (two requests in a row,
  both edge-cached: ~100 ms each on a hit, ~500 ms on a miss).
- Tapping Rip starts ~770 KB of sounds alongside the purchase (the WAV is uncompressed).
- The pack page's first load carries the rip, vault and deposit code (~47 KB gzip).
- Each web deploy drops the old build's files; an open tab reloads once when it next needs one.

Checks: lint 0, typecheck 0, API 273, web 193, core 118, db 15, e2e 590 passed (0 failed).

## Deploy note: iterations 10 and 11 are live (2026-12-16, 02:30 ET)

709a8d1: API 35ee0b36, then web 59745dda. The first web attempt refused itself: the before-deploy
sign-in check failed once on iPhone Safari ("Sign in" never showed on the signed-out page), right
after the API deploy finished. Not reproduced: the live site (old web, new API) passed all four
browsers, the same build passed the before-deploy check twice on its own, and the Worker logs had
no errors or 5xx in that window. The deploy was run again with every check in place and passed
all four browsers before and after. If it happens again, it gets a real look, not a rerun.
After: health 200, `ops wd:list` empty, no errors or 5xx; GET /me with no cookie is now answered
at the edge (401 in ~75 ms, the API's own body and CORS).

## Iteration 12: legal and compliance copy (2026-12-16)

A fresh reviewer read every player-facing word against the Terms, Privacy, Help and the emails
(live pages match the repo). Consistent already: 18+ and state wording everywhere, 2-minute 100%
sell-back, $9.99 shipping, $10 minimums, tax and total before paying, odds before buying, no
"guaranteed"/"risk-free"/gambling words, deletion copy, sign-in emails, demo money labelled.
10 findings; each checked. Fixed now (copy only; the email with a test that fails without it):
1. Fixed (security email). "Withdrawals from your Wildcard account now go to: X" was sent for a
   replaced destination that waits 48 hours. It now says "will go to X from Thu, Dec 17, 2:15 PM
   ET. If this wasn't you, write to support@ripwildcard.com before then": the date is the window
   a player whose account was taken over has to stop it.
2. Fixed (rule 5). Venmo: "Usually arrives within a day" is not proven (no real Venmo payout
   yet). Now "Arrival time depends on Venmo." until one is.
3. Fixed. "Sell it back any time" at the 2-minute decision read as full value later. Now "Sell it
   back later, at a lower offer." (Keep tile: "Sell back later").
4. Fixed. The pull proof said "the odds you picked (Steady, Classic or Wild)" and the desktop rip
   said "Classic odds": web players never pick. Now "the odds shown on the pack".
5. Fixed. Help (support.html) said withdrawals go only to a bank: now bank or Venmo, the fee shown
   before confirming, banks 1 to 5 business days.
6. Fixed (facts). Privacy now names Plaid, Venmo and Neon (the database left Cloudflare on 12/11),
   says Resend sends all our emails, and is dated December 16.

For Akash (judgment calls or the Terms, which need a new TERMS_VERSION and re-acceptance):
- Terms: withdrawals by bank or Venmo, the fee shown before confirming, banks 1 to 5 business days
  (terms.html:51 says bank only, no fees); and "90% until 24 hours after the pull, then 80%"
  (terms.html:39 reads as 24 hours after the first 2 minutes). Then bump TERMS_VERSION.
- At deposit, say added funds can't be withdrawn until used on packs ("Funds are for packs.");
  and "Rip $X more to unlock withdrawals" reads like a wagering requirement. Wording is yours.
- One responsible-play line in Help ("Want a break? Email support and we'll pause your account").
- The company's exact legal name and address in the Terms (the Wilmington address is a registered
  agent's), and "Payments are processed by Whop" plus how the charge shows on a card statement.
- Privacy: name, birthday and address are no longer entered "during setup"; and check that
  shipment addresses kept after deletion match "nothing in them that identifies you".

Checked and dropped: "no third-party analytics" is true (the live page loads no beacon; the CSP
only allows one).

Checks: lint 0, typecheck 0, API 273, web 193, core 118, db 15, e2e 590 passed (0 failed).

## Deploy note: iteration 12 is live (2026-12-16, 02:58 ET)

3315c3b: API 9bb46ad9, web 40cb39f3. Pay check passed; sign-in passed on iPhone Safari, Mac
Safari, Android Chrome and Desktop Chrome, on the build and live. After: health, ready, packs,
site 200; signed-out /me 401 at the edge; /privacy dated December 16 and /support says 1 to 5
business days; ops wd:list empty; Workers logs: 0 errors, 0 5xx in the 30 minutes after.

## Iteration 13: deploy and rollback safety (2026-12-16)

A fresh reviewer read the deploy scripts, the guard, the Worker's container start and stop, the
edge copies and the maintenance switch. 8 findings; each checked against the code. Fixed now, each
with a test that fails without it:
1. Fixed. tools/deploy/web.sh rolled the site back only when the live sign-in check failed. A
   failed redirect deploy, a site that never answered 200, or live security headers that differ
   from what the pay check passed (the 2026-12-11 Google Pay failure) stopped the script with the
   new version still live. Every check after the deploy now rolls back, then re-checks sign-in on
   the version put back (apps/web/test/deploy-rollback.test.ts runs web.sh with stubbed tools;
   3 of its cases fail on the old script).
2. Fixed. During an API restart (every API deploy; migrations, then listening), a visitor whose
   edge copy of a catalog page was over a minute old waited for the whole start: a blank page
   for tens of seconds. The edge now waits 3 s, then serves the copy (up to 10 minutes old) and
   lets the API's answer replace it when it comes. Nothing can be bought from a copy; purchases
   are checked against live prices as always.
3. Documented. The manual web rollback (web only, never the API) is in web.sh's header.

Checked and left:
- The maintenance switch blocks /ops/run in readonly and closed. Deliberate: readonly held every
  write during the database move, and an ops write then would have been lost.
- No check that every secret is set before an API deploy; a branch override that is all or
  nothing; the old container is destroyed rather than asked to stop (in-flight writes are
  transactions, payouts are claimed and idempotent); /health/ready doesn't report the version.
  Real but small, and none harms a player before Friday. After launch.

Checks: lint 0, typecheck 0, API 274, web 198, e2e 590 passed (0 failed).

## Iteration 14: money paths, re-checked (2026-12-16)

The second pass over the angles starts with money. A fresh reviewer traced deposits, wallet pay,
crediting, buys, sell-backs, withdrawals (bank, Plaid, Venmo), refunds and webhooks. Sound, by its
reading and mine: a deposit is credited once (claimed payment id, row lock, ledger key) whatever
order or how often webhooks come; a second payment on one deposit is refunded with an alert; no
balance goes negative (reversals become money owed); no payout goes twice (claim, Whop lookup that
fails closed); bounces return money once; every unmoved-money case alerts. 3 findings:
1. Fixed. Deleting an account worked out "withdrawable" without card money still clearing or money
   owed. A player who deposited by card, played it through and sold back was told "Withdraw your
   balance first", and the withdrawal refused it for up to 5 days: a circle. Deletion now uses the
   withdrawal's own rules (withdrawableNowAndLater) and says "Your $25.00 can be withdrawn from
   Sat, Dec 19. Withdraw it, then delete your account." (API test fails without it.)
2. Left, for Akash (rule 1). The typed-in bank payout reads Whop's words ("insufficient",
   "balance") to tell "wait for funds" from "refused". Whop documents no code for it (POST /payouts:
   400 "for example insufficient balance"; checked 2026-12-16), so codes alone would bounce every
   real shortfall back to its player. Both outcomes already alert (WHOP_REFUSED at once,
   WITHDRAWALS_NOT_PAID at 30 minutes). Ask Whop support for the code, or capture one, then match it.
3. Carried. Wallet pay answered "pending" is treated as paid; if Whop later fails it, the deposit
   stays pending ("Processing") and the app stops watching after 2 minutes without saying it
   failed. No money moves and a new tap makes a new deposit. Rare for a device-authenticated wallet
   payment, and the fix touches deposit states before launch: after Friday, or sooner if seen.

Checks: lint 0, typecheck 0, API 275, core 118, web 199, e2e 590 passed (0 failed).

## Iteration 15: sign-in and sessions, re-checked (2026-12-16)

A fresh reviewer read sign-in, codes, cookies, sign out, expiry, limits and both Workers, with
Friday's audience in mind (phones, Instagram and TikTok in-app browsers, older iOS). Sound: the
`__Host-` cookie (Secure, HttpOnly, Lax, no Domain) is same-site across ripwildcard.com and the
API, so it goes with requests in Safari and in-app browsers; writes need our origin; the web
Worker never touches API traffic; a cookie that doesn't stick is caught and reported; only real
401s sign a player out; personal data leaves the screen when the user changes. 5 findings:
1. Fixed. Sign out ignored a failed request and showed "signed out" while the HttpOnly cookie
   still worked: on a weak signal (or in maintenance mode "closed", which refused it), the next
   person on a shared phone was signed in as the last one. Sign out now tries three times and only
   clears the screen once the server confirms; otherwise "Couldn't sign out. Check your
   connection and try again." "Sign in again" flows still clear at once (the new sign-in replaces
   the cookie). "closed" lets Sign out through, like "readonly". (e2e fails without it.)
2. Fixed. After "Send a new code", only the newest code was checked: the first email's code
   (slow mail in the launch rush, or iOS filling it in) was refused, and each retype spent the new
   code's tries until it died too. The newest two live codes are now accepted, on the same budget
   of 5 tries, and signing in uses up both. (API test fails without it.)
3. Carried. A reload on the password-reset code step goes back to the start (sign-in's code step
   survives one). With 2, asking again still leaves the emailed code working. After Friday.
4. Known (S3, open). Anyone can pause email sign-in for a known address (5 starts per 15 minutes,
   20 wrong codes a day). Apple and Google still work, but not inside Instagram or TikTok, where
   their buttons are hidden. S3 (approved in D7) is this; its numbers trade lockouts against
   guessing from many IPs, so a proposal is under Needs Akash.
5. Carried. If Resend delivers but our two 8-second waits for its answer both run out, the code
   is withdrawn and the delivered one is refused. Rare; it alerts.

Checks: lint 0, typecheck 0, API 276, core 118, web 201, e2e 594 passed (0 failed).

## Iteration 16: security and abuse, re-checked (2026-12-16)

A fresh reviewer probed authorization, ops and internal routes, webhooks, injection, limits,
promotions, money races and stolen sessions. Sound: every pull, deposit, withdrawal and shipment
read or write is the caller's own; sell-back, ship, vault and buys lock and re-check; payouts are
claimed and never refunded while the money sits in a sub-account; clearing can't be dodged by
the 2-minute sell-back; webhooks are HMAC-checked in a 5-minute window; a stolen session needs a
fresh sign-in to move the address or payout destination, and a new destination waits 48 hours;
no `sql.raw` on a request path, plain-text emails, no promo money to farm. 2 findings, both fixed
(each with a test that fails without it):
1. Fixed. The 10-minute deposit watch credited any paid payment in Whop's list that named a
   pending deposit, without the webhook's check that it was taken on our own account. If Whop's
   list includes our players' sub-accounts, a player could pay themselves $2,500 on their own
   sub-account, name their deposit, and be credited $2,500 (it alerted, but money moved). The
   watch now skips a payment on any other account.
2. Fixed. Browser problem reports (anyone can post them) shared one budget of 6 emails an hour,
   so a stranger could post six made-up crashes an hour and every real Google Pay or blocked
   script report after that was only logged. Signed-in players' reports now have their own budget
   (paying needs an account), one email per player an hour; and the emails say their text came
   from a browser, not from us (anyone could have written it).

Checks: lint 0, typecheck 0, API 278; e2e with iteration 17.

## Deploy note: iterations 13 and 14, web rolled back by its own check (2026-12-16, 03:47 ET)

d4f9407: API 34a22cdb is live (health, ready, packs 200; signed-out /me 401 at the edge; ops
wd:list empty; Workers logs 0 errors, 0 5xx). The web deploy passed the pay check and the build's
sign-in check on all four browsers, went live, and then the live check failed on iPhone Safari
("Sign in" never appeared; the other three passed). web.sh rolled ripwildcard.com back to
40cb39f3 (iteration 12's web) and the re-check passed on all four. Iteration 13's new rollback did
its job. The web side of 13 and 14 ships with the next deploy.

## Iteration 17: deploy and rollback safety, from the failed deploy (2026-12-16)

The same first-browser failure as the 709a8d1 build check, so not luck. Cloudflare's Workers logs
showed why: at 03:46 ET, while the new version was reaching every edge, ripwildcard.com answered
404 for its own scripts in both directions (the old page's index-0kSL8ALG.js under the new
version; the new page's packs-WvWDMzZX.js and PackBox-2E2Uzhbs.js under the old). A page whose
scripts 404 never starts: blank, no Sign in. Players opening the site in those seconds of any
deploy got the same blank page.
1. Fixed. public/boot-retry.js, loaded before the app: if one of the site's own scripts or
   stylesheets fails before the app has drawn anything, reload once (at most every 10 minutes, so
   an outage is never a loop); a moment later page and scripts come from one version. A classic
   script from 'self', so the security policy needs no change. (e2e: the page opens after a 404
   on its entry script, on iPhone Safari, Mac Safari and Chrome; blank without it; one reload on
   a lasting failure.)
2. Fixed. web.sh now waits, after the deploy and before signing in, until the live page loads this
   build's entry scripts and every script and stylesheet of the build answers 200
   (paycheck/live-assets.mjs); if that never happens in 90 s, it rolls back.
3. Fixed. The sign-in check now records the site's failed requests and what was on screen when it
   fails, so a failure can be explained from the log.

Checks: lint 0, typecheck 0, web 202, e2e 602 passed (0 failed), with iterations 15 and 16.

Deploy (6d311c0, iterations 13-17, 04:35): API 2a831e6d, web fbaa957b, LIVE. live-assets saw this
build's page and all 60 scripts and stylesheets (its early probes got 404s while the build spread,
the exact case it waits out); sign-in passed on iPhone Safari, Mac Safari, Android and desktop
Chrome before and after. health, ready, packs, site 200; /me 401; wd:list empty; Workers: 0 errors,
0 5xx.

## Iteration 18: load and failure modes (re-check), 2026-12-16

Reviewer (fresh, read-only) returned 6 findings. Verified each against the code.

1. Fixed. Wallet pay (Apple Pay / Google Pay) called every failed charge "declined", including
   Whop timing out, answering 429 or 5xx. The charge may have gone through, and a player told
   "declined" pays again. Now only Whop's own refusal reads as declined; 429 becomes "busy, try
   again" (the key makes a retry safe); a timeout or 5xx answers PAYMENT_UNCONFIRMED and the pay
   sheet waits for the credit ("We couldn't confirm that payment yet. If it went through, it's
   added within 10 minutes."). The 10-minute deposit watch already alerts if Whop took money we
   never credit (rule 2). Test: apple-pay.test "only a refusal from Whop reads as declined"
   (fake answers 429, 500 and a timeout); fails without the fix. Paycheck passed (rule 4).
2. Fixed. A player's request waited with no limit while the API container started (or never
   started). Now a player's request waits at most 30 s, then gets the usual "busy" 503 and the app
   retries; health checks and internal calls still wait as long as it takes. Test:
   worker-readiness.test.
3. Carried (Needs Akash list, unchanged): a hung container is never restarted.
4. Carried: reads bypass the overload gate (a design choice; writes are what the gate protects).
5. Fixed. When the server was busy, the app retried a write twice within about 3 s, so a crowd
   tripled the load on an overloaded API. Now 1-2 s, then 2-4 s, with jitter (the server's
   Retry-After isn't readable across origins). Test: client.test "retrying a busy server".
6. Carried: /me waits 15 s while the database may take 20 s (R5/R6 load test question).

Checks: lint 0, typecheck 0, all unit tests pass (api 280, web 203).
e2e 602 passed. Deploy (85f3cb7, 05:20): API 30eeb018, web 3e3fd23e, LIVE. Sign-in passed on all
four browsers before and after; live-assets saw all 60 files; health, ready, packs, site 200; /me
401; wd:list empty; Workers: 0 errors, 0 5xx. Wallet pay's new "couldn't confirm" path is not proven
live (it needs Whop to time out on a real charge).

## Iteration 19: mobile web UX (re-check), 2026-12-16

Reviewer (fresh, read-only) found no blocker on the main phone path and returned 6 findings.

1. Needs Akash. Deposits inside Instagram and TikTok's own browsers have never been run: on an
   iPhone there, Apple Pay can't show, so only Whop's card form appears, and nothing tests Whop's
   checkout in an app's browser. Not proven live (rule 5). A real $10 card deposit from inside
   Instagram (iPhone) and TikTok (Android) settles it. W7 ("Open in Safari" before paying) is open.
2. Fixed. Signing in again from the rip screen (a session ending mid-rip) left the whole app
   unable to scroll until a reload: the sign-in sheet saved the rip screen's "no scroll" as the
   page's own and put it back. The rip screen now shares the sheets' counted lock. Test:
   dead-ends.spec "the session ends on the decision panel" now closes sign-in and checks the
   page scrolls; fails without the fix.
3. Fixed. Share in an Android app's browser (no share sheet, downloads ignored) said "Card saved.
   Link copied." without either happening, and on the reveal screen the tap looked dead (the
   note was for screen readers only). It now says only what happened ("Link copied.", or "Can't
   share from here. Open the site in your browser."), skips the download in an app's browser,
   and shows the note beside the icon for a moment. Tests: dead-ends.spec "Share inside
   Instagram's own browser" (fails without the fix), shareNote.test.
4. Fixed (part). iOS 15.0-15.3 has no crypto.randomUUID, so Add funds, Withdraw and every rip
   threw to "Something went wrong"; there is now a fallback. Its sheets had no height limit
   (no dvh): each dvh height now has a vh line before it. Test: old-safari.spec now also lacks
   randomUUID (all 8 fail without the fix). Left: iOS 15's page scrolling behind a sheet, and the
   result buttons on a 320-point iOS 15 phone (both small reach).
5. Left (small reach): landscape on a notched iPhone puts the rip close button in the corner.
6. Left (small): tapping the dimmed area above the Venmo form to hide the keyboard closes it.

Checks: lint 0, typecheck 0, all unit tests pass (api 280, web 204, core 118).
e2e 604 passed. Pushed 97cae0f (web only).

## Iteration 20: accessibility (re-check), 2026-12-16

Reviewer (fresh, read-only) returned 9 findings. Verified each against the code.

1. Fixed. Nobody using a screen reader was told the full sell-back value was running out (the
   clock is shown, not read, and missing it costs 10%). Now, on the rip screen and in Collection,
   a screen reader hears once, 30 s before: "Full value ends in 30 seconds. Then 90%."
2. Fixed. A sale from Collection and a deposit that landed close their sheet with nothing said.
   One app-wide polite announcer now says "Sold back for $X." and "Funds added. Balance $X."
3. Left (medium confidence, needs a real Android phone): TalkBack may reach the page behind the
   rip screen or a sheet (aria-modal without inert).
4. Fixed. Withdraw and Add funds: why the button is dimmed ("Minimum $10", "More than you can
   withdraw") and the fee were never heard. The hint and the fee are now one live region tied to
   the amount field and the Withdraw button.
5. Left: multi-step sheets (Withdraw: Change/Add) drop focus to the page on a step change.
6. Left (unverified in a browser): the Sell pill clips its text at 200% zoom.
7. Dropped: S/K/P shortcuts already ignore modifier keys and form fields; a desktop feature.
8. Left: rarity is a coloured dot only in the pack's item list and the fairness list.
9. Fixed. The fee's "Try again" and the rip screen's "OK"/"Sign in" are now 44 px to tap.

Tests: dead-ends.spec "a screen reader hears full value ending 30 s ahead, and the sale" and
withdraw.spec (descriptions on the field and button, the fee before the tap): 10 fail without the
fix. offerWarning.test. Paycheck passed (rule 4). Lint 0, typecheck 0, web 206, e2e 606 passed.

## Iteration 21: observability and alerts (re-check), 2026-12-16

Reviewer (fresh, read-only) returned 10 findings (known gaps H3/H4, M5, M6, M15 left out).

1. Fixed. Card payments declined at Whop's checkout were only written on the deposit: if Whop
   flagged the account, every new player could be declined with nobody told. New decline watch in
   the jobs tick: 5 or more different players declined in 30 minutes and no deposit paid is a
   critical alert (DEPOSITS_DECLINING, with the commonest reasons), again every 2 hours while it
   lasts. One player trying five cards, or payments still landing, stays quiet. Wallet pay
   declines are now recorded on the deposit too, so Whop refusing every wallet payment (the
   2026-12-11 kind) trips it as well. Tests: money-integrity "many players declined", apple-pay.
2. Covered by 1 for the money case (Whop refusals stay one email per kind per 6 h otherwise).
3. Fixed. The 5-minute check asked the website before the API's jobs and stopped there if the
   site failed: a site outage or a challenge page stopped the deposit watch, payout retries and the
   stuck-withdrawal alarm. The jobs now always run; both failures are reported. Test:
   worker-tick.test (tick moved to deploy/src/tick.ts).
4. Fixed. The 12 texts an hour were shared by every code, so one burst (ten withdrawals failing
   in one tick) left a second incident email-only. Now at most 3 texts per code an hour, and a code
   not texted this hour always is. Test: alerts.test.
5. Left: a client-side error after a 200 (a changed field) reads "Can't connect" and isn't
   reported. No window.onerror / unhandledrejection reporting yet.
6. Fixed. A password, address or payout-destination email to the player that failed to send was
   only logged; the 48-hour wait on a new payout destination relies on that email. Now ops hear it
   (SECURITY_NOTICE_NOT_SENT; critical for payout destinations). Test: auth.test (fails without).
7. Left: the 40-an-hour cap on routine alert emails can be used up by AUTH_CODES_LOCKED and
   withdrawal news.
8. Left: browser reports, one email per kind per 24 h.
9. Left: watchdog failure counts reset when the container restarts.
10. Fixed. A pack paused by the EV check during a rip made that rip wait for the alert email.
    Now sent in the background (alertInBackground). Test: core alert-in-background.

Checks: lint 0, typecheck 0, all unit tests pass (api 286, core 119, web 207); Worker bundles; e2e 606 passed (with iteration 22).

## Deploy of 97cae0f/a268fe8 (iteration 19) refused, 06:00, and the fix (iteration 22)

web.sh built a268fe8 and its sign-in check failed on Mac Safari before deploying: signed in,
stayed signed in, then Sign out never finished within 20 s (still on /profile, signed in). Nothing
was deployed; live stayed on iteration 18 (3e3fd23e). Re-runs: the live site and the same build
through the local worker both passed on all four browsers, so it was one stalled request, not the
build. Cause found: writes have no time limit (a payout may be slow on purpose), and sign-out is a
write, so one logout request that never answered held "Signing out" for good and the three
tries (iteration 15) never got their turn. Fixed: a write may ask for a limit; logout asks for 5 s
a try (it answers in 0.1 s). Test: client.test "a logout request that never answers gives up
after 5 s" (never settles without the fix).

## Iteration 23: data integrity and the ledger (re-check), 2026-12-16

Reviewer (fresh, read-only) found the core sound (every money flow locks the player's cash row
first; one item can't go to two players or be shipped and sold back) and returned 5 findings.

1. Fixed. A chargeback after a partial refund (or a refund after a chargeback) was silent: the
   CHARGEBACK_OPENED alert fired only when nothing at all was left, so a $25 dispute after an $8
   refund could send $8 out twice. Now either order alerts with the overlapping amount; a
   re-delivered event stays quiet. Tests: money-integrity (the partial-refund case now expects the
   alert; new "a refund after a chargeback").
2. Fixed. A Plaid/Venmo payout sent back more than 7 days after it arrived was recorded by the
   webhook and never acted on (the jobs tick watched arrivals for 7 days only): the player's money
   sat in their sub-account, the withdrawal "paid", nobody told. The tick now also picks up any
   recorded bounce still marked paid, whatever its age (matching Whop's status by its first word:
   it records "reversed (awaiting_provider_acceptance)"). Test: own-payouts (fails without).
3. Fixed. A player owing money or on a payments hold could delete their account: the balance went
   to revenue instead of the debt, and the details a dispute needs were wiped. Deleting now says
   "A payment on your account is under review. Write to support@ripwildcard.com to delete it."
   Test: money-integrity (refund test).
4. Left (ops tool): `ops deposit:reverse` takes no amount and reverses everything left.
5. Left (low confidence): a refund webhook with an unreadable amount reverses the whole deposit.

Checks: lint 0, typecheck 0, all unit tests pass (api 288, core 119, web 207); e2e 606 passed.

## Deploy note: iterations 19 to 22 are live (2026-12-16, 06:46 ET)
ece8435: API 943a5243, web after it. Sign-in passed on iPhone Safari, Mac Safari, Android Chrome
and Desktop Chrome, both before the deploy (this build through the real worker) and after it. The
site serves all 60 files and this checkout's headers. health, ready, packs and the site answer 200,
/me 401; no withdrawals waiting; Workers logs show 0 errors and 0 5xx. Iteration 23 (047672a)
was pushed at 06:47 and deploys at 11:00 or later (no deploys 07:30 to 11:00).

## Iteration 24: first-time player journey (re-check), 2026-12-16
Angle: a viewer from the creator's link, on a phone, from landing to the first rip and sale.
Fresh reviewer, 8 findings; I checked each in the code.

1. Fixed. With Apple Pay and Google Pay on, a first deposit could never use them. The quote is
   refused until the details exist, and saving the details went straight to the card checkout,
   with tax still "At checkout". Now saving the details brings the sheet back, priced: the tax
   and total show, and Apple Pay or Google Pay is offered when the phone has it. Without wallet
   payments it carries on to the card as before. Test: wallet.spec ("comes back priced").
2. Fixed. The details sheet asked for a legal name "as on your ID" before a $15 payment and never
   said why. Its first step now says "Asked once, for card payments and withdrawals." The state
   picked at sign-up fills the address form's State. Test: wallet.spec (first deposit).
3. Fixed. Add funds didn't say that added money has to go on rips before it can be withdrawn;
   players met that rule only after paying. One line now: "Added funds are for rips. Sell-backs
   can be withdrawn." Test: wallet.spec.
4. Fixed. Add funds from a pack's balance pill came back to Wallet after a hosted checkout, not to
   the pack. It now comes back to the pack. Only "Pay and rip" may open the box on the way back.
   Test: wallet.spec (pill).
5. Fixed. A payment Whop took but we hadn't credited was watched for 2 minutes only. A server
   check credits a lost webhook within 10. A player who came back in between saw $0.00 and
   "Balance too low", and could pay again. The app now watches for 12 minutes, slowing to every
   20 s after the first two. Test: creditWatch.test.
6. Fixed. A creator's link to the bare domain lost its query (?utm_...) on the redirect to
   /packs, so the tracked link couldn't be told apart. It now keeps the query and the hash. Test:
   onboarding.spec.
7. Fixed (copy). The in-app sign-in hint ended "then sign in with the same email", which reads as
   if a newcomer already has one. Cut.
8. Dropped. The "Card $15.00" row beside "Total $16.05": the summary under it shows the tax, so
   the numbers agree.
9. Left. The ID check says only "Have your photo ID ready" (Whop also asks for a selfie and SSN)
   and has no way back from inside Instagram. Already on the real-phone list below.
10. Left. Add funds starts at $100. That's a taste call: say if it should start lower.

Checks: lint 0, typecheck 0, all unit tests pass (api 288, core 119, web 210); e2e 622 passed; pay check passed
(Google Pay button and its logo, Google's sheet, Plaid). Every new e2e test failed without its
fix.

## Iteration 25: performance on a phone (re-check), 2026-12-16
Angle: a visitor on a mid-range phone on cellular, inside Instagram or TikTok, arriving with
hundreds of others. Fresh reviewer: a production build and about 20 read-only requests to the
live site. Already fine: hashed files are cached for a year, the page revalidates, the catalog
answers from the edge (92 ms hit, 390 ms miss), the reveal doesn't re-render React every frame.

1. Fixed. The page warmed its API connection only for requests sent without the cookie. /me,
   which the first screen waits on, carries the cookie, so it opened a connection of its own
   (about 2 round trips, roughly 300 ms on cellular, in Chrome). index.html now warms both kinds.
   Test: indexHtml.test.
2. Fixed. Opening a pack fetched 30 full-size photos (640 px) for 40 px rows, 24 of them for
   "Show all" before anyone tapped it, even on Data Saver: about 1.8 MB on a LEGO pack. Now 12
   ahead (Show all's first screen), and none on Data Saver or 3G. Test: speed.spec ("pool photos",
   with and without Data Saver).
3. Fixed. The shelf warmed the Vault tab by fetching one photo per pack (27 here), even on Data
   Saver. It now skips that on Data Saver or 3G. Test: speed.spec ("warm the Vault tab").
4. Fixed (small). The Apple Pay / Google Pay button waited 350 ms before its first price. That
   wait is meant for typing an amount; the first price now goes at once. Covered by the pay check
   (the button shows, with its logo, and opens Google's sheet).
5. Left. Nothing paints until the app's script runs (about 211 KB before the first frame, an
   estimated 2 s of black on a slow phone). A plain-HTML launch screen would fix it, but it
   touches the boot-retry logic and the first frame; too risky two days out. After launch.
6. Left. The first rip fetches about 730 KB of sound when tapped, including an uncompressed
   194 KB WAV, so early sounds may be late on cellular. Fixing it means re-encoding or preloading
   the reveal's audio; the reveal stays as it is. After launch.
7. Left. Android: the body font is swapped in after first paint (a small reflow). Changes how
   text looks; after launch.
8. Left. Android: reveal photo caches have no limit (about 1.3 MB per distinct bottle; roughly
   70 MB after 50 different rips). Matters only in very long sessions.

Checks: lint 0, typecheck 0, all unit tests pass (api 288, core 119, web 211); e2e 634 passed; pay check passed.
Each new test failed without its fix.

## Iteration 26: legal and compliance copy (re-check), 2026-12-16
Angle: the Terms, Privacy Policy, Help and in-app copy against what the code does, read as a
regulator, a processor's risk team, a consumer lawyer and a confused player. Fresh reviewer, 10
findings. Checked and matching: sell-back 100% for 2 min, then 90% to 24 h, then 80%; $9.99
shipping; $10 withdrawal minimum; 18+ at the birthday; odds per tier; clearing dates; no "win",
"free" or "guaranteed" wording.

Nothing here is mine to change alone: each is a legal, money-policy or production-setting call.
All went to Needs Akash, most important first:
1. Confirmed: players outside the US can sign up, add funds and open packs. Only Washington is
   blocked; a Canadian or UK location passes every check (compliance/regions.ts), and live flags
   have no country rows (checked with ops flag:list, read-only). They can never withdraw (the ID
   check needs an SSN), so it ends in chargebacks, and a global creator audience makes it likely.
2. Confirmed: deleting an account gives up money added but never spent, of any size: unspent
   deposits can't be withdrawn, so "withdraw first" never stops it. The dialog does say "You'll
   give up your $X balance", but a player who disputes the charge will likely win.
3. Confirmed: if a state is blocked later, players already there can't withdraw, sell back, ship
   or delete (every one is checked against location and address).
4. The Terms have no governing law, no dispute process and no rule for a balance when an account
   is suspended. For counsel.
5. Deleting never reaches Whop, and we keep the Whop account, ID-check and payout ids, so the
   Privacy Policy's "erased" overstates it.
6. The Terms understate a refund or chargeback: money already spent becomes a debt taken from the
   next withdrawal, and the hold also stops shipping, adding funds and deleting.
7. Shipping: "usually 5 to 10 business days" with no shipment sent yet; no delay notice or
   cancel for the player (FTC Mail Order Rule).
8. The ID check never compares the birthday on the ID with 18+; only the typed birthday is
   checked. Worth confirming that Whop refuses a mismatch.
9. "Provably fair" reads like crypto-casino wording to a processor's risk reviewer.
Dropped: the Venmo fee label (Whop's exact fee shows before confirming); the 48-hour wait on a
new payout account (the app already says when it's ready); the $2,500 per-deposit ceiling (a
commitment in the underwriting packet, not a spending limit).

## Deploy note: iterations 23 to 26 are live (2026-12-16, 11:06 ET)
22f184b: API 5698a1fb, then the web. Sign-in passed on iPhone Safari, Mac Safari, Android Chrome
and Desktop Chrome, both before the deploy (this build through the real worker) and after it.
The site serves all 61 files and this checkout's headers, including both API preconnects. health,
ready, packs and the site answer 200, /me 401; no withdrawals waiting; Workers logs show 0 errors
and 0 5xx.

## Loop ends (2026-12-16, 11:06 ET)
Every angle has been covered and then re-checked (iterations 1 to 26). What's left needs Akash
(below) or is listed under each iteration as after launch.

## Needs Akash
- Done 2026-12-16 13:24 ET, at Akash's word: packs and deposits are US-only (flags packs and
  deposits off for "*", on for US; check with `flag:list`). Abroad, browsing still works; paying or
  ripping says "Wildcard is only available in the US." Withdrawals stay open everywhere, so anyone
  who already added money can still take it out. Puerto Rico and other territories count as
  abroad (Cloudflare gives them their own country code); say if they should be on.
- Deleting an account with unspent deposits (iteration 26). Decided 2026-12-16: block deletion,
  no refund and no support detour. Done: while the unspent added funds still buy a pack the player
  can open from where they are (cheapest pack on sale, their state on), deleting is refused
  (RIP_FIRST): "Your $X in added funds is for rips. Use it, then delete your account." The sheet
  offers "See packs". Less than the cheapest pack, or no pack open to them (abroad, state off, all
  paused), can't be spent, so deleting gives it up as before: never a dead end. Core, API, web unit
  and e2e tests; core and API tests fail without it.
- For counsel (iteration 26): governing law and a dispute clause; what happens to a balance on
  suspension or when a state is blocked later (today it's stuck); the Privacy Policy's "erased"
  (Whop keeps its own records); the refund/chargeback debt in the Terms; a shipping delay notice
  with a cancel; whether Whop checks the ID's birthday against 18+; "Provably fair" wording.
- Resend's plan: Settings, Usage in Resend. A free plan sends about 100 emails a day (sign-in codes and
  alerts together), which would stop sign-ups on Friday. Our key can only send, so I couldn't see it.
  If Friday may need more than 10 emails a second, ask Resend to raise the team limit, then set
  RESEND_PER_SECOND a little under it.
- A second way for alerts to reach you that doesn't go through Resend, the email service that also
  sends sign-in codes. Options: an outside uptime monitor that texts or calls (H4), or a separate
  Resend key for alerts (H3). Then a drill: trip one alert and see it on your phone.
- Expected peak traffic for Friday, for the load bar (3x peak).
- Real-money checks only you can do: Robby's Plaid retry, a $10 Apple Pay deposit, a $10 Venmo
  withdrawal; then check the alert mailbox after deploys.
- The clearing wait's fallback when Whop gives no settlement time: 5 days (cap 14). Say if you
  want another number.
- Live check after the deploy: make a small card deposit and see "clears" with a date in the wallet.
- After iteration 3's deploy: one real Apple Pay or Google Pay deposit, to see a signed quote pay.
- On a real phone: Share from the rip result on an iPhone, and the ID check opened inside
  Instagram (camera, and the way back).
- Legal copy (iteration 12): the Terms on Venmo, fees and the 90% window (needs a TERMS_VERSION
  bump); a responsible-play
  line in Help; the company's legal name and address, and "Payments are processed by Whop".
- Whop: the error code for "insufficient balance" on POST /payouts (docs give none). Then the
  bank payout path can match the code instead of the words (iteration 14, rule 1).
- Deposits from inside Instagram (iPhone) and TikTok (Android): one real $10 card deposit each,
  then check the Whop payment and the wallet (iteration 19; not proven live).
- Decided 2026-12-16: Add funds keeps starting at $100.

## 2026-12-16 afternoon: alerts and cost

- WITHDRAWALS_LATE was wrong twice. It counted a payout late a day after the first day of Whop's
  window (Robby's $12.90: Whop's window is Dec 15 to Dec 19, so it was on time), and the "told
  already" memory lived in the container, so every deploy or restart emailed it again. Now late
  means past the window's end, and reminders are kept in Postgres (alert_reminders, migration 0009;
  apps/api/src/reminders.ts): once a day across restarts and containers, and due at once if the
  email didn't go out. Test fails without it. Other in-memory alert memories (payouts.ts unpaidTold
  and heldInSubTold, payout-watch returnStuckTold, kyc, deposit-watch) can move to the same helper.
- The soak (load-test) API ran its keep-warm cron, a 2 vCPU / 8 GiB container all day (~$50 of the
  ~$105/month). Cron cleared live and in wrangler.jsonc; it now sleeps an hour after use.
- CI pulls Postgres from public.ecr.aws (Docker Hub 429s failed two runs and blocked a deploy).

## 2026-12-17: no sign-in lockout, arrival as a range

- Akash: no sign-in lockout. The 24-hour pause after 20 wrong codes is gone (and its email), so a
  stranger can't lock a player out. Kept: 5 tries a code, 5 codes per 15 minutes per email, the per-IP
  limits, and the warning at 20 wrong codes (now AUTH_CODE_GUESSING). What the lockout was for: guessing
  now gets up to ~2,400 tries a day at one email. Behind a password, or at an 8-digit reset code, that
  is nothing; an Apple or Google account with no password has only the 6-digit code, about 0.25% to
  0.5% a day if someone targets it. Longer sign-in codes (8 digits) would make it 1 in 20,000.
- Akash: the wallet says arrival as a range: "Expected in 3–7 days", counted from today, then
  "within 2 days" and "today" inside Whop's window (API sends expectedBy).
- Robby's $12.90 arrived (Whop, recorded Dec 17 08:55 UTC), inside its window.
- Deposits and tax: already decided by Akash on 12/11 (fc9dd6d): the player pays it on top. The
  tax-inclusive line in gaps.md was from earlier that day and stale; fixed.
- Shipping (Akash: fix it). The ship email told ops to "Buy this bottle" with a FragranceNet search for
  every LEGO, Tech, Golf, Makeup and Wallet win; it now names the item's own store, item number, link
  and version (apps/api/src/buy-from.ts). LEGO and Sephora refuse automated visits: click one of each.
  SHIPMENTS_WAITING emails ops when a shipment is unsent after a day, then daily. `ops ship:mark`
  emails the player the tracking. No shipment has gone through for real yet (F5).
- Live 2026-12-17: API bcd84f25 (15:07 ET), web e865b4d9 (15:37 ET), commit 388dcab. The first web
  deploy rolled itself back at 15:16: the Mac's screen had locked, which stalls the WebKit sign-in
  check. The live site signed in on all four browsers once the display was on; nothing was wrong with it.

## 2026-12-19: pack link pictures, launch-size load test

- Akash: pack link pictures and the load test now, autonomously. Every pack link now previews with its
  own picture (W6): apps/web/scripts/og-images.mjs draws 28 cards from the live shelf (tier-coloured
  name, category, the three top items sized by their shape), JPEGs 37-64 KB in public/og with hashed
  names (served immutable), and the worker reads deploy/og-images.json (bundled, no API call).
  Every picture was looked at before shipping. Test: apps/web/test/preview.test.ts.
- Load test (R5) at 3x Akash's 2-3k first-hour estimate on the soak copy of current main: the surge held
  (366 req/s, 0 errors, p95 under 520 ms, ledger OK); an all-at-once spike held with 0 errors but sign-up
  and first deposit p95 3-6 s for the first seconds (argon2 on 2 vCPU). Numbers in launch-plan R5.
  scripts/load.ts now rips every rippable category, spreads visitors over the ramp, and signs a tenth of
  them up.
- This Mac's npx cache held a half-installed wrangler 4.156.0 ("wrangler: command not found"), which
  would have stopped api.sh and web.sh too; cleared and reinstalled.
- FragranceNet shows a human check to automated browsers after one page, so the daily store check covers
  the other seven stores; Akash's call: a sold-out win is bought elsewhere, no paid fetching service.
  Emailed wholesale@fragrancenet.com for a reseller account and its inventory file.
- e2e: wallet.spec "priced after the details" failed twice in the full run (Playwright "Response has been disposed": the app called off a /wallet read the test was rewriting) and passed 12/12 alone; the route now lets a called-off read go. 636 passed otherwise.

## 2026-12-19: the evening store check

- Built tools/stock-check (docs/stock-check.md): every evening the Mac reads price and stock for the
  tech, golf, LEGO, makeup and wallet products from Target and PGA TOUR Superstore (plain HTTPS) and
  Ulta, Sephora, Nordstrom and LEGO (a real Chrome window, one page at a time, never past a human
  check), then `ops reprice` pulls sold-out items and moves values to the store's regular price.
  Unread products keep their reading 3 days; a store read under 70% keeps yesterday; one over 40%
  "sold out" isn't believed for stock. Tests: apps/api/test/stock-check.test.ts (readers cut from real
  pages; the feed it writes must parse in parseFeedCsv).
- First full read (16 min) found reader bugs, all fixed with tests: LEGO and Ulta give the sale price in
  their JSON-LD (the regular price is elsewhere on the page); LEGO marks orderable sets "BackOrder" (56 of
  129 read as sold out); Nordstrom took another colour's price, and its sold-out pages have no JSON-LD;
  PGA's struck price sat further down, and drivers have a price range; Sephora redirects after load.
- Stores push back: Target answered 435 ("slow down") after 30 reads a second apart, for over an hour
  (now 4 s apart, backs off, gives up for the day); a second Nordstrom read within the hour went to its
  block page (now treated as a human check).
- Applied on production from the second read (dry run first): 100% coverage, every pack's payout
  unchanged. Pool entries, summed over packs: golf 4 pulled, 6 back, 13 prices; LEGO 5 pulled, 17 back;
  makeup 15 pulled, 5 back (Tower Bridge, the Arccos bundle and sensors, sold-out makeup sets among the
  pulled). Target and Nordstrom carried (not read today). All 28 packs live after.
- Target was still refusing 85 minutes later, which showed a hole: after 3 days a blocked store's whole
  range would have left its packs. Now a store read under 70% keeps all its readings, each feed row is
  dated when it was read, and the alert names a store unread for two evenings.
- New alert `store_check_stale` (daily job): the check hasn't run, or a store went unread, for two evenings. Runs at 6:05 PM
  from launchd (tools/stock-check/install.sh), with a daily 6 PM calendar reminder to open the Mac.
- Deploys 2026-12-19: the first web deploy of 7d3460c stopped itself at the pre-deploy sign-in check
  (nothing went out): `export const DEFAULT_IMAGE` in the worker made the Workers runtime refuse to
  start (it takes every named export as an entrypoint). Fixed in 99adf06 with a test. Web 79721d6e and
  API b1c9c576 from 99adf06; sign-in passed on all four browsers after; a golf-ace link previews its own
  picture (200 image/jpeg, 40 KB, immutable), other pages og.png; health 200, 28 packs, no waiting
  withdrawals. The 6:05 PM job is installed on this Mac; Target still answered 435 at 12:30 ET.

## 2026-12-20: E1 deployed

- Checked first: cc83a72 (launch-day instant fixes) was already live (API 75b634b3 has the ALERT_MAIL binding).
- E1 (the house edge can't drift) and its review fixes: API 565c5792 from ac04458, after CI passed. Health 200,
  28 packs on sale; one tick later every live pool (32) still active, read read-only. Site and app 200
  (app.ripwildcard.com redirects to ripwildcard.com, as since "One domain"); no errors in the live log.
