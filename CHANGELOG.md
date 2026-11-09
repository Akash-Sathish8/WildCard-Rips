# Changelog

## Sign-in ready for review: Apple, Google, account deletion, production wiring

- **Google** sign-in carries a nonce end to end, signs out of the SDK with the app, and only
  links to an existing account for addresses Google is the authority for (gmail.com, Workspace).
- **Apple**: the one-time name survives a failed first request (kept in the Keychain until the
  server has it); the app signs out when access is revoked in Settings; the server stores an
  encrypted refresh token and handles Apple's server-to-server notifications.
- **Delete account** (Profile and the onboarding menu): a system confirmation states the exact
  balance and bottle count given up. `DELETE /me` erases everything personal, forfeits holdings
  with balanced ledger entries, revokes the Apple token and frees the email. Migration
  `0004_account_deletion`.
- **Production**: Resend email, Cloudflare location with an origin secret, a fixed-code account
  for App Review, `Dockerfile` + `railway.json`; Release builds use the production API URL and
  send no dev region header. The API will not boot in production on dev providers.
- Privacy Policy, Terms and Help pages (`apps/site`), linked from sign-in and Profile.


## Catalog: 1,317 bottles, five packs

- docs/fragrance-catalog.json moves to v2 (`packs` plus named `pools`) and grows from 40 to 1,317
  bottles: the 40 curated ones (they win any collision) plus 1,277 sizes harvested from
  FragranceNet's top sellers (918 lines, 177 houses), with market prices, gender, launch year and a
  scent family inferred from the notes. tools/catalog/build.py rebuilds it and solves every pool
  to 90% EV.
- New packs: Minis ($15, travel sizes from every line) and For Her ($60). Daily Wear, Designer Edit
  and Niche Reserve now draw from hundreds of bottles each.
- Fragrance items gain optional `gender` and `launchYear` (facts "For" and "Launched"); titles
  never repeat an eponymous name ("Coach EDP 90 ml").
- The iOS mock loads the same JSON at runtime (bundled in Debug only); item ids carry their pool
  index for O(1) lookup; the odds list is lazy; dev photos are indexed once.
- 1,199 bottles show real photos (unlicensed dev placeholders, gitignored and excluded from
  Release); the rest use the drawn bottle.

## Motion: the twirl, and a new decision panel (iOS)

Built to Emil Kowalski's animation and choreography rules: the rip is the one place
motion performs; every accent lands on the lead's impact; Reduce Motion collapses it all
to cross-fades.

- The card corkscrews two turns face down as it rises out of the pack; a breath of mist
  escapes along the tear line.
- Scent wisps orbit a building hit on tilted rings, passing behind and in front of the card.
- The reveal is a spin scaled to the pull: half a turn for commons, 1.5 for rare and epic,
  2.5 for legendary. Springs launch with velocity (no ease-in) and land with a small
  overshoot; the haptic, mist burst, flash, wisp release and liquid swing all fire on the
  frame the face squares up, computed from the same spring.
- Sold cards twirl into the balance pill, which catches them; vaulted cards revolve down.
- Decision panel redesigned: house, name and details like a label; the value docks in from
  the stage count-up; a profit chip with the multiple; the sell button carries its own
  deadline as a draining band; vault and ship as tiles; rarity-lit surface. The card scales
  to fit the space above the panel instead of hiding behind it.
- Zoom transitions: shelf card to pack page, pack hero to rip stage. Pack art leans back as
  the shelf scrolls. Sign-in opens on a turntable of bottles you can flick.

## Category: fragrances replaces coins

- `@rip/category-fragrances` replaces `@rip/category-coins` (removed; it stays in git history).
  Item fields: brand, line, concentration, size, condition, fill, family, batch code, year.
- Batch-code verifier behind an interface (fixture implementation). Authentication fails unknown
  codes, a year on file that differs from the claimed one, and partials under 50% full. Testers pass.
- Pricing: intake guide value, scaled by fill for partials. No value floor.
- Shipping: hazmat (flammable liquid, ground only), insured, signature above $500, no shipping
  to Alaska, Hawaii, Puerto Rico or other US territories.
- `FRAGRANCE_BATCH_VERIFIER` replaces `COINS_CERT_VERIFIER` and `METALS_SPOT_PROVIDER`.
- Seed reads `docs/fragrance-catalog.json`, shared with the iOS mock: Daily Wear $25,
  Designer Edit $100, Niche Reserve $500, each at 90% EV. The weight solver now also tilts
  toward pricier units when a pool's plain average is below target (Niche Reserve).
- iOS: procedural bottles replace coin art. Six generic silhouettes (no house's flacon), five cap
  materials, juice tinted by scent family, a heavy glass base, and liquid that stays level as the
  phone tilts and swings back after the flip. Card front is a bottle stage with an ivory label.
- iOS: mock catalog generated from the same JSON; product and pack names set in New York serif;
  Designer Edit gets an apothecary green pack; fragrance thumbnails in lists, odds and the vault.

## M4: Reveal UX (iOS)

- Native SwiftUI app replaces the planned Next.js web app and Expo client. Light and dark
  premium themes, flat surfaces (hairlines, no drop shadows), SF Pro, Dynamic Type.
- The rip, on an always-dark stage: drag across the perforation to tear (1:1 tracking,
  rising zipper haptics), strip flies off with release velocity, card rises from the
  opening, build-up scaled to rarity (edge trace, bloom, rays, CoreHaptics heartbeat),
  tap to flip (press and hold for legendary), flake burst and integer-only value count-up,
  then sell / vault / ship panel with a live buyback countdown.
- Original procedural art: guilloche security patterns, crimped foil packs with tier seals,
  metal coins with reeded rims, generic graded holders. Foil and glints follow device tilt.
- On-device fairness check (CryptoKit) matching the server byte for byte; pull history with
  per-pull verification after seed rotation.
- Reduce Motion swaps movement for cross-fades; haptics and VoiceOver actions remain.
- Demo: `DEMO_SCREEN=rip DEMO_RARITY=legendary DEMO_AUTOPLAY=1` plays a full rip in the simulator.

## M3: Pack engine

- Inventory-backed pools with integer weights; odds computed live from pool contents.
- Provably fair draws: per-user seed pairs, sha256 commitment, HMAC_SHA256 roll, seed rotation
  reveals the old seed. Server seeds are AES-256-GCM encrypted at rest.
- Atomic purchase: pack row lock, balance check, nonce claim, draw, guarded item transfer,
  ledger posting and pull record in one transaction, behind an idempotency key.
- Expected-value guard: packs auto-pause (and alert) when a pull, price refresh or override
  moves EV outside the band; activation refuses an out-of-band pool.
- Sell-back and vault pulled forward from M5 for the iOS app: decaying offer from the FMV
  snapshot, `PRICE_CHANGED` if the window rolled over, item returns to inventory.

Demo: `pnpm db:seed`, then follow "Try it" in the README. A purchase returns a pull with its
fairness proof; `POST /fairness/rotate` reveals the seed and `GET /pulls` shows it on every pull.
Tests: 40 concurrent buyers against a 10-item pool get exactly 10 distinct items; every pull
re-verifies after rotation; draw frequencies pass a chi-square check.

## M2: Inventory and pricing

- Coins plug-in: PCGS/NGC cert verification and price guide behind interfaces (fixture
  implementations), melt-value floor from spot prices, buyback and shipping rules.
- Intake runs the category schema and authentication, records cost basis on the ledger.
- Price refresh and audited manual overrides (reason required).
- Shared plug-in contract suite in `@rip/core/testing`; coins and `_template` pass it.

## M1: Accounts and ledger

- Email one-time-code sign-in with server-side bearer sessions (hashed tokens).
- Double-entry ledger with SQL guards: balanced at commit, append-only, trigger-maintained
  balances, no user overdraft.
- Deposits through a payments provider interface (fake provider; Stripe REST path + webhook).
- Property-based tests: random deposits, purchases and sell-backs keep every invariant.

## M0: Scaffold

- pnpm + Turborepo monorepo, TypeScript 6, ESLint (core may not import categories or use
  `Math.random`/`parseFloat`), Vitest, Drizzle migrations, CI with Postgres and Redis.
