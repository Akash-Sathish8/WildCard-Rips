# API contract (v1)

The iOS app (`apps/ios`, SwiftUI) and the API server (`apps/api`, Fastify) both build against this file. Change it first, then change both sides.

## Conventions

- **Base URL**: `https://api.ripwildcard.com` (dev `http://localhost:4000`). JSON in, JSON out.
- **Auth**: `Authorization: Bearer <token>`. Tokens come from `POST /auth/email/verify`, `/auth/apple` or `/auth/google` and are opaque; the server stores only a hash.
- **Web app**: sends `X-Rip-Client: web` and `credentials: 'include'`. Sign-in responses then set the session as an httpOnly cookie (`__Host-rip_session`; `rip_session` on plain-http development) and leave `token` out of the body. Every other rule is the same. See Web app.
- **Money**: integer cents as a **string**, field names end in `Cents`. Example: `"priceCents": "2500"` = $25.00. Never a JSON number, never a decimal.
- **Ratios**: basis points as integers (`9000` = 90%). Probabilities as parts per million (`probabilityPpm: 12500` = 1.25%).
- **Timestamps**: ISO 8601 UTC with milliseconds, e.g. `"2026-11-06T22:10:12.533Z"`.
- **IDs**: UUID strings.
- **Idempotency**: every money-moving POST requires an `Idempotency-Key` header (8-128 chars, `[A-Za-z0-9_:.-]`). Replaying a key returns the original result. Reusing it with a different body returns `422 IDEMPOTENCY_CONFLICT`.
- **Region (dev only)**: when `GEOIP_PROVIDER=header`, the server reads `X-Dev-Region: US-NC`. A missing region fails purchases with `451 REGION_UNKNOWN`.
- **Errors**: non-2xx bodies are always
  ```json
  { "error": { "code": "INSUFFICIENT_FUNDS", "message": "Not enough balance for this pack", "details": {} } }
  ```
  `code` is one of the `DomainErrorCode` values in `packages/core/src/errors.ts`.

## Shared shapes

```ts
type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
// Derived on the server from fmv / pack price:
//   < 0.5x common, < 1x uncommon, < 2x rare, < 5x epic, >= 5x legendary.
// For vault items (no pack context) the pull's original pack price is used.

interface ItemCard {
  id: string;
  categoryId: string;          // "fragrances"
  title: string;               // "Creed Aventus EDP 250 ml"
  subtitle: string;            // from plugin.presentItem, e.g. "Eau de Parfum · 250 ml"
  badges: string[];            // e.g. ["Unboxed", "Discontinued"]
  facts: { label: string; value: string }[];  // label/value rows for the item sheet; apps never parse them
  display: ItemDisplay;        // how to lay the card out and draw the item, the same for every category
  imageUrl: string | null;     // null -> the app draws the item by display.art.kind
  imageCredit?: string | null; // attribution the image license requires; the app shows it on the item sheet
  fmvCents: string;            // current effective FMV: the bottle's retail (list) price once the team has entered it
                               // in docs/catalog-prices.csv, else the older guide price. Our buy cost is never sent.
}

interface BuybackOffer {
  available: boolean;          // false once sold, shipped or ship-requested
  offerCents: string;
  bps: number;                 // 10000 = 100% of FMV snapshot
  nextChangeAt: string | null; // when the offer next drops
  nextBps: number | null;
}

interface FairnessState {
  serverSeedHash: string;      // sha256 hex of the active server seed
  clientSeed: string;
  nextNonce: number;
  // Who picked clientSeed. 'server': the random stand-in every new pair starts with (apps that
  // never send a seed draw with it). 'device': sent by the player's side for this pair's hash.
  // On GET /me, POST /fairness/client-seed and rotate's `next`; not on a pack page's copy.
  clientSeedSource?: 'device' | 'server';
}

interface FairnessProof {
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  hmacHex: string;
  roll: string;                // decimal string
  totalWeight: string;         // decimal string
  selectedIndex: number;
  serverSeed: string | null;   // present only after the seed was rotated (revealed)
  poolSize: number;
  // Pool at draw time in canonical order (ascending itemId), so the app can
  // re-run the draw on device once serverSeed is revealed. Always present on a single
  // pull (GET /pulls/:id and the purchase/sell/ship/vault responses); on GET /pulls and
  // GET /vault only with `include=pool` (it is ~25 KB per pull).
  // Missing means "not loaded", never a failed check: a proof screen opened from a list
  // fetches GET /pulls/:id (and gets the current serverSeed with it) before verifying, and a
  // verifier without the pool reports "not checked" (@rip/fairness: status 'incomplete').
  poolSnapshot?: { itemId: string; weight: number }[];
  // The pool entry the draw landed on (poolSnapshot[selectedIndex].itemId). Packs draw with
  // replacement, so the pull's own item is a new unit of it with a different id.
  selectedItemId: string;
  // The unit the buyer received (the pull's item).
  awardedItemId: string;
  // 'award-and-odds' when the pull recorded `provenance`. 'draw' for pulls made before that:
  // their proof shows the draw was fair and which pool unit it picked, and nothing more.
  scope: 'draw' | 'award-and-odds';
  // Written once, in the purchase transaction, and never changed. Null on older pulls. The
  // verifier adds two checks from it, each on its own: the unit awarded is the product drawn
  // (source.itemId is the recomputed winner, award.itemId is awardedItemId, and the two product
  // hashes are equal), and the pool drawn from is the odds revision shown (sha256 of the pool's
  // itemId:weight lines equals display.oddsVersion and display.revisionOddsVersion, and the
  // versions the app sent with the purchase, when it sent any, equal the ones recorded).
  provenance: {
    v: 1;
    source: { entryId: string; itemId: string; product: ProvenanceProduct };
    award: { itemId: string; product: ProvenanceProduct };
    display: {
      revisionId: string;          // the pack's odds revision in force at the pull
      revision: number;
      oddsVersion: string;         // of the level drawn, worked out by the server at the draw
      offerVersion: string;
      acceptedOddsVersion: string | null;   // what the app sent with the purchase; null if none
      acceptedOfferVersion: string | null;
      revisionOddsVersion: string | null;   // read from the stored revision for the level drawn
    };
  } | null;
}

// product.hash = sha256_hex("product-v1\n" + JSON of { attributes, categoryId, productKey, title }
// with object keys sorted). Two units with the same hash are the same product.
interface ProvenanceProduct { categoryId: string; productKey: string | null; title: string; hash: string }

type PullStatus = 'revealed' | 'vaulted' | 'sold' | 'ship_requested' | 'shipped';

interface PullView {
  id: string;
  packId: string;
  packName: string;
  status: PullStatus;
  priceCents: string;          // what the pack cost
  fmvAtRevealCents: string;    // snapshot every buyback offer is computed from
  rarity: Rarity;
  item: ItemCard;
  buyback: BuybackOffer;
  fairness: FairnessProof;
  createdAt: string;           // reveal time; the buyback clock starts here
  soldForCents: string | null;
  volatility: Volatility;        // the odds it was drawn with; fairness.poolSnapshot holds those weights
}

interface ItemDisplay {
  brand: string | null;        // small line above the name: "Creed"
  name: string;                // the big line: "Aventus" (default: title)
  label: string;               // brand and name on one line, for rows and sentences: "Creed Aventus",
                               // "Hugo Boss Bottled" (never brand + " " + name yourself: a house is said once)
  fullLabel: string;           // name, variant and badges as shown on a shipment receipt
  detail: string | null;       // one line under it: "Eau de Parfum · 100 ml" (default: subtitle)
  highlight: string | null;    // the one badge put on the art: "Tester", "Discontinued"
  scale: number;               // 0.1…1.1, how tall it stands on the collection shelves (1 = full size)
  heightCm: number | null;     // real height, for life-size AR
  art: { kind: ArtKind; hints: Record<string, string | number | boolean> };
}

// What's drawn until the item has a photo (and which effects apply). Unknown kinds draw as 'object'.
//   bottle   the drawn bottle + glass and liquid on the photo. hints: seed, family, fill (0…1), travel
//   watch | bag | lipstick | compact | sneaker | ring   procedural product art.
//            hints: seed, tint (a name such as "cognac" or "#RRGGBB"), accent ("gold", "silver", "rose",
//            "black", "gunmetal"), variant (watch round|square|tonneau, bag tote|satchel|clutch|bucket,
//            lipstick classic|slim, compact round|square, sneaker low|high, ring solitaire|band|halo)
//   object   a neutral block with the brand's initial
type ArtKind = 'bottle' | 'watch' | 'bag' | 'lipstick' | 'compact' | 'sneaker' | 'ring' | 'object';

// A category as the apps see it: GET /categories, and alongside GET /packs.
interface CategoryManifest {
  id: string;                  // "fragrances"
  displayName: string;         // "Fragrances"
  noun: { one: string; many: string };  // app copy: "3 bottles", "Ship a bottle". "item" once several categories show
  shelves: { id: string; label: string; palette?: 'standard' | 'rose' }[];  // Packs-screen tabs; [] = one tab (displayName)
  art: ArtKind;                // the category's default art kind
  chaseNoun: { one: string; many: string };  // what fixed-odds chase items are called: "Any console: 1 in 500". Default "chase item"
  rippable: boolean;           // false: packs show, but buying says "Not available yet" (409 PACK_UNAVAILABLE)
}

// The odds a player picks before a rip. Same pack, price and pool; only the shape changes.
//   steady   most pulls land near the price, top items rarer          payout = pack target − 2%
//   classic  the pack's own odds (default)                            payout = pack target
//   wild     mostly smaller pulls, much better shot at the top items  payout = pack target + 2%
type Volatility = 'steady' | 'classic' | 'wild';

interface PackSummary {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  categoryId: string;
  tier: string;                // "minis" | "starter" | "core" | "elite" (display label)
  shelf: string;               // the Packs-screen tab: a shelf id from its manifest ("her"), "" for a one-shelf category
  shelfLabel: string;          // "Perfumes", or the category's displayName
  palette: string;             // pack box colours: "standard" | "rose" (unknown -> standard)
  audience: "him" | "her";     // DEPRECATED: for app builds from before shelves; "her" when shelf is "her", else "him"
  priceCents: string;
  imageUrl: string | null;
  status: 'active' | 'paused';
  evCents: string;
  evRatioBps: number;
  poolSize: number;
  chanceAtLeastPricePpm: number; // probability the pull is worth >= the pack price
  topItems: (ItemCard & { oneIn: number | null })[]; // up to 3 highest-value items, for the pack card. `oneIn`: the Classic chance of pulling that product (all its units), as "1 in N", rounded; null when not offered
  volatilities: {                // always steady, classic, wild in that order; the top-level EV fields are Classic's
    id: Volatility; label: string; available: boolean;   // available false until that level is solved for the pool
    evRatioBps: number; chanceAtLeastPricePpm: number;
    oddsVersion: string | null;  // sha256 hex of the level's `itemId:weight\n` lines in ascending itemId order; null when not offered
    offerVersion: string | null; // sha256 hex of `offer-v1\nprice:<priceCents>\n` then the level's `itemId:weight:fmvCents\n` lines in the same order (empty value when unpriced): everything shown, not only the odds; null when not offered
    chaseGroups: Array<{ group: 'new' | 'retro'; oneIn: number; items: number }>;  // fixed published chance of any item of each chase group at this level ("1 in N"), split equally between its `items`; shown one line per group, never added up; empty: no fixed chase
  }[];
}

interface OddsRow {
  item: ItemCard;
  rarity: Rarity;
  weight: number;
  probabilityPpm: number;        // Classic
  probabilityPpmBy: Record<Volatility, number | null>;  // null where the level isn't offered
  chaseGroup: 'new' | 'retro' | null;  // shares that group's chaseGroups odds equally with its other items; null: everyday
}

interface PackDetail extends PackSummary {
  totalWeight: string;
  evBand: { targetBps: number; lowBps: number; highBps: number };
  odds: OddsRow[];               // sorted by fmv descending
  rarityOdds: { rarity: Rarity; probabilityPpm: number }[];   // Classic
  rarityOddsBy: Record<Volatility, { rarity: Rarity; probabilityPpm: number }[] | null>;
  fairness: FairnessState | null; // null when unauthenticated
}
```

### Odds history

No endpoint: this is the database record behind the odds above. `pack_odds_revisions` holds one row
each time what a pack offers changes (a rebalance, a pool or weight edit, an item taken out or put
back, a price or payout-target change, a pause or resume), written in the same transaction as the
change, so a change that rolls back leaves no row and a repeat that changes nothing adds none. Rows
are never updated or deleted, and a revision nobody bought is kept like any other.

```ts
{
  packId: string; revision: number;            // 1, 2, 3, … per pack; in force from createdAt until the next one
  status: 'draft' | 'active' | 'paused' | 'archived';   // only 'active' revisions were on sale
  priceCents: string; targetEvBps: number; evBandLowBps: number; evBandHighBps: number; classicShape: string;
  wildOffered: boolean | null;                          // null on rows from before it was kept (Wild was offered)
  chaseOneIn: Record<Volatility, number | null> | null;       // the published "1 in N" of the "new" chase group; null: none
  chaseOneInRetro: Record<Volatility, number | null> | null;  // the same for "retro"
  oddsVersions: Record<Volatility, string | null>;      // the `oddsVersion` each level showed
  entries: {                                   // the active pool, ascending itemId
    entryId: string; itemId: string;
    weight: number; weightSteady: number | null; weightWild: number | null;
    fmvCents: string | null; fmvSource: string | null;  // the value shown, and where it came from
    categoryId: string; title: string; attributes: unknown; photos: unknown; photoCredit: string | null;
  }[];
  cause: string;                               // 'pack.rebalanced', 'pool.weights_changed', 'purchase', …
  createdAt: string;
}
```

A level's odds for a revision are its entries with that level's weight: chance = weight / total
weight, and `[{ entryId, itemId, weight }]` is the pool a draw at that level used
(`pulls.pool_snapshot_hash`). `pulls.odds_revision_id` names the revision a pull was bought from.
History starts when the table was added: earlier offers are not reconstructed, and pulls from
before it have no revision (their own pool snapshot still verifies them). A pack already on sale
gets its first revision at its next change or purchase. Changes made outside a rebalance, a pool
edit or a purchase (a manual price override, a title or photo edit) are recorded at the next of those.

### Fragrance item cards

Apps lay cards out from `display` only. For reference, `categoryId: "fragrances"` sends:

- `subtitle`: `"<concentration> · <size> ml"`, concentration one of `Eau de Cologne`, `Eau de Toilette`,
  `Eau de Parfum`, `Parfum`, `Extrait de Parfum`.
- `badges`: the condition when it isn't sealed (`Unboxed`, `Tester`, `Partial`; a sealed bottle has none), then `Discontinued` if discontinued.
  No batch code or production year: we don't know which batch FragranceNet sends.
- `facts`, in this order: `Brand`, `Fragrance` (the line, e.g. "Aventus"), `Concentration` (full label),
  `Size` ("100 ml"), `Condition` ("Unboxed", "Tester" or "Partial, 80% full"; left out for a sealed bottle), `Family`
  ("Woody"), then
  `Launched` ("2015", the year the line launched) and `For` ("Men", "Women" or "Everyone") when known.

## Endpoints

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/auth/email/start` | `{ email, password }` | `{ ok: true, devCode?: string }`, the same for every email (`devCode` only when `EMAIL_PROVIDER=console`, not production, and a code was sent). See Email and password. |
| POST | `/auth/email/verify` | `{ email, code, password? }` | `{ token, user: User }` (web: `{ user }` + session cookie). `401 WRONG_PASSWORD` when the code is right but the password typed with it wasn't. `password` is the one the code was asked for with. A new account gets its password saved only when `password` matches the one the entered code was asked for with: a different one is `401 WRONG_PASSWORD` and ends the email's codes, and without `password` (older apps) the code signs in and no password is saved. An existing account with no password (made with Apple or Google) never gets one from a code: the code signs in and `password` is ignored; it adds one with Forgot password. `403 INVITE_REQUIRED` for a new account while invite-only. |
| POST | `/auth/password/reset/start` | `{ email }` | `{ ok: true, devCode? }`, the same whether or not the account exists. Emails an 8-digit reset code. |
| POST | `/auth/password/reset/finish` | `{ email, code, newPassword }` | `{ token, user: User }` (web: cookie). Sets the password, ends every other session. See Email and password. |
| POST | `/auth/apple` | `{ identityToken, rawNonce, firstName?, lastName?, authorizationCode? }` | `{ token, user: User }` (see Sign in with Apple / Google) |
| POST | `/auth/google` | `{ idToken, rawNonce }` | `{ token, user: User }`. Here and at `/auth/apple`: `503 SIGNIN_UNAVAILABLE` when Google's or Apple's signing keys can't be read (the same token can be sent again) |
| POST | `/auth/apple/notifications` | `{ payload }` (Apple's signed server-to-server notification) | `{ ok: true }`; `401` if Apple didn't sign it for this app |
| POST | `/auth/logout` | none | `{ ok: true }` (web: also clears the cookie) |
| DELETE | `/me` | none | `{ ok: true, forfeitedCents, forfeitedItems }`; `403 REAUTH_REQUIRED` if the session was opened more than 10 minutes ago (see Deleting an account). The want list goes with it. |
| GET | `/me/wants` | | `{ keys: string[], packs: Record<packId, number> }`: the products on the player's want list, newest first, and how many of them each pack on sale holds (packs of a category hidden from this player, or off in their region, are left out). Only the player sees it; it never changes any odds. |
| PUT | `/me/wants` | `{ add?: string[], remove?: string[] }` (product keys, up to 100 each; body up to 256 KB) | The list after the change, as `GET` gives it. Adding one twice or removing one that isn't there does nothing. At most 500 products: past that the rest of `add` is left out, so read the answer. |
| GET | `/me` | none | `{ user: User, balanceCents, fairness: FairnessState, catalogShared: boolean }` (`catalogShared`: this viewer's catalog is the signed-out one, so the web asks for it without the cookie and the edge cache answers) |
| PUT | `/me/profile` | `{ legalFirstName, legalLastName, dateOfBirth }` (`YYYY-MM-DD`) | `{ user: User }`; `403 AGE_RESTRICTED` under 18, `409 INVALID_STATE` once KYC is verified |
| PUT | `/me/address` | `{ line1, line2?, city, region, postalCode, recipientName? }` (`region` = 2-letter US state or DC, ZIP or ZIP+4; a saved `recipientName` is kept when omitted) | `{ user: User }`; `451 REGION_BLOCKED` for blocked states; `403 REAUTH_REQUIRED` when it replaces a saved address with another place and the session was opened more than 10 minutes ago (the first address never needs it). A replaced address emails the account. |
| PUT | `/me/eligibility` | `{ region, acceptTerms: true }` (`region` = 2-letter US state or DC) | `{ user: User }`; `400 VALIDATION` unless `acceptTerms` is true, `451 REGION_BLOCKED` for blocked states. Records the state, the Terms version and the time (see Onboarding). |
| POST | `/me/onboarding/complete` | none | `{ user: User }`; `403 ONBOARDING_REQUIRED` until `/me/eligibility` is saved (older accounts: profile and address) |
| PUT | `/me/username` | `{ username }` | `{ user: User }`; `400 VALIDATION` (format), `422 USERNAME_NOT_ALLOWED` (reserved or offensive), `409 USERNAME_TAKEN`. See Usernames. |
| PUT | `/me/collection/visibility` | `{ public: boolean }` | `{ user: User }`; `409 INVALID_STATE` when making it public without a username |
| GET | `/users/:username/collection` | none (no sign-in needed) | `{ username, items: { id, item: ItemCard, rarity, packName }[], totalValueCents }`, without items (or their value) from a category the viewer can't see; `404` when private or unknown |
| POST | `/users/:username/report` | `{ reason: 'offensive_username' \| 'impersonation' \| 'spam' \| 'other', note? }` | `{ ok: true }`; logged for review (audit `user.reported` + `USER_REPORTED` alert). `404` when not public, `409` for yourself. |
| GET | `/categories` | none | `{ categories: CategoryManifest[] }` (enabled for caller's region) |
| GET | `/packs?category=` | none | `{ packs: PackSummary[], categories: CategoryManifest[] }` (active and paused; paused shows as unavailable) |
| GET | `/packs/:id` | none | `PackDetail` |
| POST | `/packs/:id/purchase` | `{ expectedPriceCents?, volatility?, expectedOddsVersion?, expectedOfferVersion?, userId? }` + `Idempotency-Key` (`volatility` defaults to `classic`; `400 VALIDATION` for a level the pack doesn't offer; a key replays only for the same level and versions; `409 PRICE_CHANGED` / `409 ODDS_CHANGED` (`details.oddsVersion`, `details.offerVersion`) when the price, that level's odds, or an item value shown beside them moved since the app showed them, with nothing charged; each expected field is checked only when sent, so apps that send none still buy) | `{ pull: PullView, balanceCents, replayed: boolean }` |
| GET | `/pulls?limit=&include=pool` | none | `{ userId, pulls: PullView[] }` newest first; `include=pool` adds each pull's `poolSnapshot` |
| GET | `/pulls/:id` | none | `PullView` |
| POST | `/pulls/:id/sell` | `{ expectedOfferCents? }` + `Idempotency-Key` | `{ pull: PullView, balanceCents, soldForCents }` |
| POST | `/pulls/:id/vault` | none | `{ pull: PullView }` |
| GET | `/vault?include=pool` | none | `{ items: PullView[], totalValueCents }` (status `revealed` or `vaulted`; `poolSnapshot` only with `include=pool`) |
| GET | `/pulls/:id/ship-quote` | none | `{ quote: { pullId, valueCents, feeCents, address: { recipientName, line1, line2, city, region, postalCode } \| null, blockedReason: 'ADDRESS_REQUIRED' \| 'SHIP_REGION_BLOCKED' \| null, blockedMessage: string \| null, hazmat: boolean } }` (`blockedMessage`: the category's reason, e.g. "Fragrance ships by ground only"; `hazmat`: ground shipping only) |
| POST | `/pulls/:id/ship` | `{ expectedFeeCents? }` + `Idempotency-Key` | `{ shipment: Shipment, pull: PullView, balanceCents }`. See Shipping. |
| GET | `/shipments?limit=&cursor=` | none | `{ shipments: Shipment[], nextCursor: string \| null }` newest first. `limit` 1 to 100; without it, the newest 1,000. Pass `nextCursor` back as `cursor` for the next page; null on the last one. A `cursor` that isn't one of the caller's shipments is `400 VALIDATION`. |
| GET | `/wallet` | none | `{ userId, balanceCents, transactions: { id, kind, description, amountCents, createdAt, detail: { packName?, itemTitle?, pullId?, shipmentId?, depositId?, withdrawalId? } }[], nextCursor: string \| null, withdrawableCents, unplayedCents, clearingCents, clearsAt: string \| null, kycStatus, withdrawalsEnabled: boolean, depositsEnabled: boolean, depositMethods: ['card'] \| [], payoutMode, payoutAccount: { label } \| null, kycMode, withdrawals: Withdrawal[] }` (`amountCents` signed from the user's view). `payoutMode`: how withdrawals are paid (`whop` = to the bank saved in the app, sent at once; `manual` = bank transfer by ops). `kycMode`: who checks IDs (`whop` = Whop's hosted page, `manual` = by email, `fake`). While `kycStatus` is `pending` with `whop`, this reads the check back from Whop (at most once a minute per player), so a player back from Whop's page sees the result. `transactions` is the newest 50; `nextCursor` continues them in `GET /wallet/transactions` (null: there are no more). `withdrawals` is the latest 20, plus any older one a listed transaction points at. See Withdrawals. |
| GET | `/wallet/transactions?limit=&cursor=` | none | `{ transactions, withdrawals: Withdrawal[], nextCursor: string \| null }`: activity as in `GET /wallet`, newest first, and the withdrawals those rows point at. `limit` 1 to 100, default 50. Start from `GET /wallet`'s `nextCursor`, or without `cursor` from the newest. A `cursor` that isn't one of the caller's transactions is `400 VALIDATION`. |
| POST | `/wallet/withdrawals` | `{ amountCents, userId?, asksName?, confirmsName? }` + `Idempotency-Key` (`userId`: whose page it was asked on; `409 INVALID_STATE` with `details.accountChanged` when someone else is signed in) | `{ withdrawal: Withdrawal, balanceCents }`. With Whop payouts it is paid before the answer (`status: 'paid'`), or `rejected` (Whop refused it; the money is back in the balance), or still `requested` (retried by the server). `451 FEATURE_DISABLED` while switched off, `403 KYC_REQUIRED`, `409 PAYOUT_ACCOUNT_REQUIRED` with no bank saved, `409 INVALID_STATE` with `details.readyAt` (a new bank's 48 hours) or `details.bankChanged` (another bank was saved while this was asked: read `/me/payout-account` again), `400 VALIDATION` under $10, `402 INSUFFICIENT_FUNDS` over `withdrawableCents`. The same key and amount again returns the first withdrawal as it is now, whatever changed since (the bank, a hold, the balance, the switch), and sends nothing; so any of these refusals means none was made with that key |
| GET | `/wallet/withdrawals/quote?amountCents=` | none | `{ quote: { amountCents, feeCents, receiveCents } \| null }`: Whop's transfer fee for that amount (it comes out of the amount) and what reaches the bank. Null without Whop payouts or a saved bank. |
| POST | `/me/identity/session` | none | `{ status: 'verified' \| 'pending' \| 'rejected', verificationUrl: string \| null }`. Starts or re-checks the ID check (`KYC_PROVIDER`, see `kycMode`) on the legal name, birthday and address: `whop` returns `pending` with `verificationUrl`, Whop's page (ID, selfie, SSN), and records the result from Whop's `identity_profile.updated` webhook; `manual` alerts ops, who check the ID by email. `409 IDENTITY_DETAILS_REQUIRED` with `details.missing` (any of `name`, `birthday`, `address`) until `PUT /me/profile` and `PUT /me/address` are saved. A `rejected` check stays rejected (ops reopen it). `451 FEATURE_DISABLED` while withdrawals are off. |
| GET | `/me/payout-account` | | `{ account: { label } \| null }`: the bank withdrawals go to, e.g. `Example Bank ••1234` (null until KYC is verified and one is saved). |
| PUT | `/me/payout-account/bank` | `{ routingNumber (9 digits), accountNumber (4–17 digits), accountType: 'checking' \| 'savings' }` | `{ account: { label } }`. Whop payouts only. Saves the bank as a Whop recipient payout method in the player's legal name and address (the numbers go to Whop and are never stored or logged here). Needs KYC verified (`403 KYC_REQUIRED`) and a recent sign-in (`403 REAUTH_REQUIRED`); `400 VALIDATION` for a bad routing number or details Whop refuses. Audited, and the player is emailed. |
| POST | `/me/payout-account/link` | | `{ url }`: manual payouts only: a `mailto:` link for sending bank details to support. `403 KYC_REQUIRED` before the ID check; `409 INVALID_STATE` with Whop payouts (save the bank in the app). |
| POST | `/wallet/deposit` | `{ amountCents, userId? }` + `Idempotency-Key` (`userId` as for `/wallet/withdrawals`) | `{ deposit: { id, status, amountCents, method }, checkoutUrl: string \| null, checkoutId?: string, balanceCents }`. $10 to $2,500. The fake provider settles instantly (`checkoutUrl` null). Whop returns `pending` plus a checkout for exactly that amount (sales tax added on top where it applies): `checkoutId` for the web's embedded checkout, `checkoutUrl` for the hosted page (iOS). When it's done Whop sends the browser to `WHOP_RETURN_URL_WEB` / `WHOP_RETURN_URL` with `status=succeeded\|failed\|canceled`. Whop's signed `payment.succeeded` webhook normally credits the pre-tax subtotal once. The deposit watch and `ops deposit:credit` can recover a missed credit; these recovery paths are **not proven live**. Repeating the request with the same key returns the same deposit and checkout. `451 FEATURE_DISABLED` while deposits are closed (`depositsEnabled: false`). First deposit: until one has gone through, `409 IDENTITY_DETAILS_REQUIRED` with `details.missing` (any of `name`, `birthday`, `address`) while the legal name, birthday or home address is missing, and no deposit is made; the app saves them (`PUT /me/profile`, `PUT /me/address`) and repeats the request with the same key. A blocked region gets `451` first. |
| GET | `/wallet/deposits/:id` | none | `{ deposit: { id, status, amountCents }, charge: { id, status, reason } \| null, balanceCents }` (the caller's own deposits only; the app checks this after paying until `status` is `succeeded`). `charge` is its latest Apple Pay / Google Pay charge: `in_flight`, `declined` (`reason` `declined`, `busy` or `not_sent`: nothing was taken, pay again), `unknown` (no clear answer: wait) or `paid`. Compare `id` with the `chargeId` you sent: the latest may be an earlier one. |
| POST | `/wallet/deposits/:id/apple-pay` | `{ quoteId, confirmationToken, chargeId? }` (`chargeId`: a UUID of the app's own for this charge) | `{ status, clientSecret }`: Whop's status for the charge. Written down before Whop is asked. `402 PAYMENT_DECLINED`: nothing was taken. `502 PAYMENT_UNCONFIRMED`: it may have been, or an earlier charge of this deposit may have (then this one was not sent, and `/wallet/deposit` gives no checkout for it): wait, don't pay again. |
| POST | `/fairness/client-seed` | `{ clientSeed, serverSeedHash?, onlyIfServerPicked? }` | `FairnessState` with `clientSeedSource: 'device'`. `serverSeedHash` is the commitment the device was shown: the seed is taken only for that pair, else `409 INVALID_STATE` (refetch `/me`). `onlyIfServerPicked: true` (the app's automatic seed for a new pair) leaves a seed the player's side already set in place and returns it. Without `serverSeedHash` (apps from before 2026-12-27), it applies to whichever pair is active, including a new one after a rotate from another device. |
| POST | `/fairness/rotate` | none | `{ revealed: { serverSeed, serverSeedHash, clientSeed, noncesUsed }, next: FairnessState }` (the new pair starts on a random stand-in client seed the server picked, `clientSeedSource: 'server'`; the app then sends its own for `next.serverSeedHash`); `409 INVALID_STATE` when another rotate for the same user committed while this one waited (refetch `/me` and the pulls) |

```ts
interface User {
  id: string;
  email: string;
  displayName: string | null;
  role: 'user' | 'admin';
  kycStatus: 'none' | 'pending' | 'verified' | 'rejected';
  /** Self-reported at onboarding; KYC verifies it before the first withdrawal or shipment. */
  legalName: { first: string; last: string } | null;
  /** Self-reported birthday, `YYYY-MM-DD`. */
  dateOfBirth: string | null;
  address: Address | null;
  /** The state the user said they live in at sign-up ("NC"). */
  homeRegion: string | null;
  /** When they confirmed 18+ and accepted the Terms and Privacy Policy. */
  termsAcceptedAt: string | null;
  termsCurrent: boolean; // false once the Terms changed after they were accepted: the apps ask again
  /** Public handle, lower-case. Null until chosen. */
  username: string | null;
  /** Whether other users can open their collection by username. Default false. */
  collectionPublic: boolean;
  /** Null until the onboarding flow is finished; the app shows onboarding while null. */
  onboardedAt: string | null;
  createdAt: string;
}

interface Address {
  /** Who parcels go to; asked the first time the user ships. */
  recipientName: string | null;
  line1: string;
  line2: string | null;
  city: string;
  region: string;      // "NC"
  postalCode: string;  // "27514" or "27514-1234"
  country: 'US';
  verified: boolean;   // set by KYC
}
```

### Email and password

- Email sign-in is a password, then a 6-digit code sent to the inbox. `/auth/email/start` answers `{ ok: true }` for every email, so it never says whether an account exists, needs an invite, or the password was right. The inbox gets the code, an "invite-only for now" note (no account, no invite), or a "sign-in codes paused for today" note (see below).
- An account with a password must match it. The password is checked at start but reported only at verify, once the right code proves the inbox: `401 WRONG_PASSWORD`, and that code is used up (try again from start).
- A password under 8 characters is refused at start for every email (`400 VALIDATION`). A new email chooses its password there; it is saved, hashed with argon2id, only when the code is verified, and the account itself is created then too. For an Apple/Google account with no password, the password sent to start is not used.
- Limits: 10 starts per address per IP per 15 minutes (`429 RATE_LIMITED`); per-IP limits count an IPv6 client by its /64. Starts, verifies, resets and Apple or Google sign-ins are also limited per IP across addresses. A refused sign-in's message says when to try again and what else to try; `details` has `retryAfterSeconds` (the longest wait that applies, also in `Retry-After`), `instead` (`social` or `email`: counted apart, but it can be limited too) and, when a code was being entered, `newCode`: `needed` (it will have expired by then) or `maybe`. A refused try uses up none of these limits. Codes per address per 15 minutes: 5 for starts with the right password and, separately, 5 for starts with a wrong one; 5 reset codes. Past that a start answers `200 { ok: true }` like any other and sends nothing, except that the right-password and reset budgets send a new code when none sent so far can still be entered, up to 10.
- Each code takes 5 tries. Repeated wrong guesses for one address alert the team (`AUTH_CODE_GUESSING`).
- An address with no password (an Apple/Google account, or no account yet) gets 10 wrong sign-in code guesses in a rolling day. Past that its sign-in codes are refused like a wrong code (`401`) without spending a try, and a start emails it a "codes paused" note instead of a code. Nothing is locked: Apple, Google and Forgot password still sign in, and an account with a password is never paused.
- **Forgot password**: `/auth/password/reset/start` emails an 8-digit reset code (same 10-minute life, same per-address and per-IP limits) to an existing, unblocked account, and answers `{ ok: true }` either way. `/auth/password/reset/finish` checks it (5 attempts), sets the new password (at least 8 characters), ends every other session and signs this device in. A reset code can't sign in and a sign-in code can't reset.
- **Invite-only** (`INVITE_ONLY=true`): a new account needs its email in the invites list (`ops invite:add` / `invite:import`). `/auth/email/start` answers as usual and emails the address how to request an invite instead of a code. Apple and Google sign-ups get `403 INVITE_REQUIRED`. Existing accounts sign in as usual.

### Sign in with Apple / Google

- **Apple**: the app generates a random `rawNonce`, puts `sha256(rawNonce)` (lowercase hex) in the Apple request, and sends the raw value here. The server checks the token against Apple's keys, issuer `https://appleid.apple.com`, audience `APPLE_BUNDLE_ID`, and the nonce. Apple sends the user's name only on the first authorization, so the app forwards it as `firstName` / `lastName`.
- **Google**: same nonce scheme (`sha256(rawNonce)` goes to the Google SDK, the raw value comes here). The server checks the ID token against Google's keys, audience `GOOGLE_IOS_CLIENT_ID` or any of `GOOGLE_CLIENT_IDS` (the web app's client), the nonce, and requires `email_verified`. Without a configured client id the route returns `409 INVALID_STATE`.
- A known identity signs in its user. Otherwise a verified email links to the account with that email, otherwise a new account is created (refused from blocked regions, like email sign-up).
- Linking to an existing account needs a provider that controls the address: Apple always, Google only for `gmail.com` and Workspace (`hd` claim) addresses. Any other Google address that matches an existing account gets `401` ("sign in the way you did before").
- **Apple tokens**: when the app sends `authorizationCode` and the Sign in with Apple key is configured (`APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`), the server trades it for a refresh token and stores it encrypted, only so it can be revoked on account deletion. A failed exchange never fails the sign-in.
- **Apple notifications**: `consent-revoked` and `account-delete` end every session of the linked user. The link stays, so the same Apple ID signs back into the same account.

### Deleting an account

`DELETE /me` is permanent and immediate (App Store Review Guideline 5.1.1(v)).

- It needs a recent sign-in: if the session was opened more than 10 minutes ago the answer is `403 REAUTH_REQUIRED` (`details.windowSeconds`), and the app asks the user to sign in again first. A stolen session alone can't wipe a balance and collection.

- `GET /me/deletion` shows holds (`paymentsHold`), pending withdrawals, cash available now or after clearing, and unused funds that still buy a pack (`ripFirstCents`). For a hold or unused funds, offer support.
- Erased on success: sign-in links, address, sessions, login codes, invitation, want list, wallet links, saved payout destination and profile details including creator, regions and bank label. Invite-only sign-up requires a new invite.
- Given up: the cash balance (posted to platform revenue as `balance_forfeited`) and items in the vault or waiting to ship (shipment canceled, fee kept, back to inventory at zero cost; their pulls close as `sold` for 0). `forfeitedCents` and `forfeitedItems` report what was. The app shows both before the user confirms.
- Kept: user ID, terms acceptance, verification and payment references, financial records, orders, tracking, pulls, proofs and audit history.
- Apple refresh tokens are revoked at Apple after the deletion commits; a failed revocation raises an `APPLE_REVOKE_FAILED` alert and does not undo the deletion.

### Onboarding

- Order in the app: account, **Before you play** (home state + "I'm 18 or older and agree to the Terms and Privacy Policy"), how it works. `onboardedAt` marks the end.
- `PUT /me/eligibility` stores the state, `terms_accepted_at` and `terms_version` (the last version requiring acceptance, `TERMS_VERSION` in `apps/api/src/terms.ts`) and writes a `terms.accepted` audit row. Age is self-attested here; ID verification checks it before the first withdrawal.
- `POST /me/terms` accepts the current Terms again after `TERMS_VERSION` (`apps/api/src/terms.ts`) is bumped. Until then `user.termsCurrent` is false, both apps show the update screen, and buying packs and adding funds return 403 `TERMS_REQUIRED`. Selling, shipping and withdrawing stay open.
- `userId` in the body of any signed-in POST, PUT or DELETE (optional; the web app sends it on all of them but Sign out, which signs out whoever is signed in on this browser) is whose page it was made on. When someone else is signed in: `409 INVALID_STATE` with `details.accountChanged`, before anything else is checked, and nothing is stored. Keep an idempotency key: an earlier try with it may have gone. Not sent (an older page, the iOS app): not checked. `GET /pulls` says whose they are (`userId`).
- `POST /packs/:id/purchase` and `POST /wallet/deposit` return `403 ONBOARDING_REQUIRED` until that's saved. Accounts from the earlier sign-up (legal name, birthday, address) qualify too; migration 0005 backfilled them.
- Region gate: the IP region and the user's state both have to be allowed (purchase, sell-back, deposit). The state is the saved address's when there is one, else the declared home state.
- Not collected at sign-up any more: the legal name and birthday (ID verification, at the first withdrawal) and the street address (asked the first time the user ships; `PUT /me/address`, also editable in Profile). `PUT /me/profile` stays for that.

### Usernames

- 3 to 20 of `a-z 0-9 _ .`, no dot at either end or twice in a row, stored lower-case, unique ignoring case. A leading `@` is ignored.
- Refused with `422 USERNAME_NOT_ALLOWED`: reserved names (admin, support, wildcard, …) and a basic offensive-word list (`apps/api/src/community.ts`).
- Collections are private by default. A public one shows only each bottle's card, rarity and pack name: no prices paid, sell-back offers or fairness proofs. Private and unknown usernames both answer `404`.
- A name ops renamed or cleared can't be chosen again by the same account (`422 USERNAME_NOT_ALLOWED`); `ops user:rename` can give it back.
- Deleting the account frees the username and makes the collection private.

### Sell-back rules

- Offer = `fmvAtRevealCents * bps / 10000`, rounded down, `bps` from the category policy snapshot stored on the pull.
- Default policy: 100% while elapsed < 120 s, 90% until 86 520 s, then 80%. The original default snapshot ending at 86 400 s gets the same extension on read and sale.
- If `expectedOfferCents` is sent and the current offer is lower (the window just rolled over), the server returns `409 PRICE_CHANGED` with `details.offerCents` so the app can re-confirm. An offer that was live up to 15 s before the server handles the sale is still honoured (a slow answer to the tap, the app's busy-retries, a restart), so a tap just before the window rolls over isn't refused.

### Shipping

```ts
interface Shipment {
  id: string;
  pullId: string;
  /** What's in the parcel: the item's title and its photo (items.photos[0]). */
  item: { title: string; imageUrl: string | null } | null; // title is display.fullLabel
  status: 'requested' | 'shipped' | 'delivered' | 'canceled';
  feeCents: string;
  address: { recipientName: string; line1: string; line2: string | null; city: string; region: string; postalCode: string };
  carrier: string | null;
  trackingNumber: string | null;
  createdAt: string;
  shippedAt: string | null;
  deliveredAt: string | null;
}
```

- $9.99 per item, taken from the balance when the user asks (`shipping_fee` ledger kind). `402 INSUFFICIENT_FUNDS` (`details.priceCents` = the fee) when the balance can't cover it; `409 PRICE_CHANGED` with `details.feeCents` if `expectedFeeCents` no longer matches.
- Needs a saved address with a recipient name: `409 ADDRESS_REQUIRED` otherwise. Fragrance ships by ground only: `451 SHIP_REGION_BLOCKED` for AK, HI and US territories.
- The pull and item move to `ship_requested` and leave `/vault`; they can't be sold back. The address is copied onto the shipment, so later edits do not reroute it. Account deletion clears canceled and delivered addresses. For shipped items, daily maintenance clears the address after delivery is recorded.
- Fulfilment is manual: ops packs it and records the carrier and tracking (`pnpm --filter @rip/api ops ship:mark`), which moves the pull to `shipped`. Ops can cancel before it leaves (`ship:cancel`): the fee is refunded and the item returns to the collection. If no store can ship it, notify the player first, cancel and then buy it back at full reveal value (runbook §5.2).

### Withdrawals and ID verification

```ts
interface Withdrawal { id: string; amountCents: string; status: 'requested' | 'paid' | 'rejected' | 'returned'; payoutMethod: 'bank'; createdAt: string; decidedAt: string | null;
  destination: string | null; waitingFor: 'funds' | null; expectedAt: string | null; expectedBy: string | null; arrivedAt: string | null;
  state: 'processing' | 'waiting' | 'held' | 'sent' | 'arrived' | 'returned' | 'declined' | 'unknown';
  late: boolean; updatedAt: string; feeCents: string | null; receiveCents: string | null; nameUnconfirmed: boolean }
```

- `state` (2026-12-30) is where it is, in one word. `waiting`: our payout balance is short. `held`: the account is on hold. `sent`: on its way, or paid by hand (then `arrivedAt` is when it was recorded). `unknown`: a payout status we don't know, or one that failed whose money isn't back yet. Show a value you don't know as `unknown`.
- `late`: `sent`, and past the earliest last day Whop ever gave (a day past its first day when it gave no last one; a week after sending when it gave none), or Whop says it's delayed. A new estimate moves `expectedAt`/`expectedBy`, never this. Ops hear `WITHDRAWALS_LATE` by the same rule.
- `nameUnconfirmed` (2026-12-30): `rejected` because the bank couldn't confirm a typed-in account is in the player's name; the money is back. Ask the player to fix it or confirm it. Only on their tap, withdraw again with `confirmsName: <the refused withdrawal's id>` and a new `Idempotency-Key`. It covers one withdrawal, to the same bank for the same amount; anything else is asked about again.
  Send `asksName: true` with every withdrawal from a screen that can show the question. Without it, or while the flag `bank_name_check` is off (the default), the name isn't checked and this is never true for a new withdrawal.
- `feeCents` and `receiveCents` are Whop's own figures, null until it's sent and whenever the money came back (all of it does). `updatedAt` is the withdrawal's last change, or the last time Whop was asked (an account hold isn't one).

- Switched by `WITHDRAWALS_ENABLED` (default false). The app shows the Withdraw section as closed while `withdrawalsEnabled` is false.
- Deposits have to be played first: every settled deposit adds to `unplayedCents`, pack purchases use it up. Card deposits also clear: until Whop settles the payment (its `settlement_time_at`, else 5 days, never more than 14) the money is in `clearingCents`, playable but not withdrawable; `clearsAt` is when the last of it clears. `withdrawableCents = max(0, balance - owed - max(unplayed, clearing))`. A withdrawal over it is refused `INSUFFICIENT_FUNDS` with `details.clearingCents` and `details.clearsAt` when clearing is why.
- ID verification before the first withdrawal, by the KYC provider (`KYC_PROVIDER`: `manual` alerts ops, who check the ID by email and record it with `ops user:kyc`; `fake` in development). A withdrawal also needs a saved bank (`409 PAYOUT_ACCOUNT_REQUIRED`).
- $10 minimum. A request moves the money to `pending_withdrawals`. With Whop payouts (`PAYOUTS_PROVIDER=whop`) the server then quotes and sends a Whop payout to the saved bank at once (idempotency key `withdrawal:<id>`, metadata `withdrawal_id`) and marks it paid; a refusal rejects it (money back), a processor hiccup leaves it `requested` for the jobs tick to retry, and a payout Whop later reverses or fails returns the money (`returned`). Manual payouts: ops pay by hand and record a reference (`ops wd:pay`) or reject it (`ops wd:reject`).
- **Where it goes** (2026-12-15). `GET /wallet` and `GET /me/payout-account` give `payoutAccount` / `account` as `{ label, kind: 'bank' }` and `payoutOptions` / `options`, best first: `['plaid', 'bank']` when `PAYOUT_LINKING` is on, the player passed Whop's ID check (their Whop sub-account) and Whop says our key may transfer money; otherwise `['bank']`. A withdrawal carries `destination` (its label).
  - `POST /me/payout-account/plaid/token` → `{ linkToken }` (Whop's Plaid, for the player's sub-account); Plaid Link opens on the page with it.
  - `PUT /me/payout-account/plaid` `{ publicToken }` → `{ account }`: the linked bank, saved on the sub-account (Whop's standard bank transfer).
  - Venmo was taken out on 2026-12-20: `PUT /me/payout-account/venmo` is gone (404), and a Venmo saved before then is no destination (`PAYOUT_ACCOUNT_REQUIRED`).
  - Both: verified ID, a recent sign-in (`REAUTH_REQUIRED`), rate limited, audited; replacing a destination emails the player. `403 FEATURE_DISABLED` when not offered. Saving one destination replaces the other.
  - A withdrawal to one of these moves the amount from Wildcard's Whop balance to the player's sub-account (a transfer, recorded first), then pays it out from there (the player bears Whop's fee: $2.50, $10 minimum, checked before the withdrawal is made). A refused payout brings the money back before the withdrawal is rejected; a payout sent back is reclaimed by the jobs tick before the money returns to the balance. Until it's back nothing is refunded (`WITHDRAWAL_RETURN_STUCK`), and `ops wd:reject` / `wd:return` refuse (`ops wd:returned <id> <ctt_…>` records a transfer back made by hand).

### Web app

- The web app (`ripwildcard.com`) calls the API cross-origin. Allowed origins come from `WEB_ORIGINS`; CORS allows credentials and the headers `Content-Type`, `Idempotency-Key`, `X-Rip-Client` (plus `X-Dev-Region` in development).
- With `X-Rip-Client: web`, `/auth/email/verify`, `/auth/password/reset/finish`, `/auth/google` and `/auth/apple` set the session cookie (HttpOnly, Secure, SameSite=Lax, Path=/, 30 days) and return `{ user }` without `token`. `/auth/logout` and `DELETE /me` clear it.
- **Cross-site forgery guard**: a request authenticated by the cookie (not a Bearer header) that isn't GET/HEAD/OPTIONS must carry an allowed `Origin`, otherwise `403 FORBIDDEN`. Bodies must be JSON (`415` for anything else).
- **Checkout returns to the web app**: production sends both clients to `https://ripwildcard.com/wallet/return`. `X-Rip-Client` selects `WHOP_RETURN_URL_WEB` (web) or `WHOP_RETURN_URL` (app).
- Responses carry `X-Content-Type-Options: nosniff`, and browsers always get `Cache-Control: no-store`. The API marks catalog answers `public, max-age=0` for the Worker only, when the request has no session, `Authorization` header or cookie.

### Blocked accounts

Ops can block an account (`ops user:block`): its sessions end, sign-in returns `403 ACCOUNT_BLOCKED`, and its collection stops being public. The balance and bottles are left alone.
