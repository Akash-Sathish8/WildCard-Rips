# Launch-day runbook

What to do when something breaks. Every entry follows the same steps: **see** → **stop it now** → **fix** → **check** → **players**.

When this disagrees with the code, the code wins: fix this file in the same change.

---

## 0. Read this first: traps that make a fix fail

1. **`flag:set deposits '*' off` does NOT stop US players.** Production has `deposits US on` and `packs US on` rows
   (US only since 2026-12-16), and the most specific row wins. To pause for everyone, use **`US off`**.
   Undo with **`US on`**. Never `clear` the US row: `* off` would then block everyone for good.
   `withdrawals`, `buyback` and `shipping` have no rows yet, so `'*' off` works for them.
2. **`frozen` blocks the ops commands too.** `readonly` and `closed` let `/ops/run` through (since
   2026-12-19), so flags and holds work while the site is closed. In `frozen`, use the direct fallback (1.4).
3. **`readonly` and `closed` do not stop the 5-minute jobs.** Payout retries, the deposit watch and the
   ledger check keep running, because the cron calls the container directly. To stop payouts, use the
   payouts switch (next item). Only `frozen` stops every job.
4. **`withdrawals off` stops new requests only.** Withdrawals already queued keep going. To stop every
   payout: **`ops flag:set payouts '*' off`** (nothing goes out to players; queued withdrawals wait and go by
   themselves once it's `on` again; a bounced one still comes back, 5.6). One person: `user:hold`.
5. **A switch turned off for the whole US tells players "Paused for a few minutes. Your balance is safe."**
   A state's own row, or a US pause with any state still `on`, says "Not available in your state yet." Post a short status note too (section 6).
6. **Alert emails, alert texts and sign-in codes all go through Resend.** The API paces its sends. If Resend
   is down they all stop together. Only the DOWN alarm has a second way out: when Resend refuses it,
   Cloudflare's own email sends it to the alert inbox (not as a text).
7. **Use the workspace Wrangler.** Run `pnpm install --frozen-lockfile` from the repo root first.
   Check `pnpm exec wrangler --version` before the release (section 7).
8. **Never `pnpm exec wrangler rollback` the API.** Roll forward (section 3.2). Rolling back the **web** is fine;
   `web.sh` does it itself.

---

## 1. The stop buttons (copy-paste)

Load these once per terminal. Secrets stay in `~/.config/wildcard/prod.env`; never paste them anywhere else.

```sh
cd <a clean checkout of main>
export PATH="$HOME/.local/bin:$PATH"   # pnpm
export OPS_URL=https://api.ripwildcard.com OPS_ACTOR_EMAIL=admin@rip.local
export OPS_SECRET="$(grep -E '^OPS_SECRET=' ~/.config/wildcard/prod.env | cut -d= -f2-)"
ops() { pnpm -s --filter @rip/api ops "$@"; }
```

No repo, from any laptop that has the secret (tested 2026-12-19; a 404 means the secret is wrong):

```sh
O(){ curl -sS https://api.ripwildcard.com/ops/run -H 'content-type: application/json' -H "x-ops-secret: $OPS_SECRET" -d "$1"; echo; }
O '{"command":"flag:list","args":[],"actor":"admin@rip.local"}'
O '{"command":"flag:set","args":["deposits","US","off"],"actor":"admin@rip.local"}'
```

Every change applies on the next request, with no deploy and no restart. The catalog players see is
cached at the edge, so a category switched off or a pack paused can still show for up to 10 minutes
(ripping it is refused at once).

A `409 another ops command is running`: someone else's command hasn't finished. Wait and run yours again.

### 1.1 Switches, from the smallest to the biggest

- One player: `ops user:hold <email> <reason>`, which stops their withdrawals, payouts, shipments and charges. Undo: `ops user:release <email> <code>`
  (`ops user:identity <email>` shows the code; it lifts every reason at once: `docs/support.md`, "Lifting a hold"). It doesn't sign them out.
  Worse: `ops user:block <email> <reason>`, which also ends their sessions. Undo: `ops user:unblock <email>`, which leaves the hold on: `user:release` lifts that.
- One pack: `ops pack:pause <slug> <reason>`. Undo: `ops pack:activate <slug>` (re-solves its odds on today's prices first; refused, and left paused, if they can't reach the target).
- One category: `ops flag:set category:<id> '*' off`. Undo: `ops flag:set category:<id> '*' clear`. If
  `flag:list` shows a `category:<id> US` row, `'*'` does nothing for US players: use `US off` / `US on`.
  It also stops sell-back and shipping requests for that category's items.
- Deposits for everyone: `ops flag:set deposits US off`. Undo: `ops flag:set deposits US on`. Apple Pay and
  Google Pay quotes already shown, and Whop checkouts already open, still credit when they're paid.
- Rips for everyone: `ops flag:set packs US off`. Undo: `US on`.
- New withdrawals: `ops flag:set withdrawals '*' off`. Undo: `ops flag:set withdrawals '*' clear`.
- Every payout (queued ones too): `ops flag:set payouts '*' off`. Undo: `ops flag:set payouts '*' on`; the
  waiting ones go at the next 5-minute tick. Players see "Processing" meanwhile, and
  `WITHDRAWALS_NOT_PAID` (after 30 minutes) names the switch as the reason.
- The bank name check on typed-in banks: `ops flag:set bank_name_check '*' off` (off unless someone turned it on: 4.5).
- Sell-back: `ops flag:set buyback '*' off`. Undo: `clear`. Players lose the 2-minute window while it's off, so use it only if sell-back itself is broken.
- Shipping requests: `ops flag:set shipping '*' off`. Undo: `clear`.
- Check what's set: `ops flag:list`.

### 1.2 Maintenance mode (KV, works even when the API is down)

Run from `apps/api/deploy`. Each Worker re-reads the mode within 10 seconds, but KV itself can take up to
a minute to reach every Cloudflare location: check with `kv key get` and a request from your phone.

```sh
pnpm exec wrangler kv key put mode readonly --binding MODE --remote   # reads work, writes get 503
pnpm exec wrangler kv key put mode closed   --binding MODE --remote   # everything 503 except health, webhooks, sign-out
pnpm exec wrangler kv key put mode frozen   --binding MODE --remote   # also stops webhooks, the jobs and ops (1.4 only)
pnpm exec wrangler kv key put mode open     --binding MODE --remote   # undo
pnpm exec wrangler kv key get mode --binding MODE --remote            # check (open on 2026-12-19)
```

- Players see: "Wildcard is down for a few minutes of maintenance. Your balance and collection are safe."
- Whop's webhooks still land in `readonly` and `closed`, so deposits keep getting credited. The ops
  commands work too (`flag:set`, `user:hold`, `pack:pause`, ...).
- `frozen` stops everything, the webhooks and the jobs too; Whop retries its webhooks later. Use it only
  to move or restore the database.

### 1.3 Which button for what

- Money is going out wrong: `user:hold` the accounts, then `payouts '*' off` (stops queued payouts) and
  `withdrawals '*' off` (stops new requests). `frozen` only if the database itself is wrong.
- Money is coming in wrong (crediting bug, double credit): `deposits US off`. If the credits themselves are
  wrong (the webhook or the deposit watch writes them), `frozen`: only it stops those.
- A pack pays out too much: `pack:pause`. Several packs: `packs US off`.
- The ledger is wrong (`LEDGER_DRIFT`): `readonly` and `payouts '*' off` now, then look. `frozen` if the
  webhooks or the jobs are what's writing it wrong.
- A bad deploy is corrupting data: `closed` stops players' writes but not the webhooks or the jobs. If
  those are the ones corrupting, `frozen`. Then roll forward.

### 1.4 Direct fallback (the API is down and you need a flag or a hold)

Runs the ops command on your Mac against the production database, without going through the API.
Tested read-only (`flag:list`, `db:verify`) on 2026-12-19. **It migrates the database when it opens**, so run it only from a clean
checkout of exactly the commit that's deployed. Use it **only** for `flag:set`, `user:hold`,
`pack:pause` and `db:verify`. Never for `wd:*`: payouts there are fake.

```sh
( DATABASE_URL="$(grep -E '^DATABASE_URL=' ~/.config/wildcard/prod.env | cut -d= -f2-)" \
  SESSION_SECRET="$(grep -E '^SESSION_SECRET=' ~/.config/wildcard/prod.env | cut -d= -f2-)" \
  SEED_ENCRYPTION_KEY="$(grep -E '^SEED_ENCRYPTION_KEY=' ~/.config/wildcard/prod.env | cut -d= -f2-)" \
  NODE_ENV=development EMAIL_PROVIDER=console PAYMENTS_PROVIDER=none PAYOUTS_PROVIDER=fake KYC_PROVIDER=manual \
  WHOP_ENV=sandbox ALERT_EMAIL= \
  OPS_URL= pnpm -s --filter @rip/api ops flag:set deposits US off )
```

---

## 2. Where to look

- **Alert inbox:** the `ALERT_EMAIL` address. Subjects start `[Wildcard critical]`, `[Wildcard warning]` or `[Wildcard info]`.
  Critical alerts and money warnings (codes starting `WITHDRAWAL`, `DEPOSIT`, `CHARGEBACK`, `LEDGER`,
  `REFUND`) are also texted (`ALERT_SMS_EMAIL`): at most 3 per code and 12 in all an hour, but a code not
  texted yet this hour always goes. Info alerts are logged only, except `SHIPMENT_REQUESTED`,
  `WITHDRAWAL_SENT` and `WITHDRAWAL_ARRIVED`, which are emailed.
  Support mail (support@ripwildcard.com) lands in the same inbox: filter `[Wildcard` into its own label.
  How each kind of case is handled: `docs/support.md`.
- **Health:** `curl -s -o /dev/null -w '%{http_code} %{time_total}s\n' https://api.ripwildcard.com/health/ready`
  (200 in about 0.2 s on 2026-12-19), and `curl -sI https://ripwildcard.com/ | head -1`.
- **Live API logs:** Cloudflare → Workers → wildcard-api → Logs first (it has the container's output);
  `cd apps/api/deploy && pnpm exec wrangler tail wildcard-api` shows the Worker and may miss the container's lines.
  Each minute logs a `[metrics]` line. `LOG_LEVEL` is `warn`, so failures show and routine lines don't.
  The Worker's own refusals never reach the API: an `[edge]` line per isolate per minute counts its 429s
  (by limit: email, catalog, general) and its `BUSY` 503s (reason `edge`). Add them up across isolates.
- **Launch snapshot:** `ops launch` (`--json` for scripts; `--with-demo` to include demo and staff accounts) — deposits today/pending/failed, first-time and repeat depositors, withdrawals waiting, open sold-out/stale wins, API errors/p95, and alerts today.
  The oldest pending time is when checkout opened. `ops launch --pending-deposits` lists deposit IDs, times and amounts oldest first. Pending alone does not mean the provider took payment.
  The five-minute cron gets 202 on acceptance. `ops launch` shows when `tick` and `payouts` last finished, even after a restart. Individual steps can still fail. Check the logs and `JOBS_FAILING` alerts.
  What each number means (days are UTC):
  - Players only: demo accounts and staff (`ops user:role <email> admin`) are left out. A teammate who plays on an
    ordinary account counts as a player. Pending deposits, waiting withdrawals and sold-out wins keep staff: someone has to act on them.
  - Deposits count on the day they were credited, not the day checkout opened, before refunds and disputes.
    Failed means declined or closed without credit.
  - First-time today: their first credited deposit ever was today. Returning today: the first was earlier. Repeat: two or more ever.
  - Sold-out wins leave out accounts with the `demo_account` flag, whatever their email, as the `SOLD_OUT_WIN` alert does.
    "Won today" counts only the ones still open. Creators: all time, today in brackets; no link, no row.
  - API and alert counts start at midnight or at the last restart.
- **A period:** `ops stats <days>`: packs opened, sell-backs, deposits, withdrawals sent, payouts arrived, refunds and disputes,
  sign-ups, first-time and repeat depositors, parcels, each on the day it happened, for the same players.
  - A player whose first two deposits fall in the period is in both first-time and repeat.
  - Withdrawals sent and payouts arrived keep one the bank sent back later: it was sent, and it arrived.
    Payouts arrived is Whop's word; one paid by hand never shows. It adds up what was withdrawn: the bank gets that less Whop's payout fee. Delivered needs `ops ship:delivered <id>`.
  - Refunds and disputes are one line, as taken back; a dispute won later isn't subtracted. Whop's dashboard has each kind.
  - "House kept" is exact for all time only: a short period mixes sell-backs of older pulls.
  - Not counted anywhere: visits before sign-up, and distinct players who shipped or withdrew.
    Compare with Whop's totals before quoting a figure. Add a new count only for a decision these can't answer.
- **Money right now:** `ops wd:list` (waiting withdrawals), `ops wd:list all`, `ops deposit:check --dry-run`,
  `ops stats 1`, `ops ship:list`.
- **Trends, packs, players, creators:** https://data.ripwildcard.com (Wildcard Data; a code is emailed to sign in).
  It refreshes every ten minutes and says how old its numbers are. Days are Eastern there, UTC in `ops`. Trouble: 5.9.
- **Database:** `ops db:verify` (the ledger), `ops db:stats` (transaction counters). Neon console → project
  `wildcard-prod` → branch `production` (compute, connections).
- **Whop:** dashboard → Payments; Balance; Payouts; Developer → Webhooks (deliveries).
- **Resend:** dashboard → Emails and Usage.
- **Edge cache:** `curl -sD - -o /dev/null https://api.ripwildcard.com/packs -H 'origin: https://ripwildcard.com' | grep -i x-edge-cache`
  `HIT` means the edge copy was fresh, `STALE` means an old copy was served while it refreshes, `RESCUE`
  means the API is down and an old copy was served, `MISS` means it went to the API. With no copy (or only a
  rescue copy) one request per page goes to the API and the crowd shares its answer; with nothing to show
  after 10 s the rest get `BUSY` (reason `edge`) and the app asks again.

---

## 3. Site and API

### 3.1 Site or API down: DOWN text or email, `API_ERRORS`, players see "Busy right now"
- **See:** `[Wildcard critical] DOWN: …` (the 5-minute check, sent at most every 30 minutes), UptimeRobot's
  email, or `API_ERRORS` (at least 5 server errors, 5% of a minute's requests, two minutes running; the
  Worker's own "Busy" answers, reason `edge`, aren't counted).
- **Stop it now:** nothing to switch off. The shop keeps opening: signed-out `/me` and the catalog are
  answered at the edge, and the catalog falls back to its last copy (`RESCUE`, for up to an hour;
  after that players see "Busy right now").
- **Fix:**
  1. `/health/ready` not 200: read the Workers Logs. A Postgres error means Neon (3.4). A stack trace from
     a fresh deploy means 3.2. The container never starts: 3.7.
  2. Healthy, but the API hangs or keeps 5xx-ing. A container whose Node stops answering `/health` at two
     5-minute checks in a row restarts itself; the DOWN alarm then says "the API process hung twice in a
     row and was restarted". If it keeps 5xx-ing while `/health` answers, or the alarm says it "did not
     stop when told to": restart it by deploying the same `main` again, `tools/deploy/api.sh` (needs Docker;
     about 5 minutes; up to 30 seconds of 503s). For emergency deploys see 3.2.
  3. `ripwildcard.com` is down but the API is up: section 3.3.
- **Check:** `/health/ready` is 200, `ops wd:list` answers, and you can rip with a demo account.
- **Players:** "We're back online. Check Wallet and Collection for your latest balance and items. Email support@ripwildcard.com with your reference ID if anything looks off."

### 3.2 A bad API deploy
- **See:** errors start within minutes of `api.sh`.
- **Stop it now:** if it is writing bad data, switch to `closed` (1.2). Otherwise turn off just the feature
  that broke (1.1).
- **Fix (roll forward, never rollback):** `git revert <bad sha>` on `main`, push, then `tools/deploy/api.sh`.
  If the bad commit added a migration, check that the old code still runs on the new schema before
  deploying the revert. The script waits for CI, then for `/health/ready` to report the full commit
  SHA in `releaseSha`. The previous container may still answer 200 during the swap.
- During a freeze, use `FREEZE_OVERRIDE=1` only for an outage fix and explain why in the handoff.
  Only if production is down and CI itself is broken, use `SKIP_CI_CHECK=1` and explain why in the
  next commit. Both local overrides still require a clean checkout at the tip of `main`.
- **Check:** as in 3.1, then `node apps/web/paycheck/live-signin.mjs` (signs in against the live API), then
  CLAUDE.md rule 6 (alerts, `wd:list`, the live pay sheet).

### 3.3 A bad web deploy, or a blank site
- Only if the broken site blocks fetching its files for a repair, run `SKIP_KEEP_PREVIOUS=1 tools/deploy/web.sh`.
  Open tabs may need a reload. All checks still run and the new build publishes its asset list.
- `web.sh` rolls itself back if any live check fails. By hand:
  `cd apps/web/deploy && pnpm exec wrangler rollback -y --message "<why>"`. The web can be rolled back; the API can't.
- **Check:** `node apps/web/paycheck/live-signin.mjs` (iPhone Safari, Mac Safari and Chrome against the live
  site), then the pay sheet by hand.
- The vault opens by itself. The hand-opened one (First Light) is off; only `VITE_VAULT_LIGHT=1` at build time brings it back.
- A web deploy while the API is `readonly` or `closed` fails its live sign-in check and rolls itself back:
  deploy the web only when the mode is `open`.

### 3.4 Database (Neon): slow, cold, out of connections, down
- **See:** `API_SLOW` (the slowest 5% of requests took over 2.5 s for 3 minutes, counted only in minutes
  with 30 or more requests), 503 `BUSY` with reason `queue`, `lock_timeout`, `statement_timeout` or
  `unavailable` in the logs, and Neon's dashboard showing the compute suspended or maxed out. (Reason
  `provider` is Whop answering 429, not the database; `edge` is the Worker, 3.1.)
- **Stop it now:** a crowd can wait; the app retries on its own (1 to 2 s, then 2 to 4 s). If writes are
  failing halfway, switch to `readonly`. The ops commands and 1.4 still work on a slow database, in about 5 to 10 seconds.
- Opening a pack slows down first. `API_SLOW` comes after three slow minutes, so look before it does.
- **Fix:** Neon → wake or resize the compute (pin it for launch week, section 7). Too many connections:
  look at the `[metrics]` lines and `ops db:stats` (busy, queuedMax).
- **Restore (data is wrong, not just slow):** `frozen` first (ops through the API answers 503 from then on).
  In Neon, branch from the minute before the problem and look; or restore `production` to that minute.
  Flags live in the database, so a restore puts them back as they were then: with the direct fallback (1.4)
  set `payouts '*' off`, `withdrawals '*' off` and `deposits US off`, and run `db:verify`. Then `open`.
  Check every Whop payment and payout made after that minute against the database by hand
  (`ops deposit:check`, `ops wd:check`), then turn the switches back on.
- **Practised 2026-12-30:** a branch of `production` from two hours earlier (Neon → `production` → Create child
  branch → from a past point in time; auto-delete after 1 day) was made in 3 seconds and answered in 4 more.
  Its ledger checked out, and the migrations made since then applied cleanly. The new branch has its own host and the
  same user and password.
- **Practised 2026-12-31, with the API on it:** a branch from exactly 24 hours earlier was made in under 2 seconds. Every
  past pull on it still proved fair. The API ran on it from a Mac with fake payments and payouts and none of the
  providers' keys: ready in 3 seconds with the eight newer migrations applied, the ledger right, the three switches above
  off and a deposit refused; with deposits back on, a made-up player added funds and opened a pack. A restore loses
  everything after its minute: compare each table's count and newest row with `production` before choosing it. In 1.4's
  command, put the branch's address in place of `prod.env`'s `DATABASE_URL` and check its host first: unchanged, it acts
  on `production`. Not practised: restoring `production` itself, or `frozen` around it.

- **Neon down entirely** (`/health/ready` 503, Postgres connection errors): nothing to switch; the switches
  live in the database too. The catalog is served from the edge for up to an hour, then "Busy right now".
  Whop's webhooks fail and Whop retries them for days. Watch status.neon.tech. Once it's back:
  `ops db:verify`, `ops deposit:check` (credits eligible missed payments), `ops wd:list`.

### 3.5 Traffic spike, bots, abuse
- Per-IP limits are already in the Worker: sign-in emails, catalog 1,500 a minute, everything else 5,000.
  The API has its own for sign-in (`apps/api/src/signin-limits.ts`).
- One API container only while those counts are in its memory: a second would count apart.
  A restart or deploy clears them, when each alert was last sent, and any mail still waiting its turn (those
  players ask again). What each email has left (codes, tries a code) is in the database and stays.
- Whop's webhooks are never limited.
- To block one IP, a range or a country: Cloudflare → ripwildcard.com → Security → WAF → custom rule on
  `api.ripwildcard.com` **with `/webhooks/` excluded**.
- **Never** turn on Under Attack, Bot Fight or a challenge rule for `api.ripwildcard.com`. The app and
  Whop's webhooks can't answer a challenge.

### 3.6 Cloudflare itself is down
Nothing to switch: the site, the API, the Worker and the switches all run on Cloudflare. Watch
cloudflarestatus.com, then go through section 4.1 afterwards (`ops deposit:check` credits eligible missed payments).

### 3.7 The container won't start after a deploy
- **See:** `/health/ready` keeps failing after `api.sh`; the Workers Logs show the container exiting.
- **Fix:** "Invalid environment" names a missing or bad secret: `pnpm exec wrangler secret put <NAME>`
  in `apps/api/deploy`, then deploy again (section 4). A code error: roll forward (3.2). **Never `wrangler rollback`.**
- Meanwhile the catalog is served from the edge for up to an hour; payments wait at Whop and are credited
  once it starts (the webhook retries, then `ops deposit:check`).

### 3.8 Edge TLS: a host takes TLS 1.0/1.1 or RSA key transport
- **See:** the Edge TLS live workflow failed (`node apps/web/paycheck/live-tls.mjs` names the host and what it took).
- **Why:** these are Cloudflare zone settings (SSL/TLS → Edge Certificates: Minimum TLS Version, and the
  cipher list), plus img's R2 custom domain, which keeps its own. No Worker config or deploy sets them.
- **Fix:** `tools/deploy/edge-tls.sh` from main (needs `CLOUDFLARE_ZONE_TLS_TOKEN`: Zone Read and Zone Settings
  Edit on ripwildcard.com, Workers R2 Storage Edit). By hand: Minimum TLS Version 1.2, TLS 1.3 on, and the ciphers in `EDGE_TLS`
  (`live-tls.mjs --policy`). Good when the script's own check passes.
- **Known gap:** every host still takes RSA key transport. The zone's cipher list needs Cloudflare's Advanced
  Certificate Manager ($10 a month), left for now on 2027-01-02, so the workflow reports it without failing
  (`docs/gaps.md`). The rest was set by hand that day. Without the add-on the script stops at the ciphers.

### 3.9 Edge HTTPS: a host answers plain http, or sends no HSTS
- **See:** the Edge TLS live workflow failed at `node apps/web/paycheck/live-https.mjs` (it names the host and what it did).
- **Why:** Cloudflare zone settings (SSL/TLS → Edge Certificates: Always Use HTTPS, and HTTP Strict Transport
  Security). payout-lab and img (R2) aren't deployed from here, so only the zone closes their plain http.
- **Fix:** `tools/deploy/edge-tls.sh` from main (same token as 3.8). By hand: Always Use HTTPS on, and HSTS on
  with the values in `EDGE_HTTPS` (`live-https.mjs --policy`: a year, no includeSubDomains, no preload).

---

## 4. Money

Money paths unchecked in [gaps.md](gaps.md) are **not proven live**.

**Whop settings.** For an immediate pause use the switches in section 1.1. For a provider change,
edit `apps/api/deploy/wrangler.jsonc`. Set `PAYMENTS_PROVIDER=none` to close deposits,
`PAYOUTS_PROVIDER=manual` for manual transfers (requires `SUPPORT_EMAIL`) or `KYC_PROVIDER=manual`
for manual ID checks. Keep the webhook and keys for payments already in flight.

- In Whop → Developer, the key keeps the permissions below, and recipient (bill-pay) payouts stay on for the
  business. Subscribe `https://api.ripwildcard.com/webhooks/whop` to `identity_profile.updated` alongside
  payment, refund, dispute and payout events.

  | For | Permissions |
  |---|---|
  | Deposits | `checkout_configuration:create`, `checkout_configuration:basic:read`, `plan:create`, `access_pass:create`, `access_pass:update`, `payment:basic:read`, `payment:charge`, `payment:manage` (refunds) |
  | Withdrawals, every kind | `payout:withdraw_funds`, `payout:destination:read`, and reading payouts and our balance |
  | Withdrawals to a Plaid bank, also | `payout:transfer_funds`, `payout:transfer:read`, on **both** our account and the player's sub-account |
  | ID checks | `company:create_child`, `identity:read`, `identity:write`, `webhook_receive:identity_profiles` |

  The names in the first two rows are from Whop's docs (2026-12-30): the command below confirms them. Reading payouts
  and our balance has no name on record: check it in the dashboard.
- Before turning the ID check on, after changing the key, or before resuming (5.6), ask Whop what the key may
  do. Every line should say `"granted":true`; an account the key can't see answers `false`, not an error:

  ```sh
  # from the repo root
  W=$(sed -n 's/.*"WHOP_ACCOUNT_ID": "\(.*\)".*/\1/p' apps/api/deploy/wrangler.jsonc)
  whop_may() { curl -s -H "Authorization: Bearer $(grep -E '^WHOP_API_KEY=' ~/.config/wildcard/prod.env | cut -d= -f2-)" -H "api-version-date: 2026-12-04" \
    "https://api.whop.com/api/v1/permissions?resource_id=$1&actions=$2"; echo; }
  whop_may "$W" checkout_configuration:create,checkout_configuration:basic:read,plan:create,access_pass:create,access_pass:update,payment:basic:read,payment:charge,payment:manage
  whop_may "$W" payout:withdraw_funds,payout:destination:read,payout:transfer_funds,payout:transfer:read
  whop_may "$W" company:create_child,identity:read,identity:write,webhook_receive:identity_profiles
  whop_may "${PLAYER:?Set PLAYER to the sub-account ID from ops user:identity for a player with a Plaid bank}" payout:transfer_funds,payout:transfer:read
  ```

  Without `&actions=…` Whop lists every action. Then two reads through the API: `ops deposit:check --dry-run`
  (payments) and `ops wd:check --dry-run` (sent payouts); neither may fail. Only a withdrawal Whop has paid proves
  payouts work. The API keeps Whop's answer about the Plaid pair for up to an hour (5 minutes when it was no).

- Apple Pay on the web needs `ripwildcard.com` registered with Whop.
- To rotate a secret, update the operator copy in `~/.config/wildcard/prod.env`. From
  `apps/api/deploy` on `main`, use the `secret put` command in section 3.7 with
  `WHOP_API_KEY` or `WHOP_WEBHOOK_SECRET` and enter the value at the prompt.
  During webhook rotation, comma-separate the old and new secrets until deliveries switch over.
- A settings change goes through a pull request first. After either change, run `tools/deploy/api.sh` from the
  repo root on clean, pushed `main` with CI passed.
  Check readiness and webhook deliveries before retiring old credentials.

### 4.1 A player paid and wasn't credited
- **See:** a player writes in; `DEPOSIT_CREDITED_WITHOUT_WEBHOOK` (the 10-minute watch credited it);
  `DEPOSIT_PAID_NOT_CREDITED` (it couldn't: the alert gives the payment and says whether to credit or refund it).
- **Fix:** `ops deposit:check` checks the last 48 hours. It allows 10 minutes for the webhook, then credits eligible
  payments once. Investigate "Need a look" and "not in this database" in Whop. You can also resend the delivery in
  Whop → Developer → Webhooks.
  Older than 48 hours, or a deposit closed uncredited: `ops deposit:credit <pay_…>` (the Whop payment id).
  It checks with Whop that the payment stands and matches the deposit's amount, reopens a closed deposit, and
  credits it once (running it again says "already credited"). After a partial refund the player keeps only what is
  left; after a full one there is nothing to credit. It refuses, in words, a different amount, a second payment for
  a credited deposit and a deleted account. Check in Whop what was already refunded before refunding any more there,
  and tell the player.
- **Check:** `ops deposit:check --dry-run` says "Every one that should be credited is."

### 4.2 Deposits failing for everyone
- **See:** `DEPOSITS_DECLINING` (5 players declined in 30 minutes and no deposit paid),
  `WEB_PAY_PROBLEM`, `WEB_BLOCKED` on a Whop or Google host, `WHOP_REFUSED`/`WHOP_ERROR`/`WHOP_NO_ANSWER`.
- **Stop it now:** `ops flag:set deposits US off`.
- **Fix:** keep deposits paused while you look: nobody can make a test deposit until they are on. Check Whop's dashboard: account status, required actions, a
  suspension notice (that's 5.6). If headers block Apple Pay or Google Pay, fix `apps/web/public/_headers`
  in a commit on `main`, push, and `tools/deploy/web.sh` once CI passes (it runs the paycheck itself).
- **Check:** once the fix is out and its checks pass, agree with whoever runs the incident to reopen.
  `ops flag:set deposits US on`, make one $10 deposit yourself, and check its Whop payment id, status and credit.
  If it fails, `ops flag:set deposits US off` again.

### 4.3 The Whop webhook is refused, or comes from another account
- `WHOP_WEBHOOK_REFUSED`: the signature check failed. The 5-minute jobs still look for missed payments (last 48 hours),
  refunds and disputes (last 7 days) once they are 10 minutes old. Read their alerts and check those records in Whop. Set the secret from Whop's webhook page
  with `pnpm exec wrangler secret put WHOP_WEBHOOK_SECRET` in `apps/api/deploy`. Commas separate several
  secrets, so old and new can overlap. Redeploy as above. In Whop → Developer → Webhooks,
  resend every delivery that failed meanwhile (the refunds and disputes among them).
- `WHOP_EVENT_OTHER_ACCOUNT` (critical, naming a deposit): a payment made to a Whop account that isn't ours.
  Nobody was credited. `ops user:hold` the player, then look in Whop.
- **Never** turn off or re-key the Whop webhook during launch.

### 4.4 Refunds, chargebacks, double payments
- A refund or dispute through the webhook takes the money back automatically and holds the player (`DEPOSIT_REVERSED`).
- `DEPOSIT_REVERSED_WITHOUT_WEBHOOK`: the 5-minute tick found a refund or chargeback in Whop's own lists
  (last 7 days) whose webhook never came, and took it back (once). Fix the webhook (4.3).
  `DEPOSIT_REVERSAL_NOT_APPLIED`: it couldn't: hold the player (`ops user:hold`) and look.
- Found by hand (Whop shows it, we don't): `ops deposit:reverse <depositId> <reason>`. The balance goes
  down, the rest is owed, and the player is held. `ops user:collect <email>` later takes what's owed.
- `CHARGEBACK_OPENED`: answer the dispute in Whop. Often the money was already refunded: show that.
- A dispute in whole dollars, under $1 less than the charge ($107 on $107.25), is read as the whole charge; the
  `DEPOSIT_REVERSED` alert says so. If the bank really took only what it says (Whop's dispute page),
  `ops dispute:round-back <depositId> <disputeId> <reason>` gives the player those cents, once. The dispute and hold stand.
- `CHARGEBACK_WON`: the deposit stays reversed and the player stays held.
  `ops deposit:restore <depositId> <disputeId> <reason>` gives back what that one dispute took (what they still
  owe is cancelled first, the rest goes to the balance; once per dispute). A refund or another dispute on the
  same deposit stays taken back, also one that came after the dispute and found nothing left to take (a
  $100 dispute, then a $30 refund: the dispute won gives back $70). A refund or dispute that took nothing
  can be named the same way when it is won or undone: it gives back what it alone still holds back, which
  may be $0, and stops counting against later restores. The same holds for one that took money while others
  still cover all of it (a $100 refund and a $100 dispute, both undone: the first says $0.00 given back, the
  second gives back the $100). Run it with a wrong id and it lists the deposit's reversals. A reversal made
  by hand (`deposit:reverse`) has no dispute id: name it by the ledger transaction id from that list, or
  `by_hand` when it found the deposit already taken back in full and took nothing (it prints the name; once
  that one is restored, a new `deposit:reverse` is a new claim and takes what is there; a Whop webhook
  with no id never is, so reverse a real second one by hand). The hold
  stays: `user:release` after a look.
- `DEPOSIT_PAID_TWICE`, `DEPOSIT_SUCCEEDED_AFTER_FAILED`, `DEPOSIT_REFUND_FAILED`: a payment that won't be
  credited, which we refund automatically. Read the end of the alert: "refunded" means nothing to do;
  "REFUND FAILED" means refund it in Whop yourself.
- `DEPOSIT_PAYMENT_UNMATCHED`, `REFUND_UNMATCHED`, `DEPOSIT_AMOUNT_MISMATCH`, `DEPOSIT_PROVIDER_MISMATCH`:
  nothing was credited and nothing refunded. Find the payment in Whop and refund it there
  (`deposit:credit` refuses these on purpose), and tell the player. An amount Whop hasn't given yet is not one of
  these: don't refund it, the 10-minute watch credits it or says so (4.1).
- `DEPOSIT_REFUNDED_BEFORE_CREDIT`: it was refunded before it could be credited. Nothing to do, unless that
  refund was a mistake.
- `DEPOSIT_PARTLY_REFUNDED_BEFORE_CREDIT`: part of the payment was refunded before its credit landed. The
  deposit is credited and each refund taken back off it, so the player has what is left, and they are on a
  payments hold like after any refund: look, then `ops user:release <email> <code>`. If Whop's refund list and its refunded
  total don't agree yet, nothing is credited (`DEPOSIT_PAID_NOT_CREDITED` says so) and it is tried again
  every tick. A deposit closed as refunded before 2026-12-27 when only part was: `ops deposit:credit <pay_…>`
  credits the rest.

### 4.5 Withdrawals not going out
- **See:** `WITHDRAWALS_NOT_PAID` (unpaid after 30 minutes, with the reason; repeats every 6 hours),
  `WITHDRAWAL_PAYOUT_ERROR` (critical after 20 minutes of failures), `ops wd:list`.
- **Whop balance too low** (the most likely one; `PAYOUTS_SHORT_OF_FUNDS`, once per shortfall, then daily):
  add money to Whop's balance. Payouts retry every tick by themselves, oldest first; players see
  "Waiting to send" meanwhile. When older ones we can't cover use up a whole tick, the next starts with those not tried yet. Card money takes about 2 days to settle at Whop.
- **Account on hold:** `ops user:identity <email>` lists why; once each is settled, `ops user:release <email> <code>`, or `ops wd:reject <id> <reason>` (the money goes back to
  their balance; it is refused if Whop already sent it).
- **By hand, now:** `ops wd:send <id>`. It can't pay twice. The alert names it while Whop keeps failing.
- **Whop's answer was unclear** (a timeout, a 5xx, a page that isn't its API's, a list that can't be read): the withdrawal
  waits until it's certain whether the money went out. Each tick repeats the same request, same key and quote, for 23 hours,
  then only looks for it on Whop's list. A refused repeat, an empty list or time passing settles nothing: no new payout, no
  refund, and `ops wd:reject`, `wd:pay` and `wd:reclaim` refuse. A 401 or 403 to a payout or transfer is such an answer too: the alert
  says it looks like our key's access, so check the key and its permissions in Whop. A withdrawal waiting for a person now and then is right; paying twice isn't.
- **`WITHDRAWAL_UNRESOLVED`** (critical after 30 minutes, then daily): look in Whop's dashboard for the payout or transfer the alert
  describes. If it's there, leave it: it settles by itself. If it isn't, 24 hours after the last send (the alert gives the
  time; the same request is repeated for up to 23 hours first): the command in the alert, `ops wd:unresolved <id> --not-made --confirm 20.00` (the withdrawal's amount). It asks Whop once more, then the next tick sends a new one
  (or `ops wd:reject` returns the money). Never run it without looking: it is the only thing that allows a second payout.
- **Whop answered with a code we don't list** (`upstream_timeout`, say): it isn't taken for a refusal, so the withdrawal waits as above. When
  Whop's docs give the code as a refusal of a payout or transfer, add it to `REFUSAL_CODES` in `apps/api/src/whop.ts`.
- `WHOP_REFUSED` with code `unreadable_list`: Whop answered 200 with something that isn't a whole list. If it goes on, ask Whop.
- **Whop refused** (`WITHDRAWAL_PAYOUT_REFUSED`; decided once, never sent again, and a linked bank's money comes back to us first): the withdrawal was already rejected and the money is back in
  the player's balance. Tell the player, and ask them to check their bank details. To tell whose problem it is, never
  go by the wording: use the HTTP status and Whop's `code` in the `WHOP_REFUSED` alert for the same call (one per kind
  every 6 hours, so it may be an earlier one). If the reason only names a payout or transfer and its status ("payout … is
  denied"), Whop took the call and no `WHOP_REFUSED` was sent: open that record in Whop's dashboard. Two or more
  players with the same answer: treat it as Whop's side, stop payouts and go to 5.6. A 401 or 403 is always the key or
  the account.
- **Stop it now:** a suspicious account gets `ops user:hold <email> <reason>`. Every payout, queued ones
  too: `ops flag:set payouts '*' off`. New requests: `ops flag:set withdrawals '*' off`.

**The bank name check** (`bank_name_check`, off by default). On, a withdrawal from the website to a typed-in bank is sent to Whop
with `acknowledge_bank_warning`: false first, true once the player says the name is right. Off, the field is left out and the name
isn't checked. Linked banks and the iPhone app never send it.
- **Turn it on** only with someone watching the next typed-in withdrawal, after the web and the API are both deployed:
  `ops flag:set bank_name_check '*' on`. Then make one from the website, to a typed-in bank.
- **Good:** `ops wd:list` no longer shows it, there's no `WHOP_REFUSED`, and the payout is in Whop's dashboard.
- **The bank couldn't confirm the name:** `WHOP_REFUSED` for `/payouts` with code `bank_warning_not_acknowledged`, then
  `WITHDRAWAL_PAYOUT_REFUSED`. The money is back in the balance and the page asks the player. Look in Whop's dashboard for a payout
  left behind by the refusal, and write down what you find in `docs/gaps.md`.
- **Turn it off at once** if Whop refuses with any other code or a 400 or 422 about the field: every typed-in withdrawal from the
  website would be returned. `ops flag:set bank_name_check '*' off`. It applies to the next payout, waiting ones too. Money already
  returned is in the balance: the player withdraws again.

### 4.6 Withdrawals sent but not arriving, bounced, stuck
- `WITHDRAWALS_LATE`: past the first window Whop gave, even if it has moved the days since. `ops wd:check --dry-run` shows Whop's status and the bank trace;
  give the player the trace number.
- `WITHDRAWAL_RETURNED_TO_REVENUE` (critical): a payout came back after the player deleted their account, so
  the money was booked to revenue. The alert has no email: find the player
  through the Whop payout id in it. Money pays them back and checks it in Whop before closing the case.
- `WITHDRAWAL_RETURNED`: the bank sent it back and the money is in the player's balance again. Ask them
  to update their bank in Withdraw. Never ask for bank details by email.
- `WITHDRAWAL_HELD_IN_SUB_ACCOUNT` or `WITHDRAWAL_RETURN_STUCK` (Plaid): the money is in the player's
  Whop sub-account. A requested one: `ops wd:reclaim <id> <reason>` transfers it back to ours and rejects the
  withdrawal in one step (the money is in their Wildcard balance once). If it says the transfer back is
  processing, run it again in a few minutes. A paid one that bounced: the 5-minute tick brings it back by
  itself (`ops wd:check` to do it now). By hand, if Whop's API won't: transfer it back in Whop's dashboard,
  `ops wd:returned <id> <ctt_…>`, then `ops wd:reject` (`ops wd:return` if it was paid). Once the money is recorded as back, nothing is
  sent for that withdrawal again, and ops are told until it is refunded. It takes only a finished transfer of the same amount from that
  sub-account to ours, made after the withdrawal was asked for and not another withdrawal's.
- `WITHDRAWAL_PAYOUT_MISMATCH` or `WITHDRAWAL_PAYOUT_STATUS_UNKNOWN`: nothing was changed. Look at Whop before
  you touch it. A mismatch is a payout that isn't the one on record, or one with another withdrawal,
  amount or account than ours. Critical: the withdrawal was already refunded, or paid by another payout. Find the payout at Whop, and if it's really that
  player's, ask Whop to cancel it. `WITHDRAWAL_WATCH_FAILING`: Whop can't be read, so bounces go unseen until it can be.
- A bank can send a payout back weeks after it arrived. The tick keeps asking Whop about every `paid`
  payout: twice a day for the first week, daily until day 90, weekly after that (25 of these per tick, the
  longest unasked first). So a return whose webhook never came is put back within a day (a week past day
  90) with the same alerts as above. One Whop can't answer for is retried after 15 minutes, behind the
  others. `ops wd:check` asks now, due or not: the 25 longest
  unasked each run, so run it again to go further down the list.
- `ops wd:return <id> <reason>`: a paid withdrawal came back and the tick hasn't seen it. It asks Whop for the payout and refunds only if
  Whop says it failed, was canceled or came back. One still on its way, or that can't be read, is refused. For one Whop finished, or one
  paid by hand, see the money back from the bank first, then
  `ops wd:return <id> --bank-sent-back --confirm 20.00 <reason>` (the withdrawal's amount; it is written to the audit log). From a
  player's own Whop account, move the money back to ours and record it with `ops wd:returned` before either.
- **A payout made in Whop's dashboard:** record it with `ops wd:pay <id> <wdrl_…>`. It is refused if it names another withdrawal, is for
  another amount or currency, came back, is recorded already, or can't be read. Put `Wildcard withdrawal <id>` in its note if you can; without
  one it is taken on your word, and only you refund it: `WITHDRAWAL_PAID_BY_HAND_CAME_BACK` (critical, daily) says it came back. See the
  money at Whop, then run the command in the alert.

### 4.7 Stolen cards, cash-out attempts
- Card money can be ripped at once but not withdrawn until Whop settles it (5 days if Whop gives no date, never over 14). A changed payout destination waits
  48 hours. Every withdrawal needs Whop's ID check.
- **Stop it now:** `ops user:block <email> <reason>` (it holds their queued withdrawals and shipments too),
  then `ops wd:reject` / `ops ship:cancel` to close them.

### 4.8 The ledger
- `LEDGER_DRIFT` (critical): switch to `readonly` and `ops flag:set payouts '*' off` now (`frozen` if the
  webhooks or the jobs are writing it wrong; then only 1.4 works). `ops db:verify` lists the problems. Nothing moves
  again until it says "The ledger checks out". If it's a bad deploy, roll forward. If it's bad data, 3.4 Restore.
- `LEDGER_CHECK_FAILED`: the check itself couldn't run. Run `ops db:verify` by hand.

---

## 5. Rips, packs, prizes, players

### 5.1 A pack is priced wrong or pays too much
- **Stop it now:** `ops pack:pause <slug> <reason>`.
- **Fix:** `ops pack:price <slug> <usd> <reason>`, or `ops pack:ev <slug> <percent> <reason>` (±5 points
  of the band). Both re-solve the odds. One product: `ops price:override <product_key> <usd> <reason>`
  (re-solves every pack holding it; `ops rebalance` also puts back units the price feed had taken out).
- `pack_auto_paused`: the odds couldn't be solved to the target (within 0.1 point) or left their band, so the
  pack paused itself. `ops rebalance --dry-run`, then `ops rebalance` (it puts the pack back on sale if the odds fit).
- `pack_ev_drift`: a live pack paid 0.5 points or more off its target. The 5-minute tick already re-solved it
  (or paused it: the alert says which). Every price change re-solves, so something changed a price another
  way: find it in the audit log and `price_quotes`.
- No pack can pay 100% or more: creating one, activating one or ripping one is refused.
- `reprice_held`, `reprice_aborted`, `daily_reprice_failed`, `rebalance_pack_failed`: prices weren't
  changed. Read the alert. Nothing is unsafe; packs stay on their old prices.
  If a pack fails in the daily run, all are priced again every 5 minutes, past midnight too until the next day's run,
  and you hear of it after 30. `reprice_held` comes once per product and price; the daily email lists what is still held.
  A supplier's price asked for before a person set theirs is listed as `NOT APPLIED`.

#### Add confirmed details to existing prizes

Use the ops CLI from section 1 after the updated catalog is deployed. It fills only missing
sizes, shades and specifications on matching stock and previously won items. It leaves existing
facts, prices, product keys, odds and proof snapshots alone.

1. Run `ops catalog:facts --dry-run` and check the count. Stop at zero.
2. Run `ops catalog:facts`. Before writing, the CLI saves the matching item IDs, one per line,
   in a private file on your computer and prints its path. Keep the file somewhere safe outside
   the temporary directory with its original filename. Each changed item has an audit entry
   with that filename, the admin and the old and new confirmed details.
3. Run `ops catalog:facts --dry-run` again. Repeat steps 2 and 3 until the count is zero.
   Keep every file. New wins during the run can add items to the next pass.

To undo, run `ops catalog:facts --undo /path/to/catalog-facts-<id>.txt` with the actual saved path,
newest file first. It restores only the recorded changes for those IDs whose confirmed details
still match the run. Compare the restored count with the original updated count. Check skipped
items in the audit log before making any further changes. A dry run will count undone items again.

### 5.2 A prize is sold out at its store, or can't be shipped
- Decided 2026-12-19, reaffirmed 2026-12-27: when a won product is out of stock or has stale/unverified
  stock, we find that exact item at another site and ship it, no substitute. Wallet credit only as the
  last resort below.
- Since 2026-12-27 a sold-out item stays in its packs at its last good price and can be won on
  purpose, so expect `SOLD_OUT_WIN` every time one is won, not only between stock checks. It still
  leaves its packs with no price, a move over 50%, a reading over 3 days old, or when the product is
  gone for good.
- `SOLD_OUT_WIN`: a player won (or requested shipping for) a product whose latest stock reading is
  out of stock, stale (3+ days), or unverified. Source the exact item from another site and ship it:
  `ops ship:list` for the address, then `ops ship:mark <id> <carrier> <tracking>` (that emails the
  player). Always emailed (exempt from the hourly cap) and retried on delivery failure. A demo account's
  win sends nothing: a demo prize is never shipped.
- Last resort only (if the owner confirms it truly cannot be had anywhere): `ops ship:cancel <id> <reason>`
  (refunds the $9.99 fee, item back in their collection), then `ops pull:buyout <shipment id> <reason>`:
  100% of its value at the reveal goes to their balance, booked like a sell-back. Tell the player first.
  Run the two commands one right after the other: in between, the item can be sold back at today's lower
  offer, and the buyout then answers `INVALID_STATE`. If that happens, the player is owed the rest of the
  reveal value: tell the owner before replying to them.
- A parcel lost, damaged or wrong **after** it left: `ship:cancel` and `pull:buyout` refuse it. When the owner has decided,
  `ops ship:credit <id> <lost|damaged|wrong> --dry-run`, then the line it prints; or, when another one was sent,
  `ops ship:replaced <id> <lost|damaged|wrong> --dry-run` and its line. One or the other, once ever.
- Confirm the request and address in `ops ship:list` before buying. When the carrier confirms delivery,
  run `ops ship:delivered <id>`. Daily cleanup clears delivered addresses for closed accounts.
- `SHIPMENT_CANCELLED_BY_DELETION`: a player deleted their account with a shipment waiting. If you already
  bought the item, keep it for stock; nothing goes to the player.
- `SHIPMENTS_WAITING`: a shipment has waited over a day. `ops ship:list`: one marked `HOLD` or `BLOCKED` can't
  be sent, so settle that first (`docs/support.md`) and don't buy it yet. Otherwise buy it, then
  `ops ship:mark <id> <carrier> <tracking>` (that emails the player).
- The evening store check (`docs/stock-check.md`) is what knows an item is sold out; it no longer
  takes it out of its packs. `store_check_stale` names stores missing last evening's check.
  `store_check_stale_products` names individual products unread for 3+ days. See `ops launch`
  for the last stock date per store and `docs/stock-check.md` for recovery.

### 5.3 Sign-in
- **Codes not arriving** (`EMAIL_UNAVAILABLE`, players see "We couldn't send the email just now"): almost
  always Resend's limit (10 a second) or an outage: dashboard → Emails, and status.resend.com. The alert has Resend's status
  and code (401 or 403: the API key or the sending domain). Meanwhile, Apple and Google
  sign-in still work: tell players to use them. The alert itself goes through Resend, so in an outage
  you may not get it: see 5.7.
- `SIGNIN_UNAVAILABLE`: we couldn't read Apple's or Google's signing keys. Keys read in the last 10 minutes still
  work; after that nobody can sign in with that one (players see "Apple sign-in isn't answering"). Emailed every
  15 minutes while players try. Email codes and the other button still work. Look at Apple's or Google's status
  page; it clears by itself.
- `APPLE_CODE_NOT_EXCHANGED`: Apple didn't take a sign-in's code (each reason at most every 6 hours). The player is
  signed in, but deleting that account can't revoke it at Apple. One `invalid_grant` alone is nothing.
  `invalid_client` or `bad_key`: check that key `APPLE_KEY_ID` is still active in Apple Developer → Keys.
- `APPLE_TOKEN_NOT_SAVED`: the same, but Apple took the code and our database didn't save the token: 3.4.
- `WEB_SIGNIN_NOT_KEPT`: a browser dropped the session. If more follow from one browser, sign in on it and
  look at the cookie. In Instagram or TikTok: "Open in Safari".
- `AUTH_CODE_GUESSING`: repeated wrong codes on one email (its account's id, or the email cut short when it has no account). Look for a pattern; block an IP with a WAF rule (3.5). An address with no password already gets no working sign-in codes after 10 wrong guesses in a day (its inbox is told to use Apple, Google or Forgot password); nothing else is locked.
- `SIGNIN_NETWORK_LIMITED`: sign-ins were refused for many different emails on one network (its address is in the
  alert). Usually a real crowd on shared wifi or a phone carrier: they are told when to try again; Apple, Google
  and mobile data are worth trying meanwhile. Don't block a network on this alert alone. Look
  first for an event or a creator's post, and in Resend → Emails at
  whether the addresses look real and the mail is delivered. At most one alert every 15 minutes.
- `SECURITY_NOTICE_NOT_SENT`: a player wasn't emailed about a change. Tell them some other way.
- A VPN or iCloud Private Relay can place a player in a blocked state, or outside the US. Tell them to turn
  it off for the site.

### 5.4 ID checks
Alerts name a player by id, never by email. Every `ops user:` command takes that id, whole; `ops user:identity <id>` shows their email.
If a command says a username is also the start of another player's id, give the whole id, or `@name` for the username.
- `KYC_REJECTED`: Whop rejected the player's ID check, so they can't withdraw. A rejection is final at Whop
  (the app tells them to contact support). Look at it in Whop's dashboard (the `idpf_` id is in the alert)
  and answer the player; their balance stays theirs.
- `KYC_ACTION_REQUIRED`: Whop needs more from the player. Find the verification (its id is in the alert) in
  Whop's dashboard, tell the player what's missing, then `ops user:kyc-sync <email>` once they've sent it.
- `ops user:kyc <email> verified` overrides Whop. Only after you've seen the ID yourself (`ops user:identity <email>`), never by email.

### 5.5 Reported players, crashes
- `USER_REPORTED`: the alert has the report's id and its note's length; `ops reports` shows the note. Then `ops user:rename`, `ops user:clear-username` or `ops user:block`.
- `WEB_CRASH`: one screen crashed in a browser. If many come in, it's a web bug: roll back the web (3.3).
- `WEB_BLOCKED` is emailed only when a pay sheet was open or the host is a payment one (Whop, Apple, Google).
  On a host we don't use it's usually a browser extension: ignore it.

### 5.6 Whop suspends the account
**First** `ops flag:set payouts '*' off`, before you know what Whop is answering. Then
`withdrawals '*' off` and `deposits US off`, so nobody gets an error halfway, post the status note (section 6), and
contact Whop. Balances stay safe in the ledger.

What a queued withdrawal does when Whop won't pay it:
- **Waits and is tried again** (a payout or transfer only as the same request, see 4.5): 401, 403, 408, 409, 429, any 5xx, no answer, a code starting `idempotency_`, not
  enough settled money, or a failed look-up of an earlier payout or transfer. For a Plaid bank, also any refusal
  of the first transfer to the sub-account.
- **Is rejected and refunded:** any other 4xx on the payout or its quote (a 400), a payout Whop lists as failed,
  denied or canceled, or a first Plaid transfer that ends `failed`. For a Plaid bank the refund comes only once the
  money is back from the sub-account; until then it waits.

**With payouts off, no withdrawal goes out, but the check of payouts already sent keeps running.** If one bounced, it
moves a Plaid player's money from their sub-account back to ours and puts the withdrawal back in their balance.
Only `frozen` (1.2) stops that too. Expect `WHOP_REFUSED` (critical on a 401 or 403), `WITHDRAWAL_PAYOUT_ERROR`,
`WITHDRAWAL_WATCH_FAILING` and maybe `JOBS_FAILING` while it lasts.

**Resume, in this order**, once Whop's dashboard is clear and every check in section 4 passes. Don't go on to the next
step until this one's end is met:
1. **Deposits.** `ops deposit:check`, again after 10 minutes if any were "paid under 10 minutes ago". It looks back
   48 hours only, and it can end with "Need a look". Done when it says "Every one that should be credited is", with
   none under 10 minutes or "not in this database", and every exception is settled: what it left, and, if Whop was
   out for longer, each older payment in Whop's dashboard with no credit here. Credit it
   (`ops deposit:credit <pay_…>`) or refund it in Whop. One refunded in full drops off the list.
2. **Ledger.** `ops db:verify` says "The ledger checks out". If not, stop: 4.8.
3. **Payouts. Switching them on sends the whole queue.** A refused one is refunded and the next goes straight after, so
   watching the first can't save the rest, and nothing sends just one while payouts are off (`wd:send` refuses too).
   So first have Whop confirm the cause is fixed and payouts work, and save the `ops wd:list` output: step 4 checks
   those ids. Then `ops flag:set payouts '*' on`. If refusals come in, switch it off at once: that saves only the ones
   not tried yet. Oldest first, about 4 minutes of each 5-minute tick; one whose last try failed waits up to 10
   minutes more. Done when `ops wd:list` says "No requested withdrawals", or every one left has a known reason: on hold
   (4.5; `ops user:identity`), short of funds (add money at Whop), or money still in a sub-account (4.6). Check each one
   now, there and in Whop: `WITHDRAWALS_NOT_PAID` repeats every 6 hours, so its email can still name the old reason.
   If the list stops shrinking for 15 minutes with no reason, switch payouts off and look.
4. **Compare with Whop.** Find each saved id in `ops wd:list all`: a `paid` one has exactly one payout in Whop, the `ref`
   shown; a `rejected` one has none that went out.
5. **Ledger again.** `ops db:verify` is clean. If not, payouts off and 4.8.
6. **Reopen.** `ops flag:set withdrawals '*' clear`, `ops flag:set deposits US on`, then `ops flag:list`. Only now tell the
   players whose withdrawal Whop's trouble got `rejected` that the money is in their balance and they can ask again.
   Not one who is on hold (`ops user:identity`): their next request is refused until the hold is settled.

### 5.7 Resend is down
Sign-in codes, alert emails and alert texts all stop together (UptimeRobot doesn't use Resend; its emails
still come). Tell players to sign in with Apple or Google (section 6). Until Resend is back, every 15 minutes
by hand: `ops wd:list`, `ops deposit:check --dry-run`, `ops db:verify`, and the Workers Logs for
`[alert:` lines (every alert is logged even when it can't be sent).

### 5.8 Every other alert

- `WHOP_REFUSED`, `WHOP_ERROR`, `WHOP_NO_ANSWER`: Whop refused a call, failed, or didn't answer. One email
  per kind every 6 hours, naming the call, the status, Whop's code and type, the fields or permission it names, the first
  deposit, withdrawal, payment or player it was for (when the call names one), and the next step.
  A code or a message is there only when it is one we list (`apps/api/src/provider-said.ts`), since it can repeat a
  player's details; otherwise the alert says "a code we don't list" and how many characters aren't shown. Two emails that
  read the same are two different answers. To read all of it, find the payment, payout or transfer in Whop's dashboard
  by the alert's time, call and ids. One that keeps coming up and names nobody can be added to the list. A 401 or 403 is critical: the key or the account (5.6). Otherwise
  read the call it names; a deposit or a payout it stopped has its own alert in section 4.
- `JOBS_FAILING` (critical): one step of the 5-minute jobs has failed 3 times in a row. The message names the step.
  Deposit or payout steps: section 4. Ledger: 4.8. Pricing: 5.1. Look in `pnpm exec wrangler tail` for "job tick step failed".
- `ALERTS_SUPPRESSED` (critical): over 40 routine alert emails in an hour, so the routine ones are paused for
  the hour. Money and critical alerts still go out. Look at what flooded, in the logs.
- `WEBHOOK_KEY_MISSING` (critical, at startup): deposits are pending but the Whop webhook secret isn't set.
  Set it (4.3).
- `DEPOSIT_WALLET_PAY_FAILED`: Apple Pay or Google Pay failed without a refusal from Whop. If Whop took the
  money, the webhook or the watch credits it; check with `ops deposit:check --dry-run` after 10 minutes.
- `DEPOSIT_CHARGE_UNSETTLED`: an Apple Pay or Google Pay charge still has no answer after 30 minutes (Whop never
  answered, or the API stopped mid-charge). It names each deposit, charge and age, once. Look the deposit up in Whop
  (its id is in the payment's metadata). Paid: `ops deposit:check` (last 48 hours) or `ops deposit:credit <pay_…>`.
  No payment, or a failed one: nothing was taken, and the player can pay again with a new deposit.
- `DEPOSIT_COST_MISSING` (warning): a credited Whop deposit still has no cost record after 24 hours. Each deposit is
  listed once. Look up the payment in Whop and check for a USD total and amount after fees, then check for
  `GET /payments/:id` alerts and `could not record Whop deposit cost` in the API logs. The job keeps trying.
  For reporting, the deposit cost is the credited amount minus `deposit_costs.after_fees_cents`.
- `KYC_REVIEW_REQUESTED`: only with `KYC_PROVIDER=manual` (production uses Whop). Follow the steps in the alert.
- `APPLE_REVOKE_FAILED`: the Apple token of an account that was deleted or moved to a new email wasn't revoked. Nothing for players.
- `ACCOUNT_NAME_CORRECTED`: someone ran `user:legal-name`. Check it was meant. If not, `ops user:hold <email> <reason>`, then look.
- `ACCOUNT_EMAIL_MOVED`: someone ran `user:move-email`. Check it was meant. If not, leave it blocked and on hold (it already is)
  and move it back with the same command. "Already belongs to an account": the old address has signed in again and opened a new one.
  `ops user:close <old email> --dry-run`: only if that shows $0.00 and 0 items, run the line it prints, then move back.
  Anything in it: stop and ask the owner. Then `user:release` and `user:unblock` the account moved back.
- `DEPOSIT_RESTORED`: someone ran `deposit:restore`. Check it was meant, then `user:release` when it's fine.
- Routine, no action: `WITHDRAWAL_REQUESTED`, `WITHDRAWAL_SENT`, `WITHDRAWAL_ARRIVED`, `SHIPMENT_REQUESTED`
  (buy it and `ship:mark`, 5.2), `daily_reprice`.
- Fulfilment sourcing: `SOLD_OUT_WIN` (5.2 — buy from another site and ship).
- `prices_busy`: one price command has run for over 30 minutes and holds up all others. If it is stuck, restart the API.
- Pricing, no rush (packs keep their old prices): `prices_not_refreshed`, `store_check_stale` (5.2),
  `store_check_stale_products` (5.2), `live_price_failed`, `maintenance_failed` (the nightly cleanup; the next tick retries).

### 5.9 Wildcard Data is old or down

It only reads the main database, so nothing here touches players or money. The `Wildcard Data live` run on GitHub
fails when its numbers are over 35 minutes old.

- **The page says why.** "The main database couldn't be read": Neon is down (3.4), or the role `wildcard_data` lost its
  password or a column (a migration renamed one: change `packages/data/src/source.ts`, then deploy).
- **The exact error:** `cd apps/data/deploy && pnpm exec wrangler tail`, then press Refresh on the page.
- **"A total doesn't match the ledger":** `ops db:verify` first (4.8). If that passes, the dashboard's own sum is wrong:
  trust `ops`, and fix `packages/data/src/model.ts`.
- **Deploy:** `tools/deploy/data.sh`, from main. **Undo:** `cd apps/data/deploy && pnpm exec wrangler rollback`.
- **Who gets in:** the Cloudflare Access policy and `DATA_ALLOWED_EMAILS` in `prod.env`, then deploy. Both must have the person.
- Never change `PLAYER_KEY_SECRET`: every player would get a new key.
- **Order:** a version that reads a new table or column needs the API deployed first (its migration makes them); the
  deploy stops at the role otherwise. The site's visit count needs this Worker's `Visits` entrypoint, so the site goes last.
- **Entered costs and visits** exist only in the D1 database `wildcard-data`; a refresh never touches them. Lost or wrong:
  `wrangler d1 time-travel restore wildcard-data --timestamp=<before>` (30 days back), then press Refresh. A removed cost
  stays in the table `costs` with who removed it.
- **Profit** counts what is recorded: Whop's fees (`deposit_costs`, 5.8) and the costs entered on the page. What has none yet is listed there.

---

## 6. Telling players

### Account closure requests

Verify the request from the account email. Check holds, unsettled payments and transfers first.
Any unused added funds: stop before closing and ask the owner, who has them refunded or lets the player play them first. Never ask
for a purchase. `user:close` refuses until none are left. Explain the resolution and any remaining forfeiture before confirmation. Confirm closure only after
the account is closed. The commands are `ops user:close <email> --dry-run`, then the line it prints ([support.md](support.md)).

### Support replies

Every reply about money should state the last confirmed state (matching Activity in Wallet), what the player should do, and when the next update comes. See [support.md](support.md) for templates.

- After confirming no store can ship, before canceling, tell the player: "We couldn't source your item, and your shipment is currently in Getting ready. We plan to cancel the shipment and credit your balance with the $9.99 fee plus [amount], its value when you pulled it. No action is needed from you unless you have questions; we'll update you by [day, time, and time zone] once it's posted."
- For the wrong item or damage, state the shipment status, ask for the item name, tracking number, and photos of the item, box, and label (and ask them to keep the box and label), and give `[day, time, and time zone]` for the next update. For a missing credit, say what Activity shows, ask for the amount, date, and payment reference (never card details or a second payment), and give `[day, time, and time zone]` for the next update.

### Service updates

Short, honest, no blame. Post it where the creator's audience is, and answer support from the same text.

- Paused: "Adding funds is temporarily paused while we check an issue. Please don't try to add funds again right now. If you already paid, check Activity in Wallet for the latest status. We'll post the next update by [time and time zone]."
- Payouts stopped: "Withdrawals are temporarily paused while we look into a payout issue. Check Activity in Wallet for your latest status (`Processing`, `Waiting to send`, or `On hold`), and please don't submit another withdrawal for the same amount. Queued requests will be retried or returned to your balance once payouts resume. We'll post the next update by [time and time zone]."
- Withdrawals slow: "Some withdrawals are taking longer than usual. Check Activity for the latest status. Please don't submit the same withdrawal again. We'll post the next update by [time and time zone]."
- Sign-in: "Sign-in codes are delayed or unavailable right now. Sign in with Apple or Google if your account uses that email, or check back later. We'll post the next update by [time and time zone]."
- Back: "The issue is resolved and services are back to normal. Check Wallet and Collection for your latest status, and email support@ripwildcard.com with your reference ID if anything still needs a look."

---

## 7. Before a busy day

**The day before**
- [ ] Send yourself a sign-in code.
- [ ] Whop's balance covers expected withdrawals. Required actions are empty.
- [ ] Neon `wildcard-prod`: scale to zero off and enough compute for the crowd. Lower the minimum again after.
- [ ] `pnpm exec wrangler whoami` and `pnpm exec wrangler kv key get mode --binding MODE --remote` work in `apps/api/deploy`.
- [ ] Docker Desktop starts, and `gh auth status` works (the deploy scripts need both).
- [ ] An alert text reaches the phone: `pnpm exec wrangler secret list` in `apps/api/deploy` shows
  `ALERT_SMS_EMAIL` is set; send a short email to that address from the alert inbox and see it arrive.
- [ ] Confirm a backup operator can wake the stock Mac and see alerts. The 18:15 store check
  runs during deploy freezes. Verify each store's date in `ops launch`.
- [ ] Confirm UptimeRobot checks `/health/ready` every five minutes and alerts by email and app.
- [ ] Decide who watches the inbox and who may run the switches in section 1.
- [ ] With the owner present, practise once: `flag:set` and undo, `payouts '*' off` and `on`, `pack:pause` and undo,
  a `category:<id> '*' off` and `clear`, `readonly` and `open` (and a `flag:list` while it's `readonly`).
- [ ] `ops db:verify` checks out; `ops flag:list` shows `deposits US on`, `packs US on`.

**No deploys from two hours before to four hours after, or between 07:30 and 11:00 ET, except to fix an outage.**
Two hours before the event, run `tools/deploy/freeze.sh 6` on the deploy Mac (`status` says until when, `off` lifts it). `api.sh` and
`web.sh` refuse while it lasts. For outage fixes see 3.2.
The freeze is per Mac (`~/.config/wildcard/deploy-freeze`): don't merge to `main` in that window either.

**The first hour, in order:**
1. `/health/ready` is 200 and the alert inbox is quiet.
2. One of the team adds $10 with Apple Pay or a card on the live site, and it's credited.
3. `ops deposit:check --dry-run` says every one that should be credited is.
4. `ops wd:list`: nothing stuck.
5. Whop: balance, required actions (empty), Developer → Webhooks (deliveries succeeding).
6. Resend: Emails (sign-in codes delivered), Usage.
7. `node apps/web/paycheck/live-signin.mjs` passes.

**Starting at the event, check every 15 minutes for six hours, including the first hour:** the alert inbox, `ops wd:list`, `ops deposit:check --dry-run`,
`/health/ready`, Whop's payments and balance, Resend usage.

**Three days later,** run `ops stats 3` and record first-time depositors, repeat depositors, parcels and withdrawals. The last two count
parcels and withdrawals, not people.
