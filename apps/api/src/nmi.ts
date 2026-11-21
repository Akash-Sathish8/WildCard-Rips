/**
 * NMI: card deposits through a merchant account on the NMI gateway (what PayKings provides).
 *
 * The web app shows NMI's card fields (Collect.js) inside the Add funds sheet; they hand back a
 * single-use payment token. POST /wallet/deposits/:id/pay charges that token here with the
 * Payment API (`transact.php`, type=sale) and the deposit is credited from the answer. NMI's
 * webhook (`transaction.sale.success`) credits it too if the answer was lost, and reports refunds
 * and chargebacks.
 *
 * Docs: https://docs.nmi.com (Collect.js, Payment API, Query API, webhooks). Auth is the private
 * security key in the form body. NMI has no idempotency key, so a charge first asks the Query API
 * whether this deposit (orderid = deposit id) already has a successful sale.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CardForm, Cents, PaymentsProvider, TokenCharge } from '@rip/core';
import type { Env } from './env';

export interface NmiConfig {
  /** Gateway origin, e.g. https://secure.nmi.com (a reseller's white-label host works the same). */
  gatewayUrl: string;
  /** Private security key (Merchant Portal > Settings > Security Keys). Server only. */
  securityKey: string;
  /** Public tokenization key for Collect.js. Safe in the browser. */
  tokenizationKey: string;
  fetch?: typeof fetch;
}

/** Null when the NMI keys aren't set (env validation requires them whenever PAYMENTS_PROVIDER=nmi). */
export function nmiConfigFromEnv(env: Env): NmiConfig | null {
  if (!env.NMI_SECURITY_KEY || !env.NMI_TOKENIZATION_KEY) return null;
  return { gatewayUrl: env.NMI_GATEWAY_URL.replace(/\/+$/, ''), securityKey: env.NMI_SECURITY_KEY, tokenizationKey: env.NMI_TOKENIZATION_KEY };
}

export class NmiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(`NMI error ${status}: ${message}`);
  }
}

/** Integer cents as NMI's `x.xx` amount. */
export const nmiAmount = (cents: bigint): string => `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;

/** NMI's decimal amount ("25.00", "25.5", 25) as integer cents; null for anything else. */
export function centsFromAmount(v: unknown): bigint | null {
  if (typeof v === 'number' && Number.isFinite(v)) v = v.toFixed(2);
  if (typeof v !== 'string') return null;
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(v.trim());
  if (!m) return null;
  return BigInt(m[1]!) * 100n + BigInt((m[2] ?? '').padEnd(2, '0'));
}

type Form = Record<string, string | undefined | null>;

function client(cfg: NmiConfig) {
  const doFetch = cfg.fetch ?? fetch;
  return async function post(path: '/api/transact.php' | '/api/query.php', form: Form): Promise<string> {
    const body = new URLSearchParams();
    body.set('security_key', cfg.securityKey);
    for (const [k, v] of Object.entries(form)) if (v !== undefined && v !== null && v !== '') body.set(k, v);
    const res = await doFetch(`${cfg.gatewayUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: '*/*' },
      body: body.toString(),
    });
    const text = await res.text();
    if (!res.ok) throw new NmiError(res.status, text.slice(0, 200));
    return text;
  };
}

/** The Payment API's answer: `response=1&responsetext=SUCCESS&transactionid=…`. */
export interface NmiResult {
  /** 1 approved, 2 declined, 3 error. */
  response: string;
  responsetext: string;
  transactionid: string;
  response_code: string;
  orderid: string;
}

export function parseNmiResult(text: string): NmiResult {
  const q = new URLSearchParams(text.trim());
  return {
    response: q.get('response') ?? '',
    responsetext: q.get('responsetext') ?? '',
    transactionid: q.get('transactionid') ?? '',
    response_code: q.get('response_code') ?? '',
    orderid: q.get('orderid') ?? '',
  };
}

/** The successful sale the Query API reports for an order id, if any. */
export interface QueriedSale {
  transactionId: string;
  amountCents: Cents;
  condition: string;
}

const tag = (xml: string, name: string): string | null => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? m[1]!.trim() : null;
};
const blocks = (xml: string, name: string): string[] => [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => m[1]!);

/** Conditions of a sale that went through (not failed, voided or abandoned). */
const PAID_CONDITIONS = new Set(['pending', 'pendingsettlement', 'in_progress', 'complete']);

/** A refund on the order, and the sale it refunds when NMI says (null: unknown). */
export interface QueriedRefund {
  amountCents: Cents;
  originalTransactionId: string | null;
}

/** What the Query API says about one order (= one deposit): its successful sales and its refunds. */
export function orderFromQuery(xml: string): { sales: QueriedSale[]; refundedCents: Cents; refunds: QueriedRefund[] } {
  const sales: QueriedSale[] = [];
  const refunds: QueriedRefund[] = [];
  for (const t of blocks(xml, 'transaction')) {
    const condition = (tag(t, 'condition') ?? '').toLowerCase();
    const id = tag(t, 'transaction_id');
    const original = tag(t, 'original_transaction_id') || null;
    const actions = blocks(t, 'action');
    const hasSale = actions.some((a) => tag(a, 'action_type') === 'sale');
    for (const a of actions) {
      if (tag(a, 'success') !== '1') continue;
      const type = tag(a, 'action_type');
      // Refunds are usually transactions of their own (negative amount) pointing at the sale.
      const cents = centsFromAmount((tag(a, 'amount') ?? '').replace(/^-/, ''));
      if (cents === null) continue;
      if (type === 'refund' || type === 'credit') {
        refunds.push({ amountCents: cents, originalTransactionId: original && original !== id ? original : hasSale ? id : null });
      } else if (type === 'sale' && id && PAID_CONDITIONS.has(condition)) sales.push({ transactionId: id, amountCents: cents, condition });
    }
  }
  return { sales, refundedCents: refunds.reduce((sum, r) => sum + r.amountCents, 0n), refunds };
}

/**
 * The order's sales not voided or refunded. A refund counts against the sale it names; one that
 * names none (older answers) is set against the sales in order.
 */
export function unrefundedSales(xml: string): QueriedSale[] {
  const { sales, refunds } = orderFromQuery(xml);
  const left = new Map(sales.map((s) => [s.transactionId, s.amountCents]));
  let unmatched = 0n;
  for (const r of refunds) {
    const target = r.originalTransactionId ? left.get(r.originalTransactionId) : undefined;
    if (target === undefined) unmatched += r.amountCents;
    else left.set(r.originalTransactionId!, target - r.amountCents);
  }
  const out: QueriedSale[] = [];
  for (const sale of sales) {
    const remaining = left.get(sale.transactionId)!;
    if (remaining <= 0n) continue;
    if (unmatched >= remaining) unmatched -= remaining;
    else out.push(sale);
  }
  return out;
}

/** A sale for the order that still stands, if any. */
export const paidSaleFromQuery = (xml: string): QueriedSale | null => unrefundedSales(xml)[0] ?? null;

export function nmiPayments(cfg: NmiConfig): PaymentsProvider {
  const post = client(cfg);
  // NMI's sandbox only emails its own account owner and refuses a sale that carries anyone else's email.
  const sandbox = /(^|\/\/)sandbox\./.test(cfg.gatewayUrl);
  const cardForm: CardForm = { provider: 'nmi', tokenizationKey: cfg.tokenizationKey, scriptUrl: `${cfg.gatewayUrl}/token/Collect.js` };

  const paidSale = async (depositId: string) => paidSaleFromQuery(await post('/api/query.php', { order_id: depositId }));

  return {
    name: 'nmi',

    async createPayment() {
      // Nothing to create at NMI: the card fields tokenize in the page, and chargeToken charges.
      return { providerRef: null, checkoutUrl: null, cardForm, settled: false };
    },

    async chargeToken({ depositId, userId, amount, token, payer }): Promise<TokenCharge> {
      // A sale for this deposit may already have gone through (its answer lost on the way back).
      const existing = await paidSale(depositId);
      if (existing) return { approved: true, paymentId: existing.transactionId, amountCents: existing.amountCents };
      // A billing ZIP that isn't the saved address's means the saved street isn't the card's either.
      const street = payer.billingZip && payer.billingZip !== payer.address?.postalCode ? null : payer.address;
      const r = parseNmiResult(
        await post('/api/transact.php', {
          type: 'sale',
          payment_token: token,
          amount: nmiAmount(amount),
          currency: 'USD',
          orderid: depositId,
          order_description: 'WildCard balance top-up',
          first_name: payer.firstName,
          last_name: payer.lastName,
          email: sandbox ? undefined : payer.email,
          address1: street?.line1,
          city: street?.city,
          state: street?.region,
          zip: payer.billingZip || street?.postalCode,
          country: street?.country ?? (payer.billingZip ? 'US' : undefined),
          ipaddress: payer.ip,
          merchant_defined_field_1: userId,
          merchant_defined_field_2: depositId,
        }),
      );
      if (r.response === '1' && r.transactionid) return { approved: true, paymentId: r.transactionid, amountCents: amount };
      // 430: NMI's duplicate check caught a repeat of a sale that did go through.
      if (r.response_code === '430') {
        const dup = await paidSale(depositId);
        if (dup) return { approved: true, paymentId: dup.transactionId, amountCents: dup.amountCents };
      }
      return { approved: false, reason: r.responsetext || (r.response === '3' ? 'The payment could not be processed' : 'Card declined'), paymentId: r.transactionid || null };
    },

    async refundPayment(transactionId, depositId) {
      // Webhooks repeat: skip a sale that no longer stands (already refunded or voided).
      const standing = unrefundedSales(await post('/api/query.php', { order_id: depositId })).find((x) => x.transactionId === transactionId);
      if (!standing) return null;
      // Refund (NMI accepts it before settlement too); a void if the refund is refused.
      const refund = parseNmiResult(await post('/api/transact.php', { type: 'refund', transactionid: transactionId }));
      if (refund.response === '1') return { kind: 'refund', refundId: refund.transactionid || `${transactionId}:refund`, amountCents: standing.amountCents };
      const voided = parseNmiResult(await post('/api/transact.php', { type: 'void', transactionid: transactionId }));
      if (voided.response === '1') return { kind: 'void', refundId: voided.transactionid || transactionId, amountCents: standing.amountCents };
      throw new NmiError(200, `refund failed (${refund.responsetext}); void failed (${voided.responsetext})`);
    },

    async paymentStanding(transactionId, depositId) {
      return unrefundedSales(await post('/api/query.php', { order_id: depositId })).some((x) => x.transactionId === transactionId);
    },
  };
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

/**
 * NMI signs each webhook with the signing key from Settings > Webhooks:
 * `Webhook-Signature: t=<nonce>,s=<hex HMAC-SHA256 of "<nonce>.<raw body>">`.
 */
export function verifyNmiWebhook(rawBody: string, header: string | undefined, signingKey: string): boolean {
  if (!header || !signingKey) return false;
  const parts = Object.fromEntries(
    header.split(',').map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  const nonce = parts.t;
  const sig = parts.s ?? '';
  if (!nonce || !/^[0-9a-f]+$/i.test(sig)) return false;
  const expected = createHmac('sha256', signingKey).update(`${nonce}.${rawBody}`).digest();
  const given = Buffer.from(sig, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The parts of an NMI webhook we read. Everything is optional: never trust the shape. */
export interface NmiEvent {
  event_id?: string;
  event_type?: string;
  event_body?: {
    transaction_id?: string;
    order_id?: string;
    condition?: string;
    requested_amount?: string | number;
    action?: { amount?: string | number; action_type?: string; success?: string | number | boolean; response_text?: string };
    count?: number;
    chargeback_amount?: string | number;
    chargebacks?: Array<{ transaction_id?: string; order_id?: string; amount?: string | number; reason?: string; reason_code?: string }>;
  };
}
