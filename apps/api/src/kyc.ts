/**
 * ID checks (KYC) before the first withdrawal. Separate from payouts on purpose: the vendor that
 * checks IDs (KYC_PROVIDER) can change without touching where the money goes (PAYOUTS_PROVIDER).
 *
 * - `whop`: Whop's hosted ID check (ID, selfie and SSN on Whop's page; we never see the SSN). It
 *   runs on a Whop sub-account our server makes for the player (no Whop sign-in for them, and no
 *   money moves through it: payouts stay recipient payouts, payouts.ts). Whop's
 *   `identity_profile.updated` webhook, or the player coming back, records the result.
 * - `manual`: people check IDs. The request alerts ops, who compare a photo ID and record the
 *   result with `ops user:kyc <user> verified|rejected`.
 * - `fake`: verifies everyone at once. Dev and test only.
 *
 * A new vendor is one more `KycProvider` here, a name in env.ts, and a case in `kycProviderFor`.
 */
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { setKycStatus, type AlertSink, type ClientKind, type CoreContext } from '@rip/core';
import type { KycProviderName } from './env';
import type { EmailSender } from './providers';
import { statusSaid } from './provider-said';
import { reminderDue } from './reminders';
import { WhopError, whopClient, type WhopConfig } from './whop';

export type { KycProviderName } from './env';

export type KycResult = {
  status: 'verified' | 'pending' | 'rejected';
  url: string | null;
  /** The provider's check this is the result of (Whop: `idpf_…`); recorded only while it is still the user's. */
  reference?: string;
};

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
  /**
   * Providers that answer later (whop): the check's current result, read from the provider, or
   * null when this user has none there yet. Used by the webhook and when the player comes back.
   */
  refresh?(userId: string): Promise<KycResult | null>;
  /** The user a provider's reference (Whop: `idpf_…`) belongs to, for its webhooks. */
  userForReference?(reference: string): Promise<string | null>;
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
          message: `ID check requested by player ${info.userId}. Ask for a photo ID, compare it with \`ops user:identity ${info.userId}\` (their email is there too), then \`ops user:kyc ${info.userId} verified\` (or rejected).`,
          data: { userId: info.userId },
        });
      }
      return { status: 'pending', url: null };
    },
  };
}

// ---------------------------------------------------------------------------
// Whop
// ---------------------------------------------------------------------------

/** Where a player's Whop sub-account and check are recorded (the users row). */
export interface WhopKycStore {
  get(userId: string): Promise<{ accountId: string | null; reference: string | null }>;
  setAccount(userId: string, accountId: string): Promise<void>;
  setReference(userId: string, reference: string): Promise<void>;
  userForReference(reference: string): Promise<string | null>;
  /** Whether an alert under `key` is due (never sent, or sent `everyMs` ago): reminders.ts, kept in Postgres. */
  remind(key: string, everyMs: number): Promise<boolean>;
}

export function dbWhopKycStore(ctx: CoreContext): WhopKycStore {
  const u = schema.users;
  return {
    async get(userId) {
      const [r] = await ctx.db.select({ accountId: u.whopAccountId, reference: u.kycReference }).from(u).where(eq(u.id, userId));
      return { accountId: r?.accountId ?? null, reference: r?.reference ?? null };
    },
    async setAccount(userId, accountId) {
      await ctx.db.update(u).set({ whopAccountId: accountId }).where(eq(u.id, userId));
    },
    async setReference(userId, reference) {
      await ctx.db.update(u).set({ kycReference: reference }).where(eq(u.id, userId));
    },
    async userForReference(reference) {
      const [r] = await ctx.db.select({ id: u.id }).from(u).where(eq(u.kycReference, reference));
      return r?.id ?? null;
    },
    remind(key, everyMs) {
      return reminderDue(ctx.db, key, ctx.now(), everyMs, (err) => console.error(`could not read the ID check reminder ${key}; telling ops anyway`, err));
    },
  };
}

/** A Whop verification (identity profile), as much of it as we read. */
interface WhopVerification {
  id: string;
  status?: string;
  /** Whop's hosted page for the player: to start, finish, or (action_required) send what Whop asks for. */
  session_url?: string | null;
  /** What Whop still wants (action_required): a document, a detail. */
  requested_information?: { requirement?: string | null }[] | null;
}

/**
 * Whop's status as ours. `action_required`: Whop wants more (a document): the player gets Whop's
 * page when Whop gives one, and ops hear. `rejected`: Whop gives no page then (its docs: the URL is
 * gone); the player is told to contact support, and ops hear.
 */
export function whopKycResult(v: WhopVerification): KycResult {
  switch (v.status) {
    case 'approved':
      return { status: 'verified', url: null };
    case 'rejected':
      return { status: 'rejected', url: null };
    default:
      // pending, not_started, processing, manual_review, action_required and anything new: under way.
      return { status: 'pending', url: v.status === 'pending' || v.status === 'not_started' || v.status === 'action_required' ? (v.session_url ?? null) : null };
  }
}

/** A check Whop wants more for is told again daily while it lasts; a rejection once. */
const ACTION_REQUIRED_EVERY_MS = 24 * 60 * 60_000;
const REJECTED_EVERY_MS = 365 * 24 * 60 * 60_000;

export function whopKyc(cfg: WhopConfig, store: WhopKycStore, opts: { alerts: AlertSink }): KycProvider {
  const call = whopClient(cfg);

  /** A check that stops the player withdrawing until a person looks: ops hear, by Whop's status alone. */
  async function tellOps(userId: string, v: WhopVerification) {
    if (v.status !== 'action_required' && v.status !== 'rejected') return;
    const rejected = v.status === 'rejected';
    if (!(await store.remind(`${rejected ? 'kyc_rejected' : 'kyc_action_required'}:${v.id}`, rejected ? REJECTED_EVERY_MS : ACTION_REQUIRED_EVERY_MS))) return;
    const wanted = (v.requested_information ?? []).map((r) => r.requirement).filter((r) => !!r).map(statusSaid);
    await opts.alerts.send(
      rejected
        ? {
            severity: 'warning',
            code: 'KYC_REJECTED',
            message: `Whop rejected the ID check of player ${userId} (verification ${v.id}). They can't withdraw; the app tells them to contact support. See it in the Whop dashboard.`,
            data: { userId, verificationId: v.id },
          }
        : {
            severity: 'warning',
            code: 'KYC_ACTION_REQUIRED',
            message: `Whop needs more from player ${userId} to finish their ID check (verification ${v.id})${wanted.length ? `: ${wanted.join(', ')}` : ''}. ${v.session_url ? "The app sends them to Whop's page for it." : 'Whop gave no page for it: see it in the Whop dashboard.'}`,
            data: { userId, verificationId: v.id, requested: wanted, hasPage: !!v.session_url },
          },
    );
  }

  /** The player's sub-account: made once, found again by our id if it already exists at Whop. */
  async function accountFor(info: IdentityInfo): Promise<string> {
    const saved = (await store.get(info.userId)).accountId;
    if (saved) return saved;
    const externalId = `wildcard:${info.userId}`;
    let id: string;
    try {
      const acct = await call<{ id: string }>('POST', '/accounts', {
        body: { email: info.email, title: `${info.firstName} ${info.lastName}`.trim(), external_id: externalId },
        idempotencyKey: `kyc-account:${info.userId}`,
      });
      id = acct.id;
    } catch (err) {
      // Already made under another email (the player changed theirs): it's still theirs.
      if (!(err instanceof WhopError && err.status === 409)) throw err;
      const found = await call<{ data?: { id: string }[] }>('GET', `/accounts?external_id=${encodeURIComponent(externalId)}`);
      const existing = found.data?.[0]?.id;
      if (!existing) throw err;
      id = existing;
    }
    await store.setAccount(info.userId, id);
    return id;
  }

  async function read(reference: string): Promise<WhopVerification> {
    return call<WhopVerification>('GET', `/verifications/${encodeURIComponent(reference)}`);
  }

  return {
    name: 'whop',
    rejectionIsFinal: true,
    async start(info) {
      // A check already under way or finished: its current state (Whop refuses a new one once approved).
      const { reference } = await store.get(info.userId);
      if (reference) {
        const v = await read(reference);
        if (v.status === 'approved' || v.status === 'rejected' || v.status === 'action_required') {
          await tellOps(info.userId, v);
          return { ...whopKycResult(v), reference: v.id };
        }
      }
      const accountId = await accountFor(info);
      // Prefilled from what the player gave us; Whop's page asks for the rest (the ID, a selfie, the SSN).
      const v = await call<WhopVerification>('POST', `/verifications?account_id=${encodeURIComponent(accountId)}`, {
        body: {
          kind: 'individual',
          first_name: info.firstName,
          last_name: info.lastName,
          date_of_birth: info.dateOfBirth,
          country: info.address.country,
          address: {
            line1: info.address.line1,
            city: info.address.city,
            state: info.address.region,
            postal_code: info.address.postalCode,
            country: info.address.country,
          },
        },
      });
      if (v.id !== reference) await store.setReference(info.userId, v.id);
      await tellOps(info.userId, v);
      return { ...whopKycResult(v), reference: v.id };
    },
    async refresh(userId) {
      const { reference } = await store.get(userId);
      if (!reference) return null;
      const v = await read(reference);
      await tellOps(userId, v);
      return { ...whopKycResult(v), reference: v.id };
    },
    userForReference: (reference) => store.userForReference(reference),
  };
}

// ---------------------------------------------------------------------------
// Recording a result that arrives later
// ---------------------------------------------------------------------------

/**
 * Record a check's result read from the provider (webhook, the player coming back, ops). A verified
 * player is never sent back to pending (setKycStatus). With `notify`, a finished check that changed
 * anything is also emailed, since the player may have left the app (a blocked account isn't: support writes to them).
 */
export async function recordKycResult(
  ctx: CoreContext,
  kyc: KycProvider,
  userId: string,
  result: KycResult,
  notify?: EmailSender,
): Promise<boolean> {
  const changed = await setKycStatus(ctx, userId, result.status, `identity:${kyc.name}`, { reference: result.reference });
  if (changed && notify?.sendNotice && (result.status === 'verified' || result.status === 'rejected')) {
    const [u] = await ctx.db.select({ email: schema.users.email, deletedAt: schema.users.deletedAt, blockedAt: schema.users.blockedAt }).from(schema.users).where(eq(schema.users.id, userId));
    if (u && !u.deletedAt && !u.blockedAt) await notify.sendNotice(u.email, { kind: result.status === 'verified' ? 'identity_verified' : 'identity_rejected' });
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

/** The provider KYC_PROVIDER names. `whop` needs Whop's settings and the database. */
export function kycProviderFor(name: KycProviderName, deps: { alerts: AlertSink; whop?: WhopConfig | null; ctx?: CoreContext }): KycProvider {
  switch (name) {
    case 'manual':
      return manualKyc({ alerts: deps.alerts });
    case 'fake':
      return fakeKyc;
    case 'whop':
      if (!deps.whop || !deps.ctx) throw new Error('KYC_PROVIDER=whop needs WHOP_API_KEY and WHOP_ACCOUNT_ID');
      return whopKyc(deps.whop, dbWhopKycStore(deps.ctx), { alerts: deps.alerts });
  }
}
