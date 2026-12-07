/**
 * ID checks (KYC) before the first withdrawal. Separate from payouts on purpose: the vendor that
 * checks IDs (KYC_PROVIDER) can change without touching where the money goes (PAYOUTS_PROVIDER).
 *
 * - `manual`: people check IDs. The request alerts ops, who compare a photo ID and record the
 *   result with `ops user:kyc <user> verified|rejected`.
 * - `fake`: verifies everyone at once. Dev and test only.
 *
 * A new vendor is one more `KycProvider` here, a name in env.ts, and a case in `kycProviderFor`.
 */
import type { AlertSink, ClientKind } from '@rip/core';
import type { KycProviderName } from './env';

export type { KycProviderName } from './env';

export type KycResult = { status: 'verified' | 'pending' | 'rejected'; url: string | null };

export interface IdentityInfo {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
  address: { line1: string; city: string; region: string; postalCode: string; country: string };
  /** Where a hosted ID page sends the user back. Default: the iOS app. */
  client?: ClientKind;
}

export interface KycProvider {
  /** Also what clients see as `kycMode` (GET /wallet), to pick the SSN sheet or the email copy. */
  readonly name: KycProviderName;
  /** A rejection stands (ops decided it); asking again doesn't reopen the check. */
  readonly rejectionIsFinal: boolean;
  /** Start or re-check the ID check. `url` is a page the user still has to finish (ID + selfie). */
  start(info: IdentityInfo): Promise<KycResult>;
}

// ---------------------------------------------------------------------------
// Fake
// ---------------------------------------------------------------------------

/** Verifies everyone at once. Dev and test only (refused in production while withdrawals are on). */
export const fakeKyc: KycProvider = {
  name: 'fake',
  rejectionIsFinal: false,
  async start() {
    return { status: 'verified', url: null };
  },
};

// ---------------------------------------------------------------------------
// Manual
// ---------------------------------------------------------------------------

/**
 * Ops check IDs by hand. The first request alerts them (KYC_REVIEW_REQUESTED); they ask for a photo
 * ID by email and record the result with `ops user:kyc`. Until then the check is `pending`.
 */
export function manualKyc(opts: { alerts: AlertSink; now?: () => number }): KycProvider {
  const now = opts.now ?? Date.now;
  // One alert per person per hour, however often they tap Withdraw while the check is pending.
  const lastAlert = new Map<string, number>();
  return {
    name: 'manual',
    rejectionIsFinal: true,
    async start(info) {
      const last = lastAlert.get(info.userId) ?? 0;
      if (now() - last > 3_600_000) {
        lastAlert.set(info.userId, now());
        await opts.alerts.send({
          severity: 'warning',
          code: 'KYC_REVIEW_REQUESTED',
          message: `ID check requested by ${info.email}. Ask for a photo ID, compare it with \`ops user:identity ${info.email}\`, then \`ops user:kyc ${info.email} verified\` (or rejected).`,
          data: { userId: info.userId, email: info.email },
        });
      }
      return { status: 'pending', url: null };
    },
  };
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

/** The provider KYC_PROVIDER names. */
export function kycProviderFor(name: KycProviderName, deps: { alerts: AlertSink }): KycProvider {
  switch (name) {
    case 'manual':
      return manualKyc({ alerts: deps.alerts });
    case 'fake':
      return fakeKyc;
  }
}
