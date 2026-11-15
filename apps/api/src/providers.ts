import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { consoleAlerts, normalizeRegion, type AlertSink, type PaymentsProvider } from '@rip/core';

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
  /** Forgot password. Optional so test doubles can leave it out; then nothing is sent. */
  sendPasswordResetCode?(to: string, code: string): Promise<void>;
}

export function consoleEmailSender(log: (msg: string) => void): EmailSender {
  return {
    name: 'console',
    async sendLoginCode(to, code) {
      log(`[email] login code for ${to}: ${code}`);
    },
    async sendPasswordResetCode(to, code) {
      log(`[email] password reset code for ${to}: ${code}`);
    },
  };
}

/** Resend's REST API. `from` must be on a domain verified in Resend, e.g. "WildCard <login@wildcard.example.com>". */
export function resendEmailSender(apiKey: string, from: string, doFetch: typeof fetch = fetch): EmailSender {
  const send = async (to: string, subject: string, text: string) => {
    const res = await doFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!res.ok) throw new Error(`Resend error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  };
  return {
    name: 'resend',
    async sendLoginCode(to, code) {
      await send(
        to,
        `${code} is your WildCard code`,
        `Your WildCard sign-in code is ${code}.\n\nIt expires in 10 minutes. If you didn't ask for it, you can ignore this email.`,
      );
    },
    async sendPasswordResetCode(to, code) {
      await send(
        to,
        `${code} resets your WildCard password`,
        `Your WildCard password reset code is ${code}.\n\nIt expires in 10 minutes. If you didn't ask to reset your password, ignore this email: your password stays the same.`,
      );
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
    return { providerRef: `fake_${depositId}`, checkoutUrl: null, settled: true };
  },
};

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
