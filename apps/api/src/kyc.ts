/**
 * ID checks (KYC) before the first withdrawal. Separate from payouts on purpose: the vendor that
 * checks IDs (KYC_PROVIDER) can change without touching where the money goes (PAYOUTS_PROVIDER).
 *
 * - `coinflow`: Coinflow's KYC. The first call sends the legal name, birthday, address and the SSN's
 *   last four; Coinflow may then want an ID + selfie on its hosted page. Its `KYC ...` webhooks
 *   record the result (coinflow-webhook.ts, via `coinflowKycUpdate`).
 * - `manual`: people check IDs. The request alerts ops, who compare a photo ID and record the
 *   result with `ops user:kyc <user> verified|rejected`.
 * - `fake`: verifies everyone at once. Dev and test only.
 *
 * A new vendor is one more `KycProvider` here, a name in env.ts, and a case in `kycProviderFor`.
 */
import { DomainError, type AlertSink, type ClientKind } from '@rip/core';
import { CoinflowError, type CoinflowConfig, type CoinflowEvent, coinflowClient } from './coinflow';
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
  /** Last four of the SSN; needed the first time only, and only by providers that ask for it. */
  ssnLast4: string | null;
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
// Coinflow
// ---------------------------------------------------------------------------

type Verification = { status?: string; rejectionReasons?: string[] };
type WithdrawerResponse = { withdrawer?: { verification?: Verification }; verification?: Verification; verificationLink?: string };

function kycFrom(res: { status: number; json: WithdrawerResponse }): KycResult {
  const status = res.json.withdrawer?.verification?.status ?? res.json.verification?.status;
  const url = res.status === 451 ? (res.json.verificationLink ?? null) : null;
  if (status === 'approved') return { status: 'verified', url: null };
  if (status === 'rejected' || status === 'expired') return { status: 'rejected', url: null };
  return { status: 'pending', url };
}

/**
 * Coinflow's KYC (POST /withdraw/kyc), keyed by our user id like payments and payouts. The first
 * call needs the SSN's last four; later calls re-read the check and hand back the hosted ID page
 * while the user still has to finish it.
 */
export function coinflowKyc(cfg: CoinflowConfig): KycProvider {
  const call = coinflowClient(cfg);
  const withdrawer = (userId: string, client: ClientKind) =>
    call<WithdrawerResponse>('GET', `/withdraw?redirectLink=${encodeURIComponent(cfg.returnUrls[client])}`, { userId, ok: [451] });
  return {
    name: 'coinflow',
    rejectionIsFinal: false,
    async start(info) {
      const client = info.client ?? 'app';
      if (!info.ssnLast4) {
        // Already registered: re-read where the check stands (and the link, if it still needs the user).
        try {
          return kycFrom(await withdrawer(info.userId, client));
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
          redirectLink: cfg.returnUrls[client],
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
      return res.status === 409 ? kycFrom(await withdrawer(info.userId, client)) : kycFrom(res);
    },
  };
}

/** A Coinflow `KYC ...` webhook as a status change. `wallet` is the user id we sent as x-coinflow-auth-user-id. */
export function coinflowKycUpdate(event: CoinflowEvent): { userId: string; status: 'verified' | 'rejected' | 'pending' } | null {
  const type = event.eventType ?? '';
  const userId = event.data?.wallet;
  const status = type === 'KYC Success' ? 'verified' : type === 'KYC Failure' ? 'rejected' : type === 'KYC Created' ? 'pending' : null;
  if (!status || typeof userId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return null;
  return { userId, status };
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

/** The provider KYC_PROVIDER names. `coinflow` needs the Coinflow keys (env validation checks). */
export function kycProviderFor(name: KycProviderName, deps: { coinflow: CoinflowConfig | null; alerts: AlertSink }): KycProvider {
  switch (name) {
    case 'coinflow':
      if (!deps.coinflow) throw new Error('KYC_PROVIDER=coinflow needs the Coinflow keys');
      return coinflowKyc(deps.coinflow);
    case 'manual':
      return manualKyc({ alerts: deps.alerts });
    case 'fake':
      return fakeKyc;
  }
}
