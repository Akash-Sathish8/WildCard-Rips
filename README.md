# Wildcard (rip-platform)

Digital packs that each open to one real product: fragrances, makeup, wallets, tech, golf and LEGO.
Rip a pack, then sell the item back at a decaying share of its value, keep it, or ship it. Live at
https://ripwildcard.com. Money moves through Whop (deposits, payouts, ID checks); the database is
Postgres on Neon; the API and web run on Cloudflare.

- What Wildcard is, today: [`docs/WILDCARD.md`](docs/WILDCARD.md)
- What to do when something breaks: [`docs/runbook.md`](docs/runbook.md)
- Rules for changing this repo (deploys, money paths): [`CLAUDE.md`](CLAUDE.md)

Layout:

- `apps/web`: the web app (Vite + React), ripwildcard.com. The product; iOS follows it
- `apps/ios`: SwiftUI iOS app (TestFlight only)
- `apps/api`: Fastify API server. The contract is [`docs/api-contract.md`](docs/api-contract.md)
- `packages/fairness`: the provably-fair draw steps and a WebCrypto verifier (browsers and Node)
- `packages/core`: ledger, pack engine, fairness, buyback, compliance, payments, shipping (no category code)
- `packages/categories/*`: one plug-in per category (`fragrances`, `makeup`, `bags` with wallets, `retail` with tech, golf and LEGO, `gold`); `_template` to start a new one ([guide](packages/categories/README.md))
- `packages/db`: Drizzle schema (Postgres), migrations, the SQL ledger guards, and the runtime (postgres.js, transactions with row locks and retries)

## Setup (macOS)

Needs Node 22+, pnpm 10 and Postgres 16 or newer (production runs 18 on Neon). Development uses fake
payments (`PAYMENTS_PROVIDER=fake`), so no Whop keys are needed.

```sh
npm i -g pnpm@10 --prefix ~/.local     # corepack can't write /usr/local here; ~/.local/bin is on PATH
brew install postgresql@16 && brew services start postgresql@16 && createdb rip_dev
pnpm install
cp .env.example .env                    # then fill SESSION_SECRET and SEED_ENCRYPTION_KEY:
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"   # SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # SEED_ENCRYPTION_KEY
pnpm db:seed                            # migrates DATABASE_URL (default rip_dev), then seeds
pnpm --filter @rip/api dev              # http://localhost:4000
```

Start over: `dropdb rip_dev && createdb rip_dev && pnpm db:seed`.

## Try it

```sh
API=http://localhost:4000; R='X-Dev-Region: US-NC'
CODE=$(curl -s -XPOST $API/auth/email/start -H "$R" -H 'content-type: application/json' -d '{"email":"demo@rip.local","password":"wildcard-demo"}' | jq -r .devCode)
TOKEN=$(curl -s -XPOST $API/auth/email/verify -H "$R" -H 'content-type: application/json' -d "{\"email\":\"demo@rip.local\",\"code\":\"$CODE\"}" | jq -r .token)
PACK=$(curl -s $API/packs -H "$R" | jq -r '.packs[0].id')
curl -s -XPOST $API/packs/$PACK/purchase -H "$R" -H "authorization: Bearer $TOKEN" -H "idempotency-key: $(uuidgen)" -H 'content-type: application/json' -d '{}' | jq .pull.item
```

The seed creates `admin@rip.local`, `demo@rip.local` with $1,000 (fake money), and every installed
category's catalog and packs, each solved to its payout target (85% to 90%). Fragrances are Deuce $15,
Jack $25, King $100 and Ace $250, For Him and For Her; their contents come from
[`docs/fragrance-catalog.json`](docs/fragrance-catalog.json), shared with the iOS mock server. The
other catalogs are in `packages/categories/*/data`. Bags and Gold & Silver show "Not available yet".
In development the login code comes back in the response (`devCode`), and location comes
from the `X-Dev-Region` header (refused in production).

**Prices.** The app shows each bottle's retail (list) price; what we pay stays on the server. Both live in
[`docs/catalog-prices.csv`](docs/catalog-prices.csv), one row per bottle: fill in `retail_cents` (whole cents,
e.g. `12500` for $125). `cost_cents` is prefilled with the FragranceNet price from the 11/9 harvest; correct it
when you buy for less. Then `python3 tools/catalog/prices.py apply` copies retail into the catalog and
re-solves the mock's weights (packs stay at 90% EV on the shown value), and the next seed reads both. Bottles
with no retail keep showing the old guide price. `prices.py export` adds rows for new catalog bottles and
keeps what's filled in.

## Production (Cloudflare Containers + Postgres)

The API runs as a Cloudflare Container behind a Worker on `api.ripwildcard.com`
(`apps/api/deploy`, ripswildcard Cloudflare account). The Worker sets the visitor's IP and
location headers from Cloudflare and adds the origin secret; a 5-minute cron keeps the container
warm. The database is managed Postgres on Neon (us-east-1), through its pooled connection string
(`DATABASE_URL`). Transactions run in Postgres (READ COMMITTED, `FOR UPDATE` row locks, retried on
serialization failures and deadlocks; `packages/db/src/runtime.ts`). The API migrates at boot under
an advisory lock. Neon's point-in-time restore is the backup. The Workers KV switch `MODE`
(`open`, `readonly`, `closed`) pauses writes or the whole API without a deploy.
`wildcard-api-soak` (`deploy --env soak`, its own database) is the throwaway test deployment;
`src/scripts/soak.ts` and `load.ts` drive synthetic traffic at it.

```sh
cd apps/api/deploy
npx -y wrangler@4.156.0 secret put DATABASE_URL            # and the other secrets listed in wrangler.jsonc
npx -y wrangler@4.156.0 deploy                             # production (api.ripwildcard.com)
```

Deploying needs Docker running (Docker Desktop: put `/Applications/Docker.app/Contents/Resources/bin`
first on `PATH`) and the Workers Paid plan on the account. The API refuses to start with
`NODE_ENV=production` unless these are real:

| Setting | Why |
|---|---|
| `GEOIP_PROVIDER=cloudflare`, `ORIGIN_SECRET` | Location comes from Cloudflare (the Worker sets the headers). Requests without the secret get `403`. `/health` and `/health/ready` are exempt. |
| `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` | Login and reset codes are emailed, never logged. Register the sender with Apple (Sign in with Apple for Email Communication) or codes won't reach Hide My Email addresses. |
| `PAYMENTS_PROVIDER=whop` (or `none`) + `WHOP_*` | Fake payments are refused in production. |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | Deleting an account revokes its Apple token. |
| `WEB_ORIGINS`, `WHOP_RETURN_URL_WEB` | The web app's origin (CORS, cookie CSRF check) and where Whop's checkout sends web users back. |
| `GOOGLE_IOS_CLIENT_ID`, `GOOGLE_CLIENT_IDS` | Optional; the iOS and web OAuth clients. Unset turns Google sign-in off. |
| `INVITE_ONLY` | `true` for the invite-only launch: only emails added with `ops invite:add` / `invite:import` can sign up. |
| `REVIEW_ACCOUNT_EMAIL`, `REVIEW_ACCOUNT_CODE` | Optional; App Review's account signs in with a fixed code. `REVIEW_ACCOUNT_PASSWORD` is read by `pnpm db:seed`, which creates the account. |

Also set `DATABASE_URL`, `OPS_SECRET`, `SESSION_SECRET` and `SEED_ENCRYPTION_KEY`. The D1 data
moved over once with `apps/api/src/scripts/import-d1.ts` (one transaction; counts, money sums and
balances checked). Ops in production: `OPS_URL=https://api.ripwildcard.com OPS_SECRET=… pnpm
--filter @rip/api ops <command>` (the command runs inside the API). `ops db:verify` recomputes the
ledger's invariants (also daily); `ops db:stats` shows transaction counters. Bottle photos are
uploaded with `tools/images/upload.sh`.

## Web app (`apps/web`)

```sh
pnpm --filter @rip/api dev        # API on :4000
pnpm --filter @rip/web dev        # app on http://localhost:5173 (signs in against the local API)
```

## Checks

```sh
pnpm lint && pnpm typecheck && pnpm test   # needs local Postgres; each suite makes its own rip_test_* database
```

## Money and fairness rules

- Money is integer cents in `bigint` everywhere, strings in JSON. No floats.
- Every movement is a balanced double-entry transaction. The database enforces balance at commit
  (a deferred trigger), makes entries append-only, maintains cached balances itself,
  and refuses user overdrafts.
- Every money-moving endpoint takes an `Idempotency-Key`.
- Draws are commit-reveal: `roll = BigInt(HMAC_SHA256(serverSeed, clientSeed:nonce)) mod totalWeight`
  over the pool sorted by item id. Rotate the seed to reveal it and re-verify every past pull.
- One pack row lock serializes pulls from that pack, so an item can never be pulled twice.

## Payments

Whop is the only processor (see [TODO-payments.md](TODO-payments.md)). `PAYMENTS_PROVIDER=fake`
settles deposits instantly; `none` closes them; `whop` makes a Whop checkout per deposit
(`apps/api/src/whop.ts`): the web embeds it (`WhopCheckout.tsx`), iOS opens the hosted page in a web
view (`HostedCheckout.swift`), and only Whop's signed `payment.succeeded` webhook
(`POST /webhooks/whop`, `apps/api/src/whop-webhook.ts`) credits it, once, on the pre-tax subtotal.
Refunds and disputes take the money back out. Deposits are $10 to $2,500. Needs `WHOP_API_KEY`,
`WHOP_ACCOUNT_ID` and `WHOP_WEBHOOK_SECRET` (`WHOP_ENV=sandbox` against sandbox.whop.com).

Withdrawals: `PAYOUTS_PROVIDER=whop` sends a Whop payout as soon as the player withdraws, after the ID
check, the play-through rule and the clearing wait: to a bank typed in the app
(`PUT /me/payout-account/bank`), or to a Plaid-linked bank or Venmo on the player's own Whop
sub-account (`PAYOUT_LINKING`). `KYC_PROVIDER=whop` (production) runs Whop's hosted ID check;
`manual` has ops record it with `ops user:kyc`. `PAYOUTS_PROVIDER=manual`: ops pay by hand and record
it with `ops wd:pay`. Details: [`docs/WILDCARD.md`](docs/WILDCARD.md) section 3.

## iOS app (`apps/ios`)

SwiftUI, iOS 18+, Swift 6. The Xcode project is generated with XcodeGen (`brew install xcodegen`).
The vault opening's smoke and light are Metal shaders, which need Xcode's Metal Toolchain once:
`xcodebuild -downloadComponent MetalToolchain`.

```sh
cd apps/ios && xcodegen generate && open Rip.xcodeproj
# or headless:
xcodebuild -project Rip.xcodeproj -scheme Rip -destination 'platform=iOS Simulator,name=iPhone 17 Pro' test
```

- The Debug scheme runs against an in-memory mock server (`RIP_API_MODE=mock`) that follows the same
  rules as the API: real HMAC draws, integer cents, buyback decay, idempotent purchases.
- Point it at the real server with `RIP_API_MODE=live` (and optionally `RIP_API_BASE_URL`), after
  `pnpm --filter @rip/api dev`. Sign in as `demo@rip.local`; the dev code comes back in the response.
- Screenshot/QA launch flags (Debug + mock only): `DEMO_SCREEN=packs|pack|rip|collection|wallet|profile|fairness|…`,
  `DEMO_PACK=<slug>`, `DEMO_RARITY=common|uncommon|rare|epic|legendary`, `DEMO_SHEET=…`; the full list
  is at the top of `apps/ios/Rip/App/Demo.swift`. Pass them with `SIMCTL_CHILD_` prefixes to
  `xcrun simctl launch`. Every screen at once: the screen tour (`RipUITests/ScreenTourUITests.swift`).
- `FairnessVerifier.swift` re-runs the server's draw with CryptoKit; tests pin it to vectors from node:crypto.
