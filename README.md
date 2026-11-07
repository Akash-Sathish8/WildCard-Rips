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
CODE=$(curl -s -XPOST $API/auth/email/start -H "$R" -H 'content-type: application/json' -d '{"email":"demo@rip.local"}' | jq -r .devCode)
TOKEN=$(curl -s -XPOST $API/auth/email/verify -H "$R" -H 'content-type: application/json' -d "{\"email\":\"demo@rip.local\",\"code\":\"$CODE\"}" | jq -r .token)
PACK=$(curl -s $API/packs -H "$R" | jq -r '.packs[0].id')
curl -s -XPOST $API/packs/$PACK/purchase -H "$R" -H "authorization: Bearer $TOKEN" -H "idempotency-key: $(uuidgen)" -H 'content-type: application/json' -d '{}' | jq .pull.item
```

The seed creates `demo@rip.local` with $1,000 and three fragrance packs (Daily Wear $25, Designer Edit
$100, Niche Reserve $500) at about 90% EV. Pack contents come from
[`docs/fragrance-catalog.json`](docs/fragrance-catalog.json), shared with the iOS mock server.
In development the login code comes back in the response (`devCode`), and location comes
from the `X-Dev-Region` header (refused in production).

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

`PAYMENTS_PROVIDER=fake` settles deposits instantly. `stripe` creates PaymentIntents through the REST
API and settles on the `payment_intent.succeeded` webhook (`POST /webhooks/stripe`, signature checked).
The Stripe path is written but has not been run against a live Stripe account yet.

## iOS app (`apps/ios`)

SwiftUI, iOS 18+, Swift 6. The Xcode project is generated with XcodeGen (`brew install xcodegen`).

```sh
cd apps/ios && xcodegen generate && open Rip.xcodeproj
# or headless:
xcodebuild -project Rip.xcodeproj -scheme Rip -destination 'platform=iOS Simulator,name=iPhone 17 Pro' test
```

- The Debug scheme runs against an in-memory mock server (`RIP_API_MODE=mock`) that follows the same
  rules as the API: real HMAC draws, integer cents, buyback decay, idempotent purchases.
- Point it at the real server with `RIP_API_MODE=live` (and optionally `RIP_API_BASE_URL`), after
  `pnpm --filter @rip/api dev`. Sign in as `demo@rip.local`; the dev code comes back in the response.
- Screenshot/QA launch flags (Debug + mock only): `DEMO_SCREEN=packs|pack|rip|vault|wallet|fairness`,
  `DEMO_PACK=<slug>`, `DEMO_RARITY=common|uncommon|rare|epic|legendary`, `DEMO_AUTOPLAY=1`.
  Pass them with `SIMCTL_CHILD_` prefixes to `xcrun simctl launch`.
- `FairnessVerifier.swift` re-runs the server's draw with CryptoKit; tests pin it to vectors from node:crypto.
