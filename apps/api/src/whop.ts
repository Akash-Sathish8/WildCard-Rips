/**
 * Whop: the only money rail.
 *
 * Deposits: one checkout configuration per deposit (card, Apple Pay, Google Pay), embedded in the web
 * app and opened as Whop's hosted page in the iOS app. A deposit is credited only by the
 * `payment.succeeded` webhook (whop-webhook.ts). The player pays the sales tax for their address on
 * top of the amount (tax-exclusive) and is credited the amount.
 *
 * Withdrawals: the player's bank is saved at Whop as a recipient payout method of ours (no Whop
 * account for the player), and each withdrawal is a payout from Wildcard's Whop balance to it. The
 * player bears Whop's payout fee (it comes out of the amount).
 *
 * Docs: https://docs.whop.com (checkout configurations, payments, payouts, webhooks). Auth is an
 * account API key as a Bearer token.
 */
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { DomainError, openSend, type Alert, type AlertSink, type Cents, type ClientKind, type CoreContext, type PaidPayment, type Payer, type PaymentRefund, type PaymentReversal, type PaymentsProvider } from '@rip/core';
import { eq } from 'drizzle-orm';
import { inTransaction, schema, type PayoutRefusal, type PayoutSend } from '@rip/db';
import type { Env } from './env';
import { inWords, reasonSaid, statusSaid, whatWasSaid, whyNoAnswer, type Said } from './provider-said';
import { endsSend, mismatch, PayoutRefused, PayoutUnresolved, PayoutWaiting, REPEAT_FOR_MS, type BankDetails, type OwnPayoutMethods, type PayoutAccount, type PayoutPhase, type PayoutRecipient, type PayoutState, type PayoutsProvider, type SavedPayoutAccount, type TransferLegParams } from './payouts';
import type { DeliverableAlertSink } from './providers';
import { sendAlertSafely } from './reminders';

export type WhopEnv = 'sandbox' | 'production';

/** Every request is pinned to this API version, so response shapes stay put. Pin the webhook to it too. */
export const WHOP_API_VERSION = '2026-12-04';

export interface WhopConfig {
  env: WhopEnv;
  /** Account API key (Dashboard > Developer). */
  apiKey: string;
  /** Our business account, `biz_…`: deposits are paid to it and withdrawals are paid from it. */
  accountId: string;
  /** Where Whop's checkout sends the player back after an off-site step (3-D Secure, a bank page). */
  returnUrls: Record<ClientKind, string>;
  fetch?: typeof fetch;
  /**
   * Told about every call Whop refused or that never got an answer, before the caller sees it.
   * Callers turn refusals into "declined", "retry" or a message for the player; this is how a
   * person still hears of it (whopErrorAlerts). `same` is equal for two failures that said the same thing;
   * it stays out of the failure, which is shown. Must not throw.
   */
  onError?: (failure: WhopFailure, same?: SameAnswer) => void;
}

/** One call Whop refused or that got no answer (status 0): only what may be shown of it (provider-said.ts). */
export interface WhopFailure {
  method: string;
  /** The path without its query, ids replaced: `/payments/:id/refund`. */
  path: string;
  status: number;
  /** Whop's `error.type` and `error.code`, when it sent them and they look like codes. */
  type: string | null;
  code: string | null;
  /** The fields or permissions Whop's answer names. */
  about?: string[];
  /** Characters of Whop's message that aren't shown. */
  hidden?: number;
  message: string;
  /** What the call was for, by an id of ours or Whop's record (`withdrawal <id>`, `payment pay_…`), when it names one. */
  ref?: string;
}

/** Whop's settings when its keys are set (PAYMENTS_PROVIDER or PAYOUTS_PROVIDER whop, or still taking its webhooks), else null. */
export function whopConfigFromEnv(env: Env): WhopConfig | null {
  if (!env.WHOP_API_KEY || !env.WHOP_ACCOUNT_ID) return null;
  return {
    env: env.WHOP_ENV,
    apiKey: env.WHOP_API_KEY,
    accountId: env.WHOP_ACCOUNT_ID,
    returnUrls: { app: env.WHOP_RETURN_URL, web: env.WHOP_RETURN_URL_WEB ?? env.WHOP_RETURN_URL },
  };
}

export const whopApiBase = (env: WhopEnv) => (env === 'production' ? 'https://api.whop.com/api/v1' : 'https://sandbox-api.whop.com/api/v1');

/**
 * The error types that mean "no" on their own: Whop sends `code` only with some errors (its docs show
 * `bad_request` with a message and no code; read 2026-12-30). Not `api_error`, `conflict`, `rate_limit`
 * and the like, which say nothing about the request itself.
 */
const REFUSAL_TYPES = new Set(['bad_request', 'invalid_parameters', 'invalid_request', 'not_found', 'unprocessable_entity']);
/** The statuses those types come with. Another one (a 425, say) with such a type isn't an answer we know. */
const REFUSAL_STATUSES = new Set([400, 404, 422]);
/** A 4xx that means "try again", whatever code comes with it: timed out, in conflict with something under way, too early, too many. */
const TRY_AGAIN_STATUSES = new Set([408, 409, 425, 429]);
/** A 4xx other than those: asking again won't help. */
const isFinal = (status: number): boolean => status >= 400 && status < 500 && !TRY_AGAIN_STATUSES.has(status);

/**
 * Whop's own codes in an error answer: `error.code`, or each when it is a list. `clear` is true only
 * for one that says no as Whop documents it: a code in text, or without one a type on REFUSAL_TYPES
 * with a status on REFUSAL_STATUSES; and never with a 5xx or a status that means "try again". Anything else says neither yes nor no: never read it as a refusal.
 */
export function readRefusal(status: number, body: unknown): { codes: string[]; clear: boolean } {
  const e = (body as { error?: unknown } | null)?.error;
  if (!e || typeof e !== 'object' || Array.isArray(e)) return { codes: [], clear: false };
  const { code, type } = e as { code?: unknown; type?: unknown };
  if (code === undefined || code === null || (typeof code === 'string' && !code.trim())) {
    return { codes: [], clear: REFUSAL_STATUSES.has(status) && typeof type === 'string' && REFUSAL_TYPES.has(type) };
  }
  if (typeof code === 'string') return { codes: [code], clear: isFinal(status) };
  return { codes: Array.isArray(code) ? code.filter((c) => typeof c === 'string') : [], clear: false };
}

const RATE_LIMIT_WORDS = ['rate_limit_exceeded', 'rate_limit', 'too_many_requests'];
/** Whop itself turned the request away before doing anything. A 429 that doesn't say so (a proxy's page) isn't known to be that. */
export function isRateLimit(status: number, body: unknown): boolean {
  const e = (body as { error?: { type?: unknown; code?: unknown } | null } | null)?.error;
  return status === 429 && [e?.type, e?.code].some((v) => typeof v === 'string' && RATE_LIMIT_WORDS.includes(v));
}

/**
 * Whop refused a call. `body` is its answer as it came, for the code that decides what to do; its
 * words can repeat what we sent, so printing the error shows only what provider-said.ts lets through.
 */
export class WhopError extends Error {
  // Private: the log and inspect() print an error's own fields.
  readonly #body: unknown;
  readonly #said: Said;
  constructor(
    readonly status: number,
    body: unknown,
  ) {
    const said = whatWasSaid(body);
    super(inWords(`Whop error ${status}`, said));
    this.#body = body;
    this.#said = said;
  }
  get body(): unknown {
    return this.#body;
  }
  get said(): Said {
    return this.#said;
  }
  /** What the answer says, for deciding, not for showing. */
  get decision(): { codes: string[]; clear: boolean } {
    return readRefusal(this.status, this.#body);
  }
  /** A 4xx that asking again won't help (isFinal). */
  get permanent(): boolean {
    return isFinal(this.status);
  }
}

/** Whop never answered a call (a timeout, a dropped connection). The network's error may quote the request, so only its kind is kept. */
export class WhopNoAnswer extends Error {
  readonly why: string;
  constructor(err: unknown) {
    const why = whyNoAnswer(err);
    super(`Whop didn't answer (${why})`);
    this.why = why;
  }
}

/**
 * Payment statuses that are final with nothing taken: Whop can answer a charge with one of these
 * and HTTP 200. The same list the web reads as declined (apps/web/src/lib/walletPayStatus.ts).
 */
const DECLINED_PAYMENT_STATUSES = ['failed', 'canceled', 'cancelled', 'void', 'uncollectible', 'declined', 'requires_payment_method'];
export const isDeclinedPaymentStatus = (status: string | null | undefined): boolean => DECLINED_PAYMENT_STATUSES.includes((status ?? '').toLowerCase());

/** Taken, by Whop's word (apps/web/src/lib/walletPayStatus.ts reads the same). */
export const isPaidPaymentStatus = (status: string | null | undefined): boolean => ['paid', 'succeeded'].includes((status ?? '').toLowerCase());

type Method = 'GET' | 'POST';

/** Whop takes an Idempotency-Key of 1 to 255 bytes and answers 400 to anything longer. */
export const WHOP_IDEMPOTENCY_KEY_MAX_BYTES = 255;

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * The Idempotency-Key header for a key of any length. Whop refuses a key over 255 bytes, and keys
 * built from Whop's own tokens run long (a payout quote token is ~630 characters): a longer key keeps
 * its readable start and ends in the SHA-256 of the whole key, so the same key always sends the
 * same header (a retry still finds the first request) and two different keys never share one.
 */
export function idempotencyHeader(key: string): string {
  if (Buffer.byteLength(key) <= WHOP_IDEMPOTENCY_KEY_MAX_BYTES) return key;
  return `${key.slice(0, 120).replace(/[^\x21-\x7e]/g, '_')}:sha256:${sha256(key)}`;
}

export function whopClient(cfg: WhopConfig) {
  const doFetch = cfg.fetch ?? fetch;
  return async function call<T>(method: Method, path: string, opts: { body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${cfg.apiKey}`,
      accept: 'application/json',
      'api-version-date': WHOP_API_VERSION,
    };
    if (opts.idempotencyKey) headers['idempotency-key'] = idempotencyHeader(opts.idempotencyKey);
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const report = (failure: Omit<WhopFailure, 'method' | 'path'>, same = sameAnswer(failure)) => {
      try {
        const ref = refOf(path, opts.idempotencyKey);
        cfg.onError?.({ method, path: pathTemplate(path), ...failure, ...(ref ? { ref } : {}) }, same);
      } catch {
        // Reporting is the extra: it never changes what the caller gets.
      }
    };
    let res: Response;
    let text: string;
    try {
      res = await doFetch(`${whopApiBase(cfg.env)}${path}`, {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: AbortSignal.timeout(20_000),
      });
      text = await res.text();
    } catch (err) {
      const silent = new WhopNoAnswer(err);
      report({ status: 0, type: null, code: null, message: silent.why });
      throw silent;
    }
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { message: text };
    }
    if (!res.ok) {
      const err = new WhopError(res.status, json);
      const { message: _, ...said } = err.said;
      const top = (json && typeof json === 'object' ? json : {}) as { error?: unknown };
      const e = (top.error && typeof top.error === 'object' ? top.error : top) as { code?: unknown; type?: unknown; message?: unknown; param?: unknown; params?: unknown };
      report(
        { status: res.status, ...said, message: err.message },
        sameAnswer({ code: e.code, type: e.type, about: [e.param, e.params, ...said.about], message: typeof e.message === 'string' ? e.message : text }),
      );
      throw err;
    }
    return json as T;
  };
}

/** A Whop id (`pay_1AbC…`, `potk_…`): a short prefix, then letters and digits with a capital or a digit among them (so not `payment_quotes`). */
const WHOP_ID = '[a-z]{2,8}_(?=[A-Za-z0-9]*[A-Z0-9])[A-Za-z0-9]{6,}';

/** The fixed parts of the paths we call. Anything else in one is an id, however it looks. */
const PATH_PARTS = new Set([
  '', 'accounts', 'checkout_configurations', 'disputes', 'methods', 'payment_quotes', 'payments', 'payouts', 'permissions', 'plaid_link_tokens',
  'quotes', 'refund', 'refunds', 'supported_methods', 'transfers', 'verifications',
]);

/** A path as a kind of call: no query, ids as `:id`. */
const pathTemplate = (path: string): string => path.split('?')[0]!.split('/').map((part) => (PATH_PARTS.has(part) ? part : ':id')).join('/');

const KEY_REF = /^(deposit|wallet|withdrawal|kyc-account):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?::|$)/i;
const KEY_NAMES: Record<string, string> = { deposit: 'deposit', wallet: 'deposit', withdrawal: 'withdrawal', 'kyc-account': 'player' };
const PATH_REF = /^\/(payment|payout|transfer)s\/((?:pay|wdrl|ctt)_[A-Za-z0-9]+)(?:\/|\?|$)/;
/** What a call is about, for a person to look up: only an id, read from our own key or the path, never from the body or the answer. */
function refOf(path: string, key?: string): string | null {
  const ours = KEY_REF.exec(key ?? '');
  if (ours) return `${KEY_NAMES[ours[1]!.toLowerCase()]} ${ours[2]}`;
  const theirs = PATH_REF.exec(path);
  return theirs ? `${theirs[1]} ${theirs[2]}` : null;
}

/** Made anew by each process and kept nowhere: `sameAnswer` can't be worked back to an answer without it. */
const SAME_KEY = randomBytes(32);

/** Two answers the same: `answer`, whole; `kind`, in their code and type alone. */
interface SameAnswer {
  answer: string;
  kind: string;
}

/**
 * Equal for two answers with the same code, type and fields at fault whose messages differ only in
 * ids, numbers and emails, so one problem is one alert and two are two. Never shown.
 */
export function sameAnswer(a: { code?: unknown; type?: unknown; about?: unknown[]; message: string }): SameAnswer {
  const id = new RegExp(`^${WHOP_ID}$`);
  // As they came: text, numbers, and the first of those in a list. Anything else says only what it
  // is (it can be nested too deep to print).
  const plain = (v: unknown) => (v === undefined || v === null ? null : typeof v === 'object' ? { is: 'object' } : v);
  const exact = (v: unknown) => (Array.isArray(v) ? { list: v.slice(0, 20).map(plain), of: v.length } : plain(v));
  const shape = a.message
    .slice(0, 4_000)
    .replace(/[^\s"'<>(),;:]+@[^\s"'<>(),;:]+/g, '#')
    .replace(/[\w-]+/g, (word) => (/\d/.test(word) || id.test(word) ? '#' : word.toLowerCase()))
    .replace(/#(?:[.,:/-]#)+/g, '#')
    .replace(/\s+/g, ' ');
  const digest = (parts: unknown[]) => createHmac('sha256', SAME_KEY).update(JSON.stringify(parts)).digest('hex');
  const kind = [exact(a.code), exact(a.type)];
  return { answer: digest([...kind, (a.about ?? []).map(exact), shape]), kind: digest(kind) };
}

/** The same refusal tells ops again this long after it was told. */
const WHOP_ALERT_EVERY_MS = 6 * 60 * 60_000;
/** Past this many warnings in that time, only a new kind of refusal (another call, status, code or type) has its own; the rest are counted in one summary. */
export const WHOP_ALERTS_AT_MOST = 50;
/** Past this many, only a kind that is new by what we list (provider-said.ts), so codes made up as they go can't get past it. */
export const WHOP_ALERT_KINDS_AT_MOST = 75;
/** Never more warnings than this, sent or waiting to be. */
export const WHOP_ALERTS_LIMIT = 100;
/** Critical ones have their own room, which warnings can't use up: never more than this... */
export const WHOP_CRITICAL_LIMIT = 20;
/** ...and past this many, only a new kind. */
const WHOP_CRITICAL_SAME_KIND_AT_MOST = 10;
/** After an alert didn't go out, how long until the next round (the last one repeats). */
const WHOP_ALERT_RETRY_MS = [60_000, 5 * 60_000, 10 * 60_000];

/** Our key refused, or missing a permission: money stops for everyone. */
const isCritical = (f: WhopFailure): boolean => f.status === 401 || f.status === 403;

/** An alert waiting to go out. `due`: it may be tried now; else in the next round. */
interface Waiting {
  group: 'critical' | 'summary' | 'warning';
  alert: () => Alert;
  due: boolean;
  failed: boolean;
  sent: () => void;
}

/** Refusals counted for the next summary: by call and status, and the critical ones by kind. */
class Counted {
  readonly calls = new Map<string, number>();
  readonly critical = new Map<string, number>();
  add(to: 'calls' | 'critical', name: string, n = 1): void {
    this[to].set(name, (this[to].get(name) ?? 0) + n);
  }
  addAll(other: Counted): void {
    for (const to of ['calls', 'critical'] as const) other[to].forEach((n, name) => this.add(to, name, n));
  }
}

/**
 * `onError` for the running API: every kind of failed Whop call emails ops once, then at most every
 * six hours. The same refusal is the call, the status and what Whop's answer said (sameAnswer), shown
 * or not: a hundred declined cards are one email and a new way of failing is a new one.
 *
 * Each is logged and counted at once, then emailed from one outbox, one at a time, until it goes. In
 * a round critical ones go first, then the summary, then warnings. One that fails goes behind the
 * others and waits for the next round. Two different ones failing with none sent between means email
 * is down: the rest of that sort wait too, and until the next round only a new critical one is tried.
 * The outbox is bounded: past the limits above refusals are only counted, and the counts
 * go out in one summary every six hours.
 *
 * Why: on 2026-12-11 Whop was answering 400 to every payout (our Idempotency-Key was too long) and
 * the code read it as "retry later". Whatever a caller makes of a refusal, a person sees it too.
 * A 401 or 403 means our key lost a permission, which stops money for everyone: critical.
 */
export function whopErrorAlerts(alerts: AlertSink, now: () => number = Date.now): (failure: WhopFailure, same?: SameAnswer) => void {
  /** Told in the last six hours, or `waiting` in the outbox: when, and its kind as it came and as we list it. */
  const told = new Map<string, { at: number; kind: string; listed: string; critical: boolean; waiting: boolean }>();
  const outbox: Waiting[] = [];
  let counted = new Counted();
  /** What the summary being sent right now says: back in `counted` if it doesn't go. */
  let inSummary: Counted | null = null;
  let summaryAt = Number.NEGATIVE_INFINITY;
  /** What failed since the last one that went. */
  const failing = new Set<Waiting>();
  let misses = 0;
  let sending = false;
  let retryAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const emailDown = () => failing.size >= 2;
  const record = (alert: Alert) => {
    try {
      (alerts as Partial<DeliverableAlertSink>).record?.(alert);
    } catch {
      // The email still goes.
    }
  };
  const queue = (group: Waiting['group'], alert: () => Alert, sent: () => void) => {
    record(alert());
    outbox.push({ group, alert, due: group === 'critical' || !emailDown(), failed: false, sent });
  };
  const summaryDueAt = () => (counted.calls.size && !outbox.some((w) => w.group === 'summary') ? summaryAt + WHOP_ALERT_EVERY_MS : null);

  const run = async (): Promise<void> => {
    if (sending) return;
    sending = true;
    for (;;) {
      const dueAt = summaryDueAt();
      if (dueAt !== null && now() >= dueAt) queue('summary', () => summaryFor(counted), () => void (summaryAt = now()));
      const next = (['critical', 'summary', 'warning'] as const).flatMap((g) => [false, true].map((failed) => outbox.find((w) => w.due && w.group === g && w.failed === failed))).find((w) => w);
      if (!next) break;
      const alert = next.alert();
      // What is counted while the summary is on its way is for the next one.
      if (next.group === 'summary') {
        inSummary = counted;
        counted = new Counted();
      }
      const ok = await sendAlertSafely(alerts, alert, () => undefined, true);
      outbox.splice(outbox.indexOf(next), 1);
      if (!ok && inSummary) counted.addAll(inSummary);
      inSummary = null;
      if (ok) {
        next.sent();
        failing.clear();
        misses = 0;
        continue;
      }
      next.failed = true;
      failing.add(next);
      outbox.push(next);
      next.due = false;
      if (emailDown()) for (const w of outbox) if (w.group === next.group && (w.group === 'warning' || w.failed)) w.due = false;
    }
    sending = false;
    if (!outbox.length) retryAt = null;
    else retryAt ??= now() + WHOP_ALERT_RETRY_MS[Math.min(misses++, WHOP_ALERT_RETRY_MS.length - 1)]!;
    clearTimeout(timer);
    const wakeAt = Math.min(retryAt ?? Infinity, summaryDueAt() ?? Infinity);
    if (wakeAt === Infinity) return;
    timer = setTimeout(() => {
      if (retryAt !== null && now() >= retryAt) {
        retryAt = null;
        for (const w of outbox) w.due = true;
      }
      void run();
    }, Math.max(0, wakeAt - now()));
    timer.unref();
  };

  return (f, same = sameAnswer(f)) => {
    const t = now();
    for (const [key, a] of told) if (!a.waiting && t - a.at >= WHOP_ALERT_EVERY_MS) told.delete(key);
    const call = `${f.method} ${f.path} ${f.status}`;
    const key = `${call} ${same.answer}`;
    if (told.has(key)) return;
    const critical = isCritical(f);
    const kind = `${call} ${same.kind}`;
    const listed = `${call} ${f.code} ${f.type}`;
    const others = [...told.values()].filter((a) => a.critical === critical);
    const newKind = !others.some((a) => a.kind === kind);
    const most = critical
      ? newKind ? WHOP_CRITICAL_LIMIT : WHOP_CRITICAL_SAME_KIND_AT_MOST
      : !others.some((a) => a.listed === listed) ? WHOP_ALERTS_LIMIT : newKind ? WHOP_ALERT_KINDS_AT_MOST : WHOP_ALERTS_AT_MOST;
    if (others.length < most) {
      const mine = { at: t, kind, listed, critical, waiting: true };
      told.set(key, mine);
      queue(critical ? 'critical' : 'warning', () => alertFor(f), () => Object.assign(mine, { at: now(), waiting: false }));
    } else {
      // The first of each is logged as it is counted: the summary may wait, and the process end first.
      const count = (to: 'calls' | 'critical', name: string, pastLimit: string): boolean => {
        const as = counted[to].has(name) || counted[to].size < WHOP_ALERTS_LIMIT ? name : pastLimit;
        const first = !counted[to].has(as) && !inSummary?.[to].has(as);
        counted.add(to, as);
        return first;
      };
      const newCall = count('calls', call, 'other calls');
      // Critical ones by what we list of them too; past that many names, by the call alone (those are few).
      const newCritical = critical && count('critical', `${call} (${[...new Set([f.code, f.type])].filter(Boolean).join(', ') || 'no code'})`, call);
      if (newCall || newCritical) record(alertFor(f));
    }
    void run();
  };
}

function summaryFor(counted: Counted): Alert {
  const most = (of: Map<string, number>) => [...of].sort((a, b) => b[1] - a[1]);
  const list = (of: [string, number][]) => of.map(([name, n]) => `${name} (${n})`).join(', ');
  const calls = most(counted.calls);
  const critical = most(counted.critical);
  const total = calls.reduce((sum, [, n]) => sum + n, 0);
  return {
    severity: critical.length ? 'critical' : 'warning',
    code: 'WHOP_REFUSED_MANY',
    message: `Whop is failing in more ways than are emailed one by one: ${total} more not emailed. ${critical.length ? `Our key refused: ${list(critical)}. In all: ` : ''}${list(calls.slice(0, 5))}${calls.length > 5 ? ', and others' : ''}. The next count is in 6 hours. Look at Whop's dashboard.`,
    data: { total, calls: Object.fromEntries(calls.slice(0, 50)), ...(critical.length ? { critical: Object.fromEntries(critical) } : {}) },
  };
}

function alertFor(f: WhopFailure): Alert {
  const call = `${f.method} ${f.path}`;
  const first = f.ref ? ` First for ${f.ref}.` : '';
  const said = f.status === 0 ? `Whop did not answer ${call} (${f.message.slice(0, 200)}).${first}` : `Whop answered ${f.status} to ${call}: ${f.message.slice(0, 300)}${first && `.${first}`}`;
  const data = { ...f };
  return {
    severity: isCritical(f) ? 'critical' : 'warning',
    code: f.status === 0 ? 'WHOP_NO_ANSWER' : f.status >= 500 ? 'WHOP_ERROR' : 'WHOP_REFUSED',
    message: said,
    text: `${said}\n\n${nextStep(f)} The same answer is not emailed again for 6 hours.\n\n${JSON.stringify(data, null, 2)}`,
    data,
  };
}

/** What to do about it (docs/runbook.md 5.8). */
function nextStep(f: WhopFailure): string {
  if (isCritical(f)) return "Next: check our key, its permissions and the account in Whop's dashboard (runbook 4 and 5.6).";
  const kind = f.ref?.split(' ')[0];
  if (kind === 'withdrawal' || kind === 'payout' || kind === 'transfer') return "Next: `ops wd:list` shows what is still waiting. Find this one in Whop's dashboard before doing anything by hand (runbook 4.5).";
  if (kind === 'deposit' || kind === 'payment') return "Next: `ops deposit:check --dry-run` shows any payment not credited. Look this one up in Whop's dashboard (runbook 4.1 and 4.2).";
  if (kind === 'player') return "Next: `ops user:identity <id>` shows the player. Look at Whop's dashboard (runbook 5.4).";
  return "Next: look at Whop's dashboard at the time of this email; a deposit or withdrawal it stopped has its own alert (runbook 5.8).";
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

type Money = { amount?: string | number | null; currency?: string | null } | null | undefined;

// ---------------------------------------------------------------------------
// Deposits
// ---------------------------------------------------------------------------

/** Card, Apple Pay and Google Pay only: bank debits clear days later and can be pulled back. */
export const DEPOSIT_PAYMENT_METHODS = ['card', 'apple_pay', 'google_pay'];

/**
 * What a deposit buys at Whop. The wallet sheet's quote and its charge must name the same variant.
 * Tax-exclusive (Akash, 12/11): the player pays the sales tax for their address on top, shown as its own
 * line (a $10 deposit charges $10 + tax) and credits $10.
 */
const depositVariant = (amount: Cents) => ({
  title: 'Wildcard balance',
  description: 'Adds funds to your Wildcard balance.',
  billing_type: 'one_time',
  currency: 'usd',
  initial_price: dollars(amount),
  override_tax_type: 'exclusive',
});

/**
 * Where the player lives, as Whop prices tax. Sent as the shipping address on both the quote and
 * the charge, so the charge matches the quote whatever billing address the wallet holds.
 */
function taxAddress(payer: Payer) {
  const a = payer.address;
  if (!a) throw new DomainError('IDENTITY_DETAILS_REQUIRED', 'Add your address first.');
  const name = [payer.firstName, payer.lastName].filter(Boolean).join(' ') || null;
  return { name, line1: a.line1, city: a.city, state: a.region, postal_code: a.postalCode, country: a.country };
}

/**
 * How long a card payment counts as clearing when Whop gives no settlement time. Whop's own
 * settlement_time_at is used when it has one (a Google Pay payment on 2026-12-12 04:07 UTC settled
 * 2026-12-16 00:00 UTC: about four days). See deposit-credit.ts.
 */
export const WHOP_CLEARING_FALLBACK_MS = 5 * 86_400_000;

type PaymentRow = { id?: string; account_id?: string | null; status?: string; paid_at?: string | null; created_at?: string | null; settlement_time_at?: string | null; currency?: string | null; metadata?: Record<string, unknown> | null; subtotal?: Money; total?: Money; refunded_amount?: Money; refundable?: boolean | null };

export interface WhopPaymentCost {
  chargedCents: Cents;
  afterFeesCents: Cents;
  taxCents: Cents | null;
  method: string | null;
}

interface WhopPaymentsProvider extends PaymentsProvider {
  paymentCost(paymentId: string): Promise<WhopPaymentCost>;
}

/** The payment endpoint sends exact decimal strings. A net amount may go negative after an adjustment. */
function paymentUsdCents(money: Money, signed = false): Cents | null {
  if (money?.currency !== 'usd' || typeof money.amount !== 'string') return null;
  if (signed && money.amount.startsWith('-')) {
    const cents = centsFromDecimal(money.amount.slice(1));
    return cents === null ? null : -cents;
  }
  return centsFromDecimal(money.amount);
}

/** How much of a payment Whop shows refunded: 0 when it names none, null when what it names can't be read. */
function refundedCentsOf(r: PaymentRow): bigint | null {
  if (r.refunded_amount === undefined || r.refunded_amount === null) return 0n;
  const cents = centsFromDecimal(r.refunded_amount.amount);
  return cents === null || cents < 0n ? null : cents;
}

/** A Whop payment as one we took, or null when it isn't paid or isn't on our account. */
function paidFrom(r: PaymentRow, accountId: string): PaidPayment | null {
  const at = r.paid_at ?? r.created_at;
  if (!r.id || r.status !== 'paid' || !at) return null;
  // A payment on a player's own sub-account is never ours, whatever deposit it names (the
  // webhook refuses these too, and alerts): a player could pay themselves and be credited.
  if (r.account_id && r.account_id !== accountId) return null;
  const depositId = r.metadata?.deposit_id;
  const chargeId = r.metadata?.charge_id;
  return {
    paymentId: r.id,
    depositId: typeof depositId === 'string' ? depositId : null,
    chargeId: typeof chargeId === 'string' ? chargeId : null,
    // The same reading as the webhook's (whop-webhook.ts): the subtotal is what's credited.
    amountCents: centsFromDecimal(r.subtotal?.amount),
    currency: r.subtotal?.currency ?? r.currency ?? '',
    paidAt: new Date(at),
    settlesAt: r.settlement_time_at ? new Date(r.settlement_time_at) : null,
    refunded: refundedCentsOf(r) !== 0n,
    refundedCents: refundedCentsOf(r),
  };
}

export function whopPayments(cfg: WhopConfig): WhopPaymentsProvider {
  const call = whopClient(cfg);
  return {
    name: 'whop',
    clearingMs: WHOP_CLEARING_FALLBACK_MS,
    async createPayment({ depositId, userId, amount, client }) {
      // Same key for the same deposit: asking again for an unpaid deposit returns the same checkout.
      const config = await call<{ id?: string; purchase_url?: string | null }>('POST', '/checkout_configurations', {
        idempotencyKey: `deposit:${depositId}`,
        body: {
          account_id: cfg.accountId,
          mode: 'payment',
          // Copied onto the payment and every webhook about it.
          metadata: { deposit_id: depositId, user_id: userId },
          redirect_url: cfg.returnUrls[client ?? 'app'],
          payment_method_configuration: { enabled: DEPOSIT_PAYMENT_METHODS, disabled: [], include_platform_defaults: false },
          variant: { ...depositVariant(amount), release_method: 'buy_now' },
        },
      });
      if (!config.id) throw new Error('Whop returned no checkout configuration');
      return { providerRef: null, checkoutId: config.id, checkoutUrl: config.purchase_url ?? null, settled: false };
    },
    async quoteWallet({ amount, payer }) {
      const quote = await call<{ id?: string; total?: Money }>('POST', '/payment_quotes', {
        body: { account_id: cfg.accountId, variant: depositVariant(amount), shipping_address: taxAddress(payer) },
      });
      const total = centsFromDecimal(quote.total?.amount);
      if (!quote.id || total === null || (quote.total?.currency ?? 'usd').toLowerCase() !== 'usd') throw new Error('Whop returned no usable quote');
      return { quoteId: quote.id, totalCents: total, sheet: { accountId: cfg.accountId, environment: cfg.env === 'production' ? 'production' : 'sandbox' } };
    },
    async payWallet({ depositId, chargeId, userId, amount, payer, quoteId, confirmationToken }) {
      const payment = await call<{ id?: string; status?: string; client_secret?: string | null; failure_message?: string | null; decline_code?: string | null }>('POST', '/payments', {
        // One charge per token: a retried request can't charge the same sheet twice.
        idempotencyKey: `wallet:${depositId}:${confirmationToken}`,
        body: {
          account_id: cfg.accountId,
          confirmation_token: confirmationToken,
          quote_id: quoteId,
          variant: depositVariant(amount),
          shipping_address: taxAddress(payer),
          email: payer.email,
          // Copied onto every webhook about the payment: the webhook credits the deposit and settles the charge.
          metadata: { deposit_id: depositId, user_id: userId, charge_id: chargeId },
          return_url: cfg.returnUrls.web,
        },
      });
      if (!payment.id) throw new Error('Whop returned no payment');
      return { paymentId: payment.id, status: payment.status ?? 'pending', clientSecret: payment.client_secret ?? null, declineReason: reasonSaid(payment.decline_code, payment.failure_message) };
    },
    async refundPayment(paymentId) {
      const path = `/payments/${encodeURIComponent(paymentId)}`;
      const payment = await call<PaymentRow>('GET', path);
      const refunded = refundedCentsOf(payment);
      // The charge a refund is counted against: the price plus any tax on top.
      const total = centsFromDecimal(payment.total?.amount);
      if (refunded === null) throw new Error(`Whop shows a refund on ${paymentId} without a readable amount: nothing sent`);
      if (refunded > 0n) {
        // A partial refund is not a full refund: only the whole charge given back is "already refunded".
        // `refundable: false` is not that: Whop also says it of a payment it will not refund the rest of.
        if (total !== null && refunded >= total) return null;
        if (total !== null && payment.refundable === false) throw new Error(`${(Number(total - refunded) / 100).toFixed(2)} of ${paymentId} is not refunded and Whop will not refund it (${(Number(refunded) / 100).toFixed(2)} was): nothing sent`);
        if (total === null) throw new Error(`Whop shows ${(Number(refunded) / 100).toFixed(2)} of ${paymentId} refunded and not the charge it is against: what is left can't be told, nothing sent`);
      }
      // No partial_amount: Whop refunds the rest of the payment. The key stops a repeated webhook refunding twice.
      await call('POST', `${path}/refund`, { idempotencyKey: `refund:${paymentId}`, body: {} });
      // Whop answers with the payment, not the refund: our record is keyed by the payment.
      return { kind: 'refund', refundId: `${paymentId}:refund`, amountCents: total === null ? null : total - refunded };
    },
    async paymentRefundedCents(paymentId) {
      return refundedCentsOf(await call<PaymentRow>('GET', `/payments/${encodeURIComponent(paymentId)}`));
    },
    async paymentChargedCents(paymentId) {
      const cents = centsFromDecimal((await call<PaymentRow>('GET', `/payments/${encodeURIComponent(paymentId)}`)).total?.amount);
      return cents === null || cents <= 0n ? null : cents;
    },
    async paymentCost(paymentId) {
      const payment = await call<(PaymentRow & { amount_after_fees?: Money; tax_amount?: Money; payment_method_type?: unknown }) | null>(
        'GET', `/payments/${encodeURIComponent(paymentId)}`,
      );
      if (payment?.id !== paymentId || (payment.account_id && payment.account_id !== cfg.accountId)) {
        throw new Error('Whop did not return the requested payment on our account');
      }
      const currencies = [payment.currency, payment.total?.currency, payment.amount_after_fees?.currency, payment.tax_amount?.currency, payment.refunded_amount?.currency];
      if (currencies.some((currency) => currency != null && currency !== 'usd')) throw new Error('Whop reported a payment cost in a currency other than USD');
      const chargedCents = paymentUsdCents(payment.total);
      const afterFeesCents = paymentUsdCents(payment.amount_after_fees, true);
      if (chargedCents === null || afterFeesCents === null) throw new Error('Whop did not report a readable USD total and amount after fees');
      // Whop already removes the tax it remits, whether it was included in the price or added on top.
      return { chargedCents, afterFeesCents, taxCents: paymentUsdCents(payment.tax_amount), method: isText(payment.payment_method_type) ? payment.payment_method_type : null };
    },
    async paymentRefunds(paymentId) {
      const payment = await call<PaymentRow>('GET', `/payments/${encodeURIComponent(paymentId)}`);
      // Whop lists refunds by when they were made: none of this payment's is older than the payment.
      const since = dateOrNull(payment.created_at) ?? dateOrNull(payment.paid_at);
      if (!since) throw new Error(`Whop gave no date for payment ${paymentId}: its refunds can't be listed`);
      const out: PaymentRefund[] = [];
      // What the payment itself says was refunded. Once the ones found add up to exactly that, none is missing: the other
      // payments' refunds behind them don't matter, however many there are.
      const refunded = centsFromDecimal(payment.refunded_amount?.amount);
      for await (const rows of listPages<RefundRow>(cfg, call, '/refunds', isRefund, { account_id: cfg.accountId, created_after: since.toISOString(), order: 'created_at', direction: 'desc' }, PAYMENT_REFUND_PAGES)) {
        for (const r of rows) {
          // The same reading as `reversals` below, so each refund is known by one id everywhere.
          if (!r.id || r.payment_id !== paymentId || r.status !== 'succeeded' || (r.account_id && r.account_id !== cfg.accountId)) continue;
          out.push({ id: r.id, amountCents: centsFromDecimal(r.amount?.amount) });
        }
        if (refunded !== null && refunded > 0n && out.every((r) => r.amountCents !== null) && out.reduce((a, r) => a + r.amountCents!, 0n) === refunded) break;
      }
      return out;
    },
    async paymentStanding(paymentId) {
      const payment = await call<{ refunded_amount?: Money; status?: string }>('GET', `/payments/${encodeURIComponent(paymentId)}`);
      return payment.status === 'paid' && (centsFromDecimal(payment.refunded_amount?.amount) ?? 0n) === 0n;
    },
    async paidPayment(paymentId) {
      const r = await call<PaymentRow>('GET', `/payments/${encodeURIComponent(paymentId)}`);
      // Only one Whop shows on our business: one naming no account can't be told from a sub-account's.
      return r.account_id === cfg.accountId ? paidFrom(r, cfg.accountId) : null;
    },
    async paidPayments(since) {
      const out = new Map<string, PaidPayment>();
      // Newest first by creation, a hundred a page. A window with more than PAID_PAGES pages is
      // carried on from the oldest payment read so far, so the oldest in the window (the ones a
      // missed webhook has left longest) are never cut off by a busy two days.
      let before: number | null = null;
      for (;;) {
        let after: string | null = null;
        let oldest: number | null = null;
        let more = false;
        // Within a window each page moves on; windows overlap on purpose.
        const seen = new Set<string>();
        for (let page = 0; page < PAID_PAGES; page++) {
          const query = new URLSearchParams({ account_id: cfg.accountId, 'statuses[]': 'paid', created_after: since.toISOString() });
          if (before !== null) query.set('created_before', new Date(before).toISOString());
          query.set('order', 'created_at');
          query.set('direction', 'desc');
          query.set('first', '100');
          if (after) query.set('after', after);
          const res: ListPage<PaymentRow> = await listPage<PaymentRow>(cfg, call, `/payments?${query.toString()}`, (r) => isText(r.status) && !seen.has(r.id as string) && !!seen.add(r.id as string));
          if (res.next && (!res.items.length || seen.has(`after ${res.next}`))) unreadable(cfg, '/payments', 'its pages do not move on');
          seen.add(`after ${res.next}`);
          for (const r of res.items) {
            const created = dateOrNull(r.created_at)?.getTime() ?? null;
            if (created !== null && (oldest === null || created < oldest)) oldest = created;
            const p = paidFrom(r, cfg.accountId);
            if (p && !out.has(p.paymentId)) out.set(p.paymentId, p);
          }
          more = res.next !== null;
          if (!more) break;
          after = res.next;
        }
        if (!more) return [...out.values()];
        // One millisecond over the oldest read: a payment created in the same instant is not skipped
        // (whichever way Whop reads "before"), and one read twice is kept once.
        const next: number | null = oldest === null ? null : oldest + 1;
        if (next === null || (before !== null && next >= before)) throw new Error(`more than ${PAID_PAGES * 100} paid payments at one moment: Whop's list can't be read through`);
        before = next;
      }
    },
    async reversals(since) {
      const out: PaymentReversal[] = [];
      // Refunds that went through (pending, failed and canceled ones moved no money).
      for (const r of await listAll<RefundRow>(cfg, call, '/refunds', isRefund, { account_id: cfg.accountId, created_after: since.toISOString(), order: 'created_at', direction: 'desc' })) {
        // A refund on a player's own sub-account is never ours (the webhook refuses those too).
        if (!r.id || !r.payment_id || r.status !== 'succeeded' || (r.account_id && r.account_id !== cfg.accountId)) continue;
        out.push({ kind: 'refund', id: r.id, paymentId: r.payment_id, amountCents: centsFromDecimal(r.amount?.amount), createdAt: dateOrNull(r.created_at) ?? since });
      }
      // Chargebacks: not inquiries (Whop: they move no money unless one escalates, as a new dispute
      // status), and not one already won (the money came back).
      for (const d of await listAll<DisputeRow>(cfg, call, '/disputes', isDispute, { account_id: cfg.accountId, created_after: since.toISOString(), order: 'created_at', direction: 'desc' })) {
        if (!d.id || !d.payment?.id || d.inquiry === true || !d.status || d.status.startsWith('warning_') || d.status === 'won' || (d.account_id && d.account_id !== cfg.accountId)) continue;
        out.push({ kind: 'dispute', id: d.id, paymentId: d.payment.id, amountCents: centsFromDecimal(d.amount), createdAt: dateOrNull(d.created_at) ?? since });
      }
      return out;
    },
  };
}

/** A refund as Whop lists it (GET /refunds). Never trust the shape. */
type RefundRow = { id?: string; account_id?: string | null; payment_id?: string | null; status?: string; amount?: Money; created_at?: string | null };
/** A dispute as Whop lists it (GET /disputes): `amount` is a number in whole dollars here, not a money object. */
type DisputeRow = { id?: string; account_id?: string | null; payment?: { id?: string } | null; status?: string; inquiry?: boolean; amount?: number | string | null; created_at?: string | null };

/** Pages of a hundred of paid payments read before the list is carried on by time (paidPayments). */
const PAID_PAGES = 20;

/** Pages of a hundred looked through by listAll before it gives up (throws: "none" must mean none). */
const LIST_PAGES = 20;
/** The same for one payment's refunds, looked for among everyone's: read until they add up to what Whop says it refunded, so a longer list is rarely read to its end. */
const PAYMENT_REFUND_PAGES = 100;

type Row = Record<string, unknown>;
/** One page of a list: its rows, and the cursor of the next (null: that was the last). */
type ListPage<T> = { items: T[]; next: string | null };

const isObject = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';
/** There, and the kind it should be, or null. A field that is missing is not a field that is empty. */
const isNullOr = (v: unknown, ok: (v: unknown) => boolean): boolean => v === null || (v !== undefined && ok(v));

/** Ops hear, and it throws. */
function unreadable(cfg: WhopConfig, path: string, what: string): never {
  const message = `Whop's list of ${path.slice(1)} can't be read (${what}): it proves nothing`;
  try {
    cfg.onError?.({ method: 'GET', path, status: 200, type: null, code: 'unreadable_list', message });
  } catch {
    // Reporting is the extra.
  }
  throw new Error(message);
}

/**
 * One page of a Whop list, or a throw. What isn't in a list decides money (no payout yet: send one;
 * no refund: keep the credit), so an answer that isn't a whole page (an HTML page with a 200, no
 * `data`, no `page_info`, a row without the fields it is matched on) is never read as an empty one.
 * Ops hear of it like any refusal (onError). `ok`: the row has what the caller matches on (every row has an id).
 */
async function listPage<T>(cfg: WhopConfig, call: ReturnType<typeof whopClient>, path: string, ok: (row: Row) => boolean): Promise<ListPage<T>> {
  const res = await call<unknown>('GET', path);
  const wrong = (what: string): never => unreadable(cfg, path.split('?')[0]!, what);
  if (!isObject(res) || !Array.isArray(res.data)) return wrong('no data');
  const page = res.page_info;
  if (!isObject(page) || typeof page.has_next_page !== 'boolean') return wrong('no page_info');
  const cursor = page.end_cursor ?? null;
  if (cursor !== null && typeof cursor !== 'string') return wrong('a cursor that is not text');
  if (page.has_next_page && !cursor) return wrong('says there are more but gave no cursor: cannot rule out what is in them');
  if (!res.data.every((row: unknown) => isObject(row) && isText(row.id) && ok(row))) return wrong('a row without the fields it is known by, or one seen before');
  return { items: res.data as T[], next: page.has_next_page ? (cursor as string) : null };
}

const isRefund = (r: Row) => isText(r.status) && isNullOr(r.payment_id, isText);
const isDispute = (d: Row) => isText(d.status) && isNullOr(d.payment, (p) => isObject(p) && isText(p.id));
/** Known by metadata or notes: Whop sends both on every payout, null when empty. */
const isPayout = (p: Row) =>
  isText(p.status) && (p.metadata !== undefined || p.notes !== undefined) && isNullOr(p.metadata ?? null, isObject) && isNullOr(p.notes ?? null, (n) => typeof n === 'string');
const isTransfer = (t: Row) => isText(t.status) && isNullOr(t.metadata, isObject);

/**
 * One of Whop's cursor lists, page by page, to its end. Throws when it can't see it all: too many
 * pages, or pages that don't move on (a cursor or a row seen before, a page with nothing on it that
 * says there is more). Rows left out behind those are not rows that don't exist.
 */
async function* listPages<T>(cfg: WhopConfig, call: ReturnType<typeof whopClient>, path: string, ok: (row: Row) => boolean, params: Record<string, string>, max: number): AsyncGenerator<T[]> {
  const cursors = new Set<string>();
  const ids = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < max; page++) {
    const q = new URLSearchParams({ ...params, first: '100' });
    if (after) q.set('after', after);
    const res: ListPage<T & { id: string }> = await listPage<T & { id: string }>(cfg, call, `${path}?${q.toString()}`, (row) => ok(row) && !ids.has(row.id as string) && !!ids.add(row.id as string));
    if (res.next && (!res.items.length || cursors.has(res.next))) return unreadable(cfg, path, 'its pages do not move on');
    yield res.items;
    if (!res.next) return;
    cursors.add(res.next);
    after = res.next;
  }
  throw new Error(`more than ${max * 100} ${path.slice(1)} to look through: what isn't seen can't be ruled out (ops: check Whop)`);
}

/** Every row of one of Whop's cursor lists. Throws when it can't see them all. */
async function listAll<T>(cfg: WhopConfig, call: ReturnType<typeof whopClient>, path: string, ok: (row: Row) => boolean, params: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  for await (const rows of listPages<T>(cfg, call, path, ok, params, LIST_PAGES)) out.push(...rows);
  return out;
}

/**
 * The codes that say a payout, a transfer or a quote was refused and made nothing (Whop's docs and API
 * reference, read 2026-12-30, and what it has answered us). A code that isn't here (`upstream_timeout`,
 * one we've never seen) says nothing about what was made. Left out on purpose: idempotency codes, and
 * `transfer_balance_unverified`, which Whop says to send again with the same key.
 */
const REFUSAL_CODES = new Set([
  'bad_request', 'invalid_request', 'invalid_request_error', 'invalid_parameters', 'parameter_missing', 'unprocessable_entity', 'not_found', 'invalid_api_version', 'invalid_key',
  'withdrawal_amount_over_available', 'insufficient_balance', 'insufficient_funds',
  'amount_below_minimum', 'payout_amount_below_method_minimum', 'payout_amount_above_method_maximum',
  'invalid_payout_quote', 'payout_quote_amount_conflict', 'payout_quote_recipient_amount_invalid',
  'bank_warning_not_acknowledged', 'business_two_factor_required', 'new_payout_method_hold', 'payout_method_invalid', 'payout_method_speed_unsupported',
  'transfer_destination_bank_deposit_only', 'transfer_unavailable',
]);
/** Our key refused, or missing a permission. It says nothing about a payout or transfer that was asked for. */
const keyStatus = (err: WhopError): boolean => err.status === 401 || err.status === 403;

/**
 * Whop said no to this payout or transfer, and it made nothing: a listed code, or none and one of its
 * types for a bad request. Anything else (a 401 or 403, a proxy's page, an empty error, an unlisted
 * code) says nothing about what was made. Only the answer to a request's first send counts: refused
 * when it is repeated (its quote used or over), the first one may still have gone through.
 */
const refusedOutright = (err: unknown): err is WhopError => {
  if (!(err instanceof WhopError) || !err.permanent || keyStatus(err)) return false;
  const { code } = (err.body as { error?: { code?: unknown } | null } | null)?.error ?? {};
  const none = code === undefined || code === null || (typeof code === 'string' && !code.trim());
  return none ? err.decision.clear : typeof code === 'string' && REFUSAL_CODES.has(code);
};

const unclearAnswer = (what: string, err: unknown) =>
  new PayoutUnresolved(`${err instanceof WhopError && keyStatus(err) ? `This looks like our Whop API key's access (${err.status}: revoked, or missing a permission): check it. ` : ''}${what}: ${err instanceof Error ? err.message : String(err)}`);

// ---------------------------------------------------------------------------
// Withdrawals: the player's bank as a recipient payout method, then a payout to it
// ---------------------------------------------------------------------------

/**
 * Where the player's withdrawals go. Two kinds, one at a time (saving one clears the other):
 *  - a bank typed in, saved as a recipient of ours: users.payout_provider_account_id `potk_…|Label`
 *    (the label, e.g. "Chase ••1234", so showing it needs no call to Whop);
 *  - a bank linked with Plaid, saved on the player's own Whop sub-account
 *    (users.whop_account_id): users.payout_own_*.
 * A Venmo saved before 2026-12-20 (payout_own_kind 'venmo') is no destination: Venmo was taken out.
 */
export interface PayoutMethodStore {
  get(userId: string): Promise<PayoutAccount | null>;
  /**
   * Save the destination. Returns when it changed if it replaced one, null if it is the first. Whether
   * it replaced one is decided with the write, from what is saved then (two saves at once can't both
   * be the first), and that time is written with it (users.payout_changed_at: the 48-hour wait).
   */
  set(userId: string, account: PayoutAccount, /** The legal name it was given to Whop under: refused if that has been corrected since. */ holder?: string): Promise<Date | null>;
  /** A method saved on the player's own sub-account (account.source, account.kind, account.supportedId set). Returns as `set` does. */
  setOwn(userId: string, account: PayoutAccount): Promise<Date | null>;
}

/**
 * In front of a typed-in bank saved under a name that has since been corrected (user:legal-name): it is no
 * destination any more, and the bank saved next replaces it, so it waits 48 hours like any replacement.
 */
export const RENAMED_BANK = 'renamed|';

export function dbPayoutMethodStore(ctx: CoreContext): PayoutMethodStore {
  const columns = {
    ref: schema.users.payoutProviderAccountId,
    ownId: schema.users.payoutOwnMethodId,
    ownKind: schema.users.payoutOwnKind,
    ownLabel: schema.users.payoutOwnLabel,
    ownSupported: schema.users.payoutOwnSupportedId,
    source: schema.users.whopAccountId,
  };
  const accountOfRow = (u: { ref: string | null; ownId: string | null; ownKind: string | null; ownLabel: string | null; ownSupported: string | null; source: string | null }): PayoutAccount | null => {
    if (u.ownId && u.source && u.ownKind !== 'venmo') {
      return {
        token: u.ownId,
        label: u.ownLabel ?? 'Bank',
        kind: 'bank',
        source: u.source,
        ...(u.ownSupported ? { supportedId: u.ownSupported } : {}),
      };
    }
    const [token, ...label] = (u.ref ?? '').split('|');
    return token?.startsWith('potk_') ? { token, label: label.join('|') || 'Bank', kind: 'bank' } : null;
  };
  /**
   * The destination and, when it replaces one, the time of the change, in one transaction with the
   * player's row locked: saves for one player go one after another, each sees what the one before
   * saved, and a withdrawal never sees a replacement without its wait. The time never moves back.
   */
  const save = (userId: string, values: Partial<typeof schema.users.$inferInsert>, holder?: string): Promise<Date | null> =>
    inTransaction(ctx.db, async (tx) => {
      const [u] = await tx
        .select({ ...columns, changedAt: schema.users.payoutChangedAt, first: schema.users.legalFirstName, last: schema.users.legalLastName })
        .from(schema.users)
        .where(eq(schema.users.id, userId))
        .for('update');
      if (!u) return null;
      if (holder !== undefined && holder !== `${u.first ?? ''} ${u.last ?? ''}`.trim()) throw new DomainError('INVALID_STATE', 'Your name was just corrected. Add your bank again.');
      const now = ctx.now();
      const changedAt = accountOfRow(u) || u.ref?.startsWith(RENAMED_BANK) ? (u.changedAt && u.changedAt > now ? u.changedAt : now) : null;
      await tx
        .update(schema.users)
        .set({ ...values, ...(changedAt ? { payoutChangedAt: changedAt } : {}) })
        .where(eq(schema.users.id, userId));
      return changedAt;
    });
  return {
    async get(userId) {
      const [u] = await ctx.db.select(columns).from(schema.users).where(eq(schema.users.id, userId));
      return u ? accountOfRow(u) : null;
    },
    // A new bank clears any instant method left from 2026-12-13/15 (Instant payouts are gone),
    // and any method on the player's own sub-account: one destination at a time.
    set: (userId, account, holder) =>
      save(userId, {
        payoutProviderAccountId: `${account.token}|${account.label}`,
        payoutInstantMethodId: null,
        payoutOwnMethodId: null,
        payoutOwnKind: null,
        payoutOwnLabel: null,
        payoutOwnSupportedId: null,
      }, holder),
    setOwn: (userId, account) =>
      save(userId, {
        payoutOwnMethodId: account.token,
        payoutOwnKind: account.kind ?? 'bank',
        payoutOwnLabel: account.label,
        payoutOwnSupportedId: account.supportedId ?? null,
        payoutProviderAccountId: null,
        payoutInstantMethodId: null,
      }),
  };
}

type RequiredField = { id?: string; type?: string; required?: boolean; options?: string[] | null; input_type?: string; validation?: string | null };

type SupportedMethod = {
  id?: string;
  name?: string | null;
  delivery_type?: string;
  category?: string | null;
  rail?: string | null;
  supports_standard_delivery?: boolean;
  supports_instant_delivery?: boolean;
  supports_plaid?: boolean;
  required_fields?: RequiredField[] | null;
  /** Only when asked with an amount: the fee for it, per destination currency. Fees are floats here. */
  quotes?: { currency?: string; min_limit?: number | null; max_limit?: number | null; standard?: { fee?: number } | null }[] | null;
};

/** A transfer between two Whop balances (POST /transfers). `amount` is what the recipient got: null until it succeeds. */
type WhopTransfer = {
  id?: string;
  status?: 'processing' | 'succeeded' | 'failed' | string;
  amount?: Money | string | number;
  origin?: { id?: string } | null;
  destination?: { id?: string } | null;
  fee?: Money;
  metadata?: Record<string, unknown> | null;
  notes?: string | null;
  created_at?: string | null;
  failure_code?: string | null;
  failure_reason?: string | null;
};
/** What a transfer credited, in cents: Whop documents `{ amount: "10.00" }`; a bare decimal is read too. */
const transferCents = (t: WhopTransfer): Cents | null => centsFromDecimal(typeof t.amount === 'object' && t.amount !== null ? t.amount.amount : t.amount);

/** out: our balance → the player's sub-account. back: the sub-account → ours (the payout didn't go). */
type TransferLeg = 'out' | 'back';
type SendParams = Parameters<PayoutsProvider['sendPayout']>[0];

type SavedMethod = { id?: string; institution_name?: string | null; account_reference?: string | null };

/** "Chase ••1234": the bank's name and the account number's last four. */
function labelOf(m: SavedMethod, accountNumber: string): string {
  const name = (m.institution_name ?? 'Bank').replace(/\|/g, ' ').slice(0, 40);
  const tail = (m.account_reference ?? accountNumber).replace(/[^0-9]/g, '').slice(-4);
  return tail ? `${name} ••${tail}` : name;
}

/** Map our bank form onto a method's required fields; null names the field we can't fill. */
export function bankFields(fields: RequiredField[], bank: BankDetails, holder: string): { values: Record<string, string>; missing: string | null } {
  const values: Record<string, string> = {};
  for (const f of fields) {
    if (!f.id) continue;
    const type = (f.type ?? f.id.replace(/^fld_/, '')).toLowerCase();
    let v: string | null = null;
    if (type.includes('routing') || type === 'aba' || type.includes('aba_')) v = bank.routingNumber;
    else if (type.includes('account_type')) {
      const want = bank.accountType;
      v = f.options?.find((o) => o.toLowerCase().includes(want)) ?? want;
    } else if (type.includes('account_number')) v = bank.accountNumber;
    else if (type.includes('account_name') || type.includes('holder_name') || type === 'name') v = holder;
    if (v !== null) values[f.id] = v;
    else if (f.required) return { values, missing: f.id };
  }
  return { values, missing: null };
}

/**
 * A payout as Whop returns it (POST /payouts, GET /payouts/:id) and sends it (the payout.* webhooks).
 * As seen live: created `requested` with no arrival estimate, then
 * `processing` / `in_transit` two minutes later with `estimated_arrival` three business days out
 * and `estimated_arrival_end` four days after that. Never trust the shape.
 */
export interface WhopPayout {
  id?: string;
  /** requested, in_review, processing, completed, reversed, canceled, failed, denied (the versioned contract). */
  status?: string;
  /** The finer phase under it (awaiting_provider_acceptance, in_transit, …). Informational: values get added. */
  status_detail?: string | null;
  estimated_arrival?: string | null;
  estimated_arrival_end?: string | null;
  delayed?: boolean | null;
  /** The bank network's reference (an ACH trace number). Null until the transfer is submitted. */
  trace_code?: string | null;
  /** What was asked for, the fee included. */
  amount?: string | number | null;
  net_amount?: string | number | null;
  currency?: string | null;
  failure?: { code?: string | null; message?: string | null } | null;
  created_at?: string | null;
  metadata?: Record<string, unknown> | null;
  /** Free text we send (`Wildcard withdrawal <id>`), echoed on every read. */
  notes?: string | null;
  /** How it was made: `api` (by a key, ours), `dashboard` or `automatic` (by the account's owner or Whop). */
  source?: string | null;
}

/** What every payout we send carries in `notes` (at most 255 characters; this is 56). */
export const payoutNote = (withdrawalId: string): string => `Wildcard withdrawal ${withdrawalId}`;
const NOTE_ID = /^Wildcard withdrawal ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * The withdrawal a payout was sent for, or null when it names none. From our own account it is in
 * metadata; from a player's sub-account Whop refuses metadata (a 400, 2026-12-15, though its docs list
 * the field), so there it is read from notes.
 */
export function payoutWithdrawalId(p: Pick<WhopPayout, 'metadata' | 'notes'> | null | undefined): string | null {
  const m = p?.metadata?.withdrawal_id;
  if (typeof m === 'string' && m) return m;
  const n = typeof p?.notes === 'string' ? NOTE_ID.exec(p.notes.trim()) : null;
  return n ? n[1]!.toLowerCase() : null;
}

/** Whop's payout statuses as what they mean for the withdrawal. One it adds later is 'unknown' until this list learns it. */
const WHOP_PAYOUT_PHASE: Record<string, PayoutPhase> = {
  requested: 'on_its_way',
  in_review: 'on_its_way',
  processing: 'on_its_way',
  completed: 'arrived',
  reversed: 'bounced',
  canceled: 'bounced',
  failed: 'bounced',
  denied: 'bounced',
};

/** What a recorded `withdrawals.payout_status` ("processing (in_transit)") means. */
export const whopPayoutPhase = (status: string): PayoutPhase => WHOP_PAYOUT_PHASE[status.split(' ', 1)[0]!] ?? 'unknown';

/** Whop's payout statuses that mean the money came back (a webhook records them; the jobs tick acts). */
export const WHOP_BOUNCED_STATUSES = Object.keys(WHOP_PAYOUT_PHASE).filter((s) => WHOP_PAYOUT_PHASE[s] === 'bounced');

const dateOrNull = (v: unknown): Date | null => {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** A Whop payout as the withdrawal's view of it; null when it carries no id of Whop's shape, or no status. */
export function whopPayoutState(p: WhopPayout | null | undefined): PayoutState | null {
  if (!p || typeof p.id !== 'string' || !WHOP_PAYOUT_ID.test(p.id) || typeof p.status !== 'string' || !p.status) return null;
  const detail = p.status_detail && p.status_detail !== p.status ? ` (${statusSaid(p.status_detail)})` : '';
  const withdrawalId = payoutWithdrawalId(p);
  const phase = WHOP_PAYOUT_PHASE[p.status] ?? 'unknown';
  return {
    reference: p.id,
    phase,
    status: `${statusSaid(p.status)}${detail}`,
    // Without a key: the reminder it names (payout-watch.ts) has to be the same after a restart.
    ...(phase === 'unknown' ? { statusHash: sha256(JSON.stringify([p.status, p.status_detail ?? null])) } : {}),
    expectedAt: dateOrNull(p.estimated_arrival),
    expectedBy: dateOrNull(p.estimated_arrival_end),
    delayed: p.delayed === true,
    traceCode: typeof p.trace_code === 'string' && p.trace_code ? p.trace_code : null,
    receiveCents: centsFromDecimal(p.net_amount),
    failure: reasonSaid(p.failure?.code, p.failure?.message),
    withdrawalId,
    amountCents: centsFromDecimal(p.amount),
    currency: typeof p.currency === 'string' ? p.currency.toLowerCase() : null,
    createdAt: dateOrNull(p.created_at),
  };
}

/**
 * Whop's error codes for a payout the balance it is paid from doesn't cover. It documents the first,
 * with a 400 (https://docs.whop.com/developer/payouts/common-payout-and-verification-errors, read
 * 2026-12-30); a limit of the method or the bank has other codes. The other two are in case.
 */
const INSUFFICIENT_CODES = new Set(['withdrawal_amount_over_available', 'insufficient_balance', 'insufficient_funds']);

/** Whop's code when the bank couldn't confirm the holder's name and we sent `acknowledge_bank_warning: false`. */
const NAME_UNCONFIRMED_CODE = 'bank_warning_not_acknowledged';

/** Pages of a hundred payouts looked through for a withdrawal's earlier payout before giving up (fail closed). */
const PAYOUT_LOOKUP_PAGES = 30;

/** Whop's word that this payout failed, was refused or came back. */
const cameBack = (p: WhopPayout): boolean => WHOP_PAYOUT_PHASE[p.status ?? ''] === 'bounced';

/** A send repeated as it was, or a throw: Whop may have forgotten its key, and would take it for a new one. */
function repeated(what: string, send: PayoutSend): PayoutSend & { body: Row } {
  if (!send.body || Date.now() - Date.parse(send.firstSentAt ?? '') >= REPEAT_FOR_MS || !send.firstSentAt) {
    throw new PayoutUnresolved(`the ${what} was never answered clearly and is no longer repeated: it settles once Whop lists it`);
  }
  return { ...send, body: send.body, sentAt: new Date().toISOString() };
}

/** Whop's payout ids. Anything else in withdrawals.reference is a transfer ops recorded by hand. */
const WHOP_PAYOUT_ID = /^wdrl_[A-Za-z0-9]+$/;

export function whopPayouts(cfg: WhopConfig, store: PayoutMethodStore): PayoutsProvider {
  const call = whopClient(cfg);
  const acct = encodeURIComponent(cfg.accountId);
  /** Settled USD in our Whop balance, in cents (null when Whop doesn't say). */
  const availableCents = async (): Promise<Cents | null> => {
    const a = await call<{ balances?: { currency?: string; symbol?: string; breakdown?: { available?: string } }[] }>('GET', `/accounts/${acct}`);
    const usd = a.balances?.find((b) => (b.currency ?? b.symbol ?? '').toLowerCase() === 'usd');
    return usd ? (centsFromDecimal(usd.breakdown?.available) ?? null) : null;
  };
  /**
   * Our balance short of `amount`, as a PayoutWaiting('funds'); null when it isn't short or Whop
   * won't say. Asked after Whop refuses a payout or a transfer out of our balance with no code
   * for it (it documents one for a payout, INSUFFICIENT_CODES, and none for a transfer): its
   * words are never read (CLAUDE.md rule 1), so the balance itself tells a shortfall from a refusal.
   */
  const shortOf = async (amount: Cents): Promise<PayoutWaiting | null> => {
    const available = await availableCents().catch(() => null);
    return available !== null && available < amount ? new PayoutWaiting(`Whop balance available ${available}c, needs ${amount}c`, 'funds', available) : null;
  };
  let usBank: { id: string; fields: RequiredField[] } | null = null;
  let usBanks: SupportedMethod[] | null = null;
  const bankMethods = async () => {
    if (usBanks) return usBanks;
    const { data } = await call<{ data?: SupportedMethod[] }>('GET', `/payouts/supported_methods?account_id=${acct}&country=US&generic_only=true&first=50`);
    usBanks = (data ?? []).filter((m) => m.id && (m.category === 'bank_deposit' || m.delivery_type === 'bank_deposit'));
    return usBanks;
  };
  const fieldsOf = async (id: string) =>
    (await call<{ data?: SupportedMethod[] }>('GET', `/payouts/supported_methods?account_id=${acct}&supported_payout_method_id=${encodeURIComponent(id)}&party_type=third_party&country=US`)).data?.[0]
      ?.required_fields ?? [];

  // The US bank (ACH) method recipients are saved under, and the fields it asks for. Cached. Never
  // the instant one: a standard payout to it is refused (it takes instant only).
  const usBankMethod = async () => {
    if (usBank) return usBank;
    const banks = (await bankMethods()).filter((m) => m.supports_standard_delivery !== false);
    const pick = banks.find((m) => m.rail === 'ach') ?? banks[0];
    if (!pick?.id) throw new Error('Whop lists no US bank payout method for this account');
    usBank = { id: pick.id, fields: await fieldsOf(pick.id) };
    return usBank;
  };
  const saveMethod = (supportedId: string, values: Record<string, string>, userId: string, recipient: PayoutRecipient, nickname: string) =>
    call<SavedMethod>('POST', '/payouts/methods', {
      body: {
        account_id: cfg.accountId,
        supported_payout_method_id: supportedId,
        destination_currency: 'usd',
        fields: values,
        nickname: `${nickname} ${userId.slice(0, 8)}`,
        recipient: {
          first_name: recipient.firstName,
          last_name: recipient.lastName,
          email: recipient.email,
          country: recipient.address.country || 'US',
          address: {
            line1: recipient.address.line1,
            city: recipient.address.city,
            state: recipient.address.region,
            postal_code: recipient.address.postalCode,
          },
        },
      },
    });

  /** The payout, when it is the withdrawal's beyond doubt (it names it, for its amount); else a throw. */
  const checked = <T extends WhopPayout>(w: { id: string; amountCents: Cents }, p: T): T => {
    const state = whopPayoutState(p);
    const wrong = state ? mismatch(w, state) : "it has no id of Whop's shape, or no status";
    if (wrong) throw new PayoutUnresolved(`Whop's payout ${isText(p?.id) && WHOP_PAYOUT_ID.test(p.id) ? p.id : '(no id we know)'} can't be taken for withdrawal ${w.id}'s: ${wrong} (ops: check Whop)`);
    return p;
  };

  /**
   * The payout Whop already has for a withdrawal, or null. We name the withdrawal in metadata (our
   * account) and in notes (both; the only place on a sub-account, where Whop refuses metadata), and
   * Whop echoes both on every read. Looks through every payout on the account it was sent from (ours,
   * or the player's sub-account) since the withdrawal was asked for, less 10 minutes of clock skew,
   * newest first. Not filtered by payout method: Whop's filter wants a pytk_ id and an unknown id
   * matches nothing. Throws when it can't see them all: "none found" must mean none.
   *
   * On a sub-account, a payout made by a key (`source` api, or not said) that names no withdrawal is
   * one we can't rule out as this one (Whop dropped the note?): it throws rather than send a second.
   * One the player made themselves on Whop (`dashboard`, `automatic`) is theirs and passed over.
   *
   * One that came back is returned only when no other is on its way: it alone never means "not paid".
   */
  const earlierPayout = async (withdrawalId: string, amount: Cents, createdAt?: Date, accountId: string = cfg.accountId): Promise<WhopPayout | null> => {
    const since = new Date((createdAt ?? new Date(Date.now() - 30 * 86_400_000)).getTime() - 10 * 60_000).toISOString();
    let bounced: WhopPayout | null = null;
    try {
      for await (const rows of listPages<WhopPayout>(cfg, call, '/payouts', isPayout, { account_id: accountId, created_after: since }, PAYOUT_LOOKUP_PAGES)) {
        const mine = rows.filter((p) => payoutWithdrawalId(p) === withdrawalId);
        for (const p of mine) checked({ id: withdrawalId, amountCents: amount }, p);
        const live = mine.find((p) => !cameBack(p));
        if (live) return live;
        bounced ??= mine[0] ?? null;
        const unplaced = accountId === cfg.accountId ? undefined : rows.find((p) => payoutWithdrawalId(p) === null && (p.source === 'api' || p.source == null));
        if (unplaced) {
          throw new Error(
            `payout ${unplaced.id ?? '(no id)'} on the player's Whop sub-account ${accountId} names no withdrawal (its notes aren't ours): cannot rule out that it is withdrawal ${withdrawalId}'s, so nothing is sent (ops: check Whop)`,
          );
        }
      }
    } catch (err) {
      throw new Error(`could not look up earlier Whop payouts: ${err instanceof Error ? err.message : String(err)}`);
    }
    return bounced;
  };

  // --- The player's own sub-account (Plaid banks) --------------------------------------------------

  /** Settled USD in an account's Whop balance, in cents (null when Whop doesn't say). */
  const availableIn = async (accountId: string): Promise<Cents | null> => {
    const a = await call<{ balances?: { currency?: string; symbol?: string; breakdown?: { available?: string } }[] }>('GET', `/accounts/${encodeURIComponent(accountId)}`);
    const usd = a.balances?.find((b) => (b.currency ?? b.symbol ?? '').toLowerCase() === 'usd');
    return usd ? (centsFromDecimal(usd.breakdown?.available) ?? null) : null;
  };

  /**
   * The one transfer of each leg a withdrawal has (`out`: ours → the sub-account; `back`: the
   * sub-account → ours), found by its metadata. A failed one (nothing moved) only when there is no other. Throws when it can't
   * see them all (fail closed).
   */
  const earlierTransfer = async (leg: TransferLeg, withdrawalId: string, amount: Cents, origin: string, destination: string, createdAt?: Date): Promise<WhopTransfer | null> => {
    const since = new Date((createdAt ?? new Date(Date.now() - 30 * 86_400_000)).getTime() - 10 * 60_000).toISOString();
    let failed: WhopTransfer | null = null;
    try {
      for await (const rows of listPages<WhopTransfer>(cfg, call, '/transfers', isTransfer, { origin_id: origin, destination_id: destination, created_after: since }, PAYOUT_LOOKUP_PAGES)) {
        const mine = rows.filter((t) => t.metadata?.withdrawal_id === withdrawalId && t.metadata?.leg === leg);
        for (const t of mine) checkedTransfer(t, { withdrawalId, amount }, leg, origin, destination);
        const made = mine.find((t) => t.status !== 'failed');
        if (made) return made;
        failed ??= mine[0] ?? null;
      }
    } catch (err) {
      throw new Error(`could not look up earlier Whop transfers: ${err instanceof Error ? err.message : String(err)}`);
    }
    return failed;
  };

  /**
   * The transfer, when it is this withdrawal's beyond doubt, before its status (failed too) is
   * believed: the id asked for, between these accounts, naming the withdrawal and the leg, for this
   * amount. Whop gives all of them on every transfer; the amount is null until it has succeeded.
   */
  const checkedTransfer = (t: WhopTransfer, w: { withdrawalId: string; amount: Cents }, leg: TransferLeg, origin: string, destination: string, id?: string): WhopTransfer => {
    const it = isObject(t) ? t : {};
    const cents = transferCents(it);
    const wrong =
      !isText(it.id) || !isText(it.status) ? 'it has no id or status'
      : id !== undefined && it.id !== id ? `${id} was asked for`
      : it.origin?.id !== origin || it.destination?.id !== destination ? `it is from ${it.origin?.id ?? '(not said)'} to ${it.destination?.id ?? '(not said)'}`
      : it.metadata?.withdrawal_id !== w.withdrawalId || it.metadata?.leg !== leg ? 'it does not name this withdrawal'
      : cents !== w.amount && (it.status === 'succeeded' || (it.amount !== null && it.amount !== undefined)) ? `it is for ${cents ?? 'an unknown amount'}c`
      : null;
    if (wrong) throw new PayoutUnresolved(`Whop's transfer ${isText(it.id) ? it.id : '(no id)'} can't be taken for withdrawal ${w.withdrawalId}'s of ${w.amount}c from ${origin} to ${destination}: ${wrong} (ops: check Whop)`);
    return it;
  };
  const readTransfer = async (id: string, w: { withdrawalId: string; amount: Cents }, leg: TransferLeg, origin: string, destination: string): Promise<WhopTransfer> =>
    checkedTransfer(await call<WhopTransfer>('GET', `/transfers/${encodeURIComponent(id)}`), w, leg, origin, destination, id);

  const transferBody = (key: string, leg: TransferLeg, withdrawalId: string, userId: string, origin: string, destination: string, amount: Cents) => ({
    type: 'balance',
    amount: dollars(amount),
    currency: 'usd',
    origin_id: origin,
    destination_id: destination,
    idempotence_key: key,
    metadata: { withdrawal_id: withdrawalId, user_id: userId, leg },
    notes: leg === 'out' ? `Wildcard withdrawal ${withdrawalId}` : `Wildcard withdrawal ${withdrawalId}: returned`,
  });

  /**
   * Make a leg's transfer, saved before it goes. While its answer is unclear only the same one is sent
   * again. Refused outright the first time, it moved nothing: the next try has a new key (Whop answers
   * a key with the same 4xx for 24 hours, even once the cause is gone).
   */
  const move = async (leg: TransferLeg, p: TransferLegParams, origin: string, destination: string): Promise<WhopTransfer> => {
    const base = `withdrawal:${p.withdrawalId}:transfer:${leg}`;
    // The last one of this leg, or one there is no record of (it may have been this leg's).
    const before = p.transferSend && (!p.transferSend.key || p.transferSend.key.startsWith(base)) ? p.transferSend : null;
    const open = openSend(p.transferSend);
    if (open && open !== before) throw new PayoutUnresolved(`another transfer of this withdrawal (${open.key || 'not on record'}) is unanswered`);
    const key = before ? `${base}:${randomUUID()}` : base;
    const now = new Date().toISOString();
    const send = open
      ? repeated('transfer', open)
      : { key, body: transferBody(key, leg, p.withdrawalId, p.userId, origin, destination, p.amount) as Row, first: !before, quotedAt: null, firstSentAt: now, sentAt: now, resolvedAt: null };
    // Saved first: if the answer is lost, nothing is refunded until it's known whether it was made.
    await p.onTransferSending?.(send);
    let made: WhopTransfer;
    try {
      made = await call<WhopTransfer>('POST', '/transfers', { idempotencyKey: send.key, body: send.body });
    } catch (err) {
      if (open || !refusedOutright(err)) throw unclearAnswer(`Whop hasn't said whether the transfer was made`, err);
      await p.onTransferOver?.(send.key);
      throw err;
    }
    return checkedTransfer(made, p, leg, origin, destination);
  };

  /** A transfer as it stands now: Whop may answer `processing` at first (most settle in seconds). */
  const transferNow = async (t: WhopTransfer, w: { withdrawalId: string; amount: Cents }, leg: TransferLeg, origin: string, destination: string): Promise<WhopTransfer> =>
    t.status === 'processing' ? readTransfer(t.id!, w, leg, origin, destination) : t;

  /**
   * Bring a withdrawal's money back from the sub-account to ours. Returns the return transfer's id
   * once it has succeeded; throws (temporary) while it hasn't, or when the sub-account doesn't hold
   * the amount.
   */
  const bringBack = async (p: TransferLegParams, source: string): Promise<string> => {
    const { withdrawalId, amount, createdAt } = p;
    let back = await earlierTransfer('back', withdrawalId, amount, source, cfg.accountId, createdAt);
    const open = openSend(p.transferSend);
    if (back?.status === 'failed' && open && !open.first) back = null; // maybe an older one's
    if (!back) {
      // The transfer in may not be done at Whop yet: its money can't go back until it is.
      const settling = async (): Promise<PayoutWaiting | null> => {
        const out = p.transferId ? await readTransfer(p.transferId, p, 'out', cfg.accountId, source).catch(() => null) : null;
        return out?.status === 'processing' ? new PayoutWaiting(`the transfer to the player's Whop sub-account ${source} is still processing (${out.id}): it is brought back once it is done`) : null;
      };
      const available = open ? amount : await availableIn(source);
      if (available === null || available < amount) {
        throw (await settling()) ?? new Error(`the money is not back in the player's Whop sub-account ${source} yet (available ${available ?? 'unknown'}c, needs ${amount}c): not transferred back`);
      }
      back = await move('back', p, source, cfg.accountId).catch(async (err: unknown) => {
        if (!(err instanceof WhopError)) throw err;
        // Refused for now: asked again next tick, with a new key.
        const forNow = err.decision.codes.some((c) => c === 'transfer_unavailable' || INSUFFICIENT_CODES.has(c));
        throw (await settling()) ?? (forNow ? new PayoutWaiting(`Whop doesn't take the transfer back from the player's Whop sub-account ${source} yet (${err.message})`) : err);
      });
    }
    back = await transferNow(back, p, 'back', source, cfg.accountId);
    if (back.status === 'succeeded') return back.id!;
    if (back.status === 'failed') {
      throw new Error(`the transfer back from the player's Whop sub-account ${source} failed (${back.id}: ${reasonSaid(back.failure_code, back.failure_reason) ?? 'no reason given'}): ops must move it back by hand`);
    }
    // Most settle in seconds; a few are reviewed for hours. Waiting, not an error.
    if (back.status === 'processing') throw new PayoutWaiting(`the transfer back from the player's Whop sub-account ${source} is processing (${back.id})`);
    throw new Error(`the transfer back from the player's Whop sub-account ${source} is ${back.status ? statusSaid(back.status) : 'in an unknown state'} (${back.id}): asked again next tick`);
  };

  /** The fee and minimum for `amount` to a method on the player's sub-account (no balance needed). */
  const ownQuote = async (amount: Cents, account: PayoutAccount) => {
    if (!account.source || !account.supportedId) throw new Error('payout method has no sub-account or method type');
    const q = new URLSearchParams({ account_id: account.source, supported_payout_method_id: account.supportedId, country: 'US', amount: dollars(amount).toFixed(2), currency: 'usd' });
    const { data } = await call<{ data?: SupportedMethod[] }>('GET', `/payouts/supported_methods?${q.toString()}`);
    const quote = data?.[0]?.quotes?.find((x) => (x.currency ?? 'usd').toLowerCase() === 'usd');
    if (!quote) throw new Error(`Whop gave no fee for ${account.supportedId} on ${account.source}`);
    const min = centsFromDecimal(quote.min_limit);
    if (min !== null && amount < min) throw new DomainError('VALIDATION', `Bank withdrawals start at $${(Number(min) / 100).toFixed(2)}`);
    const max = centsFromDecimal(quote.max_limit);
    if (max !== null && amount > max) throw new DomainError('VALIDATION', `Bank withdrawals go up to $${(Number(max) / 100).toFixed(2)} at a time`);
    const fee = centsFromDecimal(quote.standard?.fee);
    if (fee === null) throw new DomainError('VALIDATION', "That's less than the fee. Withdraw a bit more.");
    return { amountCents: amount, feeCents: fee, receiveCents: amount - fee };
  };

  /**
   * The standard Plaid bank method Whop lists on the player's sub-account. As listed on 2026-12-15:
   * "Bank Transfer - Standard" (ACH, 1 to 5 business days, $2.50), "- Next Day", "- Instant" and
   * "Bank Wire" ($23), none with a rail or category. Standard only: the same speed and fee as a
   * typed-in bank, never a wire or instant.
   */
  const ownSupported = async (source: string): Promise<SupportedMethod> => {
    const { data } = await call<{ data?: SupportedMethod[] }>('GET', `/payouts/supported_methods?account_id=${encodeURIComponent(source)}&country=US&first=50`);
    const named = (m: SupportedMethod, re: RegExp) => re.test(m.name ?? '');
    const pick = (data ?? []).find(
      (m) =>
        m.id &&
        (m.delivery_type === 'bank_deposit' || m.category === 'bank_deposit') &&
        m.supports_plaid === true &&
        m.supports_standard_delivery === true &&
        m.supports_instant_delivery !== true &&
        named(m, /\bstandard\b/i) &&
        !named(m, /wire|instant|next day/i),
    );
    if (!pick?.id) throw new Error(`Whop lists no standard Plaid bank payout method for ${source}`);
    return pick;
  };

  const saveOwn = async (userId: string, source: string, supportedId: string, body: Record<string, unknown>, label: (m: SavedMethod) => string): Promise<SavedPayoutAccount> => {
    const saved = await call<SavedMethod>('POST', '/payouts/methods', {
      body: { account_id: source, supported_payout_method_id: supportedId, destination_currency: 'usd', is_default: false, ...body },
    });
    if (!saved.id) throw new Error('Whop returned no payout method');
    const account: PayoutAccount = { token: saved.id, label: label(saved), kind: 'bank', source, supportedId };
    return { account, changedAt: await store.setOwn(userId, account) };
  };

  // Asked of Whop, not assumed: until our key may move money between balances, a withdrawal to
  // the player's own account could never be paid. Cached: an hour once granted, five minutes until.
  // Both ways: ours (the transfer in) and the player's sub-account (the transfer back).
  const transfersGranted = new Map<string, { ok: boolean; at: number }>();
  const granted = async (resource: string): Promise<boolean> => {
    const t = Date.now();
    const known = transfersGranted.get(resource);
    if (known && t - known.at < (known.ok ? 3_600_000 : 300_000)) return known.ok;
    const needed = ['payout:transfer_funds', 'payout:transfer:read'];
    const ok = await call<{ data?: { action?: string; granted?: boolean }[] }>('GET', `/permissions?resource_id=${encodeURIComponent(resource)}&actions=${needed.join(',')}`).then(
      (r) => needed.every((a) => r.data?.some((x) => x.action === a && x.granted === true)),
      // Refused or unanswered: whopClient has already told ops. Not offered meanwhile.
      () => false,
    );
    if (transfersGranted.size > 10_000) transfersGranted.clear();
    transfersGranted.set(resource, { ok, at: t });
    return ok;
  };
  const ownMethods: OwnPayoutMethods = {
    async available(source) {
      return (await granted(cfg.accountId)) && (source ? await granted(source) : true);
    },
    async plaidLinkToken({ source }) {
      // Not in Whop's API reference: what Whop's own withdraw element calls (2026-12-15), with our key.
      const res = await call<{ link_token?: string }>('POST', '/payouts/plaid_link_tokens', { body: { account_id: source, country: 'US' } });
      if (typeof res.link_token !== 'string' || !res.link_token.startsWith('link-')) throw new Error('Whop returned no Plaid link token');
      return res.link_token;
    },
    async savePlaid({ userId, source, publicToken }) {
      const method = await ownSupported(source);
      try {
        return await saveOwn(userId, source, method.id!, { plaid_public_token: publicToken }, (m) => labelOf(m, ''));
      } catch (err) {
        if (err instanceof WhopError && (err.status === 400 || err.status === 422)) {
          throw new DomainError('VALIDATION', "That bank couldn't be linked. Try again, or enter your account and routing number.");
        }
        throw err;
      }
    },
  };

  /**
   * The payout Whop already has for this withdrawal: the one its webhook named, else one it lists. Null
   * says only that none is known: never that a send we have no answer to made none. One that came back
   * and may be an older send's leaves the open one open (endsSend).
   */
  const alreadyThere = async (p: SendParams, accountId: string): Promise<WhopPayout | null> => {
    const w = { id: p.withdrawalId, amountCents: p.amount };
    const named = p.reference ? checked(w, await call<WhopPayout>('GET', `/payouts/${encodeURIComponent(p.reference)}`)) : null;
    if (named && named.id !== p.reference) throw new PayoutUnresolved(`Whop answered with payout ${named.id} when asked for ${p.reference}`);
    const found = named && !cameBack(named) ? named : ((await earlierPayout(p.withdrawalId, p.amount, p.createdAt, accountId)) ?? named);
    if (!found || !cameBack(found)) return found;
    const open = openSend(p.send);
    if (open && !endsSend(open, dateOrNull((named ?? found).created_at))) return null;
    return named ?? found;
  };

  /**
   * Quote and send a payout, at most one of them ever made. What is sent is saved first. Until its
   * outcome is certain only the same request is sent again, as Whop asks ("retry with the same
   * quote_token and the same Idempotency-Key"), and only the payout itself settles it: a refusal of a
   * repeat, a quote that ran out, and a list without it all leave it open. A new quote is made only
   * after Whop refused the last one's first send outright.
   *
   * A refusal for good is saved (onRefused) before anything else is asked of Whop, then thrown as
   * PayoutRefused, however late it came: a quote that has run out since changes nothing. Not for good:
   * a balance short of it (`funds`), which waits.
   */
  const payOnce = async (p: SendParams, accountId: string, payout: Row, extra: Row, funds: { waits: (why: string) => PayoutWaiting; short: () => Promise<PayoutWaiting | null> }): Promise<WhopPayout> => {
    const w = { id: p.withdrawalId, amountCents: p.amount };
    const post = (send: { key: string; body: Row }) => call<WhopPayout>('POST', '/payouts', { idempotencyKey: send.key, body: send.body });
    const open = openSend(p.send);
    if (open) {
      const send = repeated('payout', open);
      await p.onSending?.(send);
      return checked(
        w,
        await post(send).catch((err: unknown) => {
          throw unclearAnswer("Whop hasn't said whether the payout was made", err);
        }),
      );
    }
    /** What to throw for an outright refusal. `key`: the send it answered. */
    const refused = async (err: WhopError, key?: string): Promise<Error> => {
      const { codes } = err.decision;
      if (codes.some((c) => INSUFFICIENT_CODES.has(c))) {
        if (key) await p.onSendOver?.(key);
        return funds.waits(err.message);
      }
      const nameUnconfirmed = codes.includes(NAME_UNCONFIRMED_CODE);
      await p.onRefused?.({ why: err.message, nameUnconfirmed });
      // Money ran short in between (another payout spent it): told by Whop's code, else by the balance, never by its words.
      const short = codes.length ? null : await funds.short();
      if (short) {
        await p.onRefusalDropped?.();
        return short;
      }
      return new PayoutRefused(err.message, false, nameUnconfirmed);
    };
    const q = await call<{ quote_token?: string; server_time?: string } | null>('POST', '/payouts/quotes', { idempotencyKey: `withdrawal:${p.withdrawalId}:quote:${Date.now()}`, body: payout }).catch(async (err: unknown) => {
      // Nothing was sent; but an answer that isn't Whop's own no is no reason to refund.
      if (refusedOutright(err)) throw await refused(err);
      throw new Error(`Whop gave no payout quote, asked again later: ${err instanceof Error ? err.message : String(err)}`);
    });
    if (!isText(q?.quote_token)) throw new Error('Whop returned no payout quote');
    const now = new Date().toISOString();
    const send = {
      // The token's hash, not the token: it is ~630 characters and Whop refuses a key over 255
      // bytes (which left every withdrawal unpaid and retrying until 2026-12-11).
      key: `withdrawal:${p.withdrawalId}:${sha256(q.quote_token)}`,
      body: { ...payout, quote_token: q.quote_token, ...extra },
      first: !p.send || (p.send.first && !p.send.key),
      quotedAt: dateOrNull(q.server_time)?.toISOString() ?? null,
      firstSentAt: now,
      sentAt: now,
      resolvedAt: null,
    };
    await p.onSending?.(send);
    let made: WhopPayout;
    try {
      made = await post(send);
    } catch (err) {
      if (!refusedOutright(err)) throw unclearAnswer("Whop hasn't said whether the payout was made", err);
      const why = await refused(err, send.key);
      const found = await earlierPayout(p.withdrawalId, p.amount, p.createdAt, accountId);
      if (found && !cameBack(found)) return found;
      throw why;
    }
    return checked(w, made);
  };

  /**
   * A withdrawal to a method on the player's sub-account: our balance → the sub-account (a transfer,
   * recorded before anything else), then a payout from it. Every step finds what an earlier attempt
   * already did before doing it again. A payout refused for good brings the money back before
   * saying so; anything unclear leaves it where it is and asks again next tick.
   */
  const sendOwnPayout = async (asked: SendParams, source: string) => {
    let p = asked;
    const { withdrawalId, amount, account, createdAt } = p;
    const settle = (po: WhopPayout) => {
      if (!po.id) throw new Error('Whop returned no payout');
      // Reversed too: a payout found on a retry that has already come back is no payout.
      return { reference: po.id, state: whopPayoutState(po) ?? undefined, refused: po.status === 'failed' || po.status === 'denied' || po.status === 'canceled' || po.status === 'reversed' };
    };
    // The money is in the sub-account: back to ours first, then refused (which refunds the player).
    // Decided first, and kept: the transfer back can take a while, and no later try may send again.
    const refuse = async (r: PayoutRefusal, decided = false, earlier = false): Promise<never> => {
      if (!decided) {
        await p.onRefused?.(r);
        await p.onRefusing?.(r.why);
      }
      if (p.transferId && !p.returnedId) await p.onReturned?.(await bringBack(p, source));
      throw new PayoutRefused(r.why, earlier, false, r.reference ?? null);
    };

    // 1. A payout already there (an earlier attempt that crashed or timed out after Whop took it).
    const earlier = await alreadyThere(p, source);
    if (earlier) {
      const s = settle(earlier);
      if (s.refused) return refuse({ why: `payout ${s.reference} is ${earlier.status}`, reference: s.reference });
      return { reference: s.reference, state: s.state };
    }
    if (p.send?.refused) return refuse(p.send.refused, true);
    // One that ops reclaim, or a version that saved no decision: its money is on its way back, or is back, and the refusal stands
    // (that attempt recorded Whop's reason through onRefusing).
    const returning = p.transferSend?.key.includes(':transfer:back');
    if (p.transferId && (returning || (await earlierTransfer('back', withdrawalId, amount, source, cfg.accountId, createdAt)))) {
      if (openSend(p.send)) throw new PayoutUnresolved("the money came back from the player's Whop sub-account while a payout from it is unanswered");
      return refuse({ why: 'an earlier try was refused' }, true, true);
    }
    // A person moved it back (wd:returned): nothing is quoted or sent again, whatever else the sub-account holds.
    if (p.returnedId) {
      throw new PayoutUnresolved(
        `the money is back with us, nothing more is sent: ops wd:reject ${withdrawalId} <reason> refunds it${openSend(p.send) ? " once it's known the unanswered payout wasn't made (wd:unresolved)" : ''} (${p.returnedId})`,
      );
    }

    // 2. The money into the sub-account, once.
    const moving = openSend(p.transferSend);
    let out: WhopTransfer | null = p.transferId ? await readTransfer(p.transferId, p, 'out', cfg.accountId, source) : await earlierTransfer('out', withdrawalId, amount, cfg.accountId, source, createdAt);
    if (out?.status === 'failed' && moving && !moving.first) out = null; // maybe an older one's
    if (!out) {
      const short = moving ? null : await shortOf(amount);
      if (short) throw short;
      out = await move('out', p, cfg.accountId, source).catch(async (err: unknown) => {
        // Our balance spent in between (another payout): it waits for funds, like any payout.
        throw (err instanceof WhopError && (await shortOf(amount))) || err;
      });
    }
    if (out.id !== p.transferId) await p.onTransfer?.(out.id!);
    p = { ...p, transferId: out.id!, transferSend: null };
    out = await transferNow(out, p, 'out', cfg.accountId, source);
    if (out.status === 'failed') {
      // Whop says a failed transfer is final and moved nothing: nothing to bring back.
      const why = `the transfer to the player's Whop sub-account failed (${out.id}: ${reasonSaid(out.failure_code, out.failure_reason) ?? 'no reason given'})`;
      await p.onTransferFailed?.({ why });
      throw new PayoutRefused(why);
    }
    if (out.status !== 'succeeded') throw new PayoutWaiting(`the transfer to the player's Whop sub-account is ${out.status ? statusSaid(out.status) : 'in an unknown state'} (${out.id})`);

    // 3. The payout from the sub-account, once the money there can be paid out (a transfer may land
    // as pending first): short of it, it waits for the next tick, quietly.
    // Not for a payout already sent: an empty sub-account may be its doing, and repeating it tells.
    const there = openSend(p.send) ? null : await availableIn(source).catch(() => null);
    if (there !== null && there < amount) throw new PayoutWaiting(`the player's Whop sub-account has ${there}c available, needs ${amount}c (the transfer ${out.id} is still settling)`);
    // The player bears its fee (platform_covers_fees false on the quote and the payout alike).
    const payout = { account_id: source, payout_method_id: account.token, amount: dollars(amount), currency: 'usd', speed: 'standard', platform_covers_fees: false };
    let paid: WhopPayout;
    try {
      // No metadata: from a sub-account Whop answers 400 "Metadata is not supported on this payout"
      // (2026-12-15). The withdrawal is named in notes, which earlierPayout reads.
      paid = await payOnce(p, source, payout, { notes: payoutNote(withdrawalId) }, {
        waits: (why) => new PayoutWaiting(why),
        short: async () => {
          const there = await availableIn(source).catch(() => null);
          return there !== null && there < amount ? new PayoutWaiting(`the player's Whop sub-account has ${there}c available, needs ${amount}c`) : null;
        },
      });
    } catch (err) {
      if (err instanceof PayoutRefused) {
        await p.onRefusing?.(err.message);
        return refuse({ why: err.message }, true);
      }
      throw err;
    }
    const s = settle(paid);
    if (s.refused) return refuse({ why: `payout ${s.reference} is ${paid.status}`, reference: s.reference });
    return { reference: s.reference, state: s.state };
  };

  return {
    name: 'whop',
    auto: true,

    payoutAccount: (userId) => store.get(userId),

    ownMethods,

    async saveBank({ userId, bank, recipient }) {
      const method = await usBankMethod();
      const holder = `${recipient.firstName} ${recipient.lastName}`.trim();
      const { values, missing } = bankFields(method.fields, bank, holder);
      if (missing) throw new Error(`Whop asks for a bank field the app doesn't collect: ${missing}`);
      let saved: SavedMethod;
      try {
        saved = await saveMethod(method.id, values, userId, recipient, 'Wildcard player');
      } catch (err) {
        // Whop's validation message names the bad field ("routing number is invalid").
        if (err instanceof WhopError && (err.status === 400 || err.status === 422)) {
          throw new DomainError('VALIDATION', "Those bank details didn't work. Check the routing and account numbers.");
        }
        throw err;
      }
      if (!saved.id) throw new Error('Whop returned no payout method');
      const account = { token: saved.id, label: labelOf(saved, bank.accountNumber), kind: 'bank' as const };
      return { account, changedAt: await store.set(userId, account, holder) };
    },

    // Standard bank payouts only (1 to 5 business days): Instant was taken out on 2026-12-15 (Akash).
    async quote({ amount, account }) {
      if (account.source) return ownQuote(amount, account);
      const method = account.token;
      const speed = 'standard';
      const q = await call<{ fee?: Money; net_amount?: Money }>('POST', '/payouts/quotes', {
        idempotencyKey: `quote:${method}:${amount}:${Date.now()}`,
        body: { account_id: cfg.accountId, payout_method_id: method, amount: dollars(amount), currency: 'usd', speed },
      });
      const fee = centsFromDecimal(q.fee?.amount) ?? 0n;
      const net = centsFromDecimal(q.net_amount?.amount) ?? amount - fee;
      return { amountCents: amount, feeCents: fee, receiveCents: net };
    },

    async sendPayout(p) {
      const { withdrawalId, userId, amount, account } = p;
      if (account.source) return sendOwnPayout(p, account.source);
      const payout = { account_id: cfg.accountId, payout_method_id: account.token, amount: dollars(amount), currency: 'usd', speed: 'standard' };
      const settle = async (po: WhopPayout) => {
        if (!po.id) throw new Error('Whop returned no payout');
        if (po.status === 'failed' || po.status === 'denied' || po.status === 'canceled') {
          const why = `payout ${po.id} is ${po.status}`;
          await p.onRefused?.({ why, reference: po.id });
          throw new PayoutRefused(why, false, false, po.id);
        }
        // Where it is and when it should land, as far as Whop says at this point (payout-watch.ts asks again).
        return { reference: po.id, state: whopPayoutState(po) ?? undefined };
      };
      // A retry after an unclear answer: the payout may already exist. Never send a second one. This
      // lookup fails closed: its own errors only ever mean "try again later", never "refused". It is the
      // first guard; the second is that an unclear send is repeated as it was (payOnce).
      const earlier = await alreadyThere(p, cfg.accountId);
      if (earlier) return settle(earlier);
      // Decided on an earlier try, which ended before the money went back.
      const { refused } = p.send ?? {};
      if (refused) throw new PayoutRefused(refused.why, false, refused.nameUnconfirmed, refused.reference ?? null);
      // Whop pays out of settled money only: short of it, the withdrawal waits (in progress) for the next
      // tick. A balance Whop won't show doesn't block it: Whop's own answer decides.
      const short = await shortOf(amount);
      if (short) throw openSend(p.send) ? new PayoutUnresolved(`a payout is unanswered, and our balance is short of sending it again (${short.message})`) : short;
      // The amount includes the fee: the player receives the quote's net amount. The payout body must
      // match its quote (Whop refuses a payout that adds fields such as statement_descriptor).
      return settle(
        await payOnce(p, cfg.accountId, payout, {
          // Left out, Whop skips the name check. True only when the player confirmed it.
          ...(p.nameConfirmed === undefined ? {} : { acknowledge_bank_warning: p.nameConfirmed }),
          metadata: { withdrawal_id: withdrawalId, user_id: userId },
          notes: payoutNote(withdrawalId),
        }, { waits: (why) => new PayoutWaiting(why, 'funds'), short: () => shortOf(amount) }),
      );
    },

    async findPayout({ withdrawalId, amount, createdAt, source }) {
      return whopPayoutState(await earlierPayout(withdrawalId, amount, createdAt, source ?? cfg.accountId));
    },

    reclaim: (p) => bringBack(p, p.source),

    async findTransfer({ withdrawalId, amount, source, createdAt, leg = 'out' }) {
      const [from, to] = leg === 'out' ? [cfg.accountId, source] : [source, cfg.accountId];
      const t = await earlierTransfer(leg, withdrawalId, amount, from, to, createdAt);
      // A failed one moved nothing.
      return t?.id && t.status !== 'failed' ? t.id : null;
    },

    async transferState(id) {
      const t = await call<WhopTransfer>('GET', `/transfers/${encodeURIComponent(id)}`);
      return {
        id: t.id ?? null,
        status: t.status ?? 'unknown',
        origin: t.origin?.id ?? null,
        destination: t.destination?.id ?? null,
        amountCents: transferCents(t),
        withdrawalId: isText(t.metadata?.withdrawal_id) ? t.metadata.withdrawal_id : (/^Wildcard withdrawal ([0-9a-f-]{36})/i.exec(t.notes ?? '')?.[1]?.toLowerCase() ?? null),
        createdAt: dateOrNull(t.created_at),
      };
    },

    async payoutState(reference) {
      if (!WHOP_PAYOUT_ID.test(reference)) return null;
      const state = whopPayoutState(await call<WhopPayout>('GET', `/payouts/${encodeURIComponent(reference)}`));
      if (!state) throw new Error(`Whop returned no usable payout for ${reference}`);
      return state;
    },
  };
}

// ---------------------------------------------------------------------------
// Webhooks (Standard Webhooks)
// ---------------------------------------------------------------------------

/**
 * Whop signs `${webhook-id}.${webhook-timestamp}.${rawBody}` with HMAC-SHA256 and sends
 * `webhook-signature: v1,<base64>` (several, space-separated, while a secret rotates). The key is the
 * `ws_…` secret exactly as Whop shows it; a standard `whsec_<base64>` secret is decoded first. Any of
 * `secrets` may match (rotation). Timestamps more than 5 minutes off are refused against replays.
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

/** The webhook envelope and the parts of `data` we read. Everything is optional: never trust the shape. */
export interface WhopEvent {
  id?: string;
  type?: string;
  account_id?: string | null;
  company_id?: string | null;
  data?: {
    id?: string;
    /** Payments and disputes: the business it belongs to (`biz_…`). Refunds carry none. */
    account_id?: string | null;
    status?: string;
    currency?: string;
    metadata?: Record<string, unknown> | null;
    subtotal?: Money;
    failure_message?: string | null;
    decline_code?: string | null;
    /** Refunds: the payment refunded. */
    payment_id?: string | null;
    /** Payments: when Whop settles it (until then the money can still be pulled back). */
    settlement_time_at?: string | null;
    /** Disputes: the payment disputed. */
    payment?: { id?: string } | null;
    amount?: Money | number | string;
  };
}
