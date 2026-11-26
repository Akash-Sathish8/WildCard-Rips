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
  /** One line under the name ("Eau de Parfum · 100 ml"). */
  detail: string | null;
  /** The one badge worth putting on the art ("Tester", "2010 batch"). */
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
  /** The shelf's label ("For Her"), or the category's name for a one-shelf category. */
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
  topItems: ItemCard[];
  /** Steady, Classic, Wild in that order. Absent from servers before volatility. */
  volatilities?: VolatilityOption[];
}

export interface OddsRow {
  item: ItemCard;
  rarity: Rarity;
  weight: number;
  probabilityPpm: number;
  /** This item's chance at each level (null where the level isn't offered). */
  probabilityPpmBy?: Record<Volatility, number | null>;
}

export interface PackDetail extends PackSummary {
  totalWeight: string;
  evBand: { targetBps: number; lowBps: number; highBps: number };
  odds: OddsRow[];
  rarityOdds: { rarity: Rarity; probabilityPpm: number }[];
  /** Tier odds at each level (null where the level isn't offered). */
  rarityOddsBy?: Record<Volatility, { rarity: Rarity; probabilityPpm: number }[] | null>;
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
  /** returned: paid, then the payout came back and the money is in the balance again. */
  status: 'requested' | 'paid' | 'rejected' | 'returned';
  createdAt: IsoDate;
  decidedAt: IsoDate | null;
  /** Where it goes. Older APIs: missing (= bank). */
  payoutMethod?: PayoutMethod;
  payoutAddress?: string | null;
  /** A paid USDC withdrawal's Solana transaction. */
  payoutSignature?: string | null;
}

/** usdc_solana: USDC to an address the player saved; bank: a bank transfer, details by email. */
export type PayoutMethod = 'usdc_solana' | 'bank';
export type DepositMethod = 'usdc' | 'card';

/** What to send for a USDC deposit (the server picks a unique exact amount). */
export interface UsdcInstructions {
  network: 'solana';
  token: 'USDC';
  mint: string;
  address: string;
  /** Exactly what to send, as typed: "50.07". */
  amount: string;
  amountCents: CentsString;
  expiresAt: IsoDate;
}

export interface Wallet {
  balanceCents: CentsString;
  transactions: WalletTransaction[];
  withdrawableCents: CentsString;
  unplayedCents: CentsString;
  kycStatus: KycStatus;
  withdrawalsEnabled: boolean;
  /** False while there's no payment processor: Add funds says it opens soon. Missing from older APIs (= open). */
  depositsEnabled?: boolean;
  /** How Add funds can be paid, in order. Older APIs: missing (= card). */
  depositMethods?: DepositMethod[];
  /** Where withdrawals can go. Older APIs: missing (= bank). */
  payoutMethods?: PayoutMethod[];
  payoutDestination?: { method: PayoutMethod; address: string | null };
  /** Whether players can link a Solana wallet (USDC deposits on). Older APIs: missing (= no). */
  walletLinking?: boolean;
  /** Wallets this player linked: USDC sent from them is credited at any amount. */
  linkedWallets?: LinkedWallet[];
  /** Where USDC goes (for sending from a linked wallet). Null while USDC deposits are off. */
  usdcReceive?: { network: 'solana'; token: 'USDC'; mint: string; address: string } | null;
  /** How withdrawals are paid: 'manual' = we send a bank transfer. */
  payoutMode?: string;
  /** Who checks IDs: 'coinflow' asks for the SSN's last four, 'manual' = we check it by email. Older APIs: use payoutMode. */
  kycMode?: string;
  withdrawals: Withdrawal[];
}

export interface LinkedWallet {
  address: string;
  linkedAt: string;
}

export interface Deposit {
  id: string;
  status: 'pending' | 'succeeded' | 'failed';
  amountCents: CentsString;
  method?: DepositMethod;
  /** While a USDC deposit waits for its transfer. */
  usdc?: UsdcInstructions | null;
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

/** GET /me/deletion: what deleting the account gives up. DELETE /me sends balanceCents and items back. */
export interface DeletionPreview {
  balanceCents: CentsString;
  withdrawableCents: CentsString;
  /** Bottles in the collection plus bottles waiting to ship. */
  items: number;
  /** Of those, bottles waiting to ship (their shipment is canceled). */
  shippingItems: number;
  /** Withdrawals not paid yet: deleting waits for them. */
  pendingWithdrawals: { id: string; amountCents: CentsString }[];
  withdrawalsEnabled: boolean;
}
