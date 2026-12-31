# Rules for changing this repo

`main` on GitHub is production. Deploy only from `main` with `tools/deploy/api.sh` and
`tools/deploy/web.sh` (they refuse anything else, and wait for CI to pass on the commit: on
2026-12-15 a commit that failed CI was deployed). Never `wrangler rollback` the API.
Roll forward with a revert on `main` ([runbook 3.2](docs/runbook.md#32-a-bad-api-deploy)).

## Money paths: deposits, wallet pay, withdrawals, refunds, webhooks

On 2026-12-11 two things were broken in production and nothing on our side knew. Every withdrawal
was refused by Whop (our `Idempotency-Key` was over its 255-byte limit; the test fake accepted any
key and used a 4-character quote token where real ones are 634). And the site's own security
headers blocked Google Pay's logo and frame (every test stubbed Whop's script). A partner found
both. These rules exist so that cannot happen again; a change that touches money follows all of them.

1. **A provider's refusal is never silent.** Whatever the code decides to do with an error from
   Whop (retry, decline, wait), a person hears about it. `whopClient` already reports every refused
   or unanswered call (`whopErrorAlerts`); do not catch a provider error anywhere else without an
   alert, and never classify an error by matching words in its message.
2. **Money that hasn't moved is never silent.** A withdrawal unpaid after 30 minutes
   (`WITHDRAWALS_NOT_PAID`) and a payment Whop took that we haven't credited after 10
   (`deposit-watch.ts`) both tell ops. A new money flow gets the same kind of check before it ships.
3. **Test fakes obey the provider's real limits.** A fake Whop enforces what the real one does
   (header sizes, required fields, the shape and size of real tokens) and fails the request when we
   break them. When a real response surprises us, the fake learns it in the same change.
4. **The browser's side is tested with the provider's real scripts.** `pnpm --filter @rip/web
   paycheck` loads the real wallet button with Whop's and Google's own scripts in Chrome under
   `apps/web/public/_headers`. Run it after touching those headers, `@whop/elements`, or
   `apps/web/src/features/wallet`. The web deploy runs it and stops if it fails; do not deploy
   around it. `apps/web/test/headers.test.ts` pins what the headers must allow.
5. **A money path is not done until real money has gone through it in production** and the
   provider's own record was checked (the Whop payment or payout id, and its status). Until then,
   say "not proven live" wherever it is reported, and list it in `docs/gaps.md`.
6. **After a deploy that touches money, look.** The API's alert emails, `ops wd:list`, and the
   pay sheet on the live site. A deploy that "went fine" proves the code started, nothing more.

## Signing in

On 2026-12-13 nobody could stay signed in on Safari (a preload in the web worker) and every test
passed, because tests run without the worker, on one origin, in today's WebKit. So:

- `tools/deploy/web.sh` signs in on iPhone Safari, Mac Safari and Chrome against the live API,
  before the deploy (this build through the real worker) and after it (rolls back on failure).
  Do not deploy around it. Logins: `~/.config/wildcard/livecheck.txt`.
- The worker never preloads or caches anything from the API.
- `e2e/old-safari.spec.ts` plays the app as Safari before 17.2: no `linear()` easing in
  `element.animate()` (use `waapiEasing`/`curveTiming` from `design/motion.ts`).

## 3D models

Everything a player can pull, whatever its odds, has its own 3D model. Add a product and its model together.

- `apps/api/test/picture.test.ts` fails if any product in any pack has none, and stocking refuses it.
- `three:coverage --live` checks the real site: every item in every pack on sale, and every file its
  model needs. The web deploy runs it, and GitHub every 6 hours (`three-live.yml`).
- Before switching a hidden category on: `three:coverage --live --all`. The site must have its models first.
- After changing models or `src/art/three`: `pnpm --filter @rip/web three:turn` builds each one and
  looks at it from four sides.

## Everything else

- Copy stays short on every screen. No spending or deposit limits, ever.
- Secrets live in `~/.config/wildcard/prod.env`; never print or commit them.

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. Route only to skills in the session's available-skills list; answer directly for quick questions or small scoped edits.

Key routing rules:
- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
- Author a backlog-ready spec/issue → invoke /spec
