/**
 * Mirrors docs/api-contract.md (and apps/ios/Rip/Core/Models.swift). Change the contract first,
 * then this file. Money stays a string here ("2500"); convert with `cents()` where it's used.
 */

import type { PullProofScope, PullProvenanceProof } from '@rip/fairness';

export type { PullProofScope, PullProvenanceProof };
export type CentsString = string;
export type IsoDate = string;

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export type KycStatus = 'none' | 'pending' | 'verified' | 'rejected';

export interface Address {
  recipientName: string | null;
  line1: string;
  line2: string | null;
  city: string;
  /** Two-letter state, e.g. "NC". */
  region: string;
  postalCode: string;
  country: string;
  verified: boolean;
}

export interface User {
  id: string;
  email: string;
  displayName: string | null;
  role: 'user' | 'admin';
  kycStatus: KycStatus;
  legalName: { first: string; last: string } | null;
  dateOfBirth: string | null;
  address: Address | null;
  homeRegion: string | null;
  termsAcceptedAt: IsoDate | null;
  /** False once the Terms changed after the user accepted them: the app asks again. Absent from older servers. */
  termsCurrent?: boolean;
  username: string | null;
  collectionPublic: boolean;
  onboardedAt: IsoDate | null;
  createdAt: IsoDate;
}

export interface ItemCard {
  id: string;
  categoryId: string;
  title: string;
  subtitle: string;
  badges: string[];
  facts: { label: string; value: string }[];
  /** How to lay the card out and draw the item, the same for every category. */
  display: ItemDisplay;
  imageUrl: string | null;
  imageCredit: string | null;
  fmvCents: CentsString;
}

/** 'object' is any product's photo; 'bottle' adds the drawn bottle, glass and liquid. Unknown kinds draw as 'object'. */
export type ItemArtKind = 'object' | 'bottle' | (string & {});

export interface ItemDisplay {
  /** Small line above the name ("Creed"). */
  brand: string | null;
  /** The big line ("Aventus"). */
  name: string;
  /** Brand and name on one line ("Creed Aventus", "Hugo Boss Bottled"). Absent from an API older than 12 Dec 2026. */
  label?: string;
  fullLabel?: string;
  /** One line under the name ("Eau de Parfum · 100 ml"). */
  detail: string | null;
  /** The one badge worth putting on the art ("Tester", "Discontinued"). */
  highlight: string | null;
  /** How tall it stands next to others of its category: 1 = full size. */
  scale: number;
  /** Real height in cm, for AR. */
  heightCm: number | null;
  /** Width / height of the item as drawn (its photo): frames size to it. Null or missing (older servers): a bottle's shape. */
  aspect?: number | null;
  /** Art kind and its hints (bottle: seed, family, fill, travel). */
  art: { kind: ItemArtKind; hints: Record<string, string | number | boolean> };
}

/** A category as the apps see it (GET /categories, and with GET /packs). */
export interface CategoryManifest {
  id: string;
  displayName: string;
  /** What one item is called in copy, lower case. */
  noun: { one: string; many: string };
  /** Tabs on the Packs screen. Empty: one tab, labelled with displayName. */
  shelves: { id: string; label: string; palette?: PackPalette }[];
  art: ItemArtKind;
  /** False: its packs can't be opened yet ("Not available yet"). Missing (an older API) means true. */
  rippable?: boolean;
  /** What fixed-odds chase items are called next to their odds ("console"). Absent from older servers. */
  chaseNoun?: { one: string; many: string };
}

/** Pack box colours by shelf. Unknown names draw as 'standard'. */
export type PackPalette = 'standard' | 'rose' | (string & {});

export interface BuybackOffer {
  available: boolean;
  offerCents: CentsString;
  bps: number;
  nextChangeAt: IsoDate | null;
  nextBps: number | null;
}

export interface FairnessState {
  serverSeedHash: string;
  clientSeed: string;
  nextNonce: number;
  /**
   * Who picked `clientSeed`: this side ('device'), or the server's stand-in on a new pair. On
   * GET /me and the fairness calls; absent on a pack page's copy and from older servers.
   */
  clientSeedSource?: 'device' | 'server';
}

export interface PoolEntry {
  itemId: string;
  weight: number;
}

export interface FairnessProof {
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  hmacHex: string;
  roll: string;
  totalWeight: string;
  selectedIndex: number;
  serverSeed: string | null;
  poolSize: number;
  /**
   * On single pulls always; on lists only with include=pool. Missing means "not loaded", never a
   * failed check: fetch `api.pull(id)` before verifying (PullFairnessSheet does).
   */
  poolSnapshot?: PoolEntry[];
  /** The pool unit the draw picked; the buyer gets a new unit of the same product (`awardedItemId`). */
  selectedItemId: string;
  /** The unit the buyer received. Absent from an API that predates it. */
  awardedItemId?: string;
  /** `draw` (or absent) on pulls made before provenance was recorded: the proof covers the draw only. */
  scope?: PullProofScope;
  provenance?: PullProvenanceProof | null;
}

export type PullStatus = 'revealed' | 'vaulted' | 'sold' | 'ship_requested' | 'shipped';

export interface PullView {
  id: string;
  packId: string;
  packName: string;
  status: PullStatus;
  priceCents: CentsString;
  fmvAtRevealCents: CentsString;
  rarity: Rarity;
  item: ItemCard;
  buyback: BuybackOffer;
  fairness: FairnessProof;
  createdAt: IsoDate;
  soldForCents: CentsString | null;
  /** The odds it was drawn with. Absent from servers before volatility (= classic). */
  volatility?: Volatility;
}

/** The odds a player picks before a rip: same pack and price, different spread (docs/api-contract.md). */
export type Volatility = 'steady' | 'classic' | 'wild';

export interface VolatilityOption {
  id: Volatility;
  label: string;
  /** False until the level is solved for this pack's pool. */
  available: boolean;
  evRatioBps: number;
  chanceAtLeastPricePpm: number;
  /** Hash of this level's odds; send it back with a purchase. Null when not offered, absent from older servers. */
  oddsVersion?: string | null;
  /** Hash of the price and this level's odds and item values as shown; send it back with a purchase. Null when not offered, absent from older servers. */
  offerVersion?: string | null;
  /** Fixed chance of any chase item of each group at this level ("1 in N"), split equally between its items. Absent or empty: none. */
  chaseGroups?: ChaseGroupOdds[];
}

/** One of a pack's Top pulls: the N of "1 in N" at the pack's own odds. Absent from servers before 2026-12-29. */
export interface TopItem extends ItemCard {
  oneIn?: number | null;
}

/** GET and PUT /me/wants. `keys`: products (features/packs/pool.ts productKey), newest first. `packs`: how many of them each pack holds. */
export interface WantList {
  keys: string[];
  packs: Record<string, number>;
}

export type PackStatus = 'active' | 'paused';

export interface PackSummary {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  categoryId: string;
  tier: string;
  /** The Packs-screen tab: one of its category's shelf ids, or '' for a one-shelf category. */
  shelf: string;
  /** The shelf's label ("Perfumes"), or the category's name for a one-shelf category. */
  shelfLabel: string;
  /** Pack box colours for its shelf. */
  palette: PackPalette;
  priceCents: CentsString;
  imageUrl: string | null;
  status: PackStatus;
  evCents: CentsString;
  evRatioBps: number;
  poolSize: number;
  chanceAtLeastPricePpm: number;
  topItems: TopItem[];
  /** Steady, Classic, Wild in that order. Absent from servers before volatility. */
  volatilities?: VolatilityOption[];
}

export interface ChaseGroupOdds {
  group: 'new' | 'retro';
  oneIn: number;
  items: number;
}

export interface OddsRow {
  item: ItemCard;
  rarity: Rarity;
  weight: number;
  probabilityPpm: number;
  /** This item's chance at each level (null where the level isn't offered). */
  probabilityPpmBy?: Record<Volatility, number | null>;
  /** The chase group whose odds (VolatilityOption.chaseGroups) it shares equally. Null or absent: everyday. */
  chaseGroup?: 'new' | 'retro' | null;
}

export interface RarityOdds {
  rarity: Rarity;
  /** Floored to whole parts per million. */
  probabilityPpm: number;
  /** The tier can be drawn, but its chance is under 1 in a million. Absent from older servers. */
  belowOnePpm?: boolean;
}

export interface PackDetail extends PackSummary {
  totalWeight: string;
  evBand: { targetBps: number; lowBps: number; highBps: number };
  /** Every unit, dearest first; with `oddsPartial`, only the ones the page opens on. */
  odds: OddsRow[];
  /** `odds` is cut short: api.packWithAllOdds has the rest. */
  oddsPartial?: true;
  /** Products in the whole pool (pool.ts groupOdds). Absent from older servers. */
  products?: number;
  /** Each tier's cheapest and dearest item in the whole pool. Absent from older servers. */
  tierValues?: { rarity: Rarity; lowCents: CentsString; highCents: CentsString }[];
  rarityOdds: RarityOdds[];
  /** Tier odds at each level (null where the level isn't offered). */
  rarityOddsBy?: Record<Volatility, RarityOdds[] | null>;
  fairness: FairnessState | null;
}

export interface WalletTransaction {
  id: string;
  kind: string;
  description: string | null;
  amountCents: CentsString;
  createdAt: IsoDate;
  /** What the row points at. Missing from older APIs. */
  detail?: WalletRowDetail;
}

/** GET /wallet's per-row `detail`: ids only for what exists. */
export interface WalletRowDetail {
  packName?: string;
  itemTitle?: string;
  pullId?: string;
  shipmentId?: string;
  depositId?: string;
  withdrawalId?: string;
}

export interface Withdrawal {
  id: string;
  amountCents: CentsString;
  /** returned: paid, then the payout came back and the money is in the balance again. */
  status: 'requested' | 'paid' | 'rejected' | 'returned';
  createdAt: IsoDate;
  decidedAt: IsoDate | null;
  /**
   * `paid` means sent, not in the bank: a bank transfer takes days. The first and last day the bank
   * should have it (null until the processor gives them, minutes after sending) and when it arrived (null while
   * it is on its way). Absent from an API older than 2026-12-13.
   */
  expectedAt?: IsoDate | null;
  expectedBy?: IsoDate | null;
  arrivedAt?: IsoDate | null;
  /** The bank it goes to, as it was asked for: not always the one saved now. */
  destination?: string | null;
  /** 'funds': not sent yet because our payout balance is short. */
  waitingFor?: 'funds' | null;
  /** Where it is, in one word. This and the rest are absent from an API older than 2026-12-30. */
  state?: WithdrawalState;
  /** Still on its way past the day it was due. */
  late?: boolean;
  updatedAt?: IsoDate;
  /** The transfer fee and what reaches the bank. Null until it's sent. */
  feeCents?: CentsString | null;
  receiveCents?: CentsString | null;
  /** Not sent: the bank couldn't confirm the account is in their name. They fix or confirm it. */
  nameUnconfirmed?: boolean;
}

export type WithdrawalState = 'processing' | 'waiting' | 'held' | 'sent' | 'arrived' | 'returned' | 'declined' | 'unknown';

/** GET /wallet/withdrawals/quote: Whop's payout fee comes out of the amount. */
export interface WithdrawalQuote {
  amountCents: CentsString;
  feeCents: CentsString;
  receiveCents: CentsString;
}

/** A US bank account, typed in the app and sent straight to the API (never stored here). */
export interface BankDetails {
  routingNumber: string;
  accountNumber: string;
  accountType: 'checking' | 'savings';
}

/** Where withdrawals go: e.g. "Chase ••1234". */
export interface PayoutAccount {
  label: string;
  kind?: 'bank';
  /** It replaced another less than 48 hours ago: withdrawals can use it from then. */
  readyAt?: string;
}
/** plaid: sign in to the bank. bank: account and routing number typed in. */
export type PayoutOption = 'plaid' | 'bank';

/** One page of activity, newest first: `nextCursor` starts the next one, null on the last. Missing from older APIs. */
export interface WalletActivityPage {
  transactions: WalletTransaction[];
  /** The withdrawals its rows point at. */
  withdrawals: Withdrawal[];
  nextCursor?: string | null;
}

export interface Wallet extends WalletActivityPage {
  /** Whose it is. Absent from an API older than 2026-12-30. */
  userId?: string;
  balanceCents: CentsString;
  withdrawableCents: CentsString;
  unplayedCents: CentsString;
  /** Card money Whop hasn't settled yet: playable, not withdrawable until clearsAt. */
  clearingCents?: CentsString;
  clearsAt?: string | null;
  kycStatus: KycStatus;
  withdrawalsEnabled: boolean;
  /** False while there's no payment processor: Add funds says it opens soon. Missing from older APIs (= open). */
  depositsEnabled?: boolean;
  /** 'card' (hosted checkout) and, with Whop, 'wallet' (the one-tap Apple Pay / Google Pay sheet). */
  depositMethods?: string[];
  /** How withdrawals are paid: 'whop' = to the bank saved here, sent at once; 'manual' = we send a bank transfer. */
  payoutMode?: string;
  /** Where withdrawals go once the ID check passed, e.g. "Chase ••1234". Null: none saved yet. */
  payoutAccount?: PayoutAccount | null;
  /** Ways to add one, best first. An API older than 2026-12-15 doesn't say: the typed-in bank only. */
  payoutOptions?: PayoutOption[];
  /** Who checks IDs: 'manual' = we check it by email. */
  kycMode?: string;
  /** A demo account: play money, never offered as something to withdraw. */
  demo?: boolean;
}

export interface Deposit {
  id: string;
  status: 'pending' | 'succeeded' | 'failed';
  amountCents: CentsString;
}

/** An Apple Pay / Google Pay charge of a deposit, as the server has it. `id` is the one this app gave it. */
export interface DepositCharge {
  id: string;
  status: 'in_flight' | 'declined' | 'unknown' | 'paid';
  reason: string | null;
}

export interface ShipQuote {
  pullId: string;
  valueCents: CentsString;
  feeCents: CentsString;
  address: Omit<Address, 'country' | 'verified'> | null;
  blockedReason: 'ADDRESS_REQUIRED' | 'SHIP_REGION_BLOCKED' | null;
  /** Why the category can't ship to that region ("Fragrance ships by ground only"), when it says. */
  blockedMessage?: string | null;
  /** Hazardous goods (fragrance): ground shipping only. */
  hazmat?: boolean;
}

export interface Shipment {
  id: string;
  pullId: string;
  status: 'requested' | 'shipped' | 'delivered' | 'canceled';
  feeCents: CentsString;
  address: Omit<Address, 'country' | 'verified'>;
  carrier: string | null;
  trackingNumber: string | null;
  createdAt: IsoDate;
  shippedAt: IsoDate | null;
  deliveredAt: IsoDate | null;
  /** What's in the parcel (absent from a server that predates it). */
  item?: { title: string; imageUrl: string | null } | null;
}

export interface PublicCollection {
  username: string;
  /** A demo account: its shelves are play money, and the page says so. */
  demo?: boolean;
  items: { id: string; item: ItemCard; rarity: Rarity; packName: string }[];
  totalValueCents: CentsString;
}

export type ReportReason = 'offensive_username' | 'impersonation' | 'spam' | 'other';

/** POST /me/identity/session. */
export interface IdentitySession {
  status: Exclude<KycStatus, 'none'>;
  verificationUrl: string | null;
}

export interface Me {
  user: User;
  balanceCents: CentsString;
  fairness: FairnessState;
  /** This viewer's catalog is the signed-out one: ask for it without the cookie (edge-cached). Absent from older servers. */
  catalogShared?: boolean;
}

/** GET /me/deletion: what deleting the account gives up. DELETE /me sends balanceCents and items back. */
export interface DeletionPreview {
  paymentsHold?: boolean;
  balanceCents: CentsString;
  withdrawableCents: CentsString;
  /** Bottles in the collection plus bottles waiting to ship. */
  items: number;
  /** Of those, bottles waiting to ship (their shipment is canceled). */
  shippingItems: number;
  /** Withdrawals not paid yet: deleting waits for them. */
  pendingWithdrawals: { id: string; amountCents: CentsString }[];
  withdrawalsEnabled: boolean;
  /** Withdrawable once card money still clearing has cleared, at clearsAt. */
  withdrawableLaterCents?: CentsString;
  clearsAt?: string | null;
  /** Added funds to use on rips before deleting ("0" when nothing waits). */
  ripFirstCents?: CentsString;
}
