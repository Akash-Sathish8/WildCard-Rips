/**
 * Database schema (Postgres). Money columns are always integer cents in `bigint`, surfaced to
 * TypeScript as `bigint` (never `number`).
 *
 * Invariants enforced in SQL (see migrations/0001_guards.sql):
 *  - ledger entries per transaction sum to zero and number at least two (deferred constraint trigger)
 *  - ledger entries/transactions are immutable
 *  - ledger_accounts.balance can only change via the entry-insert trigger
 *  - user cash balances can never be overdrawn (CHECK)
 *  - audit_log is append-only
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  date as pgDate,
  index,
  integer,
  json as pgJson,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid as pgUuid,
} from 'drizzle-orm/pg-core';

/** Integer cents (or other exact integers) as `bigint`. */
const money = (name: string) => bigint(name, { mode: 'bigint' });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
/** The current time, evaluated by Postgres. */
export const NOW_MS = sql`now()`;
/** A random v4 UUID, for rows inserted by raw SQL without an id. */
export const UUID_SQL = sql`gen_random_uuid()`;
const uuid = (name: string) => pgUuid(name);
const id = () => pgUuid('id').primaryKey().defaultRandom();
const json = <T>(name: string) => jsonb(name).$type<T>();
const bool = (name: string) => boolean(name);
/** A Postgres `date` (YYYY-MM-DD) as a string. */
const date = (name: string) => pgDate(name, { mode: 'string' });


// ---------------------------------------------------------------------------
// Users and auth
// ---------------------------------------------------------------------------

export const userRole = pgEnum('user_role', ['user', 'admin']);
export const kycStatus = pgEnum('kyc_status', ['none', 'pending', 'verified', 'rejected']);
export const emailCodePurpose = pgEnum('email_code_purpose', ['login', 'password_reset']);

export const users = pgTable('users', {
  id: id(),
  /** Always stored lower-cased and trimmed. */
  email: text('email').notNull().unique(),
  displayName: text('display_name'),
  role: userRole('role').notNull().default('user'),
  kycStatus: kycStatus('kyc_status').notNull().default('none'),
  kycVerifiedAt: ts('kyc_verified_at'),
  /** Set from the KYC provider; never self-reported. */
  dateOfBirth: date('date_of_birth'),
  /**
   * Self-reported at onboarding. KYC checks these against the government ID
   * before the first withdrawal or shipment; they are never treated as verified.
   */
  legalFirstName: text('legal_first_name'),
  legalLastName: text('legal_last_name'),
  claimedDateOfBirth: date('claimed_date_of_birth'),
  /** Set when the user finishes the onboarding flow. */
  onboardedAt: ts('onboarded_at'),
  /** argon2id (PHC string) for email sign-in. Null for Apple/Google-only accounts. */
  passwordHash: text('password_hash'),
  /** ISO 3166-2 region seen at signup, e.g. "US-NC". */
  signupRegion: text('signup_region'),
  /**
   * The creator whose link the player signed up from (`creatorTag` in auth.ts), null when there was
   * none. Set at sign-up and cleared at account deletion.
   */
  signupCreator: text('signup_creator'),
  /**
   * The state the user says they live in ("NC"), declared at sign-up. Joins the IP region in
   * every region check until a full address is on file (then the address's state is used).
   */
  homeRegion: text('home_region'),
  /** When the user confirmed they're 18+ and accepted the Terms and Privacy Policy, and which version. */
  termsAcceptedAt: ts('terms_accepted_at'),
  termsVersion: text('terms_version'),
  /** Public handle, stored lower-case; unique case-insensitively. Null until chosen. */
  username: text('username'),
  /** Whether other signed-in users can see this user's collection by username. */
  collectionPublic: bool('collection_public').notNull().default(false),
  /**
   * Deposited money not yet spent on packs. Withdrawable cash = balance - this (floored at 0):
   * a deposit has to be played through before any of it can be withdrawn. Maintained under the
   * user's cash lock by deposit settlement and pack purchases.
   */
  unplayedDepositCents: money('unplayed_deposit_cents').notNull().default(sql`0`),
  /**
   * The user's bank saved at the payouts provider (Whop: a recipient payout method `potk_…`, no
   * Whop account of their own). Withdrawals are paid out to it from Wildcard's Whop balance.
   */
  payoutProviderAccountId: text('payout_provider_account_id').unique(),
  /**
   * The same bank saved a second time at Whop under its instant (real-time) payout method (`potk_…`).
   * Null: no instant payouts to it (saved before 2026-12-13, Whop's instant payouts off, or the
   * bank can't take them). Replaced or cleared whenever the bank is.
   */
  payoutInstantMethodId: text('payout_instant_method_id'),
  /**
   * KYC_PROVIDER=whop: the Whop sub-account (`biz_…`) our server made for this player to run Whop's
   * ID check on. The player never signs in to it. Since 2026-12-15 a bank linked by signing in
   * (Plaid) is saved on it (payoutOwn* below), and a withdrawal to one moves the money
   * here first and pays it out from here; otherwise no money moves through it.
   */
  whopAccountId: text('whop_account_id').unique(),
  /**
   * Where withdrawals go when the player linked their bank by signing in (Plaid): a
   * payout method saved on their own Whop sub-account (whop_account_id), `potk_…`. When set it is
   * used instead of payout_provider_account_id (a bank typed in), and saving either clears the other.
   *  - payout_own_kind: bank (a 'venmo' saved before 2026-12-20 is ignored: Venmo was taken out).
   *  - payout_own_label: what the app shows, e.g. "Chase ••1234".
   *  - payout_own_supported_id: Whop's supported payout method (`podst_…`) it was saved under; the
   *    fee is quoted from it.
   */
  payoutOwnMethodId: text('payout_own_method_id').unique(),
  payoutOwnKind: text('payout_own_kind'),
  payoutOwnLabel: text('payout_own_label'),
  payoutOwnSupportedId: text('payout_own_supported_id'),
  /**
   * When the player last replaced where withdrawals go (not when they added the first): withdrawals
   * wait 48 hours from then, so someone who took over the account can't swap in their own bank and
   * cash out before the player sees the email about it.
   */
  payoutChangedAt: ts('payout_changed_at'),
  /** The ID check at the provider (Whop: the verification, `idpf_…`), to match its webhooks. */
  kycReference: text('kyc_reference').unique(),
  /** Set by ops when an account is blocked for abuse. Blocked users can't sign in. */
  blockedAt: ts('blocked_at'),
  /**
   * Set when the user deletes their account. The row stays (the ledger and audit log point
   * at it). Payment and verification references stay with the financial records.
   */
  deletedAt: ts('deleted_at'),
  createdAt: ts('created_at').notNull().default(NOW_MS),
  /**
   * Payments hold: set by ops, by a refund or chargeback of a credited deposit, or by repeated card
   * declines. No withdrawal, payout, shipment or card charge goes through until ops release it.
   */
  paymentsHoldAt: ts('payments_hold_at'),
  holdReason: text('hold_reason'),
}, (t) => [uniqueIndex('users_username_uq').on(sql`lower(${t.username})`)]);

export const authProvider = pgEnum('auth_provider', ['apple', 'google']);

/** A Sign in with Apple / Google account linked to a user. */
export const authIdentities = pgTable(
  'auth_identities',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    provider: authProvider('provider').notNull(),
    /** The provider's stable user id (`sub`). */
    subject: text('subject').notNull(),
    /** Email the provider reported when the identity was linked. */
    email: text('email'),
    /**
     * Apple only: the refresh token from the sign-in's authorization code, encrypted
     * (AES-256-GCM, SEED_ENCRYPTION_KEY). Kept for one purpose: revoking it at Apple
     * when the account is deleted.
     */
    refreshTokenEnc: text('refresh_token_enc'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [uniqueIndex('auth_identities_provider_subject_idx').on(t.provider, t.subject), index('auth_identities_user_idx').on(t.userId)],
);

/** The user's home address. Self-reported; `verifiedAt` is set by KYC. One per user for now. */
export const addresses = pgTable('addresses', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  /** Who the parcel is addressed to. Asked the first time the user ships. */
  recipientName: text('recipient_name'),
  line1: text('line1').notNull(),
  line2: text('line2'),
  city: text('city').notNull(),
  /** Two-letter state or territory code, e.g. "NC". */
  region: text('region').notNull(),
  postalCode: text('postal_code').notNull(),
  /** ISO 3166-1 alpha-2. US only for now. */
  country: text('country').notNull().default('US'),
  verifiedAt: ts('verified_at'),
  updatedAt: ts('updated_at').notNull().default(NOW_MS),
});

/**
 * Apple and Google ID tokens already used to sign in. A token opens one session: the row is
 * written in the transaction that opens it, and a second use of the same token (a replay, or a
 * parallel request) hits the primary key and is refused. Rows may go once `expires_at` (the
 * token's own expiry, which the verifier enforces) has passed.
 */
export const usedIdentityTokens = pgTable(
  'used_identity_tokens',
  {
    provider: authProvider('provider').notNull(),
    /** sha256 of the ID token. The raw token is never stored. */
    tokenHash: text('token_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at').notNull().default(NOW_MS),
  },
  (t) => [primaryKey({ columns: [t.provider, t.tokenHash] }), index('used_identity_tokens_expires_idx').on(t.expiresAt)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    /** sha256 of the opaque session token. The raw token is never stored. */
    tokenHash: text('token_hash').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: ts('created_at').notNull().default(NOW_MS),
    expiresAt: ts('expires_at').notNull(),
    lastSeenAt: ts('last_seen_at').notNull().default(NOW_MS),
    revokedAt: ts('revoked_at'),
    userAgent: text('user_agent'),
    ip: text('ip'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const emailLoginCodes = pgTable(
  'email_login_codes',
  {
    id: id(),
    email: text('email').notNull(),
    codeHash: text('code_hash').notNull(),
    /**
     * argon2id of the password chosen with this code, for a new account or an account
     * without one yet. Applied only once the code proves the user owns the inbox.
     */
    pendingPasswordHash: text('pending_password_hash'),
    /** `login` signs in (or signs up); `password_reset` sets a new password. A code only works for its purpose. */
    purpose: emailCodePurpose('purpose').notNull().default('login'),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: ts('expires_at').notNull(),
    consumedAt: ts('consumed_at'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [index('email_login_codes_email_idx').on(t.email, t.createdAt)],
);

/**
 * Invite-only launch: with INVITE_ONLY on, only these emails can create an account
 * (existing accounts are unaffected). Added with `ops invite:add` / `invite:import`.
 */
export const invites = pgTable('invites', {
  /** Lower-cased and trimmed, like users.email. */
  email: text('email').primaryKey(),
  /** Who added it (an ops actor email, or `import:<file>`). */
  invitedBy: text('invited_by').notNull(),
  createdAt: ts('created_at').notNull().default(NOW_MS),
  /** When the invited person first created their account. */
  acceptedAt: ts('accepted_at'),
  revokedAt: ts('revoked_at'),
});

// ---------------------------------------------------------------------------
// Double-entry ledger
// ---------------------------------------------------------------------------

export const ledgerAccountType = pgEnum('ledger_account_type', [
  'asset',
  'liability',
  'equity',
  'revenue',
  'expense',
]);

export const ledgerAccounts = pgTable(
  'ledger_accounts',
  {
    id: id(),
    /** Stable unique code, e.g. "system:platform_revenue" or "user:<uuid>:cash". */
    code: text('code').notNull().unique(),
    /** Account role, e.g. "user_cash", "platform_revenue". */
    kind: text('kind').notNull(),
    type: ledgerAccountType('type').notNull(),
    userId: uuid('user_id').references(() => users.id),
    currency: text('currency').notNull().default('USD'),
    /**
     * Cached signed balance = SUM(ledger_entries.amount) (debits positive).
     * Maintained only by the ledger_entries insert trigger.
     */
    balance: money('balance').notNull().default(sql`0`),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [
    uniqueIndex('ledger_accounts_user_kind_uq')
      .on(t.userId, t.kind)
      .where(sql`${t.userId} IS NOT NULL`),
    // A user's cash account is a liability: its signed balance is <= 0.
    // A positive balance would mean the user owes us money (an overdraft).
    check('ledger_accounts_user_cash_no_overdraft', sql`${t.kind} <> 'user_cash' OR ${t.balance} <= 0`),
    // What a user owes us (a reversed deposit their balance couldn't cover) is an asset: >= 0.
    check('ledger_accounts_user_receivable_nonneg', sql`${t.kind} <> 'user_receivable' OR ${t.balance} >= 0`),
  ],
);

export const ledgerTransactions = pgTable('ledger_transactions', {
  id: id(),
  kind: text('kind').notNull(),
  /** Globally unique. Re-posting the same key is a no-op at the app layer. */
  idempotencyKey: text('idempotency_key').notNull().unique(),
  description: text('description'),
  metadata: json<Record<string, unknown>>('metadata').notNull().default(sql`'{}'`),
  createdAt: ts('created_at').notNull().default(NOW_MS),
}, (t) => [
  // A deposit's reversals and restores are looked up by the deposit on every wallet read
  // (clearingOf) and every reversal; without this each lookup reads the whole table.
  index('ledger_transactions_deposit_reversal_idx')
    .on(sql`(${t.metadata}->>'depositId')`)
    .where(sql`${t.kind} IN ('deposit_reversed', 'deposit_restored')`),
]);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    transactionId: uuid('transaction_id')
      .notNull()
      .references(() => ledgerTransactions.id),
    accountId: uuid('account_id')
      .notNull()
      .references(() => ledgerAccounts.id),
    /** Signed cents. Positive = debit, negative = credit. Never zero. */
    amount: money('amount').notNull(),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [
    index('ledger_entries_txn_idx').on(t.transactionId),
    index('ledger_entries_account_idx').on(t.accountId, t.id),
    check('ledger_entries_nonzero', sql`${t.amount} <> 0`),
  ],
);

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export const depositStatus = pgEnum('deposit_status', ['pending', 'succeeded', 'failed']);

export const deposits = pgTable(
  'deposits',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    provider: text('provider').notNull(),
    /** The processor's payment id (Whop payment id, `pay_…`), set once the payment is authorized or settled. */
    providerRef: text('provider_ref').unique(),
    amountCents: money('amount_cents').notNull(),
    status: depositStatus('status').notNull().default('pending'),
    idempotencyKey: text('idempotency_key').notNull(),
    ledgerTransactionId: uuid('ledger_transaction_id').references(() => ledgerTransactions.id),
    failureReason: text('failure_reason'),
    /**
     * USDC deposits: when the screen stops telling the player to send. The amount stays reserved
     * (and a late transfer still matches) for longer: see USDC_MATCH_WINDOW_MS.
     */
    expiresAt: ts('expires_at'),
    /**
     * Card money (Whop): until the processor has settled the payment it can still be pulled back, so
     * it can be played but not withdrawn before this (withdrawals.ts clearingOf). Null: never held.
     */
    clearsAt: ts('clears_at'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
    updatedAt: ts('updated_at').notNull().default(NOW_MS),
  },
  (t) => [
    uniqueIndex('deposits_user_idem_uq').on(t.userId, t.idempotencyKey),
    check('deposits_positive', sql`${t.amountCents} > 0`),
    // A USDC transfer is matched to its deposit by the exact amount: two open USDC deposits can
    // never ask for the same amount.
    // (Not once a transfer has claimed it, and not for credits ops record by hand.)
    uniqueIndex('deposits_usdc_pending_amount_uq')
      .on(t.amountCents)
      .where(sql`${t.provider} = 'usdc' AND ${t.status} = 'pending' AND ${t.providerRef} IS NULL`),
  ],
);

/** Whop's last readable settlement amounts. The deposit's cost is its credit minus afterFeesCents. */
export const depositCosts = pgTable('deposit_costs', {
  depositId: uuid('deposit_id').primaryKey().references(() => deposits.id),
  paymentId: text('payment_id').notNull(),
  chargedCents: money('charged_cents').notNull(),
  afterFeesCents: money('after_fees_cents').notNull(),
  taxCents: money('tax_cents'),
  method: text('method'),
  readAt: ts('read_at').notNull(),
});

/**
 * Every transaction that touched Wildcard's USDC account on Solana (the Altitude vault's token
 * account), recorded by the watcher before anything is credited. One row per transaction.
 */
export const chainTransfers = pgTable(
  'chain_transfers',
  {
    id: id(),
    signature: text('signature').notNull().unique(),
    /** The token account watched (ALTITUDE_USDC_ATA). */
    account: text('account').notNull(),
    slot: money('slot').notNull(),
    blockTime: ts('block_time'),
    /** in: USDC arrived; out: USDC left; none: nothing moved (failed transaction, other token). */
    direction: text('direction').notNull(),
    /** How much USDC moved, in base units (6 decimals), always >= 0. */
    amountMicro: money('amount_micro').notNull(),
    /** Who sent it (in) or who received it (out): the token account owner on the other side. */
    counterparty: text('counterparty'),
    counterpartyTokenAccount: text('counterparty_token_account'),
    /** received | credited | unmatched | ignored | manual_credit | refunded | outgoing | payout */
    status: text('status').notNull(),
    depositId: uuid('deposit_id').references(() => deposits.id),
    withdrawalId: uuid('withdrawal_id').references(() => withdrawals.id),
    note: text('note'),
    raw: json<Record<string, unknown>>('raw'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
    updatedAt: ts('updated_at').notNull().default(NOW_MS),
  },
  (t) => [
    index('chain_transfers_status_idx').on(t.status, t.createdAt),
    uniqueIndex('chain_transfers_deposit_uq').on(t.depositId).where(sql`${t.depositId} IS NOT NULL`),
    uniqueIndex('chain_transfers_withdrawal_uq').on(t.withdrawalId).where(sql`${t.withdrawalId} IS NOT NULL`),
    check('chain_transfers_direction_known', sql`${t.direction} IN ('in', 'out', 'none')`),
    check(
      'chain_transfers_status_known',
      sql`${t.status} IN ('received', 'credited', 'unmatched', 'ignored', 'manual_credit', 'refunded', 'outgoing', 'payout')`,
    ),
    check('chain_transfers_amount_nonneg', sql`${t.amountMicro} >= 0`),
  ],
);

/** How far the watcher has read each account, and who holds the right to read it now (a lease). */
export const chainCursors = pgTable('chain_cursors', {
  account: text('account').primaryKey(),
  /** The newest signature fully processed; the next pass reads only what came after it. */
  lastSignature: text('last_signature'),
  lastSlot: money('last_slot'),
  /** The last pass that finished without an error. */
  lastSuccessAt: ts('last_success_at'),
  lastError: text('last_error'),
  lastErrorAt: ts('last_error_at'),
  leaseUntil: ts('lease_until'),
  /** The pass holding the lease (a random token): writes that need the lease name it. */
  leaseOwner: text('lease_owner'),
  updatedAt: ts('updated_at').notNull().default(NOW_MS),
});

/**
 * Solana wallets a player proved they hold (signed a message with the wallet's key). USDC sent from a
 * linked wallet is credited to that player whatever the amount, so they skip the exact-amount step.
 * Only self-custody wallets can link: an exchange or Cash App can't sign, and their shared sending
 * addresses must never be tied to one player.
 */
export const linkedWallets = pgTable(
  'linked_wallets',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    /** The wallet (owner) address, base58. One player per wallet. */
    address: text('address').notNull().unique(),
    /** The signed message and signature that proved it (kept as evidence). */
    message: text('message').notNull(),
    signature: text('signature').notNull(),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [index('linked_wallets_user_idx').on(t.userId)],
);

/**
 * One attempt to link a wallet: a single-use code (stored hashed) that lets a page without the
 * player's session (a wallet's in-app browser, opened from the iOS app) ask for and return a
 * signature for that player. Expires after 15 minutes.
 */
export const walletLinkRequests = pgTable('wallet_link_requests', {
  id: id(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  tokenHash: text('token_hash').notNull().unique(),
  /** Set when the page names the wallet; the message it must sign. */
  address: text('address'),
  message: text('message'),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: ts('created_at').notNull().default(NOW_MS),
});

/** Where a player's withdrawals go. No row: a bank transfer (details by email), as before. */
export const payoutDestinations = pgTable(
  'payout_destinations',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id),
    /** usdc_solana: USDC to `address` on Solana; bank: a bank transfer, details by email. */
    method: text('method').notNull(),
    address: text('address'),
    updatedAt: ts('updated_at').notNull().default(NOW_MS),
  },
  (t) => [
    check('payout_destinations_method_known', sql`${t.method} IN ('usdc_solana', 'bank')`),
    check('payout_destinations_address', sql`(${t.method} = 'usdc_solana') = (${t.address} IS NOT NULL)`),
  ],
);

/**
 * Refunds and voids WildCard itself sent to the processor (a second payment for one deposit, a
 * payment for a deleted account). The refund webhook looks here so it doesn't treat our own refund
 * as the cardholder taking a credited deposit back, and a retry doesn't refund twice.
 */
export const depositRefunds = pgTable(
  'deposit_refunds',
  {
    id: id(),
    depositId: uuid('deposit_id')
      .notNull()
      .references(() => deposits.id),
    provider: text('provider').notNull(),
    /** The payment that was refunded. */
    paymentRef: text('payment_ref').notNull(),
    /** The processor's id for the refund or void itself. */
    providerRef: text('provider_ref').notNull(),
    kind: text('kind').notNull(),
    amountCents: money('amount_cents').notNull(),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [
    uniqueIndex('deposit_refunds_provider_ref_uq').on(t.provider, t.providerRef),
    index('deposit_refunds_payment_idx').on(t.provider, t.paymentRef),
    check('deposit_refunds_kind_known', sql`${t.kind} IN ('refund', 'void')`),
    check('deposit_refunds_amount_nonneg', sql`${t.amountCents} >= 0`),
  ],
);

export const chargeStatus = pgEnum('charge_status', ['in_flight', 'declined', 'unknown', 'paid']);

/**
 * Each wallet charge (Apple Pay, Google Pay) of a deposit, written before the processor is asked, so
 * one that never got its answer is still known (payments/charges.ts). Never the sheet's token or the
 * processor's words. One open charge a deposit: another waits for how it ended.
 */
export const depositCharges = pgTable(
  'deposit_charges',
  {
    /** Named by the app that charges, so it can tell its own charge from an earlier one. */
    id: id(),
    depositId: uuid('deposit_id')
      .notNull()
      .references(() => deposits.id),
    status: chargeStatus('status').notNull().default('in_flight'),
    /** Why it was declined, as one of our own codes (ChargeDecline). */
    reason: text('reason'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
    updatedAt: ts('updated_at').notNull().default(NOW_MS),
  },
  (t) => [
    index('deposit_charges_deposit_idx').on(t.depositId, t.createdAt),
    uniqueIndex('deposit_charges_open_uq')
      .on(t.depositId)
      .where(sql`${t.status} IN ('in_flight', 'unknown')`),
  ],
);

/** Every declined card charge, kept server-side with the processor's raw reason (card-testing caps). */
export const paymentDeclines = pgTable(
  'payment_declines',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    depositId: uuid('deposit_id').references(() => deposits.id),
    provider: text('provider').notNull(),
    reason: text('reason'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [index('payment_declines_user_idx').on(t.userId, t.createdAt), index('payment_declines_deposit_idx').on(t.depositId)],
);

// ---------------------------------------------------------------------------
// Inventory and pricing
// ---------------------------------------------------------------------------

export const itemStatus = pgEnum('item_status', [
  'pending_auth', // intake started, authentication not yet passed
  'auth_failed', // authentication failed; never sellable
  'available', // platform-owned, in vault, may be placed in a pool
  'owned', // pulled by a user, held in vault on their behalf
  'ship_requested',
  'shipped',
  'retired',
]);

export const items = pgTable(
  'items',
  {
    id: id(),
    categoryId: text('category_id').notNull(),
    title: text('title').notNull(),
    /**
     * The catalog product this unit is (e.g. "creed-aventus-edp-100"): the key the daily price feed
     * is matched on. Null for items that aren't linked to the catalog.
     */
    productKey: text('product_key'),
    /** Category-specific fields, validated by the plugin's itemSchema. */
    attributes: json<Record<string, unknown>>('attributes').notNull(),
    status: itemStatus('status').notNull().default('pending_auth'),
    ownerUserId: uuid('owner_user_id').references(() => users.id),
    /** What the platform paid (or bought it back for). Drives inventory book value. */
    costBasisCents: money('cost_basis_cents').notNull(),
    oracleFmvCents: money('oracle_fmv_cents'),
    oracleFmvSource: text('oracle_fmv_source'),
    oracleFmvAt: ts('oracle_fmv_at'),
    fmvOverrideCents: money('fmv_override_cents'),
    fmvOverrideReason: text('fmv_override_reason'),
    fmvOverrideAt: ts('fmv_override_at'),
    /** Effective FMV: a manual override wins over the oracle. */
    fmvCents: money('fmv_cents').generatedAlwaysAs(
      sql`COALESCE(fmv_override_cents, oracle_fmv_cents)`,
    ),
    authResult: json<Record<string, unknown>>('auth_result'),
    authenticatedAt: ts('authenticated_at'),
    vaultProvider: text('vault_provider').notNull().default('internal'),
    storageLocation: text('storage_location'),
    photos: json<string[]>('photos').notNull().default(sql`'[]'`),
    /** Attribution or status for photos[0] (license credit, or a placeholder notice). */
    photoCredit: text('photo_credit'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
    updatedAt: ts('updated_at').notNull().default(NOW_MS),
  },
  (t) => [
    index('items_category_status_idx').on(t.categoryId, t.status),
    index('items_owner_idx').on(t.ownerUserId),
    index('items_product_key_idx').on(t.productKey),
    check('items_cost_nonneg', sql`${t.costBasisCents} >= 0`),
    check(
      'items_owner_matches_status',
      sql`(${t.status} IN ('owned','ship_requested','shipped')) = (${t.ownerUserId} IS NOT NULL)`,
    ),
  ],
);

export const priceQuotes = pgTable(
  'price_quotes',
  {
    id: id(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    cents: money('cents').notNull(),
    floorCents: money('floor_cents'),
    source: text('source').notNull(),
    asOf: ts('as_of').notNull(),
    components: json<Record<string, unknown>>('components').notNull().default(sql`'{}'`),
    isOverride: bool('is_override').notNull().default(false),
    reason: text('reason'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [index('price_quotes_item_idx').on(t.itemId, t.createdAt)],
);

/**
 * The latest quote per catalog product from the price feed (a dropship supplier, or a CSV).
 * retail_cents is the supplier's own selling price; items show it rounded up to the dollar.
 * cost_cents is what the supplier charges us (margin checks only; never an item's cost basis).
 */
export const productPrices = pgTable(
  'product_prices',
  {
    productKey: text('product_key').primaryKey(),
    retailCents: money('retail_cents').notNull(),
    costCents: money('cost_cents'),
    /** Null when the feed doesn't say. */
    inStock: bool('in_stock'),
    /** Where and when the stock was last read. */
    source: text('source').notNull(),
    asOf: ts('as_of').notNull(),
    /** Where and when the price was last set. Null, or older than as_of: with the stock (pricedBy in core). */
    priceSource: text('price_source'),
    priceAsOf: ts('price_as_of'),
    /** While the price is a sale: the store's regular price. */
    regularCents: money('regular_cents'),
    /** A price waiting for review, and when it was read. retail_cents is the last accepted one. */
    heldCents: money('held_cents'),
    heldAsOf: ts('held_as_of'),
    /** The last full feed without this product, since its price was last accepted: it is out of every pack until one is. */
    omittedAt: ts('omitted_at'),
    updatedAt: ts('updated_at').notNull().default(NOW_MS),
  },
  (t) => [check('product_prices_retail_positive', sql`${t.retailCents} > 0`)],
);

/**
 * What a store last said of its stock, whatever came of the price: for the categories that only have what
 * their stores have (soldOutLeaves). Written by recordStock in core only: the highest `seq` wins, no clock.
 */
export const stockSeq = pgSequence('stock_seq');
export const stockReadings = pgTable('stock_readings', {
  productKey: text('product_key').primaryKey(),
  source: text('source').notNull(),
  inStock: bool('in_stock').notNull(),
  /** From stock_seq: a store check's is taken before it reads the store, a person's "sold out" when it is written. */
  seq: bigint('seq', { mode: 'bigint' }).notNull(),
  /** Only for how long it counts. */
  readAt: ts('read_at').notNull(),
  updatedAt: ts('updated_at').notNull().default(NOW_MS),
});

// ---------------------------------------------------------------------------
// Packs, pools, fairness, pulls
// ---------------------------------------------------------------------------

export const packStatus = pgEnum('pack_status', ['draft', 'active', 'paused', 'archived']);

export const packs = pgTable(
  'packs',
  {
    id: id(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    description: text('description'),
    categoryId: text('category_id').notNull(),
    tier: text('tier').notNull(),
    /** The Packs-screen tab it sits on: one of its category manifest's shelf ids ('him'), or '' for a one-shelf category. */
    shelf: text('shelf').notNull().default(''),
    priceCents: money('price_cents').notNull(),
    /** Expected value as a ratio of price, in basis points (9000 = 90%). */
    targetEvBps: integer('target_ev_bps').notNull(),
    classicShape: text('classic_shape', { enum: ['standard', 'centered'] }).notNull().default('standard'),
    /** False: the pack never offers Wild (its Wild weights stay null through every re-solve). */
    wildOffered: boolean('wild_offered').notNull().default(true),
    /** Fixed published "1 in N" chance of any "new" chase entry, per level (packages/core/src/packs/chase.ts). Null: no fixed chase on that level. */
    chaseOneInSteady: integer('chase_one_in_steady'),
    chaseOneInClassic: integer('chase_one_in_classic'),
    chaseOneInWild: integer('chase_one_in_wild'),
    /** The same for a second, "retro" chase group (pool_entries.chase_group = 'retro'), with its own chance. */
    chaseRetroOneInSteady: integer('chase_retro_one_in_steady'),
    chaseRetroOneInClassic: integer('chase_retro_one_in_classic'),
    chaseRetroOneInWild: integer('chase_retro_one_in_wild'),
    evBandLowBps: integer('ev_band_low_bps').notNull(),
    evBandHighBps: integer('ev_band_high_bps').notNull(),
    status: packStatus('status').notNull().default('draft'),
    pausedReason: text('paused_reason'),
    /** Who paused it: 'ev_guard' and 'rebalance' pauses are lifted by the rebalance job; 'admin' ones never are. */
    pausedBy: text('paused_by'),
    pausedAt: ts('paused_at'),
    imageUrl: text('image_url'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
    updatedAt: ts('updated_at').notNull().default(NOW_MS),
  },
  (t) => [
    check('packs_classic_shape', sql`${t.classicShape} IN ('standard', 'centered')`),
    check(
      'packs_chase_one_in_valid',
      sql`(${t.chaseOneInSteady} IS NULL OR ${t.chaseOneInSteady} BETWEEN 2 AND 1000000) AND (${t.chaseOneInClassic} IS NULL OR ${t.chaseOneInClassic} BETWEEN 2 AND 1000000) AND (${t.chaseOneInWild} IS NULL OR ${t.chaseOneInWild} BETWEEN 2 AND 1000000) AND (${t.chaseRetroOneInSteady} IS NULL OR ${t.chaseRetroOneInSteady} BETWEEN 2 AND 1000000) AND (${t.chaseRetroOneInClassic} IS NULL OR ${t.chaseRetroOneInClassic} BETWEEN 2 AND 1000000) AND (${t.chaseRetroOneInWild} IS NULL OR ${t.chaseRetroOneInWild} BETWEEN 2 AND 1000000)`,
    ),
    check('packs_price_positive', sql`${t.priceCents} > 0`),
    check(
      'packs_ev_band_valid',
      sql`0 <= ${t.evBandLowBps} AND ${t.evBandLowBps} <= ${t.targetEvBps} AND ${t.targetEvBps} <= ${t.evBandHighBps}`,
    ),
  ],
);

export const poolEntryStatus = pgEnum('pool_entry_status', ['active', 'pulled', 'removed']);

export const poolEntries = pgTable(
  'pool_entries',
  {
    id: id(),
    packId: uuid('pack_id')
      .notNull()
      .references(() => packs.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    /** Classic odds (the default volatility). */
    weight: integer('weight').notNull(),
    /** Steady and Wild odds (packages/core/src/packs/volatility.ts). Null until solved: that level isn't offered. */
    weightSteady: integer('weight_steady'),
    weightWild: integer('weight_wild'),
    /** A chase entry's group: it shares that group's fixed odds (packs.chase_one_in_* for 'new', chase_retro_one_in_* for 'retro') equally with the group's other entries. Null: an everyday entry. */
    chaseGroup: text('chase_group', { enum: ['new', 'retro'] }),
    status: poolEntryStatus('status').notNull().default('active'),
    addedAt: ts('added_at').notNull().default(NOW_MS),
    removedAt: ts('removed_at'),
    /**
     * Why the rebalance job took it out: 'unpriced' (not in the price feed), 'held' (a price move
     * too large to apply unreviewed), or 'out_of_stock' (only on entries from before 2026-12-27:
     * sold-out items now stay in). The job restores these on its own; a
     * null reason is a manual removal and is never restored.
     */
    removedReason: text('removed_reason'),
    pulledAt: ts('pulled_at'),
  },
  (t) => [
    index('pool_entries_pack_idx').on(t.packId, t.status),
    // An item may sit in at most one active pool at a time.
    uniqueIndex('pool_entries_item_active_uq')
      .on(t.itemId)
      .where(sql`${t.status} = 'active'`),
    check('pool_entries_weight_positive', sql`${t.weight} > 0`),
    check('pool_entries_weight_steady_positive', sql`${t.weightSteady} IS NULL OR ${t.weightSteady} > 0`),
    check('pool_entries_weight_wild_positive', sql`${t.weightWild} IS NULL OR ${t.weightWild} > 0`),
    check('pool_entries_chase_group', sql`${t.chaseGroup} IS NULL OR ${t.chaseGroup} IN ('new', 'retro')`),
  ],
);

/** One pool entry as it stood in a revision (packOddsRevisions.entries). Cents are decimal strings. */
export interface OddsRevisionEntry {
  entryId: string;
  itemId: string;
  /** Classic, Steady and Wild weights; null where that level was not offered. */
  weight: number;
  weightSteady: number | null;
  weightWild: number | null;
  /** Present (true) only on chase entries, so revisions of packs without a chase hash as before. */
  chase?: true;
  /** Present only on "retro" chase entries, so one-group packs hash as before. */
  chaseGroup?: 'retro';
  /** What the odds table showed for the item: its value and where it came from, and what its card is drawn from. */
  fmvCents: string | null;
  fmvSource: string | null;
  categoryId: string;
  title: string;
  attributes: unknown;
  photos: unknown;
  photoCredit: string | null;
}

/**
 * The history of what each pack offered: one row every time its pool, weights, displayed values,
 * price, payout target or status changed (written in the transaction that made the change, under
 * the pack lock). Rows are never updated or deleted. A revision is in force from its createdAt
 * until the next revision of the same pack; one that was never bought is still here. History
 * starts at the first change after this table was added: nothing earlier is inferred.
 */
export const packOddsRevisions = pgTable(
  'pack_odds_revisions',
  {
    id: id(),
    packId: uuid('pack_id')
      .notNull()
      .references(() => packs.id),
    /** 1, 2, 3, … per pack. */
    revision: integer('revision').notNull(),
    /** sha256 hex of the revision's content (pack terms and entries); equal to the previous revision's means nothing changed. */
    contentHash: text('content_hash').notNull(),
    /** The pack's status from this revision on: only 'active' revisions were on sale. */
    status: packStatus('status').notNull(),
    priceCents: money('price_cents').notNull(),
    targetEvBps: integer('target_ev_bps').notNull(),
    evBandLowBps: integer('ev_band_low_bps').notNull(),
    evBandHighBps: integer('ev_band_high_bps').notNull(),
    classicShape: text('classic_shape').notNull(),
    /** Whether the pack offered Wild. Null on revisions from before it was kept: it did. */
    wildOffered: bool('wild_offered'),
    /** The fixed chase odds the pack published ("1 in N" per level) for its "new" and "retro" groups; null: none. */
    chaseOneIn: json<{ steady: number | null; classic: number | null; wild: number | null }>('chase_one_in'),
    chaseOneInRetro: json<{ steady: number | null; classic: number | null; wild: number | null }>('chase_one_in_retro'),
    /** oddsVersionOf each level's `itemId:weight` lines, as the apps were shown it; null where the level was not offered. */
    oddsVersions: json<{ steady: string | null; classic: string | null; wild: string | null }>('odds_versions').notNull(),
    /** The active pool in canonical order (ascending itemId). */
    entries: json<OddsRevisionEntry[]>('entries').notNull(),
    /** What made the change: the audit action ('pack.rebalanced', 'pool.items_added', …) or the EV guard trigger. */
    cause: text('cause').notNull(),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [uniqueIndex('pack_odds_revisions_pack_revision_uq').on(t.packId, t.revision)],
);

/** The product a unit is, as recorded on a pull's proof (pulls.proofProvenance). */
export interface ProvenanceProduct {
  categoryId: string;
  productKey: string | null;
  title: string;
  /** sha256 hex of `product-v1` and the unit's category, product key, title and attributes (core productIdentityOf). */
  hash: string;
}

/**
 * What a pull's proof attests beyond the draw, written once with the pull: the pool unit the draw
 * picked, the new unit handed to the buyer, and the odds the buyer was shown and accepted.
 */
export interface PullProvenance {
  v: 1;
  source: { entryId: string; itemId: string; product: ProvenanceProduct };
  award: { itemId: string; product: ProvenanceProduct };
  display: {
    /** The pack_odds_revisions row in force (also pulls.oddsRevisionId) and its number. */
    revisionId: string;
    revision: number;
    /** The odds and offer versions of the level drawn, worked out by the server at the draw. */
    oddsVersion: string;
    offerVersion: string;
    /** The versions the app sent with the purchase (what it showed); null when it sent none. */
    acceptedOddsVersion: string | null;
    acceptedOfferVersion: string | null;
  };
}

export const fairnessSeedStatus = pgEnum('fairness_seed_status', ['active', 'revealed']);

export const fairnessSeeds = pgTable(
  'fairness_seeds',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    /** AES-256-GCM ciphertext of the server seed. Never returned while active. */
    serverSeedEnc: text('server_seed_enc').notNull(),
    /** sha256(serverSeed), hex. Published before any purchase with this seed. */
    serverSeedHash: text('server_seed_hash').notNull(),
    /** Plaintext server seed, populated only once the seed is revealed. */
    serverSeedRevealed: text('server_seed_revealed'),
    clientSeed: text('client_seed').notNull(),
    nextNonce: integer('next_nonce').notNull().default(0),
    status: fairnessSeedStatus('status').notNull().default('active'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
    revealedAt: ts('revealed_at'),
  },
  (t) => [
    uniqueIndex('fairness_seeds_user_active_uq')
      .on(t.userId)
      .where(sql`${t.status} = 'active'`),
  ],
);

export const pullStatus = pgEnum('pull_status', [
  'revealed', // drawn and shown; user has not chosen yet (item is held in vault)
  'vaulted',
  'sold',
  'ship_requested',
  'shipped',
]);

/** One copy of each distinct pool a pull was drawn from (see pulls.poolSnapshotHash). Never changes. */
export const poolSnapshots = pgTable('pool_snapshots', {
  /** sha256 hex of `entries` as JSON text. */
  hash: text('hash').primaryKey(),
  /** [{ entryId, itemId, weight }] in canonical order. */
  entries: json<unknown>('entries').notNull(),
  createdAt: ts('created_at').notNull().default(NOW_MS),
});

export const pulls = pgTable(
  'pulls',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    packId: uuid('pack_id')
      .notNull()
      .references(() => packs.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    priceCents: money('price_cents').notNull(),
    /** FMV snapshot at reveal. Every buyback offer is computed from this. */
    fmvAtRevealCents: money('fmv_at_reveal_cents').notNull(),
    fmvSource: text('fmv_source').notNull(),
    /** Snapshot of the category buyback policy at reveal time. */
    buybackPolicy: json<unknown>('buyback_policy').notNull(),
    // Fairness proof
    seedId: uuid('seed_id')
      .notNull()
      .references(() => fairnessSeeds.id),
    serverSeedHash: text('server_seed_hash').notNull(),
    clientSeed: text('client_seed').notNull(),
    nonce: integer('nonce').notNull(),
    /** HMAC_SHA256(serverSeed, clientSeed:nonce), hex. */
    hmacHex: text('hmac_hex').notNull(),
    roll: text('roll').notNull(),
    totalWeight: money('total_weight').notNull(),
    /**
     * Pool at draw time in canonical order: [{ entryId, itemId, weight }]. Pulls since 2026-12-11
     * store `[]` here and point at the shared copy in pool_snapshots (poolSnapshotHash): a pool is
     * ~30 KB and every pull of the same pack and odds drew from the same one.
     */
    poolSnapshot: json<unknown>('pool_snapshot').notNull(),
    poolSnapshotHash: text('pool_snapshot_hash').references(() => poolSnapshots.hash),
    /** The offer this pull was bought from (packOddsRevisions). Null for pulls made before revisions were kept. */
    oddsRevisionId: uuid('odds_revision_id').references(() => packOddsRevisions.id),
    /**
     * Source, award and shown-odds provenance (PullProvenance), written with the pull and never
     * changed (pulls_proof_provenance_immutable). Null for pulls made before it was recorded: their
     * proof covers the draw only.
     */
    proofProvenance: json<PullProvenance>('proof_provenance'),
    selectedIndex: integer('selected_index').notNull(),
    /** The odds the player picked: 'steady' | 'classic' | 'wild'. poolSnapshot holds that level's weights. */
    volatility: text('volatility').notNull().default('classic'),
    purchaseTransactionId: uuid('purchase_transaction_id')
      .notNull()
      .references(() => ledgerTransactions.id),
    status: pullStatus('status').notNull().default('revealed'),
    decidedAt: ts('decided_at'),
    soldForCents: money('sold_for_cents'),
    soldAt: ts('sold_at'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [
    uniqueIndex('pulls_seed_nonce_uq').on(t.seedId, t.nonce),
    check('pulls_volatility_known', sql`${t.volatility} IN ('steady', 'classic', 'wild')`),
    // Backstop against double-pulls: an item can belong to at most one
    // un-sold pull at a time. (Sold items return to inventory and may be pulled again.)
    uniqueIndex('pulls_item_live_uq')
      .on(t.itemId)
      .where(sql`${t.status} <> 'sold'`),
    index('pulls_user_idx').on(t.userId, t.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// Shipping and withdrawals
// ---------------------------------------------------------------------------

export const shipmentStatus = pgEnum('shipment_status', ['requested', 'shipped', 'delivered', 'canceled']);

/** A bottle the user asked us to ship. Fulfilled by hand (ops CLI) for now. */
export const shipments = pgTable(
  'shipments',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    pullId: uuid('pull_id')
      .notNull()
      .references(() => pulls.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    status: shipmentStatus('status').notNull().default('requested'),
    feeCents: money('fee_cents').notNull(),
    feeTransactionId: uuid('fee_transaction_id').references(() => ledgerTransactions.id),
    // Address snapshot: the user can change or delete theirs after asking.
    recipientName: text('recipient_name').notNull(),
    line1: text('line1').notNull(),
    line2: text('line2'),
    city: text('city').notNull(),
    region: text('region').notNull(),
    postalCode: text('postal_code').notNull(),
    country: text('country').notNull().default('US'),
    carrier: text('carrier'),
    trackingNumber: text('tracking_number'),
    shippedAt: ts('shipped_at'),
    deliveredAt: ts('delivered_at'),
    canceledAt: ts('canceled_at'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [
    uniqueIndex('shipments_pull_live_uq')
      .on(t.pullId)
      .where(sql`${t.status} <> 'canceled'`),
    index('shipments_user_idx').on(t.userId, t.createdAt),
    index('shipments_status_idx').on(t.status, t.createdAt),
    check('shipments_fee_nonneg', sql`${t.feeCents} >= 0`),
  ],
);

/** returned: paid, then the payout bounced or failed and the money went back to the balance. */
export const withdrawalStatus = pgEnum('withdrawal_status', ['requested', 'paid', 'rejected', 'returned']);

/**
 * One request to move a withdrawal's money, saved before it goes. Until `resolvedAt` it isn't known
 * whether it moved anything: only the same request may be sent again, and nothing is refunded.
 */
export interface PayoutSend {
  /** Its Idempotency-Key. Empty: nothing has been sent yet. */
  key: string;
  /** What was sent, to the byte. Null once resolved (it holds the quote and the payout method), or when it was never kept. */
  body: Record<string, unknown> | null;
  /** The first ever sent for this withdrawal: what the provider has for it can't be an older one's. */
  first: boolean;
  /** When its quote was made, by the provider's clock (ISO). */
  quotedAt: string | null;
  /** When it was first and last sent (ISO). */
  firstSentAt: string | null;
  sentAt: string | null;
  /** When it became certain what it did (ISO). */
  resolvedAt: string | null;
  /** The payout is refused for good: decided. The money goes back, and nothing is sent again. */
  refused?: PayoutRefusal | null;
}

/** Why a payout was refused for good, saved before anything is done about it. */
export interface PayoutRefusal {
  why: string;
  /** The bank couldn't confirm the player's name. */
  nameUnconfirmed?: boolean;
  /** The provider's payout that was refused or came back, when it made one. */
  reference?: string | null;
}

/** A cash-out request. Paid by hand (ops CLI) once the switch is on; see WITHDRAWALS_ENABLED. */
export const withdrawals = pgTable(
  'withdrawals',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    amountCents: money('amount_cents').notNull(),
    status: withdrawalStatus('status').notNull().default('requested'),
    idempotencyKey: text('idempotency_key').notNull(),
    /**
     * The payout's reference: Whop's payout id (`wdrl_…`), or a bank trace recorded by ops. On a
     * `requested` one: the payout Whop's webhook named, which the next try settles.
     */
    reference: text('reference'),
    /**
     * Where it goes, fixed when requested: whop_bank (payout_address = the player's bank saved as our
     * recipient at Whop, `potk_…`, paid from our Whop balance), whop_own (payout_address = a payout
     * method on the player's own Whop sub-account, payout_source: the money is moved there, then paid
     * out from there), bank (paid by hand), or usdc_solana (older rows). Null: bank (older rows).
     */
    payoutMethod: text('payout_method'),
    payoutAddress: text('payout_address'),
    /** What the player saw it going to, e.g. "Chase ••1234" or "Venmo ••0100". Null: older rows. */
    payoutLabel: text('payout_label'),
    /**
     * whop_own only. payout_source: the player's Whop sub-account (`biz_…`) the payout is sent from.
     * payout_transfer_id: Whop's transfer (`ctt_…`) of the amount from our balance to it, recorded
     * before the payout is asked for. payout_return_transfer_id: the transfer that brought the money
     * back to our balance after a payout was refused or came back; a withdrawal is refunded to the
     * player's Wildcard balance only after that.
     */
    payoutSource: text('payout_source'),
    payoutTransferId: text('payout_transfer_id'),
    payoutReturnTransferId: text('payout_return_transfer_id'),
    /** standard (1 to 5 business days) or instant (minutes, a bigger fee). Fixed when asked for. */
    payoutSpeed: text('payout_speed').notNull().default('standard'),
    requestTransactionId: uuid('request_transaction_id').references(() => ledgerTransactions.id),
    settleTransactionId: uuid('settle_transaction_id').references(() => ledgerTransactions.id),
    /** A payout send in progress claims the withdrawal until then (one sender at a time, across containers). */
    payoutClaimedUntil: ts('payout_claimed_until'),
    /**
     * The provider's own record of the payout it accepted, kept current by its webhooks and by the
     * jobs tick (apps/api/src/payout-watch.ts). `paid` means the money left us, not that it is in
     * the player's bank: a bank transfer takes days.
     *  - payout_status: the provider's last word (Whop: requested, in_review, processing, completed, …).
     *  - payout_expected_at / _by: when the provider expects it in the bank, and the end of its window.
     *  - payout_promised_at / _by: the earliest first and last day it ever gave. Later estimates move the days
     *    above, never these: what late is judged by. Null (older rows): the days above are all there is.
     *  - payout_delayed: the provider's own word that it is late.
     *  - payout_arrived_at: when the provider said it finished delivering it.
     *  - payout_checked_at: when we last heard (asked or were told).
     */
    payoutStatus: text('payout_status'),
    payoutExpectedAt: ts('payout_expected_at'),
    payoutExpectedBy: ts('payout_expected_by'),
    payoutPromisedAt: ts('payout_promised_at'),
    payoutPromisedBy: ts('payout_promised_by'),
    payoutDelayed: boolean('payout_delayed'),
    payoutArrivedAt: ts('payout_arrived_at'),
    payoutCheckedAt: ts('payout_checked_at'),
    /** What reaches the bank after the provider's fee, as the provider says. Null: it hasn't said. */
    payoutReceiveCents: money('payout_receive_cents'),
    /**
     * Why a requested withdrawal hasn't gone out, when the player should know: `funds` while our
     * Whop balance is short of it (or of an older withdrawal ahead of it). Null: nothing to wait for.
     */
    payoutWaitingFor: text('payout_waiting_for'),
    /**
     * whop_bank only: the bank confirming the player's name (sent to Whop while the flag bank_name_check is on).
     *  - ask: refuse it if the bank can't confirm the name; the page it was asked on can show the question.
     *  - confirmed: the player answered that the name is right: send it anyway.
     *  - unconfirmed: refused for that, the money went back, and the question is open.
     *  - answered: as unconfirmed, and one `confirmed` withdrawal has used the answer.
     * Null: not checked (a page or app that can't show the question, and older rows).
     */
    payoutNameCheck: text('payout_name_check').$type<'ask' | 'confirmed' | 'unconfirmed' | 'answered'>(),
    /**
     * The payout, and whop_own's transfer (into the sub-account, or back), as last sent: saved before
     * each goes, resolved once the provider's answer is certain (PayoutSend). payout_send is null until
     * a version that saves sends first tries the withdrawal.
     * json, not jsonb, which reorders the keys: a repeat must be the same bytes.
     */
    payoutSend: pgJson('payout_send').$type<PayoutSend>(),
    payoutTransferSend: pgJson('payout_transfer_send').$type<PayoutSend>(),
    decidedAt: ts('decided_at'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [
    uniqueIndex('withdrawals_user_idem_uq').on(t.userId, t.idempotencyKey),
    // The sent payouts the jobs tick still asks the provider about: on their way, then a week after arriving.
    index('withdrawals_payout_open_idx').on(t.payoutCheckedAt).where(sql`${t.status} = 'paid' AND ${t.payoutMethod} IN ('whop_bank', 'whop_own') AND ${t.payoutArrivedAt} IS NULL`),
    index('withdrawals_payout_arrived_idx').on(t.payoutArrivedAt).where(sql`${t.status} = 'paid' AND ${t.payoutMethod} IN ('whop_bank', 'whop_own') AND ${t.payoutArrivedAt} IS NOT NULL`),
    // One Solana transaction pays one USDC withdrawal.
    uniqueIndex('withdrawals_usdc_reference_uq').on(t.reference).where(sql`${t.payoutMethod} = 'usdc_solana' AND ${t.reference} IS NOT NULL`),
    index('withdrawals_status_idx').on(t.status, t.createdAt),
    check('withdrawals_positive', sql`${t.amountCents} > 0`),
  ],
);

// ---------------------------------------------------------------------------
// Idempotency, audit, compliance config
// ---------------------------------------------------------------------------

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: id(),
    /** "user:<uuid>" or "system". */
    principal: text('principal').notNull(),
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status').notNull(),
    responseBody: json<unknown>('response_body').notNull(),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [uniqueIndex('idempotency_keys_uq').on(t.principal, t.scope, t.key)],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    actorType: text('actor_type').notNull(), // 'admin' | 'user' | 'system'
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    before: json<unknown>('before'),
    after: json<unknown>('after'),
    reason: text('reason'),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [index('audit_log_entity_idx').on(t.entityType, t.entityId)],
);

/** ISO 3166-1 alpha-2 ("KP") or ISO 3166-2 ("US-WA") codes where the product is blocked. */
export const blockedRegions = pgTable('blocked_regions', {
  code: text('code').primaryKey(),
  reason: text('reason'),
  createdAt: ts('created_at').notNull().default(NOW_MS),
});

/**
 * Per-jurisdiction feature switches. region "*" is the global default;
 * a more specific region row (country, then subdivision) overrides it.
 */
export const featureFlags = pgTable(
  'feature_flags',
  {
    flag: text('flag').notNull(),
    region: text('region').notNull(),
    enabled: bool('enabled').notNull(),
    updatedAt: ts('updated_at').notNull().default(NOW_MS),
  },
  (t) => [primaryKey({ columns: [t.flag, t.region] })],
);

/**
 * One flag switched for one user, over whatever the region rows say: how a hidden category
 * (default off) is tested in production by named people before it launches.
 */
export const featureFlagUsers = pgTable(
  'feature_flag_users',
  {
    flag: text('flag').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    enabled: bool('enabled').notNull(),
    updatedAt: ts('updated_at').notNull().default(NOW_MS),
  },
  (t) => [primaryKey({ columns: [t.flag, t.userId] }), index('feature_flag_users_user_idx').on(t.userId)],
);

/**
 * A player's want list (core accounts/wants.ts): products they marked to find again. `product_key`
 * names the product, not a stock unit or a price. A bookmark only: nothing about odds reads it.
 */
export const wantedProducts = pgTable(
  'wanted_products',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productKey: text('product_key').notNull(),
    createdAt: ts('created_at').notNull().default(NOW_MS),
  },
  (t) => [primaryKey({ columns: [t.userId, t.productKey] })],
);

/**
 * When ops were last emailed about something that lasts (a late payout): kept here, not in memory,
 * so a deploy or restart doesn't email it again, and every container sees the same (apps/api/src/reminders.ts).
 */
export const alertReminders = pgTable('alert_reminders', {
  key: text('key').primaryKey(),
  toldAt: ts('told_at').notNull(),
});

/** Runtime-editable policy values (JSON), so policy changes need no deploy. */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: json<unknown>('value').notNull(),
  updatedAt: ts('updated_at').notNull().default(NOW_MS),
});

/**
 * Scheduled job runs: a lease so a job runs once per day (and never twice at once), plus the
 * report of what it did.
 */
export const jobRuns = pgTable(
  'job_runs',
  {
    id: id(),
    job: text('job').notNull(),
    /** The UTC day this run is for. */
    runDate: date('run_date').notNull(),
    status: text('status').notNull(), // running | succeeded | failed
    attempts: integer('attempts').notNull().default(1),
    startedAt: ts('started_at').notNull().default(NOW_MS),
    finishedAt: ts('finished_at'),
    report: json<Record<string, unknown>>('report'),
    error: text('error'),
  },
  (t) => [uniqueIndex('job_runs_job_day_uq').on(t.job, t.runDate)],
);
