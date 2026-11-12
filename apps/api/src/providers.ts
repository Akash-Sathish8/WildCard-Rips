import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { consoleAlerts, normalizeRegion, type AlertSink, type Cents, type PaymentsProvider } from '@rip/core';

// ---------------------------------------------------------------------------
// Geolocation
// ---------------------------------------------------------------------------

export interface GeoProvider {
  /** ISO 3166-1/2 region for the request, or null if unknown. */
  regionFor(req: FastifyRequest): string | null;
}

/** Development only: trusts `X-Dev-Region: US-NC`. Refused in production by env validation. */
export const headerGeoProvider: GeoProvider = {
  regionFor(req) {
    const raw = req.headers['x-dev-region'];
    return normalizeRegion(Array.isArray(raw) ? raw[0] : raw);
  },
};

/** Header Cloudflare adds (Transform Rule) so the origin can tell its traffic from anyone else's. */
export const ORIGIN_SECRET_HEADER = 'x-origin-secret';

function header(req: FastifyRequest, name: string): string | undefined {
  const raw = req.headers[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

/** True when the request carries the secret only Cloudflare knows. */
export function cameThroughCloudflare(req: FastifyRequest, originSecret: string): boolean {
  const a = Buffer.from(header(req, ORIGIN_SECRET_HEADER) ?? '', 'utf8');
  const b = Buffer.from(originSecret, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Production: the region Cloudflare resolved from the visitor's IP. Needs the
 * "Add visitor location headers" managed transform (cf-ipcountry, cf-region-code).
 * The headers are believed only on requests that carry the origin secret; app.ts
 * turns away everything else, so a client can't supply its own location.
 */
export function cloudflareGeoProvider(originSecret: string): GeoProvider {
  return {
    regionFor(req) {
      if (!cameThroughCloudflare(req, originSecret)) return null;
      const country = header(req, 'cf-ipcountry')?.toUpperCase();
      // XX: unknown. T1: Tor. Neither is a place.
      if (!country || !/^[A-Z]{2}$/.test(country) || country === 'XX' || country === 'T1') return null;
      const region = header(req, 'cf-region-code')?.toUpperCase();
      return normalizeRegion(region && /^[A-Z0-9]{1,3}$/.test(region) ? `${country}-${region}` : country);
    },
  };
}

/** The visitor's address as Cloudflare saw it (the socket address is Cloudflare's or the host's proxy). */
export function cloudflareClientIp(req: FastifyRequest): string {
  return header(req, 'cf-connecting-ip') ?? req.ip;
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

export interface EmailSender {
  readonly name: string;
  sendLoginCode(to: string, code: string): Promise<void>;
}

export function consoleEmailSender(log: (msg: string) => void): EmailSender {
  return {
    name: 'console',
    async sendLoginCode(to, code) {
      log(`[email] login code for ${to}: ${code}`);
    },
  };
}

/** Resend's REST API. `from` must be on a domain verified in Resend, e.g. "WildCard <login@wildcard.example.com>". */
export function resendEmailSender(apiKey: string, from: string, doFetch: typeof fetch = fetch): EmailSender {
  return {
    name: 'resend',
    async sendLoginCode(to, code) {
      const res = await doFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [to],
          subject: `${code} is your WildCard code`,
          text: `Your WildCard sign-in code is ${code}.\n\nIt expires in 10 minutes. If you didn't ask for it, you can ignore this email.`,
        }),
      });
      if (!res.ok) throw new Error(`Resend error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    },
  };
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

/** Settles instantly with no network calls. Dev and test only. */
export const fakePayments: PaymentsProvider = {
  name: 'fake',
  async createPayment({ depositId }) {
    return { providerRef: `fake_${depositId}`, clientSecret: null, settled: true };
  },
};

/**
 * Stripe PaymentIntents over the REST API. The app confirms the payment with
 * the returned client secret; the `payment_intent.succeeded` webhook settles it.
 * Not yet exercised against live Stripe; see README "Payments".
 */
export function stripePayments(secretKey: string, publishableKey: string): PaymentsProvider {
  return {
    name: 'stripe',
    publishableKey,
    async createPayment({ depositId, userId, amount }: { depositId: string; userId: string; amount: Cents }) {
      const body = new URLSearchParams({
        amount: amount.toString(),
        currency: 'usd',
        'automatic_payment_methods[enabled]': 'true',
        'metadata[depositId]': depositId,
        'metadata[userId]': userId,
      });
      const res = await fetch('https://api.stripe.com/v1/payment_intents', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secretKey}`,
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': `deposit:${depositId}`,
        },
        body,
      });
      const json = (await res.json()) as { id?: string; client_secret?: string; error?: { message?: string } };
      if (!res.ok || !json.id || !json.client_secret) throw new Error(`Stripe error: ${json.error?.message ?? res.status}`);
      return { providerRef: json.id, clientSecret: json.client_secret, settled: false };
    },
    async resumePayment(providerRef: string) {
      const res = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(providerRef)}`, {
        headers: { authorization: `Bearer ${secretKey}` },
      });
      const json = (await res.json()) as { client_secret?: string; status?: string; error?: { message?: string } };
      if (!res.ok) throw new Error(`Stripe error: ${json.error?.message ?? res.status}`);
      // A canceled or finished intent has nothing left to pay; the webhook settles or fails the deposit.
      const payable = json.status === 'requires_payment_method' || json.status === 'requires_confirmation' || json.status === 'requires_action';
      return { clientSecret: payable ? (json.client_secret ?? null) : null };
    },
    async cancelPayment(providerRef: string) {
      const res = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(providerRef)}/cancel`, {
        method: 'POST',
        headers: { authorization: `Bearer ${secretKey}` },
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: { message?: string } };
        throw new Error(`Stripe error: ${json.error?.message ?? res.status}`);
      }
    },
    async refundPayment(providerRef: string, depositId: string) {
      const res = await fetch('https://api.stripe.com/v1/refunds', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secretKey}`,
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': `refund:${depositId}`,
        },
        body: new URLSearchParams({ payment_intent: providerRef, 'metadata[depositId]': depositId }),
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: { message?: string } };
        throw new Error(`Stripe error: ${json.error?.message ?? res.status}`);
      }
    },
  };
}

/** Verify a `Stripe-Signature` header (v1 scheme) against the raw body. */
export function verifyStripeSignature(rawBody: string, header: string | undefined, secret: string, toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((kv) => kv.split('=') as [string, string]));
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!t || !v1 || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(v1, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// ID verification (before the first withdrawal)
// ---------------------------------------------------------------------------

export interface IdVerificationProvider {
  name: string;
  /**
   * Start (or restart) an ID check. `verified: true` means it's already done (fake provider);
   * otherwise the app opens Stripe's sheet with the session id and ephemeral key.
   */
  start(input: { userId: string }): Promise<{ sessionId: string; ephemeralKeySecret: string | null; verified: boolean }>;
}

/** Verifies everyone instantly. Dev and test only. */
export const fakeIdVerification: IdVerificationProvider = {
  name: 'fake',
  async start({ userId }) {
    return { sessionId: `fake_vs_${userId}`, ephemeralKeySecret: null, verified: true };
  },
};

/**
 * Stripe Identity: a document + selfie check. The result arrives by webhook
 * (identity.verification_session.*), keyed by metadata.userId.
 */
export function stripeIdVerification(secretKey: string, doFetch: typeof fetch = fetch): IdVerificationProvider {
  const post = async (path: string, body: URLSearchParams, extra: Record<string, string> = {}) => {
    const res = await doFetch(`https://api.stripe.com/v1/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${secretKey}`, 'content-type': 'application/x-www-form-urlencoded', ...extra },
      body,
    });
    const json = (await res.json()) as { id?: string; secret?: string; error?: { message?: string } };
    if (!res.ok || !json.id) throw new Error(`Stripe error: ${json.error?.message ?? res.status}`);
    return json;
  };
  return {
    name: 'stripe',
    async start({ userId }) {
      const session = await post(
        'identity/verification_sessions',
        new URLSearchParams({
          type: 'document',
          'options[document][require_matching_selfie]': 'true',
          'metadata[userId]': userId,
        }),
      );
      // The iOS Identity SDK needs an ephemeral key made with the API version it was built against.
      const key = await post('ephemeral_keys', new URLSearchParams({ verification_session: session.id! }), { 'stripe-version': '2020-08-27' });
      return { sessionId: session.id!, ephemeralKeySecret: key.secret ?? null, verified: false };
    },
  };
}

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------

/**
 * Logs every alert and emails warnings and critical ones (reports, shipments, withdrawals,
 * payment problems) to the team. Email failures never break the caller.
 */
export function emailAlerts(apiKey: string, from: string, to: string, doFetch: typeof fetch = fetch): AlertSink {
  return {
    async send(alert) {
      consoleAlerts.send(alert);
      if (alert.severity === 'info' && alert.code !== 'SHIPMENT_REQUESTED') return;
      try {
        await doFetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            from,
            to: [to],
            subject: `[WildCard ${alert.severity}] ${alert.code}: ${alert.message}`.slice(0, 200),
            text: `${alert.message}\n\n${JSON.stringify(alert.data ?? {}, null, 2)}`,
          }),
        });
      } catch (err) {
        console.warn('alert email failed', err);
      }
    },
  };
}
