import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { normalizeRegion, type Cents, type PaymentsProvider } from '@rip/core';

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
export function stripePayments(secretKey: string): PaymentsProvider {
  return {
    name: 'stripe',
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
