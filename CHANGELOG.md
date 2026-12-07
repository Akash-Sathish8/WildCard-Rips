# Changelog

## Whop: the only money rail (2026-12-07, branch feat/whop)

- **Deposits through Whop.** `PAYMENTS_PROVIDER=whop`: `POST /wallet/deposit` makes a Whop checkout
  for exactly the amount (`checkoutId` + `checkoutUrl`). The web embeds it in Add funds (card,
  Apple Pay, Google Pay; `@whop/elements`); iOS opens the hosted page in a web view. Only the
  signed `payment.succeeded` webhook (`POST /webhooks/whop`) credits, once, on the pre-tax
  subtotal. Refunds and disputes from Whop take the money back out and hold the account.
- **Withdrawals paid automatically to the player's own bank.** `PAYOUTS_PROVIDER=whop`: the player
  saves a US bank once (`PUT /me/payout-account/bank`, re-auth, emailed); Whop recipient payouts,
  no Whop account needed. `POST /wallet/withdrawals` quotes and sends at once (idempotent per
  withdrawal, retried by the jobs tick); `GET /wallet/withdrawals/quote` shows Whop's fee first.
  Returned payouts put the money back.
- **Removed**: NMI card fields, Coinflow (checkout, KYC, payouts), the Altitude USDC rail (watcher,
  exact amounts, linked wallets, USDC payouts, `ops usdc:*`), the SSN step, `X-Rip-Card-Form`.
  Tables and records stay. KYC is `manual` or `fake`.
- **Cleanup**: Redis/Postgres/Railway/Expo leftovers, the web parity harness and art preview, dead
  CSS, unused core functions, `prettier`, old QA screenshots and docs. TestFlight (Beta) builds
  no longer ship the unlicensed dev photos.
- Launch: `tools/launch/whop-on.sh` (production stays on USDC until then). See TODO-payments.md.

## Details at the first deposit; ID checks on their own provider

- The first deposit collects the legal name, birthday and home address (`409 IDENTITY_DETAILS_REQUIRED`
  on `POST /wallet/deposit` until saved, before any deposit exists); web and iOS show the details step in
  Add funds and Pay and open, then carry on. Cards are charged in the legal name by default. Older
  accounts are still asked at the ID check.
- `KYC_PROVIDER` (`coinflow` | `manual` | `fake`, default `PAYOUTS_PROVIDER`, `apps/api/src/kyc.ts`) picks
  who checks IDs, apart from payouts. `GET /wallet` reports `kycMode`; the apps pick the SSN step or the
  by-email copy from it. Staging and production: `manual`.

## Payments: NMI card deposits (PayKings) and manual withdrawals

- `PAYMENTS_PROVIDER=nmi`: the Add funds sheet shows NMI's card fields (Collect.js); the card becomes a
  single-use token that `POST /wallet/deposits/:id/pay` charges (sale, orderid = deposit id, after
  asking NMI's Query API whether the deposit is already paid). Approved charges credit at once; a
  decline is `402 PAYMENT_DECLINED` and the deposit stays open. Ten card attempts per user per 15 minutes.
- `POST /webhooks/nmi` (HMAC `Webhook-Signature`): credits a sale whose answer was lost, refunds a
  second sale for one deposit, alerts on refunds of credited deposits and on chargebacks.
- `PAYOUTS_PROVIDER=manual`: ops check IDs (`ops user:identity`, `ops user:kyc`) and pay by bank
  transfer (`ops wd:pay`). `GET /wallet` reports `payoutMode`; the web app skips the SSN step for it.
- Production config: `PAYMENTS_PROVIDER=nmi`, `PAYOUTS_PROVIDER=manual`. New settings `NMI_GATEWAY_URL`,
  `NMI_SECURITY_KEY`, `NMI_TOKENIZATION_KEY`, `NMI_WEBHOOK_SIGNING_KEY`.

## Payments: back to Coinflow

- Whop suspended the business account on 2026-11-15 ("prohibited business category"; it reclassified
  WildCard as a mystery-box gambling site), so the Whop integration is reverted and Coinflow's is back:
  hosted checkout for deposits, Coinflow KYC (SSN last four), bank linking and payouts for withdrawals.
- Kept from the Whop work: deposits capped at $2,500, migration 0009 (`users.payout_provider_account_id`,
  unused by Coinflow), and `SEED_DEMO=0` so real-money databases never get the demo account's $1,000.
- Withdrawals are switched on in the deploy config (`WITHDRAWALS_ENABLED=true`).

## Payments: Coinflow instead of Stripe

- **Deposits go through Coinflow's hosted checkout** (card and Apple Pay) instead of Stripe's
  PaymentSheet. The API asks Coinflow for a checkout link per deposit, bound to the deposit, the
  user and the device's IP, with `idempotencyKey = deposit:<id>` so one deposit can't be charged
  twice. The app shows it in a web view and listens for Coinflow's success message and its
  redirect to `wildcardrips://coinflow/return`. Coinflow's `Settled` webhook
  (`POST /webhooks/coinflow`, HMAC or validation-key auth) credits the exact subtotal.
  - A declined card keeps the deposit open; Authorized/Voided track whether it is paid.
  - A second payment for one deposit is refunded.
  - Chargebacks and dashboard refunds raise critical alerts.
  - A payment landing after account deletion is refunded once, even if the webhook is retried.
- **Withdrawals (still off) use Coinflow too:**
  - Coinflow KYC on the sign-up details plus the SSN's last four, with Coinflow's ID + selfie page
    when it needs more; this replaces Stripe Identity.
  - A bank account or debit card linked on Coinflow's hosted page.
  - `ops wd:send <id>` pays out from the Coinflow balance.
  - A withdrawal now needs a linked account (`PAYOUT_ACCOUNT_REQUIRED`).
- **Removed:** the Stripe SDK, the Apple Pay entitlement and merchant ID setting,
  `STRIPE_*` / `IDENTITY_PROVIDER`, `/webhooks/stripe`, `CardDepositUITests` and
  `tools/payments/stripe_e2e.py`.
- **New settings:** `PAYMENTS_PROVIDER=coinflow`, `PAYOUTS_PROVIDER`, `COINFLOW_ENV`,
  `COINFLOW_API_KEY`, `COINFLOW_MERCHANT_ID`, `COINFLOW_WEBHOOK_KEY`, `COINFLOW_RETURN_URL`,
  `SUPPORT_EMAIL`.
- Built from Coinflow's docs. It has not run against Coinflow yet; the open questions and the
  sandbox test plan are in `TODO-payments.md`.

## The vault's W, smooth promo footage

- **The W on the vault door is the icon's W**: the same single stroke with round ends and a
  lower middle peak, traced from the icon with the card's tilt taken out (`WildMark`), in
  place of a rounded-font W.
- **Promo takes are shot in slow motion.** The simulator can't draw the opening's smoke and
  blast at full speed, so real-time takes dropped to 12-20 fps and froze for up to 0.4 s at the
  detonation; the lag also stretched the opening's timing. `DEMO_TIME_SCALE=<n>` (Debug only)
  now runs everything timed in the rip n times slower: animations (`Animation.paced`, and the
  `Motion` tokens), keyframes, effect timelines and timestamps (`Demo.clock`), pauses, the
  count-up, the sell timer and the mock's buyback clock. `SLOW=5 tools/promo/shoot.sh ...`
  records at that pace and speeds the footage back up to a steady 60 fps; the sound log is
  kept on the same clock. `tools/promo/shoot-all.sh` shoots every take the cut needs.
- **The cut itself was dropping frames too**: the phone shots' looped stills ran at ffmpeg's
  default 25 fps (so those shots were 25 fps), and their slow push moved in whole-pixel steps.
  Stills now loop at 60 and the push is a sub-pixel zoom.
- **Title and end cards use the WildCard logo** (`tools/promo/assets/logo.png`) as motion: the
  logo's own glow is run out to the full frame, the card rises and settles out of it, a light
  runs along its rim, the words follow, and the camera creeps in.

## Collection: shelves

- **The dresser is now shelves.** Your bottles stand four to a shelf on floating boards (dark
  walnut under a warm lamp, pale oak on an ivory wall), still sized by their real volume. The
  page scrolls down the wall instead of sideways along a dresser, and the wall gains a shelf
  as the collection grows; there are always at least three, so a new account sees empty
  shelves waiting. A bottle's place depends only on its position in the collection, so a new
  bottle moves nothing already there (selling one still closes the gap).
- Code: `ShelfLayout` / `ShelfMetrics` (tested), `CollectionShelves`, `ShelfBoard`, `ShelfWall`
  replace the `Dresser*` types. `DEMO_SCROLL=bottom` shows the last shelf.

## Vault opening: build-up, tier climb, sound

- **The opening has three acts now** and takes about twice as long (tap still skips). Set: the
  three mines are thrown at the door, each landing sooner than the last, kicking the door and
  lighting a third of the rim. Tension: the countdown blinks faster while the door's lights run
  from mint to red, the stage darkens, the camera creeps in and trembles; then everything
  stops, the lights burn white and light is drawn into the mines. Release: the explosion itself
  is unchanged (flash, fireballs, sparks, the door blown at the camera).
- **The reveal is staged.** The vault is left full of smoke with a silhouette in it; the light
  inside climbs the tiers one colour at a time (white, green, blue, purple, gold) and stops at
  the pull's own; only then is the bottle lit, with a glint across the glass, and it comes
  forward out of the vault, larger than the door was. Its name appears under it and it is left
  alone for a moment before the panel rises. A common is over quickly in a quiet white light;
  a legendary climbs all four steps, gets a flare and glints, and is held longest.
- **The panel finishes it**: the market value counts up from zero and the gain or loss lands
  with it. The bottle is larger against a smaller vault once the panel is up, and the vault no
  longer runs under the top bar (it was ignoring the safe area).
- **Sound**: every beat has one (mine clamps, arming ticks that rise in pitch, a drone under
  the countdown, a whine in the held breath, the blast, a note per tier that resolves into a
  chord at the reveal, ticks under the count-up). All synthesized by `tools/sounds/synth.py`,
  no samples. They play on the ambient session: under the user's own audio, silent when the
  phone is. `Sounds.shared.isOn` turns them off; there is no switch for it in the app yet.
- **Haptics**: matching patterns for each beat of the opening, a tap under the finger on every
  button, and feedback on tab changes, a failed purchase, keeping a bottle and the
  delete-account warning.
- **Smoke and light are shaders** (`VaultShaders.metal`). Building needs Xcode's Metal
  Toolchain once: `xcodebuild -downloadComponent MetalToolchain`.
- "Open another" plays the build-up about a quarter faster; nothing after the blast is hurried.
  Reduce Motion keeps its fade-only path, now ending in the tier's light.
- `tools/promo` shoots and cuts the promo videos from the app itself (`shoot.sh`, then
  `cut.py`); `DEMO_CUE_LOG=1` logs each sound so the cut can lay them back under the footage.
- Catalog: Dior's "Jadore" lines read "J'adore".

## Collection dresser, gift-box packs

- The **Vault tab is now Collection**: your bottles stand on a dresser (dark walnut under a lamp
  in dark mode, pale oak in light), tallest at the back, sized by their real volume, mirrored in
  the polished top. The dresser grows a section per seven bottles and you swipe along it. Tap a
  bottle for its page. Copy about your holdings says "collection"; the opening is still a vault,
  and the API keeps its `/vault` routes.
- **Packs are cologne gift boxes**: a lidded box per pack in its own colour (copper, cobalt,
  emerald, gold; lilac, peony, ruby, plum), a satin band closed with a foil seal, the pack's best
  bottle printed on the front, and light sweeping across. Without a photo the seal is the
  centrepiece. Larger on the shelf and the pack page; the tilt sensor redraws only the box.
- **Packs are named for card ranks**: Deuce $15, Jack $25, King $100, Ace $500 ($250 For Her),
  replacing Minis, Daily Wear, Designer Edit and Niche Reserve. Each box's seal carries its mark
  (2, J, K, A), and the small tier tag above pack names is gone. Slugs (`daily-wear` etc.) are
  unchanged.
- **Packs shelf is a carousel** (For Him and For Her): one large box in the middle, its neighbours
  peeking in smaller and dimmer; swipe or tap a neighbour to centre it, tap the middle one to open
  it. Name, price, page dots and the top three pulls sit underneath, and the page is lit in the
  centred pack's colour. The centred pack's window cycles through its top bottles, one every
  couple of seconds.
- **How it works**: "Pick a pack" reads "Real bottles, chance to win big on every pull."; "Rip it
  open" drops "Rarer pulls are worth more." and its art is now the real vault opening, looping,
  faster and without haptics (`VaultOpeningView` gains `haptics`, `pace`, `loops`); "Verified
  real" moves after "Keep, sell, or ship".
- **Pack page, simpler**: the stats card (avg pull, return, beats the price, items in pool) is gone,
  the odds by tier moved into a sheet behind "Odds by tier (i)" at the foot of the page (with the
  Provable Odds link), and bottles in the list show their price only. "Provably fair" is now
  "Provable Odds" throughout the app; Profile rows that open something show a disclosure arrow.
- Debug builds only: signing in with `user` / `pwd` goes straight into the demo account.
- QA: `DEMO_SCREEN=collection`, `DEMO_SEED_PULLS=<n>` for a long dresser, `DEMO_NO_DEV_PHOTOS=1`
  to see what a Release build shows.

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
