/**
 * HTTP client for apps/api. The session is an httpOnly cookie the API sets at sign-in: this code
 * never sees it. Every request says it's the web app (`X-Rip-Client: web`), which is what makes
 * the API answer sign-in with the cookie and send Whop's checkout back here.
 */
import { PARITY } from '../app/parity';
import { creator } from '../lib/creator';
import type {
  CategoryManifest,
  Volatility,
  Deposit,
  DepositCharge,
  FairnessState,
  BankDetails,
  PayoutAccount,
  PayoutOption,
  WithdrawalQuote,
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
  WalletActivityPage,
  Withdrawal,
  DeletionPreview,
  WantList,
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
/** A 5xx with nothing better to say: our side failed, not the player's connection (chaos-14). */
export const SERVER_MESSAGE = 'Something went wrong on our side. Try again.';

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

/** Called when the server refuses a write because another account is signed in now (another tab). */
let onAccountChanged: ((message: string) => void) | null = null;
export function setAccountChangedHandler(fn: ((message: string) => void) | null): void {
  onAccountChanged = fn;
}

/**
 * Whose page this is. Every signed-in write says so (`userId`), and the server refuses it when someone
 * else is signed in by then. A write that follows another (link a bank, then save it) passes the player
 * who started it: by then the page may be someone else's.
 */
let pageUser: string | null = null;
export function setPageUser(id: string | null): void {
  pageUser = id;
}

/** "scope-uuid", the shape RipModel uses. Reuse a key across retries until the server refuses. */
export function newIdempotencyKey(scope: string): string {
  return `${scope}-${uuid()}`;
}

/** Names one wallet charge, so its outcome can be asked for after a reload. */
export const newChargeId = (): string => uuid();

/** A random v4 UUID. iOS 15.0-15.3 Safari has no `crypto.randomUUID` (it came in 15.4). */
function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Whether this viewer's catalog is the one a signed-out visitor sees (GET /me says so). Then the
 * catalog is asked for without the cookie, and Cloudflare answers from its cache instead of the
 * API: a signed-in shelf costs the API nothing (2026-12-15, launch traffic). Unknown (first visit,
 * an older API) means with the cookie: an admin or a demo account must get their own catalog.
 * Kept across visits, so the first shelf of a returning player is cached too.
 */
const CATALOG_SHARED_KEY = 'rip.catalogShared';
let catalogShared = (() => {
  try {
    return localStorage.getItem(CATALOG_SHARED_KEY) === '1';
  } catch {
    return false;
  }
})();

/**
 * Until then (ms), the catalog goes with the cookie even when shared, which skips the edge's copy
 * (kept up to EDGE_KEEP_SECONDS, 60 s). Set when a purchase is refused because the pack moved
 * (price, odds, paused): "Back to pack" must show it as it is now, not the copy that was refused.
 */
let catalogFreshUntil = 0;
const EDGE_KEEP_MS = 60_000;
const PACK_MOVED = new Set(['PRICE_CHANGED', 'ODDS_CHANGED', 'PACK_UNAVAILABLE']);

/** How the catalog is asked for right now (app/early.ts checks the early copy was asked the same way). */
export const catalogIsShared = (): boolean => catalogShared;

/** From GET /me. True when it changed: the catalog then has to be asked for again. */
export function setCatalogShared(shared: boolean): boolean {
  if (shared === catalogShared) return false;
  catalogShared = shared;
  try {
    localStorage.setItem(CATALOG_SHARED_KEY, shared ? '1' : '0');
  } catch {
    // Private mode: this visit only.
  }
  return true;
}

/**
 * A read with no answer by then fails as a dropped connection (the query retries once), instead of
 * spinning forever. The catalog and /me answer from the edge or the database, so 15 s is already
 * far too long. Other reads can wait on Whop (the server gives each Whop call 20 s, and some reads
 * make two in a row: the withdrawal fee, where withdrawals go), so they get longer: cutting one off
 * early would say "Can't connect" while Whop was only slow, and ask it all again.
 */
export const READ_TIMEOUT_MS = 15_000;
export const SLOW_READ_TIMEOUT_MS = 45_000;
/** One try at signing out (it answers in a tenth of a second); confirmSignOut tries three times. */
export const LOGOUT_TIMEOUT_MS = 5_000;

interface SendOptions {
  /** The catalog (packs, a pack, categories): the same for every viewer whose catalog is shared. */
  catalog?: boolean;
  /** A read that isn't behind a query's own retry: asked once more when the API is busy or the connection drops. */
  retryBusy?: boolean;
  /** A read's own time limit (the catalog's is READ_TIMEOUT_MS, other reads' SLOW_READ_TIMEOUT_MS). */
  timeoutMs?: number;
  body?: unknown;
  idempotencyKey?: string;
  /** A write without a key that changes nothing the second time (keeping what is kept): tried again like a keyed one. */
  repeatable?: boolean;
  /** False for sign-in calls: a 401 there is a wrong password or code, not an expired session. */
  authed?: boolean;
  signal?: AbortSignal;
}

/**
 * A write the server answers from its own database (buy, sell, keep, ship): no answer by then is a dropped
 * connection. It used to wait for ever on one that never answered. Sent again it does nothing twice.
 */
const WRITE_TIMEOUT_MS = 20_000;

/** Retries for a keyed write the server was too busy for (or the network dropped). */
const BUSY_RETRIES = 2;
/** How long before retry `attempt` (0-based): doubling from 1 s, with jitter so a crowd doesn't retry in step. */
export const retryDelayMs = (attempt: number, random = Math.random()): number => (attempt + 1) * (1000 + random * 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A write with an idempotency key is safe to send again with the same key and body: the server
 * either does it once or replays what it already did. So when the API is busy (503) or the
 * connection drops, try again a moment later (with jitter, so a crowd doesn't retry in step)
 * before showing an error.
 */
async function send<T>(method: string, path: string, opts: SendOptions = {}): Promise<T> {
  if (method !== 'GET' && opts.authed !== false) {
    const body = opts.body as { userId?: string } | undefined;
    // Once, before any retry.
    opts = { ...opts, body: { ...body, userId: body?.userId ?? pageUser ?? undefined } };
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await sendOnce<T>(method, path, opts);
    } catch (err) {
      const busy = err instanceof ApiError && ((err.status === 503 && err.code !== 'MAINTENANCE') || err.code === 'NETWORK');
      const retries = opts.idempotencyKey || opts.repeatable ? BUSY_RETRIES : opts.retryBusy && method === 'GET' ? 1 : 0;
      if (!busy || attempt >= retries || opts.signal?.aborted) throw err;
      // 1-2 s, then 2-4 s: a busy server gets room to recover, not every write again within a
      // second (the server asks for 2-5 s; its Retry-After isn't readable across origins).
      await sleep(retryDelayMs(attempt));
    }
  }
}

async function sendOnce<T>(method: string, path: string, opts: SendOptions = {}): Promise<T> {
  // A read goes as a plain credentialed GET: no header of ours, so no CORS preflight (a round
  // trip before every new URL). The API decides nothing on X-Rip-Client for a read; every write
  // still says it. `cache: 'no-store'`: always a fresh answer from the API. Safari otherwise hands
  // a fetch an earlier response for the same URL (a preload made before sign-in), and /me said
  // "signed out" right after signing in (2026-12-13).
  const headers: Record<string, string> = method === 'GET' ? {} : { 'x-rip-client': 'web', accept: 'application/json' };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
  if (DEV_REGION) headers['x-dev-region'] = DEV_REGION;
  // Reads, and a write that asks for one: a write can be slow on purpose (a payout waits on
  // Whop), and giving up on one early would only hide whether it happened. Sign-out asks: it is
  // safe to try again, and with no limit one stalled request held "Signing out" for good.
  // AbortSignal.any is too new for older Safari.
  const timer = method === 'GET' || opts.timeoutMs !== undefined ? new AbortController() : null;
  let timedOut = false;
  const stop = () => timer?.abort();
  const timeout = timer
    ? setTimeout(() => {
        timedOut = true;
        timer.abort();
      }, opts.timeoutMs ?? (opts.catalog ? READ_TIMEOUT_MS : SLOW_READ_TIMEOUT_MS))
    : undefined;
  if (timer && opts.signal) {
    if (opts.signal.aborted) timer.abort();
    else opts.signal.addEventListener('abort', stop, { once: true });
  }
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: opts.catalog && catalogShared && Date.now() >= catalogFreshUntil ? 'omit' : 'include',
      cache: 'no-store',
      signal: timer?.signal ?? opts.signal,
    });
    text = await res.text();
  } catch (err) {
    if ((err as Error).name === 'AbortError' && !timedOut) throw err;
    throw new ApiError(0, 'NETWORK', NETWORK_MESSAGE);
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener('abort', stop);
  }
  let json: unknown = undefined;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(res.status, 'DECODING', res.status >= 500 ? SERVER_MESSAGE : 'Something went wrong. Try again.');
    }
  }
  if (!res.ok) {
    const e = (json as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | undefined)?.error;
    if (res.status === 401 && opts.authed !== false) onUnauthenticated?.();
    if (e?.code === 'TERMS_REQUIRED') onTermsRequired?.();
    if (e?.details?.accountChanged === true) onAccountChanged?.(e.message ?? '');
    const code = e?.code ?? 'INTERNAL';
    const message = code === 'INTERNAL' && res.status >= 500 ? SERVER_MESSAGE : (e?.message ?? 'Something went wrong. Try again.');
    throw new ApiError(res.status, code, message, e?.details ?? {});
  }
  return json as T;
}

export const api = {
  // Auth
  startEmailAuth: (email: string, password: string) =>
    send<{ ok: true; devCode?: string; user?: User }>('POST', '/auth/email/start', { body: { email, password }, authed: false }),
  /**
   * `password`: the one the code was asked for with; a new account's password is saved only when
   * it matches, and an existing account never gets one from a code (Forgot password adds it). Empty after a reload on the code step (it is never stored): the code still signs in.
   * `creator`, here and with Apple and Google (the calls that can create an account): whose link they came by.
   */
  verifyEmailAuth: (email: string, code: string, password: string) =>
    send<{ user: User }>('POST', '/auth/email/verify', { body: { email, code, password: password || undefined, creator: creator() }, authed: false }),
  signInWithApple: (body: { identityToken: string; rawNonce: string; authorizationCode: string; redirectUri: string; firstName?: string; lastName?: string }) =>
    send<{ user: User }>('POST', '/auth/apple', { body: { ...body, creator: creator() }, authed: false }),
  signInWithGoogle: (idToken: string, rawNonce: string) => send<{ user: User }>('POST', '/auth/google', { body: { idToken, rawNonce, creator: creator() }, authed: false }),
  startPasswordReset: (email: string) => send<{ ok: true; devCode?: string }>('POST', '/auth/password/reset/start', { body: { email }, authed: false }),
  finishPasswordReset: (email: string, code: string, newPassword: string) =>
    send<{ user: User }>('POST', '/auth/password/reset/finish', { body: { email, code, newPassword }, authed: false }),
  logout: () => send<{ ok: true }>('POST', '/auth/logout', { body: {}, authed: false, timeoutMs: LOGOUT_TIMEOUT_MS }),

  // Me
  /** Once more on a busy API: a failed first /me is the "can't connect" screen (launch traffic, 2026-12-15). */
  me: () => send<Me>('GET', '/me', { retryBusy: true, timeoutMs: READ_TIMEOUT_MS, /* The session model reads its 401 itself, in the order asked. */ authed: false }),
  /** Sends back what the confirmation showed; the server answers BALANCE_CHANGED if it changed. */
  deleteAccount: (expected: { expectedBalanceCents: string; expectedItems: number }) =>
    send<{ ok: true; forfeitedCents: string; forfeitedItems: number }>('DELETE', '/me', { body: expected }),
  deletionPreview: () => send<DeletionPreview>('GET', '/me/deletion'),
  saveEligibility: (region: string, acceptTerms: boolean) => send<{ user: User }>('PUT', '/me/eligibility', { body: { region, acceptTerms } }),
  saveAddress: (a: { line1: string; line2: string | null; city: string; region: string; postalCode: string; recipientName?: string | null; userId?: string }) =>
    send<{ user: User }>('PUT', '/me/address', { body: a }),
  /** Legal name and birthday (YYYY-MM-DD), asked before the first ID check. Locked once verified. */
  updateProfile: (p: { legalFirstName: string; legalLastName: string; dateOfBirth: string }) => send<{ user: User }>('PUT', '/me/profile', { body: p }),
  acceptTerms: () => send<{ user: User }>('POST', '/me/terms', { body: {} }),
  completeOnboarding: () => send<{ user: User }>('POST', '/me/onboarding/complete', { body: {} }),
  setUsername: (username: string) => send<{ user: User }>('PUT', '/me/username', { body: { username } }),
  setCollectionPublic: (isPublic: boolean, userId?: string) => send<{ user: User }>('PUT', '/me/collection/visibility', { body: { public: isPublic, userId } }),
  wants: () => send<WantList>('GET', '/me/wants', { timeoutMs: READ_TIMEOUT_MS }),
  /** Answers with the whole list as it now stands. The same change twice does nothing the second time. */
  changeWants: (change: { add?: string[]; remove?: string[]; userId?: string }) => send<WantList>('PUT', '/me/wants', { body: change, repeatable: true, timeoutMs: WRITE_TIMEOUT_MS }),
  publicCollection: (username: string) => send<PublicCollection>('GET', `/users/${encodeURIComponent(username)}/collection`),
  report: (username: string, reason: ReportReason, note?: string) =>
    send<{ ok: true }>('POST', `/users/${encodeURIComponent(username)}/report`, { body: { reason, note } }),

  // Catalog
  categories: () => send<{ categories: CategoryManifest[] }>('GET', '/categories', { catalog: true }),
  packs: () => send<{ packs: PackSummary[]; categories: CategoryManifest[]; features?: { vault?: boolean } }>('GET', '/packs', { catalog: true }),
  /** Its `fairness` is null when the catalog is shared (asked without the cookie): GET /me has the player's own. */
  pack: (id: string) => send<PackDetail>('GET', `/packs/${id}?odds=first`, { catalog: true }),
  /**
   * The same with every item's odds: most of a big pack's download, so its page asks for it second.
   * The edge keeps a copy per URL, up to 10 minutes old (deploy/src/edge-cache.ts), so the URL names the
   * offer wanted (offerKey; the API doesn't read it). The answer can still be another offer: check it.
   * `fresh`: past that copy too, with one from the last few seconds.
   */
  packWithAllOdds: (id: string, offer: string, fresh = false) =>
    send<PackDetail>('GET', `/packs/${id}?offer=${offer}${fresh ? `&at=${Math.floor(Date.now() / 10_000)}` : ''}`, { catalog: true }),
  /** `userId`: whose rip this is. Refused if someone else is signed in by now (another tab). */
  purchase: (packId: string, expectedPriceCents: string, idempotencyKey: string, volatility: Volatility = 'classic', expectedOddsVersion?: string | null, expectedOfferVersion?: string | null, userId?: string | null) =>
    send<{ pull: PullView; balanceCents: string; replayed: boolean }>('POST', `/packs/${packId}/purchase`, {
      // Classic goes unsent: the same request as before volatility, so older servers accept it.
      // The odds version the player saw: the server refuses with ODDS_CHANGED if they moved since.
      body: {
        expectedPriceCents,
        ...(volatility === 'classic' ? {} : { volatility }),
        ...(expectedOddsVersion ? { expectedOddsVersion } : {}),
        // The price, odds and item values the player saw: refused the same way if any of them moved.
        ...(expectedOfferVersion ? { expectedOfferVersion } : {}),
        ...(userId ? { userId } : {}),
      },
      idempotencyKey,
      timeoutMs: WRITE_TIMEOUT_MS,
    }).catch((err: unknown) => {
      if (err instanceof ApiError && PACK_MOVED.has(err.code)) catalogFreshUntil = Date.now() + EDGE_KEEP_MS;
      throw err;
    }),

  // Pulls
  pulls: (limit: number) => send<{ /** Whose. Absent from an API older than 2026-12-31. */ userId?: string; pulls: PullView[] }>('GET', `/pulls?limit=${limit}&include=pool`),
  pull: (id: string) => send<PullView>('GET', `/pulls/${id}`),
  sell: (pullId: string, expectedOfferCents: string, idempotencyKey: string) =>
    send<{ pull: PullView; balanceCents: string; soldForCents: string }>('POST', `/pulls/${pullId}/sell`, {
      body: { expectedOfferCents },
      idempotencyKey,
      timeoutMs: WRITE_TIMEOUT_MS,
    }),
  keep: (pullId: string) => send<{ pull: PullView }>('POST', `/pulls/${pullId}/vault`, { body: {}, repeatable: true, timeoutMs: WRITE_TIMEOUT_MS }),
  vault: () => send<{ items: PullView[]; totalValueCents: string }>('GET', '/vault'),
  shipQuote: (pullId: string) => send<{ quote: ShipQuote }>('GET', `/pulls/${pullId}/ship-quote`),
  ship: (pullId: string, expectedFeeCents: string, idempotencyKey: string) =>
    send<{ shipment: Shipment; pull: PullView; balanceCents: string }>('POST', `/pulls/${pullId}/ship`, {
      body: { expectedFeeCents },
      idempotencyKey,
      timeoutMs: WRITE_TIMEOUT_MS,
    }),
  shipments: () => send<{ shipments: Shipment[] }>('GET', '/shipments'),
  /** A page of them, newest first; `cursor` is the page before's `nextCursor` (null: that was the last). */
  shipmentsPage: (limit: number, cursor?: string) => send<{ shipments: Shipment[]; nextCursor?: string | null }>('GET', `/shipments?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`),

  // Wallet
  wallet: () => send<Wallet>('GET', '/wallet'),
  /** Activity older than the wallet's own page, from its `nextCursor`. */
  olderActivity: (cursor: string, limit: number) => send<WalletActivityPage>('GET', `/wallet/transactions?limit=${limit}&cursor=${cursor}`),
  /** A deposit and its Whop checkout: `checkoutId` is embedded on the page (`checkoutUrl` is the hosted page). */
  deposit: (amountCents: string, idempotencyKey: string, userId?: string) =>
    send<{ deposit: Deposit; checkoutUrl: string | null; checkoutId?: string | null; balanceCents: string }>('POST', '/wallet/deposit', {
      body: { amountCents, userId },
      idempotencyKey,
    }),
  /** `charge`: its latest Apple Pay / Google Pay charge. An API older than 2026-12-31 doesn't say. */
  depositStatus: (id: string) => send<{ deposit: Deposit; charge?: DepositCharge | null; balanceCents: string }>('GET', `/wallet/deposits/${id}`),
  /** Apple Pay / Google Pay: the total for this amount (plus the sales tax for the player’s address), priced before the tap opens the sheet. */
  depositQuote: (amountCents: string) =>
    send<{ quoteId: string; totalCents: string; accountId: string; environment: 'production' | 'sandbox' }>('POST', '/wallet/deposit/quote', { body: { amountCents } }),
  /** Charge the wallet sheet's token for this deposit at that quote; Whop's webhook credits it. */
  payDepositWithWallet: (depositId: string, quoteId: string, confirmationToken: string, chargeId: string) =>
    send<{ status: string; clientSecret: string | null }>('POST', `/wallet/deposits/${depositId}/apple-pay`, { body: { quoteId, confirmationToken, chargeId } }),
  /**
   * `userId`: whose withdrawal this is. Refused if someone else is signed in by now (another tab).
   * `asksName`: this page can ask about the name when the bank can't confirm it. `confirmsName`: the refused
   * withdrawal they answered that for. Only on their tap.
   */
  withdraw: (amountCents: string, idempotencyKey: string, userId?: string, confirmsName?: string) =>
    send<{ withdrawal: Withdrawal; balanceCents: string }>('POST', '/wallet/withdrawals', { body: { amountCents, userId, asksName: true, confirmsName }, idempotencyKey }),
  /** What a withdrawal of this much costs and what arrives (null: no bank saved, or payouts are manual). */
  withdrawalQuote: async (amountCents: string) =>
    (await send<{ quote: WithdrawalQuote | null }>('GET', `/wallet/withdrawals/quote?amountCents=${encodeURIComponent(amountCents)}`)).quote,
  /** Ask for the ID check before the first withdrawal (people check it; the answer is pending until then). */
  startIdentityCheck: (userId?: string) => send<IdentitySession>('POST', '/me/identity/session', { body: { userId } }),
  /**
   * The bank withdrawals go to, and whether saving one now needs a fresh sign-in first (asked before
   * the bank form, not after it). An API older than 2026-12-15 doesn't say: false.
   */
  payoutAccount: async () => {
    const r = await send<{ account: PayoutAccount | null; options?: PayoutOption[]; signInFirst?: boolean }>('GET', '/me/payout-account');
    return { account: r.account, options: r.options ?? (['bank'] as PayoutOption[]), signInFirst: r.signInFirst === true };
  },
  /** Save (or replace) the bank withdrawals go to. Needs a recent sign-in (REAUTH_REQUIRED otherwise). */
  saveBank: async (bank: BankDetails) => {
    const saved = await send<{ account: PayoutAccount }>('PUT', '/me/payout-account/bank', { body: bank });
    return saved.account;
  },
  /** A Plaid Link token: Plaid opens on this page with it (Whop's Plaid, for the player's own Whop account). */
  plaidLinkToken: async () => (await send<{ linkToken: string }>('POST', '/me/payout-account/plaid/token', { body: {} })).linkToken,
  /** Save the bank the player just linked in Plaid (Plaid's one-time public token). */
  savePlaid: async (publicToken: string, userId?: string) => (await send<{ account: PayoutAccount }>('PUT', '/me/payout-account/plaid', { body: { publicToken, userId } })).account,
  /** Manual payouts: where to send bank details (a mailto: link). */
  payoutAccountLinkURL: async () => (await send<{ url: string }>('POST', '/me/payout-account/link', { body: {} })).url,

  // Fairness
  /** `serverSeedHash`: the commitment on screen; a 409 means another pair is active now. */
  setClientSeed: (clientSeed: string, serverSeedHash?: string) =>
    send<FairnessState>('POST', '/fairness/client-seed', { body: { clientSeed, serverSeedHash } }),
  /** This device's automatic seed for a new pair: never replaces one the player's side already set. */
  setDeviceClientSeed: (clientSeed: string, serverSeedHash: string, userId?: string) =>
    send<FairnessState>('POST', '/fairness/client-seed', { body: { clientSeed, serverSeedHash, onlyIfServerPicked: true, userId } }),
  rotateSeed: () =>
    send<{ revealed: { serverSeed: string; serverSeedHash: string; clientSeed: string; noncesUsed: number }; next: FairnessState }>(
      'POST',
      '/fairness/rotate',
      { body: {} },
    ),
};

export type { ItemCard };
