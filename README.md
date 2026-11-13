# rip-platform (working name)

Digital pack rips backed by real, vaulted fragrances. Buy a pack, rip it, get
a real bottle: vault it, sell it back at a decaying share of fair market value,
or ship it. Colognes first; categories are plug-ins.

- `apps/ios`: SwiftUI iOS app (the only client)
- `apps/api`: Fastify API server. The contract is [`docs/api-contract.md`](docs/api-contract.md)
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

## Production (Railway behind Cloudflare)

`Dockerfile` and `railway.json` build and run `apps/api`; every deploy applies new migrations
first. The API refuses to start with `NODE_ENV=production` unless these are real:

| Setting | Why |
|---|---|
| `GEOIP_PROVIDER=cloudflare`, `ORIGIN_SECRET` | Location comes from Cloudflare's visitor location headers. Cloudflare adds `X-Origin-Secret` to every request (Transform Rule); anything without it gets `403`, so the Railway URL can't be used to skip Cloudflare. `/health` is exempt for Railway's health check. |
| `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` | Login codes are emailed, never logged. Register the sender with Apple (Sign in with Apple for Email Communication) or codes won't reach Hide My Email addresses. |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | Deleting an account revokes its Apple token. |
| `GOOGLE_IOS_CLIENT_ID` | Optional; unset turns Google sign-in off. |
| `REVIEW_ACCOUNT_EMAIL`, `REVIEW_ACCOUNT_CODE` | Optional; App Review's account signs in with a fixed code. `REVIEW_ACCOUNT_PASSWORD` is read by `pnpm db:seed`, which creates the account. |

Also set `DATABASE_URL`, `SESSION_SECRET` and `SEED_ENCRYPTION_KEY`. Seed once after the first
deploy (`pnpm db:seed`). `apps/site` is the static site (privacy, terms, help) the app links to.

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

`PAYMENTS_PROVIDER=fake` settles deposits instantly. `coinflow` asks Coinflow for a hosted checkout
link per deposit (`apps/api/src/coinflow.ts`, bound to the deposit, the user and the device's IP);
the app shows it in a web view (cards + Apple Pay, `apps/ios/Rip/Features/Wallet/CoinflowCheckout.swift`)
and then checks `GET /wallet/deposits/:id` until Coinflow's `Settled` webhook (`POST /webhooks/coinflow`,
`apps/api/src/coinflow-webhook.ts`) has credited it. The webhook credits only the exact subtotal in USD
(a mismatch raises a critical `DEPOSIT_AMOUNT_MISMATCH` alert), keeps a deposit open after a declined
card so another card can pay it, refunds a second payment for the same deposit, and raises critical
alerts for chargebacks and dashboard refunds. Deposits are $10 to $10,000.

Needs `COINFLOW_API_KEY`, `COINFLOW_MERCHANT_ID` and `COINFLOW_WEBHOOK_KEY` (`COINFLOW_ENV=sandbox` until
live). Webhooks are accepted with either the `Coinflow-Signature` HMAC or the validation key as the
`Authorization` header. Checkout links only open from the IP they were made for: in development the
API swaps a localhost IP for the machine's public one. Sandbox test card `4242 4242 4242 4242`, CVV
`123`, any ZIP succeeds; ZIP `99999` is declined.

Withdrawals (off until `WITHDRAWALS_ENABLED=true`) use `PAYOUTS_PROVIDER=coinflow`: Coinflow's KYC on
the sign-up details plus the SSN's last four (`POST /me/identity/session`), a bank account or debit
card linked on Coinflow's hosted page (`POST /me/payout-account/link`), and `ops wd:send <id>` to pay
out from the Coinflow balance. Everything still open is in [TODO-payments.md](TODO-payments.md).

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
