# Wildcard (rip-platform)

Digital packs that each open to one real product: fragrances, makeup, wallets, tech, golf and LEGO.
Rip a pack, then sell the item back at a decaying share of its value, keep it, or ship it. Live at
https://ripwildcard.com. Money moves through Whop (deposits, payouts, ID checks); the database is
Postgres on Neon; the API and web run on Cloudflare.

- What Wildcard is, today: [`docs/WILDCARD.md`](docs/WILDCARD.md)
- [API contract](docs/api-contract.md) and [creator links](docs/creator-links.md)
- What to do when something breaks: [`docs/runbook.md`](docs/runbook.md)
- Rules for changing this repo (deploys, money paths): [`CLAUDE.md`](CLAUDE.md)

Layout:

- `apps/web`: the web app (Vite + React), ripwildcard.com. The main client.
- `apps/ios`: SwiftUI iOS app (paused)
- `apps/api`: Fastify API server
- `packages/fairness`: the provably-fair draw steps and a WebCrypto verifier (browsers and Node)
- `packages/core`: ledger, pack engine, fairness, buyback, compliance, payments, shipping (no category code)
- `packages/categories/*`: one plug-in per category (`fragrances`, `makeup`, `bags` with wallets, `retail` with tech, golf and LEGO, `gold`); `_template` to start a new one ([guide](packages/categories/README.md))
- `packages/db`: Drizzle schema (Postgres), migrations, the SQL ledger guards, and the runtime (postgres.js, transactions with row locks and retries)

## Local setup (macOS)

Use Node 22 LTS (22.19–22.x, pinned to 22.24.0 in `.node-version`; Node 24+ is unsupported), pnpm 10.34.9 (pinned in `package.json`) and local Postgres 16+.
If needed, install pnpm and start one local Postgres server on port 5432. The example purchase uses jq.

```sh
export PATH="$HOME/.local/bin:$PATH"
npm install --global --prefix "$HOME/.local" pnpm@10.34.9
brew install postgresql@16 jq
export PATH="$(brew --prefix postgresql@16)/bin:$PATH"
brew services start postgresql@16
```

From the repo root, use a local Postgres role with `CREATEDB`. Set `PGUSER` and `PGPASSWORD` if
needed. Start with a fresh database and generate the two keys once. Keep this checkout's `.env`
for as long as you use the database.

```sh
pnpm install --frozen-lockfile
createdb -h localhost -p 5432 rip_dev
cp .env.example .env
echo "SESSION_SECRET=$(openssl rand -base64 48)" >> .env
echo "SEED_ENCRYPTION_KEY=$(openssl rand -base64 32)" >> .env
pnpm db:seed
pnpm --filter @rip/api dev
```

The seed migrates Postgres, loads the catalogs and creates `admin@rip.local` and
`demo@rip.local` (password `wildcard-demo`, $1,000 in fake funds). Running it again skips
existing packs and users. The seed and iOS mock share the [fragrance catalog](docs/fragrance-catalog.json).
Other catalogs live in `packages/categories/*/data`. See [fragrance pricing](docs/fragrance-prices.md)
for the price refresh procedure.

The API listens on http://localhost:4000. In another terminal at the
repo root, start the web app and open http://localhost:5173.

```sh
pnpm --filter @rip/web dev
```

For a local compile without private art or release keys, run this from the repo root.
The output stays outside the release directory.

```sh
pnpm --filter @rip/web build --mode test --outDir node_modules/.vite/local-build
```

Docker is needed for container work, including the API deploy. Download Playwright browsers for
browser tests. Private skins, meshes and rendered stills are needed for full visual checks and
the production web build: `pnpm --filter @rip/web three:assets pull <store>` restores them from the
private store and checks every file. Local setup uses fake payments and console mail and needs no Xcode.

## Buy a pack locally

With the API running, sign in as the seeded demo user. The local API returns the email code in
`devCode` and reads the location from `X-Dev-Region`. Send the purchase twice with the same key.

```sh
API=http://localhost:4000
REGION='X-Dev-Region: US-NC'
LOGIN='{"email":"demo@rip.local","password":"wildcard-demo"}'
CODE=$(curl -fsS "$API/auth/email/start" -H "$REGION" --json "$LOGIN" | jq -er .devCode)
TOKEN=$(curl -fsS "$API/auth/email/verify" -H "$REGION" \
  --json "$(jq -c --arg code "$CODE" '. + {code: $code}' <<< "$LOGIN")" | jq -er .token)
PACK=$(curl -fsS "$API/packs" -H "$REGION" | jq -er '.packs[] | select(.slug == "minis") | .id')
KEY=$(uuidgen)
for attempt in 1 2; do
  curl -fsS "$API/packs/$PACK/purchase" -H "$REGION" -H "Authorization: Bearer $TOKEN" \
    -H "Idempotency-Key: $KEY" --json '{}' | jq '{replayed, pull: .pull.id, balanceCents}'
done
```

Expect `replayed` to change from `false` to `true` with the same pull ID and balance.
The demo account pays once.

## Checks and second checkouts

```sh
pnpm lint
pnpm typecheck
pnpm test
```

Tests drop and recreate local `rip_test_*` databases. Use a disposable local role with `CREATEDB`.
For parallel full runs, give each checkout an isolated Postgres instance and leave
`TEST_DATABASE_URL` unset so the API, core and DB suites keep their own names.
**One `TEST_DATABASE_URL` overrides every suite's name.** On a shared local server, set it
per suite and checkout, for example
`TEST_DATABASE_URL=postgres://localhost:5432/rip_test_second_api pnpm --filter @rip/api test`.

For a second dev server, create a separate database and change `DATABASE_URL`, `API_PORT` (say
4001) and `WEB_ORIGINS` (`http://127.0.0.1:5174`) in that checkout's `.env` before seeding.
Start the API as above, run this, and open http://127.0.0.1:5174, not `localhost`: a browser shares
cookies between ports, so signing in on one `localhost` server would sign you out of the other.

```sh
VITE_API_BASE_URL=http://127.0.0.1:4001 pnpm --filter @rip/web dev --host 127.0.0.1 --port 5174
```

Playwright starts its own servers and resets its own database. Pick two unused ports and a
different disposable database for each checkout.

```sh
pnpm --filter @rip/web exec playwright install chromium webkit
E2E_API_PORT=4201 E2E_WEB_PORT=5191 E2E_DATABASE_URL=postgres://localhost:5432/rip_test_second_e2e \
  pnpm --filter @rip/web e2e --project=chromium-desktop e2e/rip.spec.ts
```

## Pull request previews

[PR preview](.github/workflows/preview.yml) skips forks and stays off until configured.
Set up after the workflow and both preview configs reach the default branch.

1. In Neon, confirm the organization, project and exact branch ID of a **protected** `dev`
   with synthetic data only. Use current migrations and seed data for a fresh baseline.
   Keep existing data. Give it a demo login named `preview` (`ops demo:add`) for the sign-in check.
   Use an app role that can run the boot migrations. Each child gets a separate password.
2. In Cloudflare, enable Containers and workers.dev Preview URLs for `wildcard-api` and
   `wildcard-app` under the same account subdomain, in a preview-only account. The production account is refused.
3. Protect the GitHub environment `preview` with a required reviewer (the repository owner,
   who approves their own PRs too). Review the exact PR, including workflow, build and Dockerfile
   changes, before approving either publish job. Approve close runs too.
4. Set these secrets **only** in that environment. Use a project-scoped Neon key
   (`PREVIEW_NEON_API_KEY`) and a single-account token with Workers Scripts Edit and Workers
   Containers Edit (`PREVIEW_CLOUDFLARE_API_TOKEN`). Set `PREVIEW_PASSWORD` for the demo login,
   `PREVIEW_SESSION_SECRET` and `PREVIEW_ORIGIN_SECRET` (each 32+ random characters), and
   `PREVIEW_SEED_ENCRYPTION_KEY` (the synthetic baseline's 32-byte key in base64).
5. Set repository variables `NEON_PROJECT_ID`, `DEV_BRANCH_ID`, `PREVIEW_DATABASE`, `PREVIEW_ROLE`,
   `PREVIEW_CLOUDFLARE_ACCOUNT_ID` and `WORKERS_SUBDOMAIN` (the label before `.workers.dev`).

The run summary links the pair after the API signs in and finds the new session in its child.
Product pictures are copied from the live site, so a model that isn't live yet shows without one.
Updates renew the seven-day database expiry. Close removes the pair, its
container and images, and the verified child.

## Production (Cloudflare Containers + Postgres)

The API runs as a Cloudflare Container behind a Worker on `api.ripwildcard.com`
(`apps/api/deploy`, the production Cloudflare account). The Worker sets the visitor's IP and
location headers from Cloudflare and adds the origin secret; a 5-minute cron keeps the container
warm. The database is managed Postgres on Neon (us-east-1), through its pooled connection string
(`DATABASE_URL`). Transactions run in Postgres (READ COMMITTED, `FOR UPDATE` row locks, retried on
serialization failures and deadlocks; `packages/db/src/runtime.ts`). The API migrates at boot under
an advisory lock. Neon's point-in-time restore is the backup. The Workers KV switch `MODE`
(`open`, `readonly`, `closed`, `frozen`) pauses writes or the whole API without a deploy.
The separate `wildcard-api-soak` deployment uses its own database for synthetic traffic.

Deploy from clean, pushed `main` with `tools/deploy/api.sh` or `tools/deploy/web.sh` as
described in [CLAUDE.md](CLAUDE.md). For provider changes and secrets see the
[runbook](docs/runbook.md#4-money).
[Actions release setup and rehearsal](docs/release.md) cover the planned cutover.

The API deploy needs Docker running and the Workers Paid plan. With Docker Desktop, put
`/Applications/Docker.app/Contents/Resources/bin` first on `PATH`. The API validates production
settings in [env.ts](apps/api/src/env.ts).

| Setting | Why |
|---|---|
| `GEOIP_PROVIDER=cloudflare`, `ORIGIN_SECRET` | Location comes from Cloudflare (the Worker sets the headers). Requests without the secret get `403`. `/health` and `/health/ready` are exempt. |
| `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` | Login and reset codes are emailed, never logged. Register the sender with Apple (Sign in with Apple for Email Communication) or codes won't reach Hide My Email addresses. |
| `PAYMENTS_PROVIDER=whop` (or `none`) + `WHOP_*` | Fake payments are refused in production. |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | Deleting an account revokes its Apple token. |
| `WEB_ORIGINS`, `WHOP_RETURN_URL_WEB` | The web app's origin (CORS, cookie CSRF check) and where Whop's checkout sends web users back. |
| `GOOGLE_IOS_CLIENT_ID`, `GOOGLE_CLIENT_IDS` | Optional; the iOS and web OAuth clients. Unset turns Google sign-in off. |
| `INVITE_ONLY` | When `true`, only emails added with `ops invite:add` / `invite:import` can sign up. |
| `REVIEW_ACCOUNT_EMAIL`, `REVIEW_ACCOUNT_CODE` | Optional; App Review's account signs in with a fixed code. `REVIEW_ACCOUNT_PASSWORD` is read by `pnpm db:seed`, which creates the account. |

Also set `DATABASE_URL`, `OPS_SECRET`, `JOB_SECRET`, `ALERT_EMAIL`, `SESSION_SECRET` and `SEED_ENCRYPTION_KEY`. The D1 data
moved over once on 2026-12-11 (the importer is in git history before 2026-12-21). Ops in production: `OPS_URL=https://api.ripwildcard.com OPS_SECRET=… pnpm
--filter @rip/api ops <command>` (the command runs inside the API). `ops db:verify` recomputes the
ledger's invariants (also daily); `ops db:stats` shows transaction counters. Bottle photos are
uploaded with `tools/images/upload.sh`.

## Money and fairness rules

- Money is integer cents in `bigint` everywhere, strings in JSON. No floats.
- Every movement is a balanced double-entry transaction. The database enforces balance at commit
  (a deferred trigger), makes entries append-only, maintains cached balances itself,
  and refuses user overdrafts.
- Every money-moving endpoint takes an `Idempotency-Key`.
- Draws are commit-reveal: `roll = BigInt(HMAC_SHA256(serverSeed, clientSeed:nonce)) mod totalWeight`
  over the pool sorted by item id. Rotate the seed to reveal it and re-verify every past pull.
- Draws are with replacement. Each pull awards a new unit and leaves the product in the pool, so the same product can come up again.

## Payments

Whop is the only processor (settings: the [runbook](docs/runbook.md#4-money)). `PAYMENTS_PROVIDER=fake`
settles deposits instantly; `none` closes them; `whop` makes a Whop checkout per deposit
(`apps/api/src/whop.ts`): the web embeds it (`WhopCheckout.tsx`), iOS opens the hosted page in a web
view (`HostedCheckout.swift`), and Whop's signed `payment.succeeded` webhook
(`POST /webhooks/whop`, `apps/api/src/whop-webhook.ts`) normally credits the pre-tax subtotal, once. The deposit watch and
`ops deposit:credit` can recover a missed credit; these recovery paths are **not proven live**.
Refunds and disputes take the money back out. Deposits are $10 to $2,500. Needs `WHOP_API_KEY`,
`WHOP_ACCOUNT_ID` and `WHOP_WEBHOOK_SECRET` (`WHOP_ENV=sandbox` against sandbox.whop.com).

Withdrawals: `PAYOUTS_PROVIDER=whop` sends a Whop payout as soon as the player withdraws, after the ID
check, the play-through rule and the clearing wait: to a bank typed in the app
(`PUT /me/payout-account/bank`), or to a Plaid-linked bank on the player's own Whop
sub-account (`PAYOUT_LINKING`). `KYC_PROVIDER=whop` (production) runs Whop's hosted ID check;
`manual` has ops record it with `ops user:kyc`. `PAYOUTS_PROVIDER=manual`: ops pay by hand and record
it with `ops wd:pay`. Details: [`docs/WILDCARD.md`](docs/WILDCARD.md) section 3.

## iOS app (paused in place)

Features, builds and TestFlight distribution are paused. The last recorded internal TestFlight
build was **1.0 (21)** on 2026-12-13. Commit `628af22c05bb97d6a9ee302aa52adf3445e65901`
records the build. Git alone cannot confirm the exact uploaded binary's source or signing identity.
The source in `apps/ios` has changed since then.

If work resumes, use a clean checkout of that commit to inspect the snapshot. For continued
development use the current branch. Install Xcode with the iOS 18+ SDK, Swift 6 and the Metal
Toolchain, then run `brew install xcodegen` and `cd apps/ios && xcodegen generate && open Rip.xcodeproj`.
[project.yml](apps/ios/project.yml) declares GoogleSignIn from 10.1.0 and WhopElements at 0.1.4.
No Swift package resolution is tracked. CI doesn't run the native tests. Run the Rip tests in Debug on a simulator with the default
mock API (`RIP_API_MODE=mock`). See [Demo.swift](apps/ios/Rip/App/Demo.swift) for Debug
launch options. Beta connects to production.

Only if the iOS work resumes: to upload a TestFlight build, bump `CURRENT_PROJECT_VERSION` in `apps/ios/project.yml`, then:

```sh
cd apps/ios && xcodegen generate
archive="build/Wildcard-Beta-$(awk '/CURRENT_PROJECT_VERSION:/ {print $2; exit}' project.yml).xcarchive"
xcodebuild -project Rip.xcodeproj -scheme Rip -configuration Beta -destination 'generic/platform=iOS' \
  -derivedDataPath build-archive -archivePath "$archive" -allowProvisioningUpdates archive
xcodebuild -exportArchive -archivePath "$archive" -exportPath build/export \
  -exportOptionsPlist ExportOptions.plist -allowProvisioningUpdates
```

Signing settings live in `apps/ios/project.yml`, `apps/ios/Rip/Rip.entitlements` and
`apps/ios/ExportOptions.plist`. Check the authorized Apple Developer account in Xcode Settings,
the signing Mac's Keychain and the build history in App Store Connect before resuming distribution.
