/**
 * Whop: card / Apple Pay / Google Pay deposits through Whop's checkout (embedded in the web app),
 * and withdrawals: each user who cashes out gets a Whop subaccount under ours, passes Whop's ID
 * check, adds a bank account or Venmo on Whop's payout portal, and is paid by a transfer from our
 * balance into that subaccount followed by a payout from it.
 *
 * Docs: https://docs.whop.com (checkout configurations, payments, refunds, accounts, verifications,
 * account links, transfers, payouts, webhooks). Auth is a company API key as a Bearer token.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PaymentsProvider } from '@rip/core';
import type { Env } from './env';
import type { KycResult, PayoutsProvider } from './providers';

export type WhopEnv = 'sandbox' | 'production';

/** Every request and the webhooks are pinned to this API version, so payload shapes stay put. */
export const WHOP_API_VERSION = '2026-11-03';

export interface WhopConfig {
  env: WhopEnv;
  /** Company API key (Dashboard > Developer). */
  apiKey: string;
  /** Our business account, `biz_…`: deposits are paid to it and withdrawals are funded from it. */
  accountId: string;
  /** The web app's return page: 3-D Secure and Whop's hosted pages send the user back here. */
  returnUrl: string;
  fetch?: typeof fetch;
}

/** Null when the Whop keys aren't set (env validation requires them whenever a provider is `whop`). */
export function whopConfigFromEnv(env: Env): WhopConfig | null {
  if (!env.WHOP_API_KEY || !env.WHOP_ACCOUNT_ID || !env.WHOP_RETURN_URL_WEB) return null;
  return { env: env.WHOP_ENV, apiKey: env.WHOP_API_KEY, accountId: env.WHOP_ACCOUNT_ID, returnUrl: env.WHOP_RETURN_URL_WEB };
}

export const whopApiBase = (env: WhopEnv) => (env === 'production' ? 'https://api.whop.com/api/v1' : 'https://sandbox-api.whop.com/api/v1');

export class WhopError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    const msg = (body as { error?: { message?: string }; message?: string } | null)?.error?.message ?? (body as { message?: string } | null)?.message;
    super(`Whop error ${status}${msg ? `: ${msg}` : ''}`);
  }
}

type Method = 'GET' | 'POST';

function client(cfg: WhopConfig) {
  const doFetch = cfg.fetch ?? fetch;
  return async function call<T>(method: Method, path: string, opts: { body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${cfg.apiKey}`,
      accept: 'application/json',
      'api-version-date': WHOP_API_VERSION,
    };
    if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const res = await doFetch(`${whopApiBase(cfg.env)}${path}`, {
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
    if (!res.ok) throw new WhopError(res.status, json);
    return json as T;
  };
}

/** Integer cents as Whop's decimal dollars (2500n → 25). */
export const dollars = (cents: bigint): number => Number(cents) / 100;

/** Whop's exact decimal string ("25.00", "25.5", "25") as integer cents; null for anything else. */
export function centsFromDecimal(v: unknown): bigint | null {
  if (typeof v === 'number' && Number.isFinite(v)) v = v.toFixed(2);
  if (typeof v !== 'string') return null;
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(v.trim());
  if (!m) return null;
  return BigInt(m[1]!) * 100n + BigInt((m[2] ?? '').padEnd(2, '0'));
}

// ---------------------------------------------------------------------------
// Deposits
// ---------------------------------------------------------------------------

/** Card, Apple Pay and Google Pay only: bank debits clear days later and can be reversed. */
export const DEPOSIT_PAYMENT_METHODS = ['card', 'apple_pay', 'google_pay'];

/**
 * One checkout configuration per deposit, made with `Idempotency-Key: deposit:<id>`, so asking
 * again for an unpaid deposit returns the same checkout. The web app embeds it; the deposit is
 * credited only by the `payment.succeeded` webhook, matched on `metadata.depositId`.
 */
export function whopPayments(cfg: WhopConfig): PaymentsProvider {
  const call = client(cfg);
  return {
    name: 'whop',
    async createPayment({ depositId, userId, amount }) {
      const config = await call<{ id?: string; purchase_url?: string | null }>('POST', '/checkout_configurations', {
        idempotencyKey: `deposit:${depositId}`,
        body: {
          account_id: cfg.accountId,
          mode: 'payment',
          // Copied onto the payment and every webhook about it.
          metadata: { depositId, userId },
          redirect_url: cfg.returnUrl,
          payment_method_configuration: { enabled: DEPOSIT_PAYMENT_METHODS, disabled: [], include_platform_defaults: false },
          variant: {
            title: 'WildCard balance',
            description: 'Adds funds to your WildCard balance.',
            billing_type: 'one_time',
            release_method: 'buy_now',
            currency: 'usd',
            initial_price: dollars(amount),
          },
        },
      });
      if (!config.id) throw new Error('Whop returned no checkout configuration');
      return { providerRef: null, checkoutId: config.id, checkoutUrl: config.purchase_url ?? null, settled: false };
    },
    async refundPayment(paymentId, depositId) {
      // The idempotency key stops a repeated webhook refunding twice; the read skips one already refunded.
      const path = `/payments/${encodeURIComponent(paymentId)}`;
      const payment = await call<{ refunded_amount?: { amount?: string } | null }>('GET', path);
      if ((centsFromDecimal(payment.refunded_amount?.amount) ?? 0n) > 0n) return;
      await call('POST', `${path}/refund`, { idempotencyKey: `refund:${paymentId}`, body: { metadata: { depositId, reason: 'not credited' } } });
    },
  };
}

// ---------------------------------------------------------------------------
// Webhooks (Standard Webhooks)
// ---------------------------------------------------------------------------

/**
 * Whop signs `${webhook-id}.${webhook-timestamp}.${rawBody}` with HMAC-SHA256 and sends
 * `webhook-signature: v1,<base64>` (several, space-separated, while a secret rotates). The key is
 * the `ws_…` secret exactly as the dashboard shows it; a standard `whsec_<base64>` secret is
 * decoded first. Two endpoints (our account, and our subaccounts) have different secrets, so any
 * of `secrets` may match. Stale timestamps (over 5 minutes) are refused against replays.
 */
export function verifyWhopWebhook(
  rawBody: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  secrets: string[],
  nowSec = Date.now() / 1000,
  toleranceSec = 300,
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(nowSec - Number(timestamp)) > toleranceSec) return false;
  const given = signature
    .split(' ')
    .map((s) => s.trim())
    .filter((s) => s.startsWith('v1,'))
    .map((s) => Buffer.from(s.slice(3), 'base64'));
  if (!given.length) return false;
  const signed = `${id}.${timestamp}.${rawBody}`;
  return secrets.some((secret) => {
    const key = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8');
    const expected = createHmac('sha256', key).update(signed).digest();
    return given.some((g) => g.length === expected.length && timingSafeEqual(g, expected));
  });
}

/** The webhook envelope, and the parts of `data` we read. Everything is optional: never trust the shape. */
export interface WhopEvent {
  id?: string;
  type?: string;
  /** The account the event belongs to: ours, or a user's subaccount. Older pins call it `company_id`. */
  account_id?: string | null;
  company_id?: string | null;
  data?: {
    id?: string;
    status?: string;
    currency?: string;
    metadata?: Record<string, unknown> | null;
    subtotal?: { amount?: string; currency?: string } | null;
    failure_message?: string | null;
    decline_code?: string | null;
    /** Refunds and disputes: the payment they're about. */
    payment?: { id?: string } | null;
    payment_id?: string | null;
    amount?: number | string;
    auto_refunded?: boolean;
    category?: string | null;
    evidence_due_at?: string | null;
    failure?: { code?: string; message?: string } | null;
    failure_reason?: string | null;
    account_ids?: string[];
  };
}

// ---------------------------------------------------------------------------
// Withdrawals: subaccount, ID check, payout method, payout
// ---------------------------------------------------------------------------

/** Where a user's Whop subaccount id is kept (users.payout_provider_account_id). */
export interface PayoutAccountStore {
  get(userId: string): Promise<string | null>;
  set(userId: string, accountId: string): Promise<void>;
}

type Verification = { id?: string; kind?: string; status?: string; session_url?: string | null };

function kycFrom(v: Verification | undefined): KycResult {
  if (v?.status === 'approved') return { status: 'verified', url: null };
  if (v?.status === 'rejected') return { status: 'rejected', url: null };
  return { status: 'pending', url: v?.session_url ?? null };
}

type PayoutMethod = {
  id?: string;
  is_default?: boolean;
  status?: string;
  type?: string;
  institution_name?: string | null;
  nickname?: string | null;
  account_reference?: string | null;
};

export function whopPayouts(cfg: WhopConfig, store: PayoutAccountStore): PayoutsProvider {
  const call = client(cfg);

  const accountFor = async (userId: string): Promise<string> => {
    const id = await store.get(userId);
    if (!id) throw new Error(`User ${userId} has no Whop payout account yet (the ID check makes one)`);
    return id;
  };

  const latestIndividual = async (accountId: string): Promise<Verification | undefined> => {
    const { data } = await call<{ data?: Verification[] }>('GET', `/verifications?account_id=${encodeURIComponent(accountId)}&order=updated_at&direction=desc`);
    return (data ?? []).find((v) => (v.kind ?? 'individual') === 'individual');
  };

  return {
    name: 'whop',

    async verifyIdentity(info) {
      let accountId = await store.get(info.userId);
      if (!accountId) {
        // Retrying with the same email and external_id returns the existing subaccount.
        const account = await call<{ id?: string }>('POST', '/accounts', {
          idempotencyKey: `account:${info.userId}`,
          body: {
            email: info.email,
            external_id: info.userId,
            title: `${info.firstName} ${info.lastName}`.trim(),
            country: info.address.country || 'US',
            send_customer_emails: false,
          },
        });
        if (!account.id) throw new Error('Whop returned no account');
        accountId = account.id;
        await store.set(info.userId, accountId);
      }
      const current = await latestIndividual(accountId);
      if (current && (current.status === 'approved' || current.status === 'rejected')) return kycFrom(current);
      // Starts the hosted ID check, or returns the one already open; the fields prefill it.
      const started = await call<Verification>('POST', `/verifications?account_id=${encodeURIComponent(accountId)}`, {
        body: {
          kind: 'individual',
          first_name: info.firstName,
          last_name: info.lastName,
          date_of_birth: info.dateOfBirth,
          country: info.address.country || 'US',
          address: {
            line1: info.address.line1,
            city: info.address.city,
            state: info.address.region,
            postal_code: info.address.postalCode,
            country: info.address.country || 'US',
          },
        },
      });
      return kycFrom(started);
    },

    async identityStatus(userId) {
      const accountId = await store.get(userId);
      if (!accountId) return null;
      return kycFrom(await latestIndividual(accountId)).status;
    },

    async payoutAccountLinkUrl(userId) {
      const link = await call<{ url?: string }>('POST', '/account_links', {
        body: { account_id: await accountFor(userId), use_case: 'payouts_portal', return_url: cfg.returnUrl, refresh_url: cfg.returnUrl },
      });
      if (!link.url) throw new Error('Whop returned no payout portal link');
      return link.url;
    },

    async payoutAccount(userId) {
      const accountId = await store.get(userId);
      if (!accountId) return null;
      const { data } = await call<{ data?: PayoutMethod[] }>('GET', `/payouts/methods?account_id=${encodeURIComponent(accountId)}`);
      const usable = (data ?? []).filter((m) => m.id && m.type !== 'whop_card' && m.status !== 'broken');
      const method = usable.find((m) => m.is_default) ?? usable[0];
      if (!method) return null;
      const name = method.institution_name ?? method.nickname ?? 'Bank';
      return { token: method.id!, label: method.account_reference ? `${name} ${method.account_reference}` : name, speed: 'standard' };
    },

    async sendPayout({ withdrawalId, userId, amount, account }) {
      const accountId = await accountFor(userId);
      const metadata = { withdrawalId, userId };
      // 1. Our balance → the user's subaccount. Keyed by withdrawal, so a re-run can't move it twice.
      const transfer = await call<{ id?: string; failed_at?: string | null; failure_reason?: string | null }>('POST', '/transfers', {
        idempotencyKey: `withdrawal:${withdrawalId}`,
        body: {
          type: 'balance',
          amount: dollars(amount),
          currency: 'usd',
          origin_id: cfg.accountId,
          destination_id: accountId,
          idempotence_key: `withdrawal:${withdrawalId}`,
          metadata,
          notes: 'WildCard withdrawal',
        },
      });
      if (transfer.failed_at) throw new Error(`Whop transfer failed: ${transfer.failure_reason ?? 'unknown reason'}`);
      // 2. Subaccount → the user's bank. The user bears the payout fee (Whop takes it from the amount).
      const payout = { account_id: accountId, payout_method_id: account.token, amount: dollars(amount), currency: 'usd', speed: 'standard' as const };
      const quote = await call<{ quote_token?: string }>('POST', '/payouts/quotes', { body: { ...payout, platform_covers_fees: false } });
      if (!quote.quote_token) throw new Error('Whop returned no payout quote');
      const paid = await call<{ id?: string; status?: string }>('POST', '/payouts', {
        idempotencyKey: `withdrawal:${withdrawalId}:payout`,
        body: { ...payout, quote_token: quote.quote_token, platform_covers_fees: false, metadata, notes: 'WildCard withdrawal' },
      });
      if (!paid.id) throw new Error('Whop returned no payout');
      if (paid.status === 'failed' || paid.status === 'denied' || paid.status === 'canceled') {
        throw new Error(`Whop payout ${paid.id} is ${paid.status}; the money is in the user's Whop subaccount`);
      }
      return { reference: `whop:${paid.id}` };
    },
  };
}
