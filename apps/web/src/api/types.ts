/**
 * Mirrors docs/api-contract.md (and apps/ios/Rip/Core/Models.swift). Change the contract first,
 * then this file. Money stays a string here ("2500"); convert with `cents()` where it's used.
 */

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
  imageUrl: string | null;
  imageCredit: string | null;
  fmvCents: CentsString;
}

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
  selectedItemId: string;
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
}

export type PackAudience = 'him' | 'her';
export type PackStatus = 'active' | 'paused';

export interface PackSummary {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  categoryId: string;
  tier: string;
  audience: PackAudience;
  priceCents: CentsString;
  imageUrl: string | null;
  status: PackStatus;
  evCents: CentsString;
  evRatioBps: number;
  poolSize: number;
  chanceAtLeastPricePpm: number;
  topItems: ItemCard[];
}

export interface OddsRow {
  item: ItemCard;
  rarity: Rarity;
  weight: number;
  probabilityPpm: number;
}

export interface PackDetail extends PackSummary {
  totalWeight: string;
  evBand: { targetBps: number; lowBps: number; highBps: number };
  odds: OddsRow[];
  rarityOdds: { rarity: Rarity; probabilityPpm: number }[];
  fairness: FairnessState | null;
}

export interface WalletTransaction {
  id: string;
  kind: string;
  description: string | null;
  amountCents: CentsString;
  createdAt: IsoDate;
}

export interface Withdrawal {
  id: string;
  amountCents: CentsString;
  status: 'requested' | 'paid' | 'rejected';
  createdAt: IsoDate;
  decidedAt: IsoDate | null;
}

export interface Wallet {
  balanceCents: CentsString;
  transactions: WalletTransaction[];
  withdrawableCents: CentsString;
  unplayedCents: CentsString;
  kycStatus: KycStatus;
  withdrawalsEnabled: boolean;
  /** How withdrawals are checked and paid: 'manual' = we check the ID and send a bank transfer. */
  payoutMode?: string;
  withdrawals: Withdrawal[];
}

export interface Deposit {
  id: string;
  status: 'pending' | 'succeeded' | 'failed';
  amountCents: CentsString;
}

export interface ShipQuote {
  pullId: string;
  valueCents: CentsString;
  feeCents: CentsString;
  address: Omit<Address, 'country' | 'verified'> | null;
  blockedReason: 'ADDRESS_REQUIRED' | 'SHIP_REGION_BLOCKED' | null;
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
}

export interface PublicCollection {
  username: string;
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
}

/** A processor's card fields to show in the Add funds sheet (NMI Collect.js). Public values only. */
export interface CardForm {
  provider: string;
  tokenizationKey: string;
  scriptUrl: string;
}
