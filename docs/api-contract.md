# API contract (v1)

The iOS app (`apps/ios`, SwiftUI) and the API server (`apps/api`, Fastify) both build against this file. Change it first, then change both sides.

## Conventions

- **Base URL**: `API_PUBLIC_URL` (dev `http://localhost:4000`). JSON in, JSON out.
- **Auth**: `Authorization: Bearer <token>`. Tokens come from `POST /auth/email/verify` and are opaque; the server stores only a hash.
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
  title: string;               // "Creed Aventus EDP 250 ml, 2010 batch"
  subtitle: string;            // from plugin.presentItem, e.g. "Eau de Parfum · 250 ml"
  badges: string[];            // e.g. ["Sealed", "Discontinued", "2010 batch"]
  facts: { label: string; value: string }[];  // see "Fragrance item cards"
  imageUrl: string | null;     // null -> the app renders procedural category art
  imageCredit?: string | null; // attribution the image license requires; the app shows it on the item sheet
  fmvCents: string;            // current effective FMV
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
  // re-run the draw on device with CryptoKit once serverSeed is revealed.
  poolSnapshot: { itemId: string; weight: number }[];
  selectedItemId: string;
}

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
}

interface PackSummary {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  categoryId: string;
  tier: string;                // "minis" | "starter" | "core" | "elite" (display label)
  audience: "him" | "her";     // shelf: the For Him or For Her tab
  priceCents: string;
  imageUrl: string | null;
  status: 'active' | 'paused';
  evCents: string;
  evRatioBps: number;
  poolSize: number;
  chanceAtLeastPricePpm: number; // probability the pull is worth >= the pack price
  topItems: ItemCard[];          // up to 3 highest-value items, for the pack card
}

interface OddsRow {
  item: ItemCard;
  rarity: Rarity;
  weight: number;
  probabilityPpm: number;
}

interface PackDetail extends PackSummary {
  totalWeight: string;
  evBand: { targetBps: number; lowBps: number; highBps: number };
  odds: OddsRow[];               // sorted by fmv descending
  rarityOdds: { rarity: Rarity; probabilityPpm: number }[];
  fairness: FairnessState | null; // null when unauthenticated
}
```

### Fragrance item cards

For `categoryId: "fragrances"` the app may rely on these exact strings:

- `subtitle`: `"<concentration> · <size> ml"`, concentration one of `Eau de Cologne`, `Eau de Toilette`,
  `Eau de Parfum`, `Parfum`, `Extrait de Parfum`.
- `badges`: the condition (`Sealed`, `Unboxed`, `Tester`, `Partial`), then `Discontinued` if discontinued,
  then `"<year> batch"` if discontinued with a known production year.
- `facts`, in this order: `Brand`, `Fragrance` (the line, e.g. "Aventus"), `Concentration` (full label),
  `Size` ("100 ml"), `Condition` ("Sealed", "Unboxed", "Tester" or "Partial, 80% full"), `Family`
  ("Woody"), `Batch` (the batch code), and `Produced` ("2010") only when the production year is known, then
  `Launched` ("2015", the year the line launched) and `For` ("Men", "Women" or "Everyone") when known.

## Endpoints

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/auth/email/start` | `{ email }` | `{ ok: true, devCode?: string }` (`devCode` only when `EMAIL_PROVIDER=console` and not production) |
| POST | `/auth/email/verify` | `{ email, code }` | `{ token, user: User }` |
| POST | `/auth/logout` | none | `{ ok: true }` |
| GET | `/me` | none | `{ user: User, balanceCents, fairness: FairnessState }` |
| GET | `/categories` | none | `{ categories: { id, displayName }[] }` (enabled for caller's region) |
| GET | `/packs?category=` | none | `{ packs: PackSummary[] }` (active and paused; paused shows as unavailable) |
| GET | `/packs/:id` | none | `PackDetail` |
| POST | `/packs/:id/purchase` | `{ expectedPriceCents? }` + `Idempotency-Key` | `{ pull: PullView, balanceCents, replayed: boolean }` |
| GET | `/pulls?limit=` | none | `{ pulls: PullView[] }` newest first |
| GET | `/pulls/:id` | none | `PullView` |
| POST | `/pulls/:id/sell` | `{ expectedOfferCents? }` + `Idempotency-Key` | `{ pull: PullView, balanceCents, soldForCents }` |
| POST | `/pulls/:id/vault` | none | `{ pull: PullView }` |
| GET | `/vault` | none | `{ items: PullView[], totalValueCents }` (status `revealed` or `vaulted`) |
| GET | `/wallet` | none | `{ balanceCents, transactions: { id, kind, description, amountCents, createdAt }[] }` (`amountCents` signed from the user's view) |
| POST | `/wallet/deposit` | `{ amountCents }` + `Idempotency-Key` | `{ deposit: { id, status, amountCents }, clientSecret: string \| null, balanceCents }` (fake provider settles instantly) |
| POST | `/fairness/client-seed` | `{ clientSeed }` | `FairnessState` |
| POST | `/fairness/rotate` | none | `{ revealed: { serverSeed, serverSeedHash, clientSeed, noncesUsed }, next: FairnessState }` |

```ts
interface User {
  id: string;
  email: string;
  displayName: string | null;
  role: 'user' | 'admin';
  kycStatus: 'none' | 'pending' | 'verified' | 'rejected';
  createdAt: string;
}
```

### Sell-back rules

- Offer = `fmvAtRevealCents * bps / 10000`, rounded down, `bps` from the category policy snapshot stored on the pull.
- Default policy: 100% while elapsed < 120 s, 90% while elapsed < 86 400 s, 80% after.
- If `expectedOfferCents` is sent and the current offer is lower (the window just rolled over), the server returns `409 PRICE_CHANGED` with `details.offerCents` so the app can re-confirm.

### Shipping, withdrawals, KYC, limits

Arrive with milestones M5/M6 and get added here then. Until then the app shows "Ship" as coming soon.
