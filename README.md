# rip-platform (working name)

Digital pack rips backed by real, vaulted fragrances. Buy a pack, rip it, get
a real bottle: vault it, sell it back at a decaying share of fair market value,
or ship it. Colognes first; categories are plug-ins.

- `apps/web`: the web app (Vite + React), app.ripwildcard.com. A screen-for-screen port of the iOS app ([porting brief](apps/web/PORTING.md)); launches first
- `apps/ios`: SwiftUI iOS app
- `apps/api`: Fastify API server. The contract is [`docs/api-contract.md`](docs/api-contract.md)
- `apps/site`: the marketing site, ripwildcard.com (static, Cloudflare Pages)
- `packages/fairness`: the provably-fair draw steps and a WebCrypto verifier (browsers and Node)
- `packages/core`: ledger, pack engine, fairness, buyback, compliance (no category code)
- `packages/categories/fragrances`: the fragrance (cologne) plug-in; `_template` to start a new one ([guide](packages/categories/README.md))
- `packages/db`: Drizzle schema, migrations (including the SQL ledger guards)

## Setup (macOS)

```sh
brew install postgresql@16 redis && brew services start postgresql@16 && brew services start redis
npm i -g pnpm@10 --prefix ~/.local     # corepack can't write /usr/local here; ~/.local/bin is on PATH
pnpm install
cp .env.example .env                    # then fill SESSION_SECRET and SEED_ENCRYPTION_KEY:
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"   # SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # SEED_ENCRYPTION_KEY
createdb rip_dev && createdb rip_test
pnpm db:migrate && pnpm db:seed
pnpm --filter @rip/api dev              # http://localhost:4000
```

Prefer containers? `docker compose up -d` starts Postgres and Redis (adjust the URLs in `.env`).

Start over: `dropdb rip_dev && createdb rip_dev && pnpm db:migrate && pnpm db:seed`.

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

## Production (Cloudflare Containers + Neon)

The API runs as one Cloudflare Container behind a Worker on `api.ripwildcard.com`
(`apps/api/deploy`, ripswildcard Cloudflare account). The Worker sets the visitor's IP and
location headers from Cloudflare and adds the origin secret; a 5-minute cron keeps the container
warm. The container (the repo's `Dockerfile`) applies new migrations under an advisory lock at boot,
then serves. The database is Neon (project `wildcard`: branches `production` and `staging`).

```sh
cd apps/api/deploy
npx -y wrangler@4.156.0 secret put DATABASE_URL            # and the other secrets listed in wrangler.jsonc
npx -y wrangler@4.156.0 deploy                             # production
npx -y wrangler@4.156.0 deploy --env staging               # api-staging.ripwildcard.com (fake payments)
```

Deploying needs Docker running (Docker Desktop: put `/Applications/Docker.app/Contents/Resources/bin`
first on `PATH`) and the Workers Paid plan on the account. The API refuses to start with
`NODE_ENV=production` unless these are real:

| Setting | Why |
|---|---|
| `GEOIP_PROVIDER=cloudflare`, `ORIGIN_SECRET` | Location comes from Cloudflare (the Worker sets the headers). Requests without the secret get `403`. `/health` and `/health/ready` are exempt. |
| `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` | Login and reset codes are emailed, never logged. Register the sender with Apple (Sign in with Apple for Email Communication) or codes won't reach Hide My Email addresses. |
| `PAYMENTS_PROVIDER=whop`, `PAYOUTS_PROVIDER=whop` + `WHOP_*` | Fake payments are refused in production, and so are withdrawals on fake payouts. |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | Deleting an account revokes its Apple token. |
| `WEB_ORIGINS`, `WHOP_RETURN_URL_WEB` | The web app's origin (CORS, cookie CSRF check) and where Whop sends web users back. |
| `GOOGLE_IOS_CLIENT_ID`, `GOOGLE_CLIENT_IDS` | Optional; the iOS and web OAuth clients. Unset turns Google sign-in off. |
| `INVITE_ONLY` | `true` for the invite-only launch: only emails added with `ops invite:add` / `invite:import` can sign up. |
| `REVIEW_ACCOUNT_EMAIL`, `REVIEW_ACCOUNT_CODE` | Optional; App Review's account signs in with a fixed code. `REVIEW_ACCOUNT_PASSWORD` is read by `pnpm db:seed`, which creates the account. |

Also set `DATABASE_URL` (Neon's direct, unpooled host), `SESSION_SECRET` and `SEED_ENCRYPTION_KEY`.
Seed once after the first deploy (`IMAGE_BASE_URL=https://img.ripwildcard.com/bottles pnpm db:seed`);
bottle photos are uploaded with `tools/images/upload.sh`.

## Web app (`apps/web`)

```sh
pnpm --filter @rip/api dev        # API on :4000
pnpm --filter @rip/web dev        # app on http://localhost:5173 (signs in against the local API)
```

`apps/web/parity/` compares the web app with the iOS app screen by screen (simulator vs WebKit,
same data): see [`apps/web/PORTING.md`](apps/web/PORTING.md).

## Checks

```sh
pnpm lint && pnpm typecheck && pnpm test   # tests reset the rip_test database
```

## Money and fairness rules

- Money is integer cents in `bigint` everywhere, strings in JSON. No floats.
- Every movement is a balanced double-entry transaction. Postgres enforces balance at commit,
  makes entries append-only, maintains cached balances itself, and refuses user overdrafts.
- Every money-moving endpoint takes an `Idempotency-Key`.
- Draws are commit-reveal: `roll = BigInt(HMAC_SHA256(serverSeed, clientSeed:nonce)) mod totalWeight`
  over the pool sorted by item id. Rotate the seed to reveal it and re-verify every past pull.
- One pack row lock serializes pulls from that pack, so an item can never be pulled twice.

## Payments

`PAYMENTS_PROVIDER=fake` settles deposits instantly. `whop` makes a Whop checkout configuration per
deposit (`apps/api/src/whop.ts`, `Idempotency-Key: deposit:<id>`, the deposit id in its metadata,
card + Apple Pay + Google Pay only). The web app embeds it in the Add funds sheet with Whop Elements
(`apps/web/src/features/wallet/WhopCheckout.tsx`); paying, or a 3-D Secure step, lands on
`/wallet/return`, which checks `GET /wallet/deposits/:id` until the `payment.succeeded` webhook
(`POST /webhooks/whop`, `apps/api/src/whop-webhook.ts`) has credited it. The webhook credits only the
exact pre-tax subtotal in USD (sales tax is added on top at checkout; a mismatch raises a critical
`DEPOSIT_AMOUNT_MISMATCH` alert), keeps a deposit open after a failed payment so the same checkout can
still pay it, refunds a second payment for the same deposit, and raises alerts for disputes, dispute
alerts and dashboard refunds. Deposits are $10 to $2,500 (Whop's checkout cap for a new account).

Needs `WHOP_API_KEY`, `WHOP_ACCOUNT_ID`, `WHOP_WEBHOOK_SECRETS` and `WHOP_RETURN_URL_WEB`
(`WHOP_ENV=sandbox` until live; the web build's `VITE_WHOP_ENV=production` for app.ripwildcard.com).
Webhooks are Standard Webhooks signed with the `ws_…` secret; two endpoints (our account, our
subaccounts) have different secrets, so the setting takes both. Sandbox test cards: `4242 4242 4242
4242` succeeds, `4000 0000 0000 0002` is declined, `5385 3083 6013 5181` asks for 3-D Secure
(`Checkout1!`).

Withdrawals (`WITHDRAWALS_ENABLED=true`) use `PAYOUTS_PROVIDER=whop`: the first ID check
(`POST /me/identity/session`) makes the user a Whop subaccount (`users.payout_provider_account_id`) and
opens Whop's hosted ID check, prefilled with the sign-up details; the user adds a bank account or
Venmo on Whop's payout portal (`POST /me/payout-account/link`); `ops wd:send <id>` transfers the amount
from our Whop balance to the subaccount and pays it out (the user bears Whop's payout fee). Whop's
sandbox has no payouts. Everything still open is in [TODO-payments.md](TODO-payments.md).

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
- Screenshot/QA launch flags (Debug + mock only): `DEMO_SCREEN=packs|pack|rip|collection|wallet|fairness`,
  `DEMO_PACK=<slug>`, `DEMO_RARITY=common|uncommon|rare|epic|legendary`, `DEMO_AUTOPLAY=1`.
  Pass them with `SIMCTL_CHILD_` prefixes to `xcrun simctl launch`.
- `FairnessVerifier.swift` re-runs the server's draw with CryptoKit; tests pin it to vectors from node:crypto.
