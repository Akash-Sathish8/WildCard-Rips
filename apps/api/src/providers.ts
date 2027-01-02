import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { DomainError, formatUsd, logAlert, maskAlert, normalizeRegion, type AlertSink, type PaymentsProvider } from '@rip/core';
import { INVITE_ONLY_MESSAGE } from './auth';
import { inWords, whatWasSaid, whyNoAnswer } from './provider-said';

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

/** Account emails that carry no code. */
export type AccountNotice =
  /** Email sign-in for an address with no account and no invite. */
  | { kind: 'invite_only' }
  /** Email sign-in for an address without a password whose codes are paused for too many wrong guesses today. */
  | { kind: 'codes_paused' }
  /** A saved shipping address was replaced; `address` is the new one, on one line. */
  | { kind: 'address_changed'; address: string }
  /** Where withdrawals go was changed; `destination` says where, on one line. */
  | { kind: 'payout_destination_changed'; destination: string; /** A replaced destination: when withdrawals can first go there. */ readyAt?: Date }
  /** A won item left, or its tracking was corrected. */
  | { kind: 'shipped'; title: string; carrier: string; trackingNumber: string }
  /** A parcel lost, damaged or wrong was credited to the balance (ops ship:credit). */
  | { kind: 'parcel_credited'; title: string; valueCents: bigint; feeCents: bigint }
  /** Support moved the account to another address: told to the one it left and the one it uses now. */
  | { kind: 'email_moved_from' }
  | { kind: 'email_moved_to' }
  /** The password was reset with an emailed code. */
  | { kind: 'password_changed' }
  /** The ID check (KYC_PROVIDER=whop) finished after the player left the app. */
  | { kind: 'identity_verified' }
  | { kind: 'identity_rejected' };

export interface EmailSender {
  readonly name: string;
  /** `maxWaitMs`: how long the email may wait for its turn to go out (the sender's own, short, default). */
  sendLoginCode(to: string, code: string, maxWaitMs?: number): Promise<void>;
  /** Forgot password. Optional so test doubles can leave it out; then nothing is sent. */
  sendPasswordResetCode?(to: string, code: string, maxWaitMs?: number): Promise<void>;
  /** Optional so test doubles can leave it out; then nothing is sent. */
  sendNotice?(to: string, notice: AccountNotice, maxWaitMs?: number): Promise<void>;
}

/** The carrier's tracking page, or null for a carrier we don't know (web: ShipmentsView.tsx says the same). */
function trackingUrl(carrier: string, number: string): string | null {
  const n = encodeURIComponent(number);
  switch (carrier.toLowerCase()) {
    case 'ups':
      return `https://www.ups.com/track?tracknum=${n}`;
    case 'usps':
      return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
    case 'fedex':
      return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
    default:
      return null;
  }
}

/** "Thu, Dec 17, 2:15 PM ET": players are across the US; ET is the one time we name. */
const whenET = (d: Date): string =>
  `${d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} ET`;

/** Subject and text of each notice. */
export function noticeEmail(notice: AccountNotice): { subject: string; text: string } {
  switch (notice.kind) {
    case 'invite_only':
      return {
        subject: 'Wildcard is invite-only for now',
        text: `${INVITE_ONLY_MESSAGE}\n\nIf you didn't try to sign up, you can ignore this email.`,
      };
    case 'codes_paused':
      return {
        subject: 'Sign-in codes paused for today',
        text: `Someone entered too many wrong sign-in codes for this email today, so codes are paused for it. Nobody got in.\n\nTo sign in now, use Apple or Google, or Forgot password on the sign-in screen. Codes work again within a day.`,
      };
    case 'address_changed':
      return {
        subject: 'Your shipping address was changed',
        text: `The shipping address on your Wildcard account is now:\n\n${notice.address}\n\nIf this wasn't you, write to support@ripwildcard.com right away.`,
      };
    case 'payout_destination_changed':
      // A replaced destination waits 48 hours: say until when, the window to stop a change that wasn't theirs.
      return notice.readyAt
        ? {
            subject: 'Where your withdrawals go',
            text: `Withdrawals from your Wildcard account will go to:\n\n${notice.destination}\n\nfrom ${whenET(notice.readyAt)}. If this wasn't you, write to support@ripwildcard.com before then.`,
          }
        : {
            subject: 'Where your withdrawals go',
            text: `Withdrawals from your Wildcard account now go to:\n\n${notice.destination}\n\nIf this wasn't you, write to support@ripwildcard.com right away.`,
          };
    case 'shipped': {
      const url = trackingUrl(notice.carrier, notice.trackingNumber);
      return {
        subject: 'Your item shipped',
        text: `${notice.title} is on its way.\n\n${notice.carrier} ${notice.trackingNumber}${url ? `\n${url}` : ''}`,
      };
    }
    case 'parcel_credited':
      return {
        subject: 'We credited your balance',
        text: `We're sorry about your order: ${notice.title}.\n\nWe added ${formatUsd(notice.valueCents + notice.feeCents)} to your Wildcard balance: ${formatUsd(notice.valueCents)} for the item, its value when you pulled it${notice.feeCents > 0n ? `, and ${formatUsd(notice.feeCents)} for shipping` : ''}.`,
      };
    case 'email_moved_from':
      return {
        subject: 'Your Wildcard account has a new email',
        text: "Support moved your Wildcard account to another email address, so this one can't sign in to it any more. The account is locked for now.\n\nIf you didn't ask for this, write to support@ripwildcard.com right away.",
      };
    case 'email_moved_to':
      return {
        subject: 'Your Wildcard account has a new email',
        text: "Support moved your Wildcard account to this email address. It's locked while we finish checking the change, so you can't sign in yet.\n\nWe'll write when it's open. Then sign in with this address and choose a new password.\n\nIf you didn't ask for this, write to support@ripwildcard.com.",
      };
    case 'password_changed':
      return {
        subject: 'Your password was changed',
        text: "Your Wildcard password was just changed, and you're signed out everywhere else.\n\nIf this wasn't you, write to support@ripwildcard.com right away.",
      };
    case 'identity_verified':
      return {
        subject: "You're verified",
        text: 'Your ID check passed. You can withdraw now: open Wildcard and go to Wallet.',
      };
    case 'identity_rejected':
      return {
        subject: "Your ID check didn't pass",
        text: "Your ID check didn't pass, so withdrawals stay closed. Write to support@ripwildcard.com if you think that's wrong.",
      };
  }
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
    async sendNotice(to, notice) {
      log(`[email] ${notice.kind} notice for ${to}: ${noticeEmail(notice).subject}`);
    },
  };
}

/** The email provider couldn't take the email (down, over quota, too slow): the API answers 503. */
export class EmailUnavailable extends Error {
  readonly code = 'EMAIL_UNAVAILABLE';
  /**
   * `pace`: Resend was not asked, because this email's turn at our own pace was too far off
   * (`turnInMs` from now).
   */
  constructor(
    message: string,
    readonly reason: 'provider' | 'pace' = 'provider',
    readonly turnInMs: number | null = null,
  ) {
    super(message);
  }
}

/**
 * Resend's REST API. `from` must be on a domain verified in Resend, e.g. "WildCard <login@wildcard.example.com>".
 * Each send waits at most 8 s and is tried once more after a 429, a 5xx or a dropped connection.
 */
/**
 * Resend's Idempotency-Key: the same email to the same address within a minute is sent once.
 * The text counts too: most notices have a fixed subject, and Resend answers 409 to a used key with
 * another body (2027-01-02: the second of two address changes in a minute was never emailed).
 * Resend refuses keys over 256 characters; an address can be 254, so the email goes in as a
 * SHA-256 (a long key would refuse every email to that address, as Whop's did on 2026-12-11).
 */
export function resendKey(to: string, subject: string, text: string, nowMs: number): string {
  return `email:${createHash('sha256').update(`${to}\n${subject}\n${text}`).digest('hex')}:${Math.floor(nowMs / 60_000)}`;
}

/**
 * Paces every call to Resend from this process (sign-in codes, notices, alerts, texts): Resend
 * allows 10 requests a second per team, all keys together, and answers 429 past it. A burst of
 * sign-ups waits its turn for a moment instead of failing at once and having the whole crowd
 * retry together. One API container, so this is the whole site's rate.
 */
export class SendPacer {
  private nextAt = 0;
  constructor(
    readonly perSecond: number,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
  ) {}

  /** How far off the next turn is. */
  turnInMs(): number {
    return Math.max(0, this.nextAt - this.now());
  }

  /** Wait for a turn; false (no turn taken) when it would be later than `maxWaitMs` from now. */
  async take(maxWaitMs: number): Promise<boolean> {
    const t = this.now();
    const at = Math.max(t, this.nextAt);
    if (at - t > maxWaitMs) return false;
    this.nextAt = at + 1000 / this.perSecond;
    if (at > t) await this.sleep(at - t);
    return true;
  }
}

/** Of our pace for Resend, what is kept for alerts, so emails to players can never use it. */
export const ALERTS_PER_SECOND = 1;

/**
 * Something that hands out turns to call Resend. `news` marks routine ops news (a shipment to
 * pack, a withdrawal asked for): it waits behind every other alert, however long, and is never refused.
 */
export interface Turns {
  take(maxWaitMs: number, news?: boolean): Promise<boolean>;
}

/**
 * The alerts' own turns: a line, not a booking, so an alert that matters can step in front of
 * routine news already waiting. News goes out in order behind it, late rather than not at all.
 */
export class AlertLane {
  private nextAt = 0;
  private line: { news: boolean; go: () => void }[] = [];
  private running = false;
  constructor(
    readonly perSecond: number,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
  ) {}

  /** How long a new arrival would wait: news behind the whole line, anything else behind non-news only. */
  turnInMs(news: boolean): number {
    const ahead = news ? this.line.length : this.line.filter((w) => !w.news).length;
    return Math.max(0, this.nextAt - this.now()) + (ahead * 1000) / this.perSecond;
  }

  take(maxWaitMs: number, news = false): Promise<boolean> {
    if (!news && this.turnInMs(false) > maxWaitMs) return Promise.resolve(false);
    return new Promise((done) => {
      const waiter = { news, go: () => done(true) };
      const firstNews = news ? -1 : this.line.findIndex((w) => w.news);
      if (firstNews === -1) this.line.push(waiter);
      else this.line.splice(firstNews, 0, waiter);
      void this.run();
    });
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.line.length) {
        const wait = this.nextAt - this.now();
        if (wait > 0) await this.sleep(wait);
        const next = this.line.shift()!;
        this.nextAt = Math.max(this.now(), this.nextAt) + 1000 / this.perSecond;
        next.go();
      }
    } finally {
      this.running = false;
    }
  }
}

/**
 * Our pace for Resend, split in two lanes: sign-in emails may now be booked a minute ahead
 * (EMAIL_QUEUE_WAIT_MS) and an alert waits 20 s at most, so alerts have a lane players never use.
 * An alert takes whichever lane's turn is sooner: its own when players are queued, the players'
 * too when they are not (a rush of shipment alerts goes out at the whole pace, as before).
 * On the alerts' own lane routine news (`Turns`) lets every other alert go first, so twenty
 * shipments asked for in a crowd cannot use up the turns a LEDGER_DRIFT needs.
 * Together the lanes never ask Resend for more than `perSecond`.
 */
export function resendPacers(perSecond: number, now?: () => number, sleep?: (ms: number) => Promise<void>): { players: SendPacer; alerts: Turns } {
  const kept = Math.min(ALERTS_PER_SECOND, perSecond / 2);
  const players = new SendPacer(perSecond - kept, now, sleep);
  const own = new AlertLane(kept, now, sleep);
  return {
    players,
    alerts: {
      take: (maxWaitMs, news = false) =>
        players.turnInMs() < own.turnInMs(news) ? players.take(news ? Number.POSITIVE_INFINITY : maxWaitMs) : own.take(maxWaitMs, news),
    },
  };
}

/** How long an answer waits for its email's turn. */
const EMAIL_TURN_WAIT_MS = 6_000;
/**
 * How long an email sent behind its answer may wait for its turn: a crowd signing up in the same
 * seconds gets its codes in order over the next minute (480 at 8 a second) instead of "try again".
 * The queue is this process's memory: a restart loses what is waiting, and the player asks again.
 */
export const EMAIL_QUEUE_WAIT_MS = 60_000;

/** Resend's `retry-after` (seconds), else the default, at most 3 s, with jitter so a crowd doesn't retry at once. */
function retryDelay(res: Response | null, defaultMs: number): number {
  const after = Number(res?.headers.get('retry-after'));
  const base = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 3_000) : defaultMs;
  return base + Math.floor(Math.random() * Math.max(1, defaultMs / 2));
}

/** What Resend answered: its status and code. Its words can repeat the address, the subject or the code in it (provider-said.ts). */
function resendSaid(res: Response, text: string): string {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = { message: text };
  }
  const said = inWords(`Resend error ${res.status}`, whatWasSaid(body));
  return res.status === 401 || res.status === 403 ? `${said}: check the API key and the sending domain in Resend` : said;
}

export function resendEmailSender(apiKey: string, from: string, doFetch: typeof fetch = fetch, retryDelayMs = 1_000, pacer?: SendPacer): EmailSender {
  type Attempt = { ok: true } | { ok: false; retry: boolean; why: string; res: Response | null; turnInMs?: number };
  const attempt = async (to: string, subject: string, text: string, maxWaitMs: number): Promise<Attempt> => {
    if (pacer && !(await pacer.take(maxWaitMs))) return { ok: false, retry: false, why: 'too many emails going out right now (our own pace for Resend)', res: null, turnInMs: pacer.turnInMs() };
    try {
      const res = await doFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', 'idempotency-key': resendKey(to, subject, text, Date.now()) },
        body: JSON.stringify({ from, to: [to], subject, text }),
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return { ok: true };
      return { ok: false, retry: res.status === 429 || res.status >= 500, why: resendSaid(res, await res.text()), res };
    } catch (err) {
      // Its answer breaking off counts too, whatever its status.
      return { ok: false, retry: true, why: `Resend didn't answer (${whyNoAnswer(err)})`, res: null };
    }
  };
  const send = async (to: string, subject: string, text: string, maxWaitMs = EMAIL_TURN_WAIT_MS) => {
    let r = await attempt(to, subject, text, maxWaitMs);
    if (!r.ok && r.retry) {
      const wait = retryDelayMs === 0 ? 0 : retryDelay(r.res, retryDelayMs);
      await new Promise((done) => setTimeout(done, wait));
      r = await attempt(to, subject, text, maxWaitMs);
    }
    if (!r.ok) throw new EmailUnavailable(r.why, r.turnInMs === undefined ? 'provider' : 'pace', r.turnInMs ?? null);
  };
  return {
    name: 'resend',
    async sendLoginCode(to, code, maxWaitMs) {
      await send(
        to,
        `${code} is your Wildcard code`,
        `Your Wildcard sign-in code is ${code}.\n\nIt expires in 10 minutes. If you didn't ask for it, you can ignore this email.`,
        maxWaitMs,
      );
    },
    async sendPasswordResetCode(to, code, maxWaitMs) {
      await send(
        to,
        `${code} resets your Wildcard password`,
        `Your Wildcard password reset code is ${code}.\n\nIt expires in 10 minutes. If you didn't ask to reset your password, ignore this email. Your password stays the same.`,
        maxWaitMs,
      );
    },
    async sendNotice(to, notice, maxWaitMs) {
      const { subject, text } = noticeEmail(notice);
      await send(to, subject, text, maxWaitMs);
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

/**
 * No processor yet (PAYMENTS_PROVIDER=none): the app is open for accounts and browsing, and adding
 * funds says it opens soon. The deposit route refuses before a deposit is made; this is a backstop.
 */
export const DEPOSITS_CLOSED_MESSAGE = 'Adding funds is closed.';
export const noPayments: PaymentsProvider = {
  name: 'none',
  async createPayment() {
    throw new DomainError('FEATURE_DISABLED', DEPOSITS_CLOSED_MESSAGE);
  },
};

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------

/**
 * Logs every alert and emails warnings and critical ones (reports, shipments, withdrawals,
 * payment problems) to the team. Email failures never break the caller.
 */
/** Routine news ops are emailed anyway: a shipment to pack, and a withdrawal followed from sent to arrived. */
const EMAILED_INFO = new Set(['SHIPMENT_REQUESTED', 'WITHDRAWAL_SENT', 'WITHDRAWAL_ARRIVED']);

/** Alert emails per rolling hour before the rest are logged only: they share Resend's quota with sign-in codes. */
export const ALERT_EMAILS_PER_HOUR = 40;

/**
 * Warnings about money (a withdrawal unpaid or bounced, a deposit taken but not credited, a
 * chargeback, the books not adding up) always go out, like critical ones: a burst of routine
 * warnings (a price feed failing for every item) must not hide them.
 */
const MONEY_ALERT = /^(WITHDRAWAL|DEPOSIT|CHARGEBACK|LEDGER|REFUND)/;

/**
 * Emails never held back by the hourly cap: money warnings, what a provider or a browser says
 * about paying (CLAUDE.md rules 1 and 4: a refusal is never silent), and ID checks that stop a
 * player withdrawing (KYC_), and a shipment canceled by an account deletion (the team must not buy or
 * send it; like SHIPMENT_REQUESTED, which is never held back either). Whop's are already one per kind per six hours (`whopErrorAlerts`),
 * browsers' a few an hour (`client-problems.ts`), and ID checks' one per check (kyc.ts). A missed
 * store check gets one email a day, a held price one in all. Apple or Google sign-in failing is already one per kind per 15
 * minutes or 6 hours (app.ts `signinProblem`).
 */
const ALWAYS_EMAILED = /^(WITHDRAWAL|DEPOSIT|CHARGEBACK|LEDGER|REFUND|WHOP_|WEB_|KYC_|SOLD_OUT_WIN$|store_check_(stale|leaving|failed|gone)$|reprice_held$|SHIPMENT_CANCELLED_BY_DELETION$|SIGNIN_UNAVAILABLE$|APPLE_CODE_NOT_EXCHANGED$|APPLE_TOKEN_NOT_SAVED$)/;

/** Money news, not trouble: emailed, never texted, so they can't use up the texts trouble needs. */
const NOT_TEXTED = new Set(['WITHDRAWAL_REQUESTED']);

/**
 * Routine ops news, sent on every ship and withdrawal request and never capped: it waits for a
 * Resend turn behind every other alert instead of being refused (`Turns`). Both are sent without
 * the request waiting for them, so a long wait holds nothing up.
 */
const OPS_NEWS = new Set(['SHIPMENT_REQUESTED', 'WITHDRAWAL_REQUESTED']);

/** Texts per rolling hour (a phone is a worse place for a burst than a mailbox); then one "paused" text. */
export const ALERT_TEXTS_PER_HOUR = 12;
/**
 * Texts per code per rolling hour: the rest of a burst is in the mailbox. A code not texted this
 * hour is always texted, cap or not, so one burst (ten withdrawals failing in one tick) can't hide
 * a second, different incident from the phone.
 */
export const ALERT_TEXTS_PER_CODE_PER_HOUR = 3;

/** How long an alert may wait for its turn at Resend's rate (`SendPacer`). */
const ALERT_TURN_WAIT_MS = 20_000;
/** Routine ops news Resend could not take is tried again after these waits (the last one repeats)... */
const NEWS_RETRY_MS = [5_000, 15_000, 30_000, 60_000];
/** ...for a day; by then the shipment and withdrawal watches have told ops themselves. */
const NEWS_GIVE_UP_MS = 24 * 60 * 60_000;

/** How long one try at Resend may take: an alert is awaited by webhooks and the jobs tick. */
const ALERT_EMAIL_TIMEOUT_MS = 10_000;

export interface DeliverableAlertSink extends AlertSink {
  /**
   * Send an alert and report whether delivery succeeded or was intentionally skipped/throttled
   * (false only on provider refusal/error or send-pacer exhaustion). `recorded`: `record` was
   * called for it already.
   */
  sendDelivered(alert: Parameters<AlertSink['send']>[0], recorded?: boolean): Promise<boolean>;
  /** Log and count an alert now, for one whose email waits its turn: it is known even if the process ends first. */
  record?(alert: Parameters<AlertSink['send']>[0]): void;
}

/**
 * `smsTo`: a phone's email-to-text address. Critical alerts and money warnings also go there as a
 * short text (Akash, 2026-12-13: a second channel, by SMS), so one unread mailbox can't hide them.
 */
export function emailAlerts(apiKey: string, from: string, to: string, doFetch: typeof fetch = fetch, now: () => number = Date.now, opts: { smsTo?: string; pacer?: Turns; sleep?: (ms: number) => Promise<void> } = {}): DeliverableAlertSink {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  // Resend down: routine news holds off together, so it neither hammers Resend nor is lost.
  let newsFailures = 0;
  let newsHoldUntil = Number.NEGATIVE_INFINITY;
  let textedAt: { at: number; code: string }[] = [];
  let textsPausedAt = Number.NEGATIVE_INFINITY;
  /**
   * One try at Resend, retried once unless refused for good; false (and logged) when it never went.
   * Routine ops news (nobody waits for it) is retried until Resend takes it, for up to a day.
   */
  const deliver = async (label: string, payload: Record<string, unknown>, news = false): Promise<boolean> => {
    const body = JSON.stringify({ from, ...payload });
    let why = '';
    const started = now();
    for (let attempt = 0; news ? now() - started < NEWS_GIVE_UP_MS : attempt < 2; attempt++) {
      while (news && newsHoldUntil > now()) await sleep(newsHoldUntil - now());
      // Alerts never wait behind queued sign-in emails (resendPacers).
      if (opts.pacer && !(await opts.pacer.take(ALERT_TURN_WAIT_MS, news))) {
        why = 'too many emails going out right now (our own pace for Resend)';
        break;
      }
      // Another routine email failed while this one waited for its turn: hold off with it.
      if (news && newsHoldUntil > now()) continue;
      try {
        const res = await doFetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body,
          signal: AbortSignal.timeout(ALERT_EMAIL_TIMEOUT_MS),
        });
        if (res.ok) {
          if (news) newsFailures = 0;
          return true;
        }
        why = resendSaid(res, await res.text().catch(() => ''));
        // A refusal for good (a bad key, a bad address) won't change on a retry.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
      } catch (err) {
        why = `Resend didn't answer (${whyNoAnswer(err)})`;
      }
      if (news) {
        newsHoldUntil = now() + NEWS_RETRY_MS[Math.min(newsFailures++, NEWS_RETRY_MS.length - 1)]!;
        if (newsFailures === 1) console.error(`${label}, trying again until it is: ${why}`);
      }
    }
    console.error(`${label}: ${why}`);
    return false;
  };
  const text = async (alert: Parameters<AlertSink["send"]>[0]) => {
    if (!opts.smsTo) return;
    if (NOT_TEXTED.has(alert.code)) return;
    if (alert.severity !== 'critical' && !(alert.severity === 'warning' && MONEY_ALERT.test(alert.code))) return;
    const t = now();
    textedAt = textedAt.filter((x) => t - x.at < 60 * 60_000);
    const sameCode = textedAt.filter((x) => x.code === alert.code).length;
    if (sameCode >= ALERT_TEXTS_PER_CODE_PER_HOUR) return;
    let body = `${alert.code}: ${alert.message}`;
    const pausing = sameCode > 0 && textedAt.length >= ALERT_TEXTS_PER_HOUR;
    const prevPausedAt = textsPausedAt;
    if (pausing) {
      if (t - textsPausedAt < 60 * 60_000) return;
      textsPausedAt = t;
      body = `ALERT TEXTS PAUSED for the hour (over ${ALERT_TEXTS_PER_HOUR}). Check the alert email. Latest: ${alert.code}`;
    }
    // Reserve the hourly SMS slot synchronously so parallel sends cannot bypass the cap; release on failure.
    const smsSlot = { at: t, code: alert.code };
    textedAt.push(smsSlot);
    // Carriers cut a text at about 160 characters, subject included.
    const ok = await deliver(`ALERT TEXT NOT SENT (${alert.code})`, { to: [opts.smsTo], subject: 'Wildcard', text: body.slice(0, 140) });
    if (!ok) {
      if (pausing && textsPausedAt === t) textsPausedAt = prevPausedAt;
      const idx = textedAt.indexOf(smsSlot);
      if (idx !== -1) textedAt.splice(idx, 1);
    }
  };
  let sentAt: { at: number }[] = [];
  let suppressed = 0;
  let suppressionNoticeAt = Number.NEGATIVE_INFINITY;
  const sendDelivered = async (given: Parameters<AlertSink['send']>[0], recorded = false): Promise<boolean> => {
    // Players are named by id. Words typed by a person or sent by a browser may hold an email.
    const alert = maskAlert(given);
    if (!recorded) logAlert(alert);
    await text(alert);
    if (alert.severity === 'info' && !EMAILED_INFO.has(alert.code)) return true;
    // A burst (a feed failing for every item at once) must not use up the emails sign-in needs.
    const t = now();
    sentAt = sentAt.filter((s) => t - s.at < 60 * 60_000);
    // Critical alerts, money warnings, provider refusals and bottles to ship always go out. Only
    // routine ones count against the cap, so a burst of money alerts can't silence the routine ones.
    const routine = (alert.severity === 'info' && alert.code !== 'SHIPMENT_REQUESTED') || (alert.severity === 'warning' && !ALWAYS_EMAILED.test(alert.code));
    if (routine && sentAt.length >= ALERT_EMAILS_PER_HOUR) {
      suppressed++;
      // Intentionally throttled (not a delivery failure): callers keep their reminder state.
      if (t - suppressionNoticeAt < 60 * 60_000) return true;
      const prevNoticeAt = suppressionNoticeAt;
      suppressionNoticeAt = t;
      const notice = {
        severity: 'critical' as const,
        code: 'ALERTS_SUPPRESSED',
        message: `More than ${ALERT_EMAILS_PER_HOUR} alerts in an hour: further alert emails are paused for the hour (still in the API logs). Latest: ${alert.code}: ${alert.message}`,
        data: { suppressedSoFar: suppressed },
      };
      const noticeSent = await deliver(`ALERT EMAIL NOT SENT (${notice.code})`, {
        to: [to],
        subject: `[Wildcard ${notice.severity}] ${notice.code}: ${notice.message}`.slice(0, 200),
        text: `${notice.message}\n\n${JSON.stringify(notice.data, null, 2)}`,
      });
      if (!noticeSent && suppressionNoticeAt === t) suppressionNoticeAt = prevNoticeAt;
      return true;
    }
    // Reserve the hourly email slot synchronously so parallel sends cannot bypass the cap; release on failure.
    const emailSlot = routine ? { at: t } : null;
    if (emailSlot) sentAt.push(emailSlot);
    // Resend saying no (a bad key, an unverified domain, the quota used up) used to vanish without
    // a log line: every money alert depends on this. Now it is retried once and, if it still
    // fails, logged loudly with Resend's answer (the alert itself is in the log above).
    const ok = await deliver(`ALERT EMAIL NOT SENT (${alert.code})`, {
      to: [to],
      subject: `[Wildcard ${alert.severity}] ${alert.code}: ${alert.message}`.slice(0, 200),
      text: alert.text ?? `${alert.message}\n\n${JSON.stringify(alert.data ?? {}, null, 2)}`,
    }, OPS_NEWS.has(alert.code));
    if (emailSlot && !ok) {
      const idx = sentAt.indexOf(emailSlot);
      if (idx !== -1) sentAt.splice(idx, 1);
    }
    return ok;
  };
  return {
    sendDelivered,
    record: (alert) => logAlert(maskAlert(alert)),
    async send(alert) {
      await sendDelivered(alert);
    },
  };
}
