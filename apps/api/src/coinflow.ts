/**
 * Coinflow: card / Apple Pay deposits through Coinflow's hosted checkout, and (when withdrawals open)
 * ID checks, bank linking and payouts to users from the Coinflow balance.
 *
 * Docs: https://docs.coinflow.cash (checkout link, webhooks, withdraw/KYC, delegated payouts).
 * Auth is the raw API key in `Authorization` (no "Bearer"); the user is our users.id in
 * `x-coinflow-auth-user-id`, so the same id ties together a user's payments, KYC and payouts.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError, type Cents, type ClientKind, type PaymentsProvider } from '@rip/core';
import type { Env } from './env';

export type CoinflowEnv = 'sandbox' | 'production';

export interface CoinflowConfig {
  env: CoinflowEnv;
  /** Merchant dashboard > API keys. */
  apiKey: string;
  merchantId: string;
  /**
   * Where Coinflow sends the user after paying, verifying their ID or linking a bank: the iOS
   * app's URL scheme, and the web app's return page. Both must be allow-listed in the merchant dashboard.
   */
  returnUrls: Record<ClientKind, string>;
  /** Support address shown on the checkout. */
  supportEmail?: string;
  /** Development: swap a loopback/private client IP for this machine's public one (see below). */
  resolveLocalIp?: boolean;
  fetch?: typeof fetch;
}

/** Null when the Coinflow keys aren't set (env validation requires them whenever a provider is `coinflow`). */
export function coinflowConfigFromEnv(env: Env): CoinflowConfig | null {
  if (!env.COINFLOW_API_KEY || !env.COINFLOW_MERCHANT_ID) return null;
  return {
    env: env.COINFLOW_ENV,
    apiKey: env.COINFLOW_API_KEY,
    merchantId: env.COINFLOW_MERCHANT_ID,
    // No web return URL means no web origins are allowed (loadEnv), so web clients can't get here.
    returnUrls: { app: env.COINFLOW_RETURN_URL, web: env.COINFLOW_RETURN_URL_WEB ?? env.COINFLOW_RETURN_URL },
    supportEmail: env.SUPPORT_EMAIL,
    resolveLocalIp: env.NODE_ENV !== 'production',
  };
}

export const coinflowApiBase = (env: CoinflowEnv) => (env === 'production' ? 'https://api.coinflow.cash/api' : 'https://api-sandbox.coinflow.cash/api');
export const coinflowUiBase = (env: CoinflowEnv) => (env === 'production' ? 'https://coinflow.cash' : 'https://sandbox.coinflow.cash');

export class CoinflowError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    const msg = (body as { message?: string } | null)?.message;
    super(`Coinflow error ${status}${msg ? `: ${msg}` : ''}`);
  }
}

function client(cfg: CoinflowConfig) {
  const doFetch = cfg.fetch ?? fetch;
  return async function call<T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    opts: { userId?: string; body?: unknown; ok?: number[] } = {},
  ): Promise<{ status: number; json: T }> {
    const headers: Record<string, string> = { authorization: cfg.apiKey, accept: 'application/json' };
    if (opts.userId) {
      headers['x-coinflow-auth-user-id'] = opts.userId;
      headers['x-coinflow-auth-merchant-id'] = cfg.merchantId;
    }
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const res = await doFetch(`${coinflowApiBase(cfg.env)}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { message: text.slice(0, 200) };
    }
    if (!res.ok && !(opts.ok ?? []).includes(res.status)) throw new CoinflowError(res.status, json);
    return { status: res.status, json: json as T };
  };
}

// ---------------------------------------------------------------------------
// Deposits
// ---------------------------------------------------------------------------

/**
 * A checkout link per deposit. The app opens it in a web view; Coinflow's `Settled` webhook credits
 * the deposit. The link carries `idempotencyKey = deposit:<id>`, so however many links a deposit
 * gets (each retry makes a fresh one), Coinflow takes the money for it at most once.
 */
export function coinflowPayments(cfg: CoinflowConfig): PaymentsProvider {
  const call = client(cfg);
  const publicIp = devPublicIp(cfg);
  return {
    name: 'coinflow',
    async createPayment({ depositId, userId, amount, payer, client = 'app' }) {
      const ip = await publicIp(payer.ip);
      const { json } = await call<{ link?: string }>('POST', '/checkout/link', {
        userId,
        body: {
          subtotal: { cents: Number(amount), currency: 'USD' },
          email: payer.email ?? undefined,
          supportEmail: cfg.supportEmail,
          customerInfo:
            payer.firstName && payer.lastName
              ? {
                  firstName: payer.firstName,
                  lastName: payer.lastName,
                  email: payer.email ?? undefined,
                  ...(payer.address
                    ? { address: payer.address.line1, city: payer.address.city, state: payer.address.region, zip: payer.address.postalCode, country: payer.address.country }
                    : {}),
                  ip,
                }
              : undefined,
          // Values must be strings; they come back on every purchase webhook.
          webhookInfo: { depositId, userId },
          chargebackProtectionData: [{ productName: 'WildCard balance top-up', productType: 'topUp', quantity: 1, rawProductData: { depositId } }],
          idempotencyKey: `deposit:${depositId}`,
          expiresIn: { minutes: 30 },
          standaloneLinkConfig: { callbackUrl: cfg.returnUrls[client], endUserDeviceIpAddress: ip },
        },
      });
      if (!json.link) throw new Error('Coinflow returned no checkout link');
      return { providerRef: null, checkoutUrl: json.link, settled: false };
    },
    async refundPayment(paymentId: string) {
      // No idempotency key on refunds, and webhooks repeat: skip a payment that's already refunded.
      const path = `/merchant/payments/${encodeURIComponent(paymentId)}`;
      const { json } = await call<{ refundInfo?: { count?: number }; cardInfo?: { status?: string } }>('GET', path);
      if ((json.refundInfo?.count ?? 0) > 0 || json.cardInfo?.status === 'REFUNDED') return null;
      const { json: done } = await call<{ refundId?: string; id?: string }>('PUT', `${path}/refund`, { body: { refundReason: 'userCancellation' } });
      return { kind: 'refund', refundId: done?.refundId ?? done?.id ?? `${paymentId}:refund`, amountCents: null };
    },
  };
}

/**
 * Checkout links only open from the IP they were made for. In development the app reaches the API
 * over localhost, so the API sees 127.0.0.1 while the web view reaches Coinflow from this machine's
 * public address: look that up once (ipify; nothing about the user is sent).
 */
function devPublicIp(cfg: CoinflowConfig): (ip: string) => Promise<string> {
  let cached: Promise<string> | null = null;
  return async (ip) => {
    if (!cfg.resolveLocalIp || !isPrivateIp(ip)) return ip;
    cached ??= (cfg.fetch ?? fetch)('https://api.ipify.org')
      .then((r) => r.text())
      .then((t) => t.trim())
      .catch(() => {
        cached = null;
        return ip;
      });
    return cached;
  };
}

export function isPrivateIp(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/, '');
  return (
    v4 === '127.0.0.1' ||
    ip === '::1' ||
    /^10\./.test(v4) ||
    /^192\.168\./.test(v4) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(v4) ||
    /^169\.254\./.test(v4) ||
    /^f[cd][0-9a-f]{2}:/i.test(ip) ||
    /^fe80:/i.test(ip)
  );
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

/**
 * Coinflow signs webhooks with the dashboard's Webhook Validation Key in one of two ways:
 * `Coinflow-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "t.rawBody">`, or the key itself as the
 * `Authorization` header. Either passes.
 */
export function verifyCoinflowWebhook(
  rawBody: string,
  headers: { signature?: string; authorization?: string },
  validationKey: string,
  nowSec = Date.now() / 1000,
  toleranceSec = 300,
): boolean {
  if (headers.signature) {
    const parts = Object.fromEntries(
      headers.signature.split(',').map((kv) => {
        const i = kv.indexOf('=');
        return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
      }),
    );
    const t = Number(parts.t);
    const v1 = parts.v1 ?? '';
    if (!t || !/^[0-9a-f]+$/i.test(v1) || Math.abs(nowSec - t) > toleranceSec) return false;
    return safeEqual(Buffer.from(createHmac('sha256', validationKey).update(`${t}.${rawBody}`).digest('hex'), 'hex'), Buffer.from(v1, 'hex'));
  }
  if (headers.authorization) return safeEqual(Buffer.from(headers.authorization, 'utf8'), Buffer.from(validationKey, 'utf8'));
  return false;
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/** The parts of a Coinflow webhook body we read. Everything is optional: never trust the shape. */
export interface CoinflowEvent {
  eventType?: string;
  category?: string;
  created?: string;
  data?: {
    id?: string;
    paymentId?: string;
    refundId?: string;
    webhookInfo?: Record<string, unknown> | null;
    subtotal?: { cents?: number; currency?: string };
    total?: { cents?: number; currency?: string };
    totals?: { subtotal?: { cents?: number; currency?: string } };
    customerId?: string;
    declineCode?: string;
    declineDescription?: string;
    chargebackId?: string;
    reasonCode?: string;
    reasonDescription?: string;
    respondByDate?: string;
    /** KYC and Withdraw events: our user id. */
    wallet?: string;
    idempotencyKey?: string;
    signature?: string;
    reason?: string;
  };
}

// ---------------------------------------------------------------------------
// Withdrawals: ID check, payout account, payout
// ---------------------------------------------------------------------------

export type KycResult = { status: 'verified' | 'pending' | 'rejected'; url: string | null };

export interface PayoutAccount {
  token: string;
  /** e.g. "Chase ••••1234" */
  label: string;
  speed: 'standard' | 'card';
}

export interface IdentityInfo {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
  address: { line1: string; city: string; region: string; postalCode: string; country: string };
  /** Last four of the SSN; needed the first time only. */
  ssnLast4: string | null;
  /** Where the ID page sends the user back. Default: the iOS app. */
  client?: ClientKind;
}

/** ID verification before the first withdrawal, plus where and how payouts are sent. */
export interface PayoutsProvider {
  readonly name: string;
  /** Start or re-check the ID check. `url` is a page the user still has to finish (ID + selfie). */
  verifyIdentity(info: IdentityInfo): Promise<KycResult>;
  /** A hosted page where the user links a bank account or debit card. */
  payoutAccountLinkUrl(userId: string, client?: ClientKind): Promise<string>;
  payoutAccount(userId: string): Promise<PayoutAccount | null>;
  /** Send money from our balance to the user's linked account. Idempotent per withdrawal. */
  sendPayout(p: { withdrawalId: string; userId: string; amount: Cents; account: PayoutAccount }): Promise<{ reference: string }>;
}

/** Verifies everyone and "pays" instantly. Dev and test only. */
export const fakePayouts: PayoutsProvider = {
  name: 'fake',
  async verifyIdentity() {
    return { status: 'verified', url: null };
  },
  async payoutAccountLinkUrl() {
    return 'https://example.com/fake-bank-link';
  },
  async payoutAccount() {
    return { token: 'fake_bank', label: 'Test bank ••••0000', speed: 'standard' };
  },
  async sendPayout({ withdrawalId }) {
    return { reference: `fake:${withdrawalId}` };
  },
};

type Verification = { status?: string; rejectionReasons?: string[] };
type WithdrawerResponse = {
  withdrawer?: {
    verification?: Verification;
    bankAccounts?: { token?: string; alias?: string; last4?: string; isDeleted?: boolean }[];
    cards?: { token?: string; last4?: string; type?: string; isDeleted?: boolean }[];
  };
  verification?: Verification;
  verificationLink?: string;
};

function kycFrom(res: { status: number; json: WithdrawerResponse }): KycResult {
  const status = res.json.withdrawer?.verification?.status ?? res.json.verification?.status;
  const url = res.status === 451 ? (res.json.verificationLink ?? null) : null;
  if (status === 'approved') return { status: 'verified', url: null };
  if (status === 'rejected' || status === 'expired') return { status: 'rejected', url: null };
  return { status: 'pending', url };
}

export function coinflowPayouts(cfg: CoinflowConfig): PayoutsProvider {
  const call = client(cfg);
  const withdrawer = (userId: string, client: ClientKind) =>
    call<WithdrawerResponse>('GET', `/withdraw?redirectLink=${encodeURIComponent(cfg.returnUrls[client])}`, { userId, ok: [451] });
  return {
    name: 'coinflow',
    async verifyIdentity(info) {
      if (!info.ssnLast4) {
        // Already registered: re-read where the check stands (and the link, if it still needs the user).
        try {
          return kycFrom(await withdrawer(info.userId, info.client ?? 'app'));
        } catch (err) {
          if (err instanceof CoinflowError && (err.status === 404 || err.status === 400)) {
            throw new DomainError('VALIDATION', 'Enter the last four digits of your SSN', { field: 'ssnLast4' });
          }
          throw err;
        }
      }
      const res = await call<WithdrawerResponse>('POST', '/withdraw/kyc', {
        userId: info.userId,
        ok: [451, 409],
        body: {
          merchantId: cfg.merchantId,
          redirectLink: cfg.returnUrls[info.client ?? 'app'],
          info: {
            email: info.email,
            firstName: info.firstName,
            surName: info.lastName,
            physicalAddress: info.address.line1,
            city: info.address.city,
            state: info.address.region,
            zip: info.address.postalCode,
            country: info.address.country,
            dob: info.dateOfBirth.replaceAll('-', ''),
            ssn: info.ssnLast4,
          },
        },
      });
      return res.status === 409 ? kycFrom(await withdrawer(info.userId, info.client ?? 'app')) : kycFrom(res);
    },
    async payoutAccountLinkUrl(userId, client = 'app') {
      const { json } = await call<{ key?: string }>('GET', '/auth/session-key', { userId });
      if (!json.key) throw new Error('Coinflow returned no session key');
      const q = new URLSearchParams({ sessionKey: json.key, bankAccountLinkRedirect: cfg.returnUrls[client], allowedWithdrawSpeeds: 'standard,same_day,card' });
      // "/solana/" is Coinflow's routing segment, required even for bank payouts.
      return `${coinflowUiBase(cfg.env)}/solana/withdraw/${encodeURIComponent(cfg.merchantId)}?${q}`;
    },
    async payoutAccount(userId) {
      const res = await withdrawer(userId, 'app').catch((err: unknown) => {
        if (err instanceof CoinflowError && err.status === 404) return null;
        throw err;
      });
      if (!res || res.status !== 200) return null;
      const bank = res.json.withdrawer?.bankAccounts?.find((b) => b.token && !b.isDeleted);
      if (bank) return { token: bank.token!, label: `${bank.alias ?? 'Bank'} ••••${bank.last4 ?? ''}`, speed: 'standard' };
      const card = res.json.withdrawer?.cards?.find((c) => c.token && !c.isDeleted);
      if (card) return { token: card.token!, label: `${card.type ?? 'Card'} ••••${card.last4 ?? ''}`, speed: 'card' };
      return null;
    },
    async sendPayout({ withdrawalId, userId, amount, account }) {
      const body = {
        speed: account.speed,
        userId,
        idempotencyKey: `withdrawal:${withdrawalId}`,
        account: account.token,
        amount: { cents: Number(amount), currency: 'USD' },
        waitForConfirmation: false,
      };
      // 503 means "retry immediately"; the idempotency key makes that safe.
      for (let attempt = 0; ; attempt++) {
        try {
          const { json } = await call<{ signature?: string; effectiveSpeed?: string }>('POST', '/merchant/withdraws/payout/delegated', { body });
          return { reference: `coinflow:${json.signature ?? withdrawalId}${json.effectiveSpeed ? `:${json.effectiveSpeed}` : ''}` };
        } catch (err) {
          if (err instanceof CoinflowError && err.status === 503 && attempt < 2) continue;
          throw err;
        }
      }
    },
  };
}
