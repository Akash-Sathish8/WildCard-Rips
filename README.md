# rip-platform (working name)

Digital pack rips backed by real, vaulted fragrances. Buy a pack, rip it, get
a real bottle: vault it, sell it back at a decaying share of fair market value,
or ship it. Colognes first; categories are plug-ins.

- `apps/web`: the web app (Vite + React), app.ripwildcard.com. A screen-for-screen port of the iOS app; launches first
- `apps/ios`: SwiftUI iOS app
- `apps/api`: Fastify API server. The contract is [`docs/api-contract.md`](docs/api-contract.md)
- `apps/site`: the marketing site, ripwildcard.com (static, Cloudflare Pages)
- `packages/fairness`: the provably-fair draw steps and a WebCrypto verifier (browsers and Node)
- `packages/core`: ledger, pack engine, fairness, buyback, compliance (no category code)
- `packages/categories/fragrances`: the fragrance (cologne) plug-in; `_template` to start a new one ([guide](packages/categories/README.md))
- `packages/db`: Drizzle schema (SQLite), migrations, the SQL ledger guards, and the runtime that keeps the API's working copy and Cloudflare D1 in step

## Setup (macOS)

```sh
npm i -g pnpm@10 --prefix ~/.local     # corepack can't write /usr/local here; ~/.local/bin is on PATH
pnpm install
cp .env.example .env                    # then fill SESSION_SECRET and SEED_ENCRYPTION_KEY:
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"   # SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # SEED_ENCRYPTION_KEY
pnpm db:seed                            # builds .data/rip.sqlite (DB_FILE) from the migrations, then seeds
pnpm --filter @rip/api dev              # http://localhost:4000
```

Start over: `rm -r apps/api/.data && pnpm db:seed`.

## Try it

```sh
API=http://localhost:4000; R='X-Dev-Region: US-NC'
CODE=$(curl -s -XPOST $API/auth/email/start -H "$R" -H 'content-type: application/json' -d '{"email":"demo@rip.local","password":"wildcard-demo"}' | jq -r .devCode)
TOKEN=$(curl -s -XPOST $API/auth/email/verify -H "$R" -H 'content-type: application/json' -d "{\"email\":\"demo@rip.local\",\"code\":\"$CODE\"}" | jq -r .token)
PACK=$(curl -s $API/packs -H "$R" | jq -r '.packs[0].id')
curl -s -XPOST $API/packs/$PACK/purchase -H "$R" -H "authorization: Bearer $TOKEN" -H "idempotency-key: $(uuidgen)" -H 'content-type: application/json' -d '{}' | jq .pull.item
```

The seed creates `demo@rip.local` with $1,000 and eight fragrance packs, For Him and For Her: Deuce $15,
Jack $25, King $100 and Ace $500 ($250 For Her), at about 90% EV. Pack contents come from
[`docs/fragrance-catalog.json`](docs/fragrance-catalog.json), shared with the iOS mock server.
In development the login code comes back in the response (`devCode`), and location comes
from the `X-Dev-Region` header (refused in production).

**Prices.** The app shows each bottle's retail (list) price; what we pay stays on the server. Both live in
[`docs/catalog-prices.csv`](docs/catalog-prices.csv), one row per bottle: fill in `retail_cents` (whole cents,
e.g. `12500` for $125). `cost_cents` is prefilled with the FragranceNet price from the 11/9 harvest; correct it
when you buy for less. Then `python3 tools/catalog/prices.py apply` copies retail into the catalog and
re-solves the mock's weights (packs stay at 90% EV on the shown value), and the next seed reads both. Bottles
with no retail keep showing the old guide price. `prices.py export` adds rows for new catalog bottles and
keeps what's filled in.

## Production (Cloudflare Containers + D1)

The API runs as one Cloudflare Container behind a Worker on `api.ripwildcard.com`
(`apps/api/deploy`, ripswildcard Cloudflare account). The Worker sets the visitor's IP and
location headers from Cloudflare and adds the origin secret; a 5-minute cron keeps the container
warm. The database is Cloudflare D1 (`wildcard`). D1 can't hold a transaction open, so the API
keeps a working copy in the container (SQLite), runs every transaction there one at a time, and
ships each commit's rows to D1 as one atomic, fenced batch before committing locally
(`packages/db/src/runtime.ts`, `replication.ts`). At boot it claims D1 as its only writer,
migrates it and loads its copy; a container that loses that claim, or finds D1 disagreeing with
it, restarts and reloads. `wildcard-api-soak` (`deploy --env soak`, its own D1) is the throwaway
test deployment; `src/scripts/soak.ts` drives synthetic traffic at it.

```sh
cd apps/api/deploy
npx -y wrangler@4.156.0 secret put D1_GATEWAY_SECRET       # and the other secrets listed in wrangler.jsonc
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

Also set `D1_GATEWAY_SECRET`, `OPS_SECRET`, `SESSION_SECRET` and `SEED_ENCRYPTION_KEY`. Data gets
into an empty D1 from a local file: `apps/api/src/scripts/d1-dump.ts` (and `import-pg-backup.ts`
for the old Postgres backups). Ops in production: `OPS_URL=https://api.ripwildcard.com
OPS_SECRET=… pnpm --filter @rip/api ops <command>` (the command runs inside the API, the only
writer); `ops db:verify` compares D1 with the API's copy (also daily). Bottle photos are uploaded
with `tools/images/upload.sh`.

## Web app (`apps/web`)

```sh
pnpm --filter @rip/api dev        # API on :4000
pnpm --filter @rip/web dev        # app on http://localhost:5173 (signs in against the local API)
```

## Checks

```sh
pnpm lint && pnpm typecheck && pnpm test   # each test file gets a fresh SQLite file
```

## Money and fairness rules

- Money is integer cents in `bigint` everywhere, strings in JSON. No floats.
- Every movement is a balanced double-entry transaction. The database enforces balance at commit
  (locally and again in D1's batch), makes entries append-only, maintains cached balances itself,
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
Refunds and disputes take the money back out. Deposits are $10 to $10,000. Needs `WHOP_API_KEY`,
`WHOP_ACCOUNT_ID` and `WHOP_WEBHOOK_SECRET` (`WHOP_ENV=sandbox` against sandbox.whop.com).

Withdrawals: `PAYOUTS_PROVIDER=whop` sends a Whop recipient payout to the bank the player saved in
the app (`PUT /me/payout-account/bank`) as soon as they withdraw, after the ID check
(`KYC_PROVIDER=manual`: ops record it with `ops user:kyc`) and the play-through rule. `manual`:
ops pay by hand and record it with `ops wd:pay`.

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
