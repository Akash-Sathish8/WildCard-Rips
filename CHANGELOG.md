# Changelog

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
