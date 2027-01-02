import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, eq, sql } from 'drizzle-orm';
import { rawAll, schema } from '@rip/db';
import { DEMO_GEO, demoLocked, isDemoUser, signInDemo, topUpDemo } from './demo';
import {
  DomainError,
  assertIdempotencyKey,
  assertRegionAllows,
  listCategories,
  viewerFeatures,
  VOLATILITIES,
  fairnessStateDto,
  getActiveSeed,
  catalogSharedFor,
  forgetCatalog,
  loadViewerFlags,
  getPackDetail,
  getPullView,
  getUserCashBalance,
  getVault,
  getWallet,
  listPacks,
  listPulls,
  purchasePack,
  rotateSeed,
  sellBack,
  setClientSeed,
  startDeposit,
  beginCharge,
  isDomainError,
  latestCharge,
  recordPaymentDecline,
  settleCharge,
  type ChargeDecline,
  vaultPull,
  shipQuote,
  requestShipment,
  listShipments,
  withdrawalLimits,
  earlierWithdrawal,
  requestWithdrawal,
  listWithdrawals,
  listWalletTransactions,
  withdrawalsById,
  type GeoContext,
  type Payer,
  MIN_DEPOSIT_CENTS,
  MAX_DEPOSIT_CENTS,
  type ShipmentItem,
  type ShipmentRow,
  type WithdrawalRow,
  assertNoHold,
  cheapestRip,
  deletionPreview,
  writeAudit,
  WANT_CHANGE_MAX,
  WANT_KEY_MAX,
  changeWants,
  getWants,
} from '@rip/core';
import type { AppDeps } from './app';
import { ClientProblem, clientProblemAlerts } from './client-problems';
import {
  PASSWORD_MAX,
  addressFor,
  bearerToken,
  endAppleAccess,
  finishPasswordReset,
  loadUserDto,
  normalizeEmail,
  revokeSession,
  saveAppleRefreshToken,
  signInWithIdentity,
  signInWithPassword,
  startEmailLogin,
  startPasswordReset,
  sendOrWithdrawCode,
  verifyEmailLogin,
  type UserRow,
} from './auth';
import { clearSessionCookie, cookieToken, isWebClient, setSessionCookie } from './web-session';
import {
  NamePart,
  POSTAL_CODE_RE,
  US_STATES,
  addressLine,
  addressRegionFor,
  completeOnboarding,
  detailsNeededToDeposit,
  dropStaleIdentityCheck,
  missingIdentityDetails,
  movesAddress,
  requireProfile,
  requireCurrentTerms,
  acceptCurrentTerms,
  saveEligibility,
  updateAddress,
  updateProfile,
} from './profile';
import { DEPOSITS_CLOSED_MESSAGE, EMAIL_QUEUE_WAIT_MS, EmailUnavailable } from './providers';
import { rateLimitIp } from '../deploy/src/network';
import { EMAILS_PER_NETWORK_DAY, EMAILS_PER_NETWORK_MINUTE, LIMIT_KEYS, OTHERS_PER_NETWORK, QUARTER_HOUR_MS, RollingLimit, SIGNINS_PER_NETWORK, STARTS_PER_EMAIL, longestWait, refusedCrowdAlert, signInRefused, type OtherWay } from './signin-limits';
import { REPORT_REASONS, publicCollection, reportUser, chooseUsername, setCollectionVisibility } from './community';
import { fakePayouts, payWithdrawal, validRoutingNumber, type PayoutAccount } from './payouts';
import { payoutLate } from './payout-watch';
import { inWords } from './provider-said';
import { WhopError, isDeclinedPaymentStatus, isPaidPaymentStatus, isRateLimit, readRefusal, verifyWhopWebhook, whopPayoutPhase, type WhopEvent } from './whop';
import { walletQuotes } from './wallet-quotes';
import { handleWhopEvent } from './whop-webhook';
import { closeAccount } from './accounts';
import { AppleTokenError } from './identity';
import { fakeKyc, recordKycResult } from './kyc';

const CentsString = z.string().regex(/^\d{1,15}$/, 'Expected integer cents as a string');
const Uuid = z.string().uuid();
const IdParams = z.object({ id: Uuid });
/**
 * Deleting the account or moving the shipping address needs a sign-in this recent (a stolen
 * session alone can't wipe balance and collection, or redirect bottles).
 */
export const REAUTH_WINDOW_MS = 10 * 60_000;
/**
 * Whether an action guarded by assertRecentSignIn should ask for a fresh sign-in before the
 * player starts typing: the window has passed, or ends within `margin` (time to fill a form).
 */
export function signInFirst(req: FastifyRequest, now: Date, margin = 3 * 60_000): boolean {
  return !req.signedInAt || now.getTime() - req.signedInAt.getTime() > REAUTH_WINDOW_MS - margin;
}

function assertRecentSignIn(req: FastifyRequest, now: Date, message: string): void {
  if (!req.signedInAt || now.getTime() - req.signedInAt.getTime() > REAUTH_WINDOW_MS) {
    throw new DomainError('REAUTH_REQUIRED', message, { windowSeconds: REAUTH_WINDOW_MS / 1000 });
  }
}

function shipmentDto(s: ShipmentRow & { item?: ShipmentItem }) {
  return {
    id: s.id,
    pullId: s.pullId,
    item: s.item ?? null,
    status: s.status,
    feeCents: s.feeCents.toString(),
    address: { recipientName: s.recipientName, line1: s.line1, line2: s.line2, city: s.city, region: s.region, postalCode: s.postalCode },
    carrier: s.carrier,
    trackingNumber: s.trackingNumber,
    createdAt: s.createdAt.toISOString(),
    shippedAt: s.shippedAt?.toISOString() ?? null,
    deliveredAt: s.deliveredAt?.toISOString() ?? null,
  };
}

/** The account's holds: what turns a withdrawal that hasn't gone out into a held one. */
type Holds = Pick<UserRow, 'blockedAt' | 'paymentsHoldAt'>;

/** One word for where a withdrawal is, so every app says the same (docs/api-contract.md). */
type WithdrawalState = 'processing' | 'waiting' | 'held' | 'sent' | 'arrived' | 'returned' | 'declined' | 'unknown';

/** Whop keeps a record of this payout (not one paid by hand). */
const followed = (w: WithdrawalRow) => (w.payoutMethod === 'whop_bank' || w.payoutMethod === 'whop_own') && w.payoutStatus !== 'untracked';

function withdrawalStateOf(w: WithdrawalRow, holds: Holds): WithdrawalState {
  if (w.status === 'returned') return 'returned';
  if (w.status === 'rejected') return 'declined';
  if (w.status === 'requested') return holds.blockedAt || holds.paymentsHoldAt ? 'held' : w.payoutWaitingFor === 'funds' ? 'waiting' : 'processing';
  if (!followed(w)) return 'sent';
  // A status we don't know, or a payout that failed whose money isn't back in the balance yet.
  const phase = w.payoutStatus ? whopPayoutPhase(w.payoutStatus) : 'on_its_way';
  if (phase === 'unknown' || phase === 'bounced') return 'unknown';
  return w.payoutArrivedAt ? 'arrived' : 'sent';
}

/** When the withdrawal itself last changed, or Whop was last asked. Not the account's hold: releasing it leaves no date, and this would go back. */
function withdrawalUpdatedAt(w: WithdrawalRow): Date {
  const at = [w.createdAt, w.decidedAt, w.payoutCheckedAt, w.payoutArrivedAt];
  return new Date(Math.max(...at.map((d) => d?.getTime() ?? 0)));
}

const withdrawalDto = (holds: Holds, now: Date) => (w: WithdrawalRow) => {
  const state = withdrawalStateOf(w, holds);
  const receive = w.status === 'paid' ? w.payoutReceiveCents : null;
  return {
    id: w.id,
    amountCents: w.amountCents.toString(),
    status: w.status,
    payoutMethod: 'bank',
    // Where it went, e.g. "Chase ••1234" (null on withdrawals from before 2026-12-15).
    destination: w.payoutLabel ?? null,
    speed: w.payoutSpeed === 'instant' ? 'instant' : 'standard',
    createdAt: w.createdAt.toISOString(),
    decidedAt: w.decidedAt?.toISOString() ?? null,
    // `requested` and not out yet because of something on our side the player should know:
    // 'funds' while our payout balance is short (it goes out by itself, oldest first). Null otherwise.
    waitingFor: w.status === 'requested' && w.payoutWaitingFor === 'funds' ? 'funds' : null,
    // `paid` means sent. When the bank should have it (the provider's window, first day and last;
    // null until it gives one, minutes after sending) and when the provider said it arrived (null while on its way).
    // Paid by hand (no provider record): arrivedAt is when ops recorded it.
    expectedAt: w.status === 'paid' ? (w.payoutExpectedAt?.toISOString() ?? null) : null,
    expectedBy: w.status === 'paid' ? (w.payoutExpectedBy?.toISOString() ?? null) : null,
    arrivedAt: w.status === 'paid' ? ((followed(w) ? w.payoutArrivedAt : w.decidedAt)?.toISOString() ?? null) : null,
    state,
    // Still on its way past the day it was due: exactly when ops are told (payout-watch.ts).
    late: state === 'sent' && followed(w) && payoutLate(w, now),
    updatedAt: withdrawalUpdatedAt(w).toISOString(),
    // Whop's fee and what reaches the bank, once it's sent and Whop has said. Null until then.
    feeCents: receive === null ? null : (w.amountCents - receive).toString(),
    receiveCents: receive?.toString() ?? null,
    // Not sent: the bank couldn't confirm the account is in the player's name. They fix or confirm it.
    nameUnconfirmed: w.status === 'rejected' && (w.payoutNameCheck === 'unconfirmed' || w.payoutNameCheck === 'answered'),
  };
};

/** What to do about it, where an earlier try may have gone; anything else: "to carry on". */
const SIGN_BACK_IN: Record<string, string> = {
  'POST /packs/:id/purchase': 'and check your collection',
  'POST /wallet/withdrawals': 'and check your withdrawals',
  'POST /wallet/deposit': 'to add funds',
};

/**
 * A write made on a page opened as someone else, before they switched accounts in another tab. The
 * page says whose it is (`userId` in the body of every signed-in write). Says nothing about an earlier
 * try with the same key: that one may have gone. Absent from older pages and the iOS app: not checked.
 */
function requireSameAccount(req: FastifyRequest): void {
  const claimed = (req.body as { userId?: unknown } | null | undefined)?.userId;
  if (!req.user || typeof claimed !== 'string' || claimed === req.user.id) return;
  const next = SIGN_BACK_IN[`${req.method} ${req.routeOptions.url}`] ?? 'to carry on';
  throw new DomainError('INVALID_STATE', `Another account is signed in now. Sign back in ${next}.`, { accountChanged: true });
}

function requireUser(req: FastifyRequest): UserRow {
  if (!req.user) throw new DomainError('UNAUTHENTICATED', 'Sign in to continue');
  return req.user;
}

function idempotencyKey(req: FastifyRequest): string {
  const raw = req.headers['idempotency-key'];
  const key = Array.isArray(raw) ? raw[0] : raw;
  if (!key) throw new DomainError('VALIDATION', 'Idempotency-Key header is required');
  assertIdempotencyKey(key);
  return key;
}

export interface RouteHooks {
  /** An email that had to go didn't (Resend down or refusing): ops hear, at most every 15 minutes. */
  emailDown(err: unknown, path: string | null): void;
  /** Tell ops about Apple or Google sign-in: each code, provider and reason at most every `everyMs`. */
  signinProblem(problem: { code: string; provider: 'Apple' | 'Google'; reason?: string; message: string; everyMs: number }): void;
}

export async function registerRoutes(root: FastifyInstance, deps: AppDeps, hooks: RouteHooks = { emailDown: () => undefined, signinProblem: () => undefined }): Promise<void> {
  const app = root.withTypeProvider<ZodTypeProvider>();
  const { ctx } = deps;
  // Spec §8: both the IP region and the address region must be allowed.
  const geoOf = async (req: FastifyRequest): Promise<GeoContext> =>
    req.user && (await isDemoUser(ctx.db, req.user.id))
      ? DEMO_GEO
      : {
          ipRegion: deps.geo.regionFor(req),
          addressRegion: req.user ? await addressRegionFor(ctx.db, req.user.id) : null,
        };
  /** Demo accounts (src/demo.ts): their balance never runs out. */
  const demoTopUp = async (req: FastifyRequest) => {
    if (req.user && (await isDemoUser(ctx.db, req.user.id))) {
      await topUpDemo(ctx, req.user.id);
      return true;
    }
    return false;
  };
  // What demo accounts can't do: anything that moves real money or real bottles, or ends the account.
  const DEMO_LOCKED_ROUTES = new Set([
    'DELETE /me',
    'POST /pulls/:id/ship',
    'POST /wallet/withdrawals',
    'POST /me/identity/session',
    'PUT /me/payout-account/bank',
    'POST /me/payout-account/plaid/token',
    'PUT /me/payout-account/plaid',
    'POST /me/payout-account/link',
    'GET /wallet/withdrawals/quote',
    'POST /wallet/deposit',
  ]);
  // Whose page it came from, before anything else: every route, present and future.
  app.addHook('preValidation', async (req) => requireSameAccount(req));
  // preValidation: refused before the body is even checked.
  app.addHook('preValidation', async (req) => {
    if (!req.user || !DEMO_LOCKED_ROUTES.has(`${req.method} ${req.routeOptions.url}`)) return;
    if (await isDemoUser(ctx.db, req.user.id)) throw demoLocked();
  });
  const clientIp = deps.clientIp ?? ((req: FastifyRequest) => req.ip);
  // What rate limits count against: the IP, with IPv6 cut to its /64.
  const limitIp = (req: FastifyRequest) => rateLimitIp(clientIp(req));
  const payouts = deps.payouts ?? fakePayouts;
  // Plaid needs the player's own Whop sub-account, verified by Whop's ID check (an ID
  // checked by hand leaves it unverified, and Whop won't pay out of it).
  const payoutOptionsFor = async (user: UserRow): Promise<('plaid' | 'bank')[]> =>
    deps.payoutLinking && payouts.ownMethods && user.kycStatus === 'verified' && user.whopAccountId && user.kycReference && (await payouts.ownMethods.available(user.whopAccountId))
      ? ['plaid', 'bank']
      : ['bank'];
  /** A replaced destination can be used 48 hours after the change (users.payoutChangedAt). */
  const PAYOUT_CHANGE_WAIT_MS = 48 * 60 * 60_000;
  const payoutReadyAt = (changedAt: Date | null | undefined): Date | null => {
    const at = changedAt ? new Date(changedAt.getTime() + PAYOUT_CHANGE_WAIT_MS) : null;
    return at && at > ctx.now() ? at : null;
  };
  const accountDto = (a: PayoutAccount, changedAt?: Date | null) => {
    const readyAt = payoutReadyAt(changedAt);
    return { label: a.label, kind: a.kind ?? 'bank', ...(readyAt ? { readyAt: readyAt.toISOString() } : {}) };
  };
  const kyc = deps.kyc ?? fakeKyc;
  // GET /wallet never holds a player for a slow provider (Whop's calls time out after 20s): past
  // this it answers from our database, and the provider's answer is recorded when it comes.
  const walletProviderWaitMs = deps.walletProviderWaitMs ?? 1_000;
  const answeredBy = <T>(work: Promise<T>, deadline: number, late: T): Promise<T> =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve(late), Math.max(0, deadline - Date.now()));
      void work.then((value) => {
        clearTimeout(timer);
        resolve(value);
      });
    });
  // When GET /wallet last asked the ID-check provider about a player (kept in memory, per process).
  const kycLooks = {
    last: new Map<string, number>(),
    due(userId: string): boolean {
      const now = Date.now();
      if (now - (this.last.get(userId) ?? 0) < 60_000) return false;
      if (this.last.size > 10_000) this.last.clear();
      this.last.set(userId, now);
      return true;
    },
  };
  /** Requests per key per 15 minutes. `cache` is spread in: the plugin reads it, but its types leave it out. */
  const requestLimit = (max: number, keyGenerator: (req: FastifyRequest) => string) =>
    app.createRateLimit({ ...{ cache: LIMIT_KEYS }, max, timeWindow: '15 minutes', keyGenerator });
  // One network cycling through many emails: bounds emails sent, argon2 work and code guesses.
  // In-memory, so per instance; move to Redis if the API ever runs more than one.
  const refusedOn = refusedCrowdAlert(ctx.alerts);
  const perNetwork = (max: number, windowMs = QUARTER_HOUR_MS) => new RollingLimit(deps.emailAuthPerIp ?? max, windowMs);
  /**
   * Every limit is looked at first: a refused try uses up none of them, and hears the longest wait.
   * `perEmail` counts one email from one network.
   */
  const signInLimit = (limits: RollingLimit[], instead: OtherWay, { forCode = false, perEmail }: { forCode?: boolean; perEmail?: RollingLimit } = {}) => (req: FastifyRequest) => {
    const now = Date.now();
    const network = limitIp(req);
    const typed = (req.body as { email?: string }).email;
    const email = typed ? normalizeEmail(typed) : null;
    const networkWait = longestWait(limits, network, now);
    const emailWait = perEmail?.waitMs(`${network}|${email}`, now) ?? 0;
    if (networkWait > 0) refusedOn(network, email);
    if (networkWait > 0 || emailWait > 0) {
      throw signInRefused(emailWait > 0 ? 'Too many tries.' : 'Too many sign-ins from this network.', Math.max(networkWait, emailWait), instead, forCode);
    }
    for (const limit of limits) limit.count(network, now);
    perEmail?.count(`${network}|${email}`, now);
  };
  const emailLimits = [perNetwork(EMAILS_PER_NETWORK_MINUTE, 60_000), perNetwork(EMAILS_PER_NETWORK_DAY, 24 * 60 * 60_000)];
  // Password checks (argon2) for one email, from one network. Nothing is keyed on the email alone:
  // anyone can type an email, so such a cap would let a stranger lock its owner out. A stranger's
  // guesses are bounded where they could pay off, by the codes a wrong password can have sent (auth.ts).
  const startPerIp = signInLimit([perNetwork(SIGNINS_PER_NETWORK), ...emailLimits], 'social', { perEmail: new RollingLimit(STARTS_PER_EMAIL, QUARTER_HOUR_MS) });
  const verifyPerIp = signInLimit([perNetwork(SIGNINS_PER_NETWORK)], 'social', { forCode: true });
  const resetStartPerIp = signInLimit([perNetwork(OTHERS_PER_NETWORK), ...emailLimits], 'social');
  const resetFinishPerIp = signInLimit([perNetwork(OTHERS_PER_NETWORK)], 'social', { forCode: true });
  const socialPerIp = signInLimit([perNetwork(SIGNINS_PER_NETWORK)], 'email');

  /** Whether this request gets its code back in the response (AppDeps.exposeDevCodes). */
  const showsDevCodes = (req: FastifyRequest): boolean => {
    const expose = deps.exposeDevCodes;
    if (typeof expose === 'boolean') return expose;
    const want = Buffer.from(expose.secret);
    const got = Buffer.from(String(req.headers['x-ops-secret'] ?? ''));
    return want.length === got.length && timingSafeEqual(want, got);
  };
  // Payout quotes and bank saves call Whop: a cap per signed-in user.
  const payoutLimiter = requestLimit(30, (req) => `payout|${req.user?.id ?? limitIp(req)}`);
  const payoutPerUser = async (req: FastifyRequest) => {
    const result = await payoutLimiter(req);
    if (!result.isAllowed && result.isExceeded) throw new DomainError('RATE_LIMITED', 'Too many tries. Try again later.');
  };
  // Deposits, wallet quotes and wallet charges each call Whop (600 calls/min per operation for the whole
  // business): one account looping on them must not use that up for every player. Request rates only.
  const userLimit = (name: string, max: number) => {
    const limiter = requestLimit(max, (req) => `${name}|${req.user?.id ?? limitIp(req)}`);
    return async (req: FastifyRequest) => {
      const result = await limiter(req);
      if (!result.isAllowed && result.isExceeded) throw new DomainError('RATE_LIMITED', 'Too many tries. Try again later.');
    };
  };
  const depositPerUser = userLimit('deposit', 40);
  const walletQuotePerUser = userLimit('wallet-quote', 120);
  // Each start of an ID check can open a new check at Whop; each withdrawal can ask Whop for its fee
  // before the balance is checked. One account looping on either must not use up Whop for everyone.
  const identityPerUser = userLimit('identity', 20);
  const withdrawPerUser = userLimit('withdraw', 30);
  const reports = requestLimit(deps.emailAuthPerIp ?? OTHERS_PER_NETWORK, (req) => `report|${limitIp(req)}`);
  const reportPerIp = async (req: FastifyRequest) => {
    const result = await reports(req);
    if (!result.isAllowed && result.isExceeded) throw new DomainError('RATE_LIMITED', 'Too many tries. Try again later.');
  };
  const sessionMeta = (req: FastifyRequest) => ({ region: deps.geo.regionFor(req), userAgent: req.headers['user-agent'] ?? null, ip: clientIp(req) });
  const signup = deps.signup ?? { inviteOnly: false };
  const web = deps.web ?? { secure: true, origins: [] };
  const clientKind = (req: FastifyRequest) => (isWebClient(req) ? ('web' as const) : ('app' as const));

  /**
   * A new session: the iOS app gets the token in the body (it keeps it in the Keychain); the web
   * app gets it only as an httpOnly cookie, never readable by page script.
   */
  const issueSession = async (req: FastifyRequest, reply: FastifyReply, token: string, user: UserRow) => {
    const userDto = await loadUserDto(ctx.db, user);
    if (isWebClient(req)) {
      setSessionCookie(reply, web, token);
      return { user: userDto };
    }
    return { token, user: userDto };
  };

  app.get('/health', async () => ({ ok: true }));

  // The web app says when a browser blocked something the site's policy doesn't allow, or a pay
  // button failed (client-problems.ts): the only place that sees it. Open to signed-out visitors
  // (they browse and reach the pay sheet's gate); a noisy IP is dropped without an error.
  /**
   * A security email to the player (password, address or payout destination changed) that didn't
   * send: logged, and ops hear, since the player can't object to a change they never heard about.
   */
  const noticeNotSent = (req: FastifyRequest, userId: string, kind: string, err: unknown): void => {
    req.log.error({ err }, `${kind} notice failed`);
    void Promise.resolve(
      ctx.alerts.send({
        severity: kind === 'payout_destination_changed' ? 'critical' : 'warning',
        code: 'SECURITY_NOTICE_NOT_SENT',
        message: `The ${kind.replace(/_/g, ' ')} email to a player didn't send. Tell them another way.`,
        data: { userId, kind, error: err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200) },
      }),
    ).catch(() => undefined);
  };
  const tellClientProblem = clientProblemAlerts({ send: (alert) => ctx.alerts.send(alert) }, () => ctx.now().getTime());
  const clientProblemsPerIp = requestLimit(20, (req) => `client-problem|${limitIp(req)}`);
  app.post('/client/problems', { schema: { body: ClientProblem } }, async (req) => {
    const limit = await clientProblemsPerIp(req);
    if (limit.isAllowed || !limit.isExceeded) await tellClientProblem(req.body, { userId: req.user?.id ?? null, userAgent: req.headers['user-agent'] ?? null });
    return { ok: true };
  });

  // For uptime checks: also proves the database answers.
  app.get('/health/ready', async (_req, reply) => {
    try {
      await rawAll(ctx.db, sql`select 1`);
      if (deps.releaseSha) return { ok: true, releaseSha: deps.releaseSha };
      return deps.previewBuild ? { ok: true, previewBuild: deps.previewBuild } : { ok: true };
    } catch {
      return reply.status(503).send({ ok: false });
    }
  });

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------

  app.post(
    '/auth/email/start',
    {
      // `email` is an email address, or a demo account's login name (src/demo.ts).
      schema: { body: z.object({ email: z.string().trim().min(1).max(254), password: z.string().min(1).max(PASSWORD_MAX) }) },
    },
    async (req, reply) => {
      startPerIp(req);
      if (!req.body.email.includes('@')) {
        // A demo login signs in here and now: no code, no onboarding.
        const demo = await signInDemo(ctx, req.body.email, req.body.password, sessionMeta(req));
        if (!demo) throw new DomainError('VALIDATION', 'Enter a valid email address.', { field: 'email' });
        return { ok: true, ...(await issueSession(req, reply, demo.token, demo.user)) };
      }
      if (!z.string().email().safeParse(req.body.email).success) {
        throw new DomainError('VALIDATION', 'Enter a valid email address.', { field: 'email' });
      }
      if (deps.skipEmailCode) {
        // Staging: anything but an account's right password goes on below, as in production.
        const known = await signInWithPassword(ctx, req.body.email, req.body.password, sessionMeta(req));
        if (known) return { ok: true, ...(await issueSession(req, reply, known.token, known.user)) };
      }
      // App Review's account gets its fixed code and no email; the password check is the same.
      const review = deps.reviewAccount;
      const fixedCode = review && normalizeEmail(req.body.email) === normalizeEmail(review.email) ? review.code : undefined;
      const { email, issued, quiet } = await startEmailLogin(ctx.db, deps.sessionSecret, req.body.email, req.body.password, ctx.now(), {
        fixedCode,
        policy: signup,
      });
      // The same answer whatever the email: whether it has an account, needs an invite, or the
      // password was right is for its inbox (and the verify step) to know.
      if (issued && !fixedCode) {
        const { code, codeId, outcome } = issued;
        // A code that never went is taken back (it reached nobody); the other email has no code.
        const send = (maxWaitMs?: number, onRefused?: (err: unknown) => void) => {
          const theEmail = async () => {
            const sent = outcome === 'code' ? deps.email.sendLoginCode(email, code, maxWaitMs) : deps.email.sendNotice?.(email, { kind: outcome }, maxWaitMs);
            await (onRefused ? sent?.catch(onRefused) : sent);
          };
          return outcome === 'code' ? sendOrWithdrawCode(ctx.db, codeId, theEmail) : theEmail();
        };
        const sendBehind = () =>
          void send(EMAIL_QUEUE_WAIT_MS).catch((err: unknown) => {
            req.log.error({ err }, 'sign-in email failed');
            if ((err as { code?: string }).code === 'EMAIL_UNAVAILABLE') hooks.emailDown(err, '/auth/email/start');
          });
        // Some starts for this email are being dropped by now, so none may wait on its email.
        if (quiet) sendBehind();
        else {
          // A crowd signing up at once is not an outage: an email whose turn at our pace for
          // Resend is more than a few seconds off, and under a minute, goes out in that turn,
          // behind this answer, whichever of the two emails it is. Anything Resend itself
          // refuses, and a turn further off than that, is still told here.
          await send(undefined, (err) => {
            if (!(err instanceof EmailUnavailable && err.reason === 'pace' && err.turnInMs !== null && err.turnInMs <= EMAIL_QUEUE_WAIT_MS)) throw err;
            sendBehind();
          });
        }
      }
      return showsDevCodes(req) && issued?.outcome === 'code' ? { ok: true, devCode: issued.code } : { ok: true };
    },
  );

  /**
   * `creator` on the three calls that can create an account: the tag of the creator's link the
   * visitor arrived by. It is stored only when the call creates the account (`creatorTag`), and a
   * missing or malformed one is ignored, so it can never refuse a sign-in.
   */
  const Creator = z.unknown().optional();

  app.post(
    '/auth/email/verify',
    {
      // `password`: the one typed with the code's request. Apps from before it was sent leave it out.
      schema: {
        body: z.object({ email: z.string().email().max(254), code: z.string().regex(/^\d{6}$/), password: z.string().min(1).max(PASSWORD_MAX).optional(), creator: Creator }),
      },
    },
    async (req, reply) => {
      verifyPerIp(req);
      const { token, user } = await verifyEmailLogin(
        ctx,
        deps.sessionSecret,
        { email: req.body.email, code: req.body.code, password: req.body.password, creator: req.body.creator, ...sessionMeta(req) },
        signup,
      );
      return issueSession(req, reply, token, user);
    },
  );

  // Forgot password. Step 1 answers the same whether or not the account exists.
  app.post('/auth/password/reset/start', { schema: { body: z.object({ email: z.string().email().max(254) }) } }, async (req) => {
    resetStartPerIp(req);
    const reset = await startPasswordReset(ctx.db, deps.sessionSecret, req.body.email, ctx.now());
    // The answer never waits on the email: an address with an account would otherwise answer
    // later (the send queue, Resend) or with "couldn't send", and that says it has an account.
    // A send that fails is logged, ops hear, and an unsent code doesn't count toward the five.
    const send =
      reset?.outcome === 'code'
        ? () => sendOrWithdrawCode(ctx.db, reset.codeId, async () => deps.email.sendPasswordResetCode?.(reset.email, reset.code, EMAIL_QUEUE_WAIT_MS))
        : null;
    if (send) {
      void send().catch((err: unknown) => {
        req.log.error({ err }, 'password reset email failed');
        hooks.emailDown(err, '/auth/password/reset/start');
      });
    }
    return showsDevCodes(req) && reset?.outcome === 'code' ? { ok: true, devCode: reset.code } : { ok: true };
  });

  app.post(
    '/auth/password/reset/finish',
    {
      schema: {
        // Reset codes are 8 digits.
        body: z.object({ email: z.string().email().max(254), code: z.string().regex(/^\d{8}$/), newPassword: z.string().min(1).max(PASSWORD_MAX) }),
      },
    },
    async (req, reply) => {
      resetFinishPerIp(req);
      const { token, user } = await finishPasswordReset(ctx, deps.sessionSecret, { ...req.body, ...sessionMeta(req) });
      // Whoever has the inbox can reset the password: the player hears it happened.
      await deps.email
        .sendNotice?.(user.email, { kind: 'password_changed' })
        ?.catch((err: unknown) => noticeNotSent(req, user.id, 'password_changed', err));
      return issueSession(req, reply, token, user);
    },
  );

  // As on an ID: letters (any alphabet), spaces, hyphens, apostrophes and periods.
  app.post(
    '/auth/apple',
    {
      schema: {
        body: z.object({
          identityToken: z.string().min(1).max(8192),
          rawNonce: z.string().min(16).max(128),
          firstName: NamePart.optional(),
          lastName: NamePart.optional(),
          authorizationCode: z.string().min(1).max(2048).optional(),
          /** Web only: the redirect URI the sign-in was started with (Apple's code exchange checks it). */
          redirectUri: z.string().url().max(512).optional(),
          creator: Creator,
        }),
      },
    },
    async (req, reply) => {
      socialPerIp(req);
      const identity = await deps.identity.verifyApple(req.body.identityToken, req.body.rawNonce);
      const displayName = [req.body.firstName, req.body.lastName].filter(Boolean).join(' ') || null;
      const { token, user } = await signInWithIdentity(ctx, identity, { ...sessionMeta(req), displayName, creator: req.body.creator }, signup);
      // Keep a refresh token so access can be revoked at Apple if the account is deleted.
      // Sign-in itself doesn't depend on it, so a failure here is logged, not returned.
      if (req.body.authorizationCode && deps.appleTokens) {
        // The errors themselves can name the player (Apple's words, a failed query's values): only our own words go out.
        const failed = (code: string, reason: string, message: string) => {
          req.log.warn({ code, reason }, 'Apple refresh token not kept');
          // Without the token, deleting this account can't revoke it at Apple, and nothing would say so then.
          hooks.signinProblem({ code, provider: 'Apple', reason, message, everyMs: 6 * 60 * 60_000 });
        };
        // The web's Services ID needs its own client id (and redirect URI) for the exchange.
        const client = deps.appleWebClientId && identity.clientId === deps.appleWebClientId ? identity.clientId : undefined;
        let refresh: string | null = null;
        try {
          refresh = await deps.appleTokens.exchangeCode(req.body.authorizationCode, client ? { clientId: client, redirectUri: req.body.redirectUri } : undefined);
        } catch (err) {
          const reason = err instanceof AppleTokenError ? err.reason : 'unknown';
          failed('APPLE_CODE_NOT_EXCHANGED', reason, `Apple didn't take a sign-in's code (${reason}). The player is signed in. If it keeps happening, check the Sign in with Apple key.`);
        }
        if (refresh !== null) {
          try {
            await saveAppleRefreshToken(ctx, identity.subject, { token: refresh, clientId: client });
          } catch {
            failed('APPLE_TOKEN_NOT_SAVED', 'database', "A player's Apple token couldn't be saved to our database. The player is signed in. If it keeps happening, check Neon.");
          }
        }
      }
      return issueSession(req, reply, token, user);
    },
  );

  // Apple's server-to-server notifications (set the URL on the App ID's Sign in with Apple settings).
  app.post('/auth/apple/notifications', { schema: { body: z.object({ payload: z.string().min(1).max(16384) }) } }, async (req) => {
    const event = await deps.identity.verifyAppleNotification(req.body.payload);
    if (event && (event.type === 'consent-revoked' || event.type === 'account-delete')) await endAppleAccess(ctx, event.subject);
    return { ok: true };
  });

  const RawNonce = z.string().min(16).max(128);

  app.post('/auth/google', { schema: { body: z.object({ idToken: z.string().min(1).max(8192), rawNonce: RawNonce, creator: Creator }) } }, async (req, reply) => {
    socialPerIp(req);
    const identity = await deps.identity.verifyGoogle(req.body.idToken, req.body.rawNonce);
    const displayName = [identity.givenName, identity.familyName].filter(Boolean).join(' ') || null;
    const { token, user } = await signInWithIdentity(ctx, identity, { ...sessionMeta(req), displayName, creator: req.body.creator }, signup);
    return issueSession(req, reply, token, user);
  });

  app.post('/auth/logout', async (req, reply) => {
    const token = bearerToken(req) ?? cookieToken(req, web);
    if (token) await revokeSession(ctx.db, token, ctx.now());
    if (isWebClient(req)) clearSessionCookie(reply, web);
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const user = requireUser(req);
    await demoTopUp(req);
    const [balance, seed, viewer] = await Promise.all([getUserCashBalance(ctx.db, user.id), getActiveSeed(ctx, user.id), loadViewerFlags(ctx.db, user.id)]);
    return {
      user: await loadUserDto(ctx.db, user),
      balanceCents: balance.toString(),
      fairness: { ...fairnessStateDto(seed), clientSeedSource: seed.clientSeedSource },
      catalogShared: catalogSharedFor(viewer),
    };
  });

  // What deleting the account would give up, for the confirmation. The app sends balanceCents and
  // items back with DELETE /me; the server refuses (BALANCE_CHANGED) if either changed meanwhile.
  app.get('/me/deletion', async (req) => {
    const user = requireUser(req);
    const p = await deletionPreview(ctx.db, user.id, ctx.now(), await cheapestRip(ctx, await geoOf(req), user.id));
    return {
      paymentsHold: p.paymentsHold,
      balanceCents: p.balanceCents.toString(),
      withdrawableCents: p.withdrawableCents.toString(),
      withdrawableLaterCents: p.withdrawableLaterCents.toString(),
      clearsAt: p.clearsAt?.toISOString() ?? null,
      items: p.items,
      shippingItems: p.shippingItems,
      pendingWithdrawals: p.pendingWithdrawals.map((w) => ({ id: w.id, amountCents: w.amountCents.toString() })),
      ripFirstCents: p.ripFirstCents.toString(),
      withdrawalsEnabled: deps.withdrawalsEnabled === true,
    };
  });

  const DeleteMeBody = z.object({ expectedBalanceCents: CentsString.optional(), expectedItems: z.number().int().min(0).optional() }).nullish();
  app.delete('/me', { schema: { body: DeleteMeBody } }, async (req, reply) => {
    const user = requireUser(req);
    assertRecentSignIn(req, ctx.now(), 'For your security, sign in again, then delete your account.');
    // Forfeit exactly what the user confirmed. An app too old to say only deletes an empty account.
    const deleted = await closeAccount(
      ctx,
      user.id,
      {
        expectedBalanceCents: BigInt(req.body?.expectedBalanceCents ?? '0'),
        expectedItems: req.body?.expectedItems ?? 0,
        withdrawalsEnabled: deps.withdrawalsEnabled === true,
        cheapestRipCents: await cheapestRip(ctx, await geoOf(req), user.id),
      },
      { appleTokens: deps.appleTokens, log: req.log },
    );
    if (isWebClient(req)) clearSessionCookie(reply, web);
    return { ok: true, forfeitedCents: deleted.forfeitedCents.toString(), forfeitedItems: deleted.forfeitedItems };
  });

  // -------------------------------------------------------------------------
  // Onboarding: state + 18+ / Terms. Legal name and birthday (KYC) and the street
  // address (shipping) are collected later, when they're needed.
  // -------------------------------------------------------------------------

  app.put(
    '/me/eligibility',
    {
      schema: {
        body: z.object({
          region: z.string().trim().toUpperCase().refine((r) => (US_STATES as readonly string[]).includes(r), 'Choose a US state'),
          acceptTerms: z.boolean(),
        }),
      },
    },
    async (req) => {
      const user = await saveEligibility(ctx, requireUser(req), req.body);
      return { user: await loadUserDto(ctx.db, user) };
    },
  );

  app.put(
    '/me/profile',
    {
      schema: {
        body: z.object({
          legalFirstName: NamePart,
          legalLastName: NamePart,
          dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
        }),
      },
    },
    async (req) => {
      const user = await updateProfile(ctx, requireUser(req), req.body);
      return { user: await loadUserDto(ctx.db, user) };
    },
  );

  app.put(
    '/me/address',
    {
      schema: {
        body: z.object({
          line1: z.string().trim().min(1).max(100),
          line2: z.string().trim().max(100).nullish(),
          city: z.string().trim().min(1).max(60),
          region: z.string().trim().toUpperCase().refine((r) => (US_STATES as readonly string[]).includes(r), 'Choose a US state'),
          postalCode: z.string().trim().regex(POSTAL_CODE_RE, 'Enter a 5-digit ZIP'),
          recipientName: z.string().trim().min(2).max(80).nullish(),
        }),
      },
    },
    async (req) => {
      const user = requireUser(req);
      // Choosing where parcels go (the first address, or moving a saved one to another place)
      // needs a recent sign-in, and the account's inbox hears about it. A stolen session alone
      // can't pick where a shipment goes. Re-saving the same place or renaming the recipient doesn't.
      const current = await addressFor(ctx.db, user.id);
      const choosesPlace = !current || movesAddress(current, req.body);
      if (choosesPlace) {
        assertRecentSignIn(req, ctx.now(), `For your security, sign in again, then ${current ? 'change' : 'save'} your address.`);
      }
      const saved = await updateAddress(ctx, user, req.body);
      if (choosesPlace) {
        try {
          await deps.email.sendNotice?.(user.email, { kind: 'address_changed', address: addressLine(saved) });
        } catch (err) {
          noticeNotSent(req, user.id, 'address_changed', err);
        }
      }
      return { user: await loadUserDto(ctx.db, user) };
    },
  );

  // The Terms changed since the user last accepted them (user.termsCurrent false): accept again.
  app.post('/me/terms', async (req) => {
    const user = await acceptCurrentTerms(ctx, requireUser(req));
    return { user: await loadUserDto(ctx.db, user) };
  });

  app.post('/me/onboarding/complete', async (req) => {
    const user = await completeOnboarding(ctx, requireUser(req));
    return { user: await loadUserDto(ctx.db, user) };
  });

  // The want list: products to find again, kept with the account. Only the player sees it, and no
  // odds read it. Its own route: the catalog is one shared, edge-cached copy for everyone.
  app.get('/me/wants', async (req) => getWants(ctx, { userId: requireUser(req).id, region: deps.geo.regionFor(req) }));

  const WantKeys = z.array(z.string().min(1).max(WANT_KEY_MAX)).max(WANT_CHANGE_MAX).default([]);
  app.put('/me/wants', { bodyLimit: 256 * 1024, schema: { body: z.object({ add: WantKeys, remove: WantKeys }) } }, async (req) =>
    changeWants(ctx, { userId: requireUser(req).id, region: deps.geo.regionFor(req) }, req.body),
  );

  // -------------------------------------------------------------------------
  // Usernames and public collections
  // -------------------------------------------------------------------------

  app.put('/me/username', { schema: { body: z.object({ username: z.string().max(40) }) } }, async (req) => {
    const user = await chooseUsername(ctx, requireUser(req).id, req.body.username);
    return { user: await loadUserDto(ctx.db, user) };
  });

  app.put('/me/collection/visibility', { schema: { body: z.object({ public: z.boolean() }) } }, async (req) => {
    const user = await setCollectionVisibility(ctx, requireUser(req), req.body.public);
    return { user: await loadUserDto(ctx.db, user) };
  });

  const UsernameParams = z.object({ username: z.string().min(1).max(40) });

  // Open to signed-out visitors, so a shared link works for anyone: only collections their owner
  // made public are served (others look like an unknown name).
  app.get('/users/:username/collection', { schema: { params: UsernameParams } }, async (req) =>
    publicCollection(ctx, req.params.username, { userId: req.user?.id ?? null, region: deps.geo.regionFor(req) }),
  );

  app.post(
    '/users/:username/report',
    { schema: { params: UsernameParams, body: z.object({ reason: z.enum(REPORT_REASONS), note: z.string().trim().max(500).optional() }) } },
    async (req) => {
      await reportPerIp(req);
      await reportUser(ctx, requireUser(req), req.params.username, req.body.reason, req.body.note);
      return { ok: true };
    },
  );

  // -------------------------------------------------------------------------
  // Catalog
  // -------------------------------------------------------------------------

  /**
   * The edge (deploy/src/edge-cache.ts) stores and shares a catalog answer only if it says `public`.
   * Said only for a request that carried nothing that could sign it in: no session, no Authorization
   * header and no cookie at all. Everything else keeps the default no-store (app.ts).
   */
  const sharedByEveryone = <T>(req: FastifyRequest, reply: FastifyReply, body: T): T => {
    if (!req.user && req.headers.authorization === undefined && req.headers.cookie === undefined) reply.header('cache-control', 'public, max-age=0');
    return body;
  };

  // Each category's manifest (noun, shelves, art kind): everything the apps need to show it.
  app.get('/categories', async (req, reply) =>
    sharedByEveryone(req, reply, { categories: await listCategories(ctx, deps.geo.regionFor(req), req.user?.id ?? null) }),
  );

  app.get('/packs', { schema: { querystring: z.object({ category: z.string().max(32).optional() }) } }, async (req, reply) => {
    const region = deps.geo.regionFor(req);
    const userId = req.user?.id ?? null;
    const [packs, categories, features] = await Promise.all([
      listPacks(ctx, { categoryId: req.query.category, region, userId }),
      listCategories(ctx, region, userId),
      viewerFeatures(ctx, region, userId),
    ]);
    // The manifests ride along so the Packs screen builds its shelves from one request.
    return sharedByEveryone(req, reply, { packs, categories, features });
  });

  // `odds=first`: only the odds its page opens on (a pool can be 500 rows, most of the page's download).
  app.get('/packs/:id', { schema: { params: IdParams, querystring: z.object({ odds: z.literal('first').optional() }) } }, async (req, reply) =>
    sharedByEveryone(req, reply, await getPackDetail(ctx, req.params.id, req.user?.id ?? null, { region: deps.geo.regionFor(req), odds: req.query.odds })),
  );

  /** Purchase refusals that mean the player's copy of the pack is out of date. */
  const PACK_MOVED = new Set(['PRICE_CHANGED', 'ODDS_CHANGED', 'PACK_UNAVAILABLE']);
  app.post(
    '/packs/:id/purchase',
    { schema: { params: IdParams, body: z.object({ expectedPriceCents: CentsString.optional(), volatility: z.enum(VOLATILITIES).optional(), expectedOddsVersion: z.string().regex(/^[0-9a-f]{64}$/).optional(), expectedOfferVersion: z.string().regex(/^[0-9a-f]{64}$/).optional() }) } },
    async (req) => {
      const user = requireUser(req);
      if (!(await demoTopUp(req))) {
        await requireProfile(ctx.db, user);
        requireCurrentTerms(user);
      }
      const { pullId, replayed } = await purchasePack(ctx, {
        userId: user.id,
        packId: req.params.id,
        idempotencyKey: idempotencyKey(req),
        geo: await geoOf(req),
        expectedPriceCents: req.body.expectedPriceCents === undefined ? undefined : BigInt(req.body.expectedPriceCents),
        volatility: req.body.volatility,
        expectedOddsVersion: req.body.expectedOddsVersion,
        expectedOfferVersion: req.body.expectedOfferVersion,
      }).catch((err: unknown) => {
        // The player saw this pack as it was: the page they go back to must show it as it is.
        if (err instanceof DomainError && PACK_MOVED.has(err.code)) forgetCatalog(ctx, req.params.id);
        throw err;
      });
      const [pull, balance] = await Promise.all([getPullView(ctx, pullId, user.id), getUserCashBalance(ctx.db, user.id)]);
      return { pull, balanceCents: balance.toString(), replayed };
    },
  );

  // -------------------------------------------------------------------------
  // Pulls and vault
  // -------------------------------------------------------------------------

  // `include=pool` adds each pull's pool snapshot (~25 KB each) for verifying many pulls at once.
  const IncludePool = z.enum(['pool']).optional();

  app.get(
    '/pulls',
    { schema: { querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), include: IncludePool }) } },
    async (req) => {
      const user = requireUser(req);
      // Whose: a page opened as someone else must not take these for its own.
      return { userId: user.id, pulls: await listPulls(ctx, user.id, req.query.limit, { includePool: req.query.include === 'pool' }) };
    },
  );

  app.get('/pulls/:id', { schema: { params: IdParams } }, async (req) => getPullView(ctx, req.params.id, requireUser(req).id));

  app.post(
    '/pulls/:id/sell',
    { schema: { params: IdParams, body: z.object({ expectedOfferCents: CentsString.optional() }) } },
    async (req) => {
      const user = requireUser(req);
      const { soldForCents } = await sellBack(ctx, {
        userId: user.id,
        pullId: req.params.id,
        idempotencyKey: idempotencyKey(req),
        geo: await geoOf(req),
        expectedOfferCents: req.body.expectedOfferCents === undefined ? undefined : BigInt(req.body.expectedOfferCents),
      });
      const [pull, balance] = await Promise.all([getPullView(ctx, req.params.id, user.id), getUserCashBalance(ctx.db, user.id)]);
      return { pull, balanceCents: balance.toString(), soldForCents };
    },
  );

  app.post('/pulls/:id/vault', { schema: { params: IdParams } }, async (req) => {
    const user = requireUser(req);
    await vaultPull(ctx, user.id, req.params.id);
    return { pull: await getPullView(ctx, req.params.id, user.id) };
  });

  app.get('/vault', { schema: { querystring: z.object({ include: IncludePool }) } }, async (req) =>
    getVault(ctx, requireUser(req).id, { includePool: req.query.include === 'pool' }),
  );

  // -------------------------------------------------------------------------
  // Shipping
  // -------------------------------------------------------------------------

  app.get('/pulls/:id/ship-quote', { schema: { params: IdParams } }, async (req) => {
    const q = await shipQuote(ctx, requireUser(req).id, req.params.id);
    return { quote: { ...q, valueCents: q.valueCents.toString(), feeCents: q.feeCents.toString() } };
  });

  app.post(
    '/pulls/:id/ship',
    { schema: { params: IdParams, body: z.object({ expectedFeeCents: CentsString.optional() }) } },
    async (req) => {
      const user = requireUser(req);
      await requireProfile(ctx.db, user);
      const { shipment } = await requestShipment(ctx, {
        userId: user.id,
        pullId: req.params.id,
        idempotencyKey: idempotencyKey(req),
        geo: await geoOf(req),
        expectedFeeCents: req.body.expectedFeeCents === undefined ? undefined : BigInt(req.body.expectedFeeCents),
      });
      const [pull, balance] = await Promise.all([getPullView(ctx, req.params.id, user.id), getUserCashBalance(ctx.db, user.id)]);
      return {
        shipment: shipmentDto({ ...shipment, item: { title: pull.item.display.fullLabel, imageUrl: pull.item.imageUrl } }),
        pull,
        balanceCents: balance.toString(),
      };
    },
  );

  app.get(
    '/shipments',
    { schema: { querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).optional(), cursor: Uuid.optional() }) } },
    async (req) => {
      const { shipments, nextCursor } = await listShipments(ctx, requireUser(req).id, req.query);
      return { shipments: shipments.map(shipmentDto), nextCursor };
    },
  );

  // -------------------------------------------------------------------------
  // Wallet
  // -------------------------------------------------------------------------

  const depositsOpen = () => deps.payments.name !== 'none';
  const depositDto = (d: typeof schema.deposits.$inferSelect) => ({
    id: d.id,
    status: d.status,
    amountCents: d.amountCents.toString(),
    method: 'card',
  });

  const withdrawalIdsIn = (transactions: { detail: { withdrawalId?: string } }[]) => [
    ...new Set(transactions.map((t) => t.detail.withdrawalId).filter((id): id is string => !!id)),
  ];

  // Activity older than what GET /wallet carries.
  app.get(
    '/wallet/transactions',
    { schema: { querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), cursor: Uuid.optional() }) } },
    async (req) => {
      const user = requireUser(req);
      const page = await listWalletTransactions(ctx, user.id, req.query);
      return { ...page, withdrawals: (await withdrawalsById(ctx.db, user.id, withdrawalIdsIn(page.transactions))).map(withdrawalDto(user, ctx.now())) };
    },
  );

  app.get('/wallet', async (req) => {
    const user = requireUser(req);
    const demo = await demoTopUp(req);
    const deadline = Date.now() + walletProviderWaitMs;
    // A check that finishes later (whop): back from Whop's page, the player sees the result even if
    // the webhook hasn't come yet. At most one look per player a minute. A slow answer is still
    // recorded when it comes; this request doesn't wait for it.
    if (deps.withdrawalsEnabled && user.kycStatus === 'pending' && kyc.refresh && kycLooks.due(user.id)) {
      const look = kyc
        .refresh(user.id)
        .then(async (result) => (result && (await recordKycResult(ctx, kyc, user.id, result)) ? result.status : null))
        .catch((err: unknown) => {
          req.log.warn({ err }, 'ID check refresh failed');
          return null;
        });
      const status = await answeredBy(look, deadline, null);
      if (status) user.kycStatus = status;
    }
    // Asked now, so a slow answer is waited for alongside the database reads, not after them.
    const options = answeredBy<('plaid' | 'bank')[]>(
      payoutOptionsFor(user).catch((err: unknown) => {
        req.log.warn({ err }, 'payout options check failed');
        return ['bank'];
      }),
      deadline,
      ['bank'],
    );
    const [wallet, limits, withdrawals] = await Promise.all([
      getWallet(ctx, user.id),
      withdrawalLimits(ctx.db, user.id, ctx.now()),
      listWithdrawals(ctx.db, user.id),
    ]);
    const account = deps.withdrawalsEnabled && user.kycStatus === 'verified' ? await payouts.payoutAccount(user.id) : null;
    const latest = new Set(withdrawals.map((w) => w.id));
    const older = await withdrawalsById(ctx.db, user.id, withdrawalIdsIn(wallet.transactions).filter((id) => !latest.has(id)));
    return {
      // Whose this is: a tab opened for someone else must not show it as theirs.
      userId: user.id,
      ...wallet,
      withdrawableCents: limits.withdrawableCents.toString(),
      unplayedCents: limits.unplayedCents.toString(),
      // Card money Whop hasn't settled: playable now, withdrawable from clearsAt.
      clearingCents: limits.clearingCents.toString(),
      clearsAt: limits.clearsAt?.toISOString() ?? null,
      kycStatus: limits.kycStatus,
      withdrawalsEnabled: deps.withdrawalsEnabled === true,
      // A demo account (src/demo.ts): its balance is play money, so the app never offers it as
      // something to withdraw.
      ...(demo ? { demo: true } : {}),
      // False while there's no processor: Add funds says it opens soon.
      depositsEnabled: depositsOpen(),
      // 'wallet': the one-tap Apple Pay / Google Pay sheet (web asks for a quote only then).
      depositMethods: depositsOpen() ? (deps.payments.quoteWallet && deps.payments.payWallet ? ['card', 'wallet'] : ['card']) : [],
      // How withdrawals are paid: 'whop' = to the bank saved in the app, sent automatically;
      // 'manual' = ops send a bank transfer (details by email).
      payoutMode: payouts.name,
      // Where withdrawals go once the ID check passed, e.g. "Chase ••1234". Null: none saved yet.
      payoutAccount: account ? accountDto(account, user.payoutChangedAt) : null,
      // The ways to add one, best first: 'plaid' (sign in to the bank), 'bank' (typed in). No Venmo since 2026-12-20.
      // Plaid is offered once Whop has said our key may move money (asked in the background when slow).
      payoutOptions: await options,
      // Who checks IDs: 'manual' means ops check it by email.
      kycMode: kyc.name,
      // The latest 20, and any older one a listed transaction points at: every withdrawal row in
      // Activity opens with its status and expected day.
      withdrawals: [...withdrawals, ...older].map(withdrawalDto(user, ctx.now())),
    };
  });

  // Standard bank payouts only. Instant was taken out on 2026-12-15: an app still asking for it is
  // refused, never quietly sent as a standard payout it didn't ask for.
  const PayoutSpeed = z.enum(['standard', 'instant']).optional();
  const standardOnly = (speed: 'standard' | 'instant' | undefined) => {
    if (speed === 'instant') throw new DomainError('VALIDATION', 'Instant payouts are off. Choose 1–5 days.');
  };

  /** Every check on a withdrawal not made yet, then the withdrawal. */
  const makeWithdrawal = async (
    req: FastifyRequest,
    user: UserRow,
    asked: { userId: string; amountCents: bigint; idempotencyKey: string },
    name: { asksName?: boolean; confirmsName?: string },
  ) => {
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', 'Withdrawals are closed');
    await requireProfile(ctx.db, user);
    const account = await payouts.payoutAccount(user.id);
    if (user.kycStatus === 'verified' && !account) {
      throw new DomainError('PAYOUT_ACCOUNT_REQUIRED', 'Add your bank account first');
    }
    // A destination that just replaced another waits 48 hours (an account taken over can't swap in a
    // bank and cash out before the player reads the email about it). Read after the destination, and
    // from the database, not the session's copy: a change writes its time with the destination.
    const [changed] = await ctx.db.select({ at: schema.users.payoutChangedAt }).from(schema.users).where(eq(schema.users.id, user.id));
    const readyAt = account ? payoutReadyAt(changed?.at ?? null) : null;
    if (readyAt) {
      throw new DomainError('INVALID_STATE', "A new bank can be used 48 hours after it's added.", { readyAt: readyAt.toISOString() });
    }
    // Linked banks have Whop's minimum: refused here, before any money moves,
    // never as a payout Whop turns down after the money reached the player's sub-account.
    if (payouts.auto && account?.source && payouts.quote) {
      // One at a time to the player's own account: the sub-account's balance is one pool, and each
      // withdrawal's money must be told apart in it (a refusal or a bounce brings back exactly its own).
      const [open] = await ctx.db
        .select({ id: schema.withdrawals.id })
        .from(schema.withdrawals)
        .where(and(eq(schema.withdrawals.userId, user.id), eq(schema.withdrawals.status, 'requested'), eq(schema.withdrawals.payoutMethod, 'whop_own')))
        .limit(1);
      if (open) throw new DomainError('INVALID_STATE', 'Your last withdrawal is still going out. Try again later.');
      await payouts.quote({ amount: asked.amountCents, account });
    }
    return requestWithdrawal(ctx, {
      ...asked,
      geo: await geoOf(req),
      payout: !payouts.auto || !account
        ? { method: 'bank' }
        : account.source
          ? { method: 'whop_own', payoutMethodId: account.token, source: account.source, label: account.label }
          : { method: 'whop_bank', payoutMethodId: account.token, label: account.label, ...name },
    });
  };

  app.post('/wallet/withdrawals', { schema: { body: z.object({ amountCents: CentsString, speed: PayoutSpeed, asksName: z.boolean().optional(), confirmsName: Uuid.optional() }) } }, async (req) => {
    const user = requireUser(req);
    standardOnly(req.body.speed);
    const asked = { userId: user.id, amountCents: BigInt(req.body.amountCents), idempotencyKey: idempotencyKey(req) };
    const answer = async (w: WithdrawalRow) => ({ withdrawal: withdrawalDto(user, ctx.now())(w), balanceCents: (await getUserCashBalance(ctx.db, user.id)).toString() });
    // A repeat (the answer was lost) gets the withdrawal it made, before every check below: the bank, a
    // hold, the balance or the switch may have changed since. Nothing is sent: the first try or the jobs tick does.
    const earlier = await earlierWithdrawal(ctx, asked);
    if (earlier) return answer(earlier);
    await withdrawPerUser(req);
    const made = await makeWithdrawal(req, user, asked, { asksName: req.body.asksName, confirmsName: req.body.confirmsName }).catch(async (err: unknown) => {
      // The first try may have been saved while this one was looked at: the page forgets a refused key.
      const first = err instanceof DomainError ? await earlierWithdrawal(ctx, asked, err) : null;
      if (!first) throw err;
      return { withdrawal: first, replayed: true };
    });
    // Automatic payouts go out now; one a processor hiccup left unpaid is retried by the jobs tick.
    if (payouts.auto && !made.replayed && made.withdrawal.status === 'requested') await payWithdrawal(ctx, payouts, made.withdrawal.id, req.log);
    const [fresh] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, made.withdrawal.id));
    return answer(fresh ?? made.withdrawal);
  });

  // What a withdrawal of this much costs and what arrives in the bank (Whop's payout fee comes out of it).
  app.get('/wallet/withdrawals/quote', { schema: { querystring: z.object({ amountCents: CentsString, speed: PayoutSpeed }) } }, async (req) => {
    const user = requireUser(req);
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', 'Withdrawals are closed');
    standardOnly(req.query.speed);
    await payoutPerUser(req);
    const amount = BigInt(req.query.amountCents);
    if (amount <= 0n) throw new DomainError('VALIDATION', 'Enter an amount');
    const account = await payouts.payoutAccount(user.id);
    if (!payouts.quote || !account) return { quote: null };
    const q = await payouts.quote({ amount, account });
    return { quote: { amountCents: q.amountCents.toString(), feeCents: q.feeCents.toString(), receiveCents: q.receiveCents.toString() } };
  });

  // ID check before the first withdrawal. Ops check IDs by hand (KYC_PROVIDER=manual): the first
  // call alerts them, and the answer stays `pending` until they record the result.
  app.post('/me/identity/session', async (req) => {
    const user = requireUser(req);
    await identityPerUser(req);
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', 'Withdrawals are closed');
    await requireProfile(ctx.db, user);
    if (user.kycStatus === 'verified') return { status: 'verified', verificationUrl: null };
    // An operator's rejection stands: asking again doesn't reopen the review.
    if (user.kycStatus === 'rejected' && kyc.rejectionIsFinal) return { status: 'rejected', verificationUrl: null };
    const address = await addressFor(ctx.db, user.id);
    // The first deposit asks for these; older accounts are asked here, and the app calls again.
    const missing = missingIdentityDetails(user, address);
    if (!address || !user.legalFirstName || !user.legalLastName || !user.claimedDateOfBirth) {
      throw new DomainError('IDENTITY_DETAILS_REQUIRED', 'Add your legal name, birthday and address first.', { missing });
    }
    const sent = {
      firstName: user.legalFirstName,
      lastName: user.legalLastName,
      dateOfBirth: user.claimedDateOfBirth,
      address: { line1: address.line1, city: address.city, region: address.region, postalCode: address.postalCode, country: address.country },
    };
    const result = await kyc.start({ userId: user.id, email: user.email, ...sent, client: clientKind(req) });
    await recordKycResult(ctx, kyc, user.id, result);
    // Once pending, the details can't change (updateProfile, updateAddress); a change that landed
    // while the check was being started means it was started with old ones.
    if (await dropStaleIdentityCheck(ctx, user.id, sent, result.reference)) {
      throw new DomainError('INVALID_STATE', 'Your details changed while the ID check started. Try again.');
    }
    return { status: result.status, verificationUrl: result.url };
  });

  // Where withdrawals go.
  // `signInFirst`: saving a bank now would be refused for an old sign-in (REAUTH_REQUIRED), so the
  // app asks for a fresh one before the player types their account numbers, not after.
  app.get('/me/payout-account', async (req) => {
    const user = requireUser(req);
    const fresh = { signInFirst: signInFirst(req, ctx.now()) };
    if (!deps.withdrawalsEnabled || user.kycStatus !== 'verified') return { account: null, ...fresh };
    const account = await payouts.payoutAccount(user.id);
    return { account: account ? accountDto(account, user.payoutChangedAt) : null, options: await payoutOptionsFor(user), ...fresh };
  });

  // A bank linked by signing in (Plaid): saved on the player's own Whop sub-account (made
  // by Whop's ID check). Same rules as a typed-in bank: verified, a recent sign-in, rate limited,
  // audited, and the player is emailed when it replaces another.
  const ownMethodsFor = async (req: FastifyRequest) => {
    const user = requireUser(req);
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', 'Withdrawals are closed');
    if (user.kycStatus !== 'verified') throw new DomainError('KYC_REQUIRED', 'Verify your ID first', { kycStatus: user.kycStatus });
    const own = payouts.ownMethods;
    if (!own || !user.whopAccountId || !(await payoutOptionsFor(user)).includes('plaid')) throw new DomainError('FEATURE_DISABLED', 'Enter your account and routing number instead.');
    await requireProfile(ctx.db, user);
    assertRecentSignIn(req, ctx.now(), 'Sign in again to change where withdrawals go.');
    await payoutPerUser(req);
    return { user, own, source: user.whopAccountId };
  };
  /**
   * The player is emailed whenever where their withdrawals go is set, the first time too (someone in
   * their account adding a bank is news). A replaced one (not the first) also waits 48 hours before
   * a withdrawal can use it. Returns when it changed (null: the first one, no wait).
   */
  const markDestinationChanged = async (req: FastifyRequest, user: UserRow, before: PayoutAccount | null, account: PayoutAccount, at: Date | null): Promise<Date | null> => {
    await deps.email
      .sendNotice?.(user.email, { kind: 'payout_destination_changed', destination: account.label, ...(at ? { readyAt: new Date(at.getTime() + PAYOUT_CHANGE_WAIT_MS) } : {}) })
      ?.catch((err: unknown) => noticeNotSent(req, user.id, 'payout_destination_changed', err));
    return at;
  };
  const recordNewDestination = async (req: FastifyRequest, user: UserRow, before: PayoutAccount | null, account: PayoutAccount, changedAt: Date | null): Promise<Date | null> => {
    await writeAudit(ctx.db, {
      actor: { type: 'user', userId: user.id },
      action: 'payout_account.changed',
      entityType: 'user',
      entityId: user.id,
      before: before ? { label: before.label, kind: before.kind ?? 'bank' } : null,
      after: { label: account.label, kind: account.kind ?? 'bank' },
    });
    return markDestinationChanged(req, user, before, account, changedAt);
  };

  // Plaid Link opens on our page with this token (Whop's Plaid: the bank is linked to the sub-account).
  app.post('/me/payout-account/plaid/token', async (req) => {
    const { user, own, source } = await ownMethodsFor(req);
    return { linkToken: await own.plaidLinkToken({ userId: user.id, source }) };
  });

  app.put('/me/payout-account/plaid', { schema: { body: z.object({ publicToken: z.string().trim().regex(/^public-[A-Za-z0-9-]{8,200}$/, 'Link your bank again') }) } }, async (req) => {
    const { user, own, source } = await ownMethodsFor(req);
    const before = await payouts.payoutAccount(user.id);
    // Whether it replaced one (and so waits) is decided as it is saved, not from `before`: two saves
    // at once can both read "none yet".
    const { account, changedAt } = await own.savePlaid({ userId: user.id, source, publicToken: req.body.publicToken });
    await recordNewDestination(req, user, before, account, changedAt);
    return { account: accountDto(account, changedAt) };
  });

  // Save (or replace) the bank withdrawals go to (PAYOUTS_PROVIDER=whop). The numbers go straight to
  // Whop and are never stored or logged here; the account is in the player's legal name. Changing it
  // needs a recent sign-in, and the player is emailed.
  app.put(
    '/me/payout-account/bank',
    {
      schema: {
        body: z.object({
          routingNumber: z.string().trim().regex(/^\d{9}$/, 'Enter the 9-digit routing number'),
          accountNumber: z.string().trim().regex(/^\d{4,17}$/, 'Enter the account number (digits only)'),
          accountType: z.enum(['checking', 'savings']),
        }),
      },
    },
    async (req) => {
      const user = requireUser(req);
      if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', 'Withdrawals are closed');
      if (!payouts.saveBank) throw new DomainError('FEATURE_DISABLED', 'Send your bank details by email for now.');
      if (user.kycStatus !== 'verified') throw new DomainError('KYC_REQUIRED', 'Verify your ID first', { kycStatus: user.kycStatus });
      await requireProfile(ctx.db, user);
      assertRecentSignIn(req, ctx.now(), 'Sign in again to change where withdrawals go.');
      await payoutPerUser(req);
      if (!validRoutingNumber(req.body.routingNumber)) throw new DomainError('VALIDATION', "That routing number isn't valid", { field: 'routingNumber' });
      const address = await addressFor(ctx.db, user.id);
      if (!address || !user.legalFirstName || !user.legalLastName) {
        throw new DomainError('IDENTITY_DETAILS_REQUIRED', 'Add your legal name and address first.', { missing: missingIdentityDetails(user, address) });
      }
      const before = await payouts.payoutAccount(user.id);
      const firstName = user.legalFirstName;
      const lastName = user.legalLastName;
      const { account, changedAt } = await payouts.saveBank!({
        userId: user.id,
        bank: req.body,
        recipient: {
          firstName,
          lastName,
          email: user.email,
          address: { line1: address.line1, city: address.city, region: address.region, postalCode: address.postalCode, country: address.country },
        },
      });
      await writeAudit(ctx.db, {
        actor: { type: 'user', userId: user.id },
        action: 'payout_account.changed',
        entityType: 'user',
        entityId: user.id,
        before: before ? { label: before.label } : null,
        after: { label: account.label },
      });
      // An email every time; a change (not the first bank) also waits 48 hours.
      await markDestinationChanged(req, user, before, account, changedAt);
      return { account: accountDto(account, changedAt) };
    },
  );

  // Manual payouts: where to send bank details (an email).
  app.post('/me/payout-account/link', async (req) => {
    const user = requireUser(req);
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', 'Withdrawals are closed');
    if (user.kycStatus !== 'verified') throw new DomainError('KYC_REQUIRED', 'Verify your ID first', { kycStatus: user.kycStatus });
    if (!payouts.payoutAccountLinkUrl) throw new DomainError('INVALID_STATE', 'Add your bank in the app');
    return { url: await payouts.payoutAccountLinkUrl(user.id, clientKind(req)) };
  });

  const payerOf = (req: FastifyRequest, user: ReturnType<typeof requireUser>, address: Awaited<ReturnType<typeof addressFor>>): Payer => ({
    email: user.email,
    firstName: user.legalFirstName,
    lastName: user.legalLastName,
    address: address ? { line1: address.line1, city: address.city, region: address.region, postalCode: address.postalCode, country: address.country } : null,
    ip: clientIp(req),
  });

  app.post('/wallet/deposit', { schema: { body: z.object({ amountCents: CentsString, method: z.literal('card').optional() }) } }, async (req) => {
    const user = requireUser(req);
    await depositPerUser(req);
    if (!depositsOpen()) throw new DomainError('FEATURE_DISABLED', DEPOSITS_CLOSED_MESSAGE);
    const provider = deps.payments;
    await requireProfile(ctx.db, user);
    requireCurrentTerms(user);
    await assertNoHold(ctx.db, user.id, 'self');
    const address = await addressFor(ctx.db, user.id);
    // The first deposit collects the legal name, birthday and home address, before any deposit
    // exists: the card is charged in that name, and the ID check uses them later. A blocked
    // region is told so first, rather than asked for details it can't use.
    const missing = await detailsNeededToDeposit(ctx.db, user, address);
    if (missing.length > 0) {
      await assertRegionAllows(ctx, await geoOf(req), { feature: 'deposits' });
      throw new DomainError('IDENTITY_DETAILS_REQUIRED', 'Add your legal name, birthday and address first.', { missing });
    }
    const res = await startDeposit(ctx, provider, {
      userId: user.id,
      amountCents: BigInt(req.body.amountCents),
      idempotencyKey: idempotencyKey(req),
      geo: await geoOf(req),
      payer: payerOf(req, user, address),
      client: clientKind(req),
    });
    return {
      deposit: depositDto(res.deposit),
      // Whop's checkout: the web app embeds it by id, the iOS app opens the page.
      checkoutUrl: res.checkoutUrl,
      checkoutId: res.checkoutId,
      balanceCents: res.balanceCents.toString(),
    };
  });

  // The app checks here after paying, until the webhook has credited the deposit.
  app.get('/wallet/deposits/:id', { schema: { params: IdParams } }, async (req) => {
    const user = requireUser(req);
    const [dep] = await ctx.db
      .select()
      .from(schema.deposits)
      .where(and(eq(schema.deposits.id, req.params.id), eq(schema.deposits.userId, user.id)));
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    return {
      deposit: depositDto(dep),
      // Its latest Apple Pay / Google Pay charge, so a page that reloaded mid-charge knows how it went.
      charge: await latestCharge(ctx, dep.id),
      balanceCents: (await getUserCashBalance(ctx.db, user.id)).toString(),
    };
  });

  // Apple Pay in the iOS app: the deposit is made as for the checkout, then priced with tax for the
  // sheet, then the sheet's token is charged. The webhook credits it, exactly as for the checkout.
  const walletDeposit = async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const user = requireUser(req);
    await depositPerUser(req);
    const provider = deps.payments;
    if (!provider.quoteWallet || !provider.payWallet) throw new DomainError('FEATURE_DISABLED', 'Apple Pay is not available. Pay by card.');
    const [dep] = await ctx.db
      .select()
      .from(schema.deposits)
      .where(and(eq(schema.deposits.id, req.params.id), eq(schema.deposits.userId, user.id)));
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    if (dep.status !== 'pending' || dep.provider !== provider.name) throw new DomainError('INVALID_STATE', 'This deposit is already settled.');
    await assertNoHold(ctx.db, user.id, 'self');
    return { user, dep, provider, payer: payerOf(req, user, await addressFor(ctx.db, user.id)) };
  };

  // Apple Pay and Google Pay on the web: the browser must open the sheet inside the tap, so the
  // total with tax is quoted for the amount before any deposit exists. Refused (and the web shows
  // the card checkout alone) until the first deposit's details are in.
  /**
   * A wallet quote handed to the app is Whop's quote id signed with its amount and the player:
   * paying a deposit takes back only a quote made for that amount and that player. Without this a
   * $10 quote could be sent to pay a $2,500 deposit (Whop charges the quote; we credit the deposit).
   * Stateless (survives a restart); the app treats the string as opaque.
   */
  const quoteSig = (quoteId: string, amount: bigint, userId: string) =>
    createHmac('sha256', deps.sessionSecret).update(`wallet-quote:${quoteId}:${amount}:${userId}`).digest('base64url');
  const signedQuote = (quoteId: string, amount: bigint, userId: string) => `${quoteId}~${amount}~${quoteSig(quoteId, amount, userId)}`;
  const quoteFor = (signed: string, amount: bigint, userId: string): string => {
    const [quoteId, forAmount, sig] = signed.split('~');
    const want = quoteId && forAmount === amount.toString() ? Buffer.from(quoteSig(quoteId, amount, userId)) : null;
    const got = Buffer.from(sig ?? '');
    if (!quoteId || !want || want.length !== got.length || !timingSafeEqual(want, got)) {
      throw new DomainError('VALIDATION', 'That price is out of date. Try again.');
    }
    return quoteId;
  };

  const sharedWalletQuotes = walletQuotes(() => ctx.now().getTime());

  app.post('/wallet/deposit/quote', { schema: { body: z.object({ amountCents: CentsString }) } }, async (req) => {
    const user = requireUser(req);
    await walletQuotePerUser(req);
    const provider = deps.payments;
    if (!depositsOpen() || !provider.quoteWallet) throw new DomainError('FEATURE_DISABLED', 'Pay by card.');
    await requireProfile(ctx.db, user);
    requireCurrentTerms(user);
    await assertNoHold(ctx.db, user.id, 'self');
    const address = await addressFor(ctx.db, user.id);
    const missing = await detailsNeededToDeposit(ctx.db, user, address);
    if (missing.length > 0) throw new DomainError('IDENTITY_DETAILS_REQUIRED', 'Add your legal name, birthday and address first.', { missing });
    const amount = BigInt(req.body.amountCents);
    if (amount < MIN_DEPOSIT_CENTS || amount > MAX_DEPOSIT_CENTS) throw new DomainError('VALIDATION', 'Pick an amount between $10 and $2,500.');
    // One call to Whop for the sheet and its wallet button, and none while Whop answers 429 (wallet-quotes.ts).
    const payer = payerOf(req, user, address);
    const quote = await sharedWalletQuotes.quote({ userId: user.id, amount, payer }, () => provider.quoteWallet!({ amount, payer }));
    return { quoteId: signedQuote(quote.quoteId, amount, user.id), totalCents: quote.totalCents.toString(), accountId: quote.sheet.accountId, environment: quote.sheet.environment };
  });

  app.post('/wallet/deposits/:id/apple-pay/quote', { schema: { params: IdParams } }, async (req) => {
    const { user, dep, provider, payer } = await walletDeposit(req);
    const quote = await provider.quoteWallet!({ amount: dep.amountCents, payer });
    return { quoteId: signedQuote(quote.quoteId, dep.amountCents, user.id), totalCents: quote.totalCents.toString(), accountId: quote.sheet.accountId, environment: quote.sheet.environment };
  });

  app.post(
    '/wallet/deposits/:id/apple-pay',
    { schema: { params: IdParams, body: z.object({ quoteId: z.string().min(1).max(400), confirmationToken: z.string().regex(/^ctok_[A-Za-z0-9_]+$/), chargeId: Uuid.optional() }) } },
    async (req) => {
      const { user, dep, provider, payer } = await walletDeposit(req);
      // Only a quote made for this deposit's amount, for this player.
      const quoteId = quoteFor(req.body.quoteId, dep.amountCents, user.id);
      // Written down first: from here on, it may have charged.
      const chargeId = await beginCharge(ctx, { depositId: dep.id, chargeId: req.body.chargeId });
      // Never changes what the player is told: a charge whose end couldn't be written stays in flight, then unknown.
      const ended = (end: { status: 'declined'; reason: ChargeDecline } | { status: 'unknown' | 'paid' }) =>
        settleCharge(ctx, { depositId: dep.id, chargeId, ...end }).catch((err: unknown) => req.log.error({ err, depositId: dep.id, chargeId, ...end }, 'could not write how a wallet charge ended'));
      sharedWalletQuotes.spent(quoteId);
      let paid;
      try {
        paid = await provider.payWallet!({ depositId: dep.id, chargeId, userId: user.id, amount: dep.amountCents, payer, quoteId, confirmationToken: req.body.confirmationToken });
      } catch (err) {
        req.log.warn({ err, depositId: dep.id }, 'Apple Pay charge refused');
        // Whop's own refusal, in so many words (a card declined, a token refused): nothing was charged.
        if (err instanceof WhopError && readRefusal(err.status, err.body).clear) {
          await ended({ status: 'declined', reason: 'declined' });
          // Recorded like a card declined at checkout, so many players declined at once is heard
          // (decline-watch.ts): Whop refusing every wallet payment looks like this from here.
          await recordPaymentDecline(ctx, { depositId: dep.id, provider: provider.name, attempt: `wallet:${req.body.confirmationToken}`, reason: inWords(`Whop error ${err.status}`, err.said, false) });
          throw new DomainError('PAYMENT_DECLINED', "That payment didn't go through. Try again or pay by card.");
        }
        // Rate limited: Whop turned the request away before charging anything. "Busy, try again."
        if (err instanceof WhopError && isRateLimit(err.status, err.body)) {
          await ended({ status: 'declined', reason: 'busy' });
          throw err;
        }
        // Ours, before Whop was asked (the address is gone).
        if (isDomainError(err)) {
          await ended({ status: 'declined', reason: 'not_sent' });
          throw err;
        }
        await ended({ status: 'unknown' });
        // Anything else (no answer in time, Whop failing on its side, a 4xx or an answer we can't read) may
        // have charged the player. Calling it a decline invited a second payment on the same deposit.
        // Whop's own failures are told by whopClient; the rest are told here, with a 4xx that doesn't say no.
        if (!(err instanceof WhopError) || err.status < 500) {
          await Promise.resolve(
            ctx.alerts.send({
              severity: 'warning',
              code: 'DEPOSIT_WALLET_PAY_FAILED',
              message: `Wallet pay for deposit ${dep.id} failed without a refusal from Whop: ${(err instanceof Error ? err.message : String(err)).slice(0, 300)}. If Whop took it, the webhook or the 10-minute watch credits it.`,
              data: { depositId: dep.id, userId: user.id },
            }),
          ).catch(() => undefined);
        }
        throw new DomainError('PAYMENT_UNCONFIRMED', "We couldn't confirm that payment yet. If it went through, your balance will update.");
      }
      // A decline can also come back as an answer (HTTP 200) with a declined status: recorded the same way.
      if (isDeclinedPaymentStatus(paid.status)) {
        await ended({ status: 'declined', reason: 'declined' });
        await recordPaymentDecline(ctx, { depositId: dep.id, provider: provider.name, attempt: paid.paymentId, reason: paid.declineReason ?? null });
      }
      // Anything else is Whop still deciding: in flight, until its webhook says.
      if (isPaidPaymentStatus(paid.status)) await ended({ status: 'paid' });
      return { status: paid.status, clientSecret: paid.clientSecret };
    },
  );

  // -------------------------------------------------------------------------
  // Fairness
  // -------------------------------------------------------------------------

  // `serverSeedHash` is the commitment the device was shown: the seed is taken only for that pair.
  // Apps from before device-picked seeds send neither field and keep working as they did.
  const ClientSeedBody = z.object({
    clientSeed: z.string(),
    serverSeedHash: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    onlyIfServerPicked: z.boolean().optional(),
  });
  app.post('/fairness/client-seed', { schema: { body: ClientSeedBody } }, async (req) => {
    const { clientSeed, serverSeedHash, onlyIfServerPicked } = req.body;
    const seed = await setClientSeed(ctx, requireUser(req).id, clientSeed, { serverSeedHash, onlyIfServerPicked });
    return { ...fairnessStateDto(seed), clientSeedSource: seed.clientSeedSource };
  });

  app.post('/fairness/rotate', async (req) => {
    const { revealed, next } = await rotateSeed(ctx, requireUser(req).id);
    return {
      revealed: { serverSeed: revealed.serverSeed, serverSeedHash: revealed.serverSeedHash, clientSeed: revealed.clientSeed, noncesUsed: revealed.noncesUsed },
      next: { ...fairnessStateDto(next), clientSeedSource: next.clientSeedSource },
    };
  });

  // -------------------------------------------------------------------------
  // Webhooks
  // -------------------------------------------------------------------------

  // Whop: deposits paid, refunded or disputed, and payouts that bounced. Signed (Standard Webhooks);
  // a 2xx tells Whop to stop retrying, so anything that fails answers 500 and comes again.
  const whopProvider = () => deps.paymentProviders?.find((x) => x.name === 'whop') ?? deps.payments;
  const handledWebhooks = new Set<string>();
  // A rotated or wrong secret refuses every real event: deposits then wait for the 10-minute watch.
  // Anyone can post here, so it is told at most hourly.
  let badSignatureToldAt = Number.NEGATIVE_INFINITY;
  app.post('/webhooks/whop', async (req, reply) => {
    const secrets = deps.whopWebhookSecrets ?? [];
    if (!secrets.length) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Whop is not configured', details: {} } });
    const h = (name: string) => {
      const v = req.headers[name];
      return Array.isArray(v) ? v[0] : v;
    };
    const id = h('webhook-id');
    if (!verifyWhopWebhook(req.rawBody ?? '', { id, timestamp: h('webhook-timestamp'), signature: h('webhook-signature') }, secrets)) {
      req.log.warn({ webhookId: id ?? null }, 'Whop webhook with a bad signature');
      const t = ctx.now().getTime();
      if (t - badSignatureToldAt >= 60 * 60_000) {
        badSignatureToldAt = t;
        await Promise.resolve(
          ctx.alerts.send({
            severity: 'warning',
            code: 'WHOP_WEBHOOK_REFUSED',
            message: "A webhook to /webhooks/whop failed its signature check. If it's Whop's (its webhook secret changed?), deposits are credited only by the 10-minute watch until WHOP_WEBHOOK_SECRET matches.",
            data: { webhookId: id ?? null, signed: Boolean(h('webhook-signature')) },
          }),
        ).catch(() => undefined);
      }
      return reply.status(401).send({ error: { code: 'UNAUTHENTICATED', message: 'Bad webhook signature', details: {} } });
    }
    // A redelivery of one already handled (every branch is idempotent anyway; this skips the work).
    if (id && handledWebhooks.has(id)) return { received: true };
    await handleWhopEvent(ctx, whopProvider(), req.body as WhopEvent, req.log, { kyc, email: deps.email, accountId: deps.whopAccountId });
    if (id) {
      if (handledWebhooks.size > 5_000) handledWebhooks.clear();
      handledWebhooks.add(id);
    }
    return { received: true };
  });
}
