/**
 * HTTP client for apps/api. The session is an httpOnly cookie the API sets at sign-in: this code
 * never sees it. Every request says it's the web app (`X-Rip-Client: web`), which is what makes
 * the API answer sign-in with the cookie and send Coinflow's pages back here.
 */
import { PARITY } from '../app/parity';
import type {
  CategoryManifest,
  Volatility,
  Deposit,
  FairnessState,
  CardForm,
  DepositMethod,
  PayoutMethod,
  UsdcInstructions,
  LinkedWallet,
  IdentitySession,
  ItemCard,
  Me,
  PackDetail,
  PackSummary,
  PublicCollection,
  PullView,
  ReportReason,
  ShipQuote,
  Shipment,
  User,
  Wallet,
  Withdrawal,
  DeletionPreview,
} from './types';

export const API_BASE: string = PARITY.api ?? import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000';
/** Local API only (GEOIP_PROVIDER=header): the region the server should assume. Never set in production builds. */
const DEV_REGION: string | undefined = import.meta.env.DEV ? (import.meta.env.VITE_DEV_REGION ?? 'US-NC') : undefined;

/** The contract's error envelope, or a transport failure (status 0). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** The server refused (4xx): nothing changed, so a retry needs a new idempotency key. */
  get isDefiniteRefusal(): boolean {
    return this.status >= 400 && this.status < 500;
  }
}

export const NETWORK_MESSAGE = "Can't connect. Check your connection.";

/** Called when a signed-in request comes back 401 (session expired or revoked). */
let onUnauthenticated: (() => void) | null = null;
export function setUnauthenticatedHandler(fn: (() => void) | null): void {
  onUnauthenticated = fn;
}

/** Called when the server refuses because the Terms changed since the user accepted them. */
let onTermsRequired: (() => void) | null = null;
export function setTermsRequiredHandler(fn: (() => void) | null): void {
  onTermsRequired = fn;
}

/** "scope-uuid", the shape RipModel uses. Reuse a key across retries until the server refuses. */
export function newIdempotencyKey(scope: string): string {
  return `${scope}-${crypto.randomUUID()}`;
}

interface SendOptions {
  body?: unknown;
  idempotencyKey?: string;
  /** False for sign-in calls: a 401 there is a wrong password or code, not an expired session. */
  authed?: boolean;
  signal?: AbortSignal;
}

async function send<T>(method: string, path: string, opts: SendOptions = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-rip-client': 'web', accept: 'application/json' };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
  if (DEV_REGION) headers['x-dev-region'] = DEV_REGION;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: 'include',
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', NETWORK_MESSAGE);
  }
  const text = await res.text();
  let json: unknown = undefined;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(res.status, 'DECODING', 'Something went wrong. Try again.');
    }
  }
  if (!res.ok) {
    const e = (json as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | undefined)?.error;
    if (res.status === 401 && opts.authed !== false) onUnauthenticated?.();
    if (e?.code === 'TERMS_REQUIRED') onTermsRequired?.();
    throw new ApiError(res.status, e?.code ?? 'INTERNAL', e?.message ?? 'Something went wrong. Try again.', e?.details ?? {});
  }
  return json as T;
}

export const api = {
  // Auth
  startEmailAuth: (email: string, password: string) =>
    send<{ ok: true; devCode?: string; user?: User }>('POST', '/auth/email/start', { body: { email, password }, authed: false }),
  verifyEmailAuth: (email: string, code: string) => send<{ user: User }>('POST', '/auth/email/verify', { body: { email, code }, authed: false }),
  signInWithApple: (body: { identityToken: string; rawNonce: string; authorizationCode: string; redirectUri: string; firstName?: string; lastName?: string }) =>
    send<{ user: User }>('POST', '/auth/apple', { body, authed: false }),
  signInWithGoogle: (idToken: string, rawNonce: string) => send<{ user: User }>('POST', '/auth/google', { body: { idToken, rawNonce }, authed: false }),
  startPasswordReset: (email: string) => send<{ ok: true; devCode?: string }>('POST', '/auth/password/reset/start', { body: { email }, authed: false }),
  finishPasswordReset: (email: string, code: string, newPassword: string) =>
    send<{ user: User }>('POST', '/auth/password/reset/finish', { body: { email, code, newPassword }, authed: false }),
  logout: () => send<{ ok: true }>('POST', '/auth/logout', { body: {}, authed: false }),

  // Me
  me: () => send<Me>('GET', '/me'),
  /** Sends back what the confirmation showed; the server answers BALANCE_CHANGED if it changed. */
  deleteAccount: (expected: { expectedBalanceCents: string; expectedItems: number }) =>
    send<{ ok: true; forfeitedCents: string; forfeitedItems: number }>('DELETE', '/me', { body: expected }),
  deletionPreview: () => send<DeletionPreview>('GET', '/me/deletion'),
  saveEligibility: (region: string, acceptTerms: boolean) => send<{ user: User }>('PUT', '/me/eligibility', { body: { region, acceptTerms } }),
  saveAddress: (a: { line1: string; line2: string | null; city: string; region: string; postalCode: string; recipientName?: string | null }) =>
    send<{ user: User }>('PUT', '/me/address', { body: a }),
  /** Legal name and birthday (YYYY-MM-DD), asked before the first ID check. Locked once verified. */
  updateProfile: (p: { legalFirstName: string; legalLastName: string; dateOfBirth: string }) => send<{ user: User }>('PUT', '/me/profile', { body: p }),
  acceptTerms: () => send<{ user: User }>('POST', '/me/terms', { body: {} }),
  completeOnboarding: () => send<{ user: User }>('POST', '/me/onboarding/complete', { body: {} }),
  setUsername: (username: string) => send<{ user: User }>('PUT', '/me/username', { body: { username } }),
  setCollectionPublic: (isPublic: boolean) => send<{ user: User }>('PUT', '/me/collection/visibility', { body: { public: isPublic } }),
  publicCollection: (username: string) => send<PublicCollection>('GET', `/users/${encodeURIComponent(username)}/collection`),
  report: (username: string, reason: ReportReason, note?: string) =>
    send<{ ok: true }>('POST', `/users/${encodeURIComponent(username)}/report`, { body: { reason, note } }),

  // Catalog
  categories: () => send<{ categories: CategoryManifest[] }>('GET', '/categories'),
  packs: () => send<{ packs: PackSummary[]; categories: CategoryManifest[]; features?: { vault?: boolean } }>('GET', '/packs'),
  pack: (id: string) => send<PackDetail>('GET', `/packs/${id}`),
  purchase: (packId: string, expectedPriceCents: string, idempotencyKey: string, volatility: Volatility = 'classic', expectedOddsVersion?: string | null) =>
    send<{ pull: PullView; balanceCents: string; replayed: boolean }>('POST', `/packs/${packId}/purchase`, {
      // Classic goes unsent: the same request as before volatility, so older servers accept it.
      // The odds version the player saw: the server refuses with ODDS_CHANGED if they moved since.
      body: {
        expectedPriceCents,
        ...(volatility === 'classic' ? {} : { volatility }),
        ...(expectedOddsVersion ? { expectedOddsVersion } : {}),
      },
      idempotencyKey,
    }),

  // Pulls
  pulls: (limit: number) => send<{ pulls: PullView[] }>('GET', `/pulls?limit=${limit}&include=pool`),
  pull: (id: string) => send<PullView>('GET', `/pulls/${id}`),
  sell: (pullId: string, expectedOfferCents: string, idempotencyKey: string) =>
    send<{ pull: PullView; balanceCents: string; soldForCents: string }>('POST', `/pulls/${pullId}/sell`, {
      body: { expectedOfferCents },
      idempotencyKey,
    }),
  keep: (pullId: string) => send<{ pull: PullView }>('POST', `/pulls/${pullId}/vault`, { body: {} }),
  vault: () => send<{ items: PullView[]; totalValueCents: string }>('GET', '/vault'),
  shipQuote: (pullId: string) => send<{ quote: ShipQuote }>('GET', `/pulls/${pullId}/ship-quote`),
  ship: (pullId: string, expectedFeeCents: string, idempotencyKey: string) =>
    send<{ shipment: Shipment; pull: PullView; balanceCents: string }>('POST', `/pulls/${pullId}/ship`, {
      body: { expectedFeeCents },
      idempotencyKey,
    }),
  shipments: () => send<{ shipments: Shipment[] }>('GET', '/shipments'),

  // Wallet
  wallet: () => send<Wallet>('GET', '/wallet'),
  deposit: (amountCents: string, idempotencyKey: string, method?: DepositMethod) =>
    send<{ deposit: Deposit; checkoutUrl: string | null; cardForm?: CardForm | null; usdc?: UsdcInstructions | null; balanceCents: string }>('POST', '/wallet/deposit', {
      body: method ? { amountCents, method } : { amountCents },
      idempotencyKey,
    }),
  /** Link a wallet, step 1 (signed in): a single-use code and the page that asks the wallet to sign. */
  startWalletLink: () => send<{ token: string; expiresAt: string; url: string }>('POST', '/wallet/linked-wallets/start', { body: {} }),
  /** Step 2 (the code is the authority): the exact message this wallet must sign. */
  walletLinkChallenge: (token: string, address: string) => send<{ message: string }>('POST', '/wallet/link/challenge', { body: { token, address } }),
  /** Step 3: the signature (base64). Links the wallet. */
  walletLinkComplete: (token: string, signature: string) => send<LinkedWallet>('POST', '/wallet/link/complete', { body: { token, signature } }),
  unlinkWallet: (address: string) => send<{ ok: true }>('DELETE', `/wallet/linked-wallets/${address}`),
  /** "I've sent it" from a linked wallet: the server reads the chain now; answers the balance. */
  checkUsdc: () => send<{ balanceCents: string }>('POST', '/wallet/usdc/check', { body: {} }),
  /** "I've sent it": the server reads the chain now; answers with the deposit as it stands. */
  checkDeposit: (id: string) => send<{ deposit: Deposit; balanceCents: string }>('POST', `/wallet/deposits/${id}/check`, { body: {} }),
  /** Where withdrawals go. Needs a recent sign-in (REAUTH_REQUIRED otherwise). */
  setPayoutDestination: (d: { method: 'usdc_solana'; address: string } | { method: 'bank' }) =>
    send<{ payoutDestination: { method: PayoutMethod; address: string | null } }>('PUT', '/me/payout-destination', { body: d }),
  /** Charge the card fields' single-use token for this deposit (NMI). A decline is a PAYMENT_DECLINED error. */
  payDeposit: (id: string, paymentToken: string, billing?: { cardholderName: string; billingZip: string }) =>
    send<{ deposit: Deposit; balanceCents: string }>('POST', `/wallet/deposits/${id}/pay`, { body: { paymentToken, ...billing } }),
  depositStatus: (id: string) => send<{ deposit: Deposit; balanceCents: string }>('GET', `/wallet/deposits/${id}`),
  withdraw: (amountCents: string, idempotencyKey: string) =>
    send<{ withdrawal: Withdrawal; balanceCents: string }>('POST', '/wallet/withdrawals', { body: { amountCents }, idempotencyKey }),
  /** ID check before the first withdrawal: the SSN's last four the first time, nothing after. */
  startIdentityCheck: (ssnLast4: string | null) => send<IdentitySession>('POST', '/me/identity/session', { body: ssnLast4 ? { ssnLast4 } : {} }),
  payoutAccount: async () => (await send<{ account: { label: string } | null }>('GET', '/me/payout-account')).account,
  /** Coinflow's hosted page for linking a bank account or debit card. */
  payoutAccountLinkURL: async () => (await send<{ url: string }>('POST', '/me/payout-account/link', { body: {} })).url,

  // Fairness
  setClientSeed: (clientSeed: string) => send<FairnessState>('POST', '/fairness/client-seed', { body: { clientSeed } }),
  rotateSeed: () =>
    send<{ revealed: { serverSeed: string; serverSeedHash: string; clientSeed: string; noncesUsed: number }; next: FairnessState }>(
      'POST',
      '/fairness/rotate',
      { body: {} },
    ),
};

export type { ItemCard };
