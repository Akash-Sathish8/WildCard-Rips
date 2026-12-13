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
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError, type AlertSink, type Cents, type ClientKind, type CoreContext, type PaidPayment, type Payer, type PaymentsProvider } from '@rip/core';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import type { Env } from './env';
import { PayoutRefused, PayoutWaiting, type BankDetails, type PayoutAccount, type PayoutPhase, type PayoutRecipient, type PayoutState, type PayoutsProvider } from './payouts';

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
   * person still hears what Whop actually said (whopErrorAlerts). Must not throw.
   */
  onError?: (failure: WhopFailure) => void;
}

/** One call Whop refused (its status and words) or that got no answer (status 0). */
export interface WhopFailure {
  method: string;
  /** The path without its query, ids replaced: `/payments/:id/refund`. */
  path: string;
  status: number;
  /** Whop's `error.type` and `error.code`, when it sent them. */
  type: string | null;
  code: string | null;
  message: string;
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

export class WhopError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    const b = body as { error?: { message?: string }; message?: string } | null;
    const msg = b?.error?.message ?? b?.message;
    super(`Whop error ${status}${msg ? `: ${msg}` : ''}`);
  }
  /** A 4xx other than rate limiting and conflicts: asking again won't help. */
  get permanent(): boolean {
    return this.status >= 400 && this.status < 500 && this.status !== 408 && this.status !== 409 && this.status !== 429;
  }
}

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
    const report = (failure: Omit<WhopFailure, 'method' | 'path'>) => {
      try {
        cfg.onError?.({ method, path: pathTemplate(path), ...failure });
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
      report({ status: 0, type: null, code: null, message: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
      throw err;
    }
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { message: text.slice(0, 200) };
    }
    if (!res.ok) {
      const err = new WhopError(res.status, json);
      const e = (json as { error?: { type?: unknown; code?: unknown } } | null)?.error;
      report({ status: res.status, type: typeof e?.type === 'string' ? e.type : null, code: typeof e?.code === 'string' ? e.code : null, message: err.message });
      throw err;
    }
    return json as T;
  };
}

/** A Whop id (`pay_1AbC…`, `potk_…`): a short prefix, then letters and digits with a capital or a digit among them (so not `payment_quotes`). */
const WHOP_ID = '[a-z]{2,8}_(?=[A-Za-z0-9]*[A-Z0-9])[A-Za-z0-9]{6,}';
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}';

/** A path as a kind of call: no query, Whop ids and UUIDs as `:id`. */
function pathTemplate(path: string): string {
  const id = new RegExp(`^(${WHOP_ID}|${UUID})$`);
  return path
    .split('?')[0]!
    .split('/')
    .map((part) => (id.test(part) ? ':id' : part))
    .join('/');
}

/** The same refusal tells ops again this often. */
const WHOP_ALERT_EVERY_MS = 6 * 60 * 60_000;
/** Different refusals remembered at once (the oldest are forgotten past this). */
const WHOP_ALERT_KINDS = 500;

/**
 * `onError` for the running API: every kind of failed Whop call emails ops once, then at most every
 * six hours. A kind is the call, the status and Whop's words with ids and numbers taken out, so a
 * hundred declined cards are one email and a new way of failing is a new one.
 *
 * Why: on 2026-12-11 Whop was answering 400 to every payout (our Idempotency-Key was too long) and
 * the code read it as "retry later". Whatever a caller makes of a refusal, a person sees it too.
 * A 401 or 403 means our key lost a permission, which stops money for everyone: critical.
 */
export function whopErrorAlerts(alerts: AlertSink, now: () => number = Date.now): (failure: WhopFailure) => void {
  const alertedAt = new Map<string, number>();
  return (f) => {
    const words = f.message.replace(new RegExp(`${WHOP_ID}|${UUID}|\\d+(\\.\\d+)?`, 'g'), '#').slice(0, 160);
    const kind = `${f.method} ${f.path} ${f.status} ${f.code ?? f.type ?? ''} ${words}`;
    const t = now();
    if (t - (alertedAt.get(kind) ?? Number.NEGATIVE_INFINITY) < WHOP_ALERT_EVERY_MS) return;
    alertedAt.delete(kind);
    alertedAt.set(kind, t);
    if (alertedAt.size > WHOP_ALERT_KINDS) alertedAt.delete(alertedAt.keys().next().value!);
    const call = `${f.method} ${f.path}`;
    // An alert that fails to send (now or later) never reaches the Whop call that reported.
    void (async () =>
      alerts.send(
        f.status === 0
          ? { severity: 'warning', code: 'WHOP_NO_ANSWER', message: `Whop did not answer ${call} (${f.message.slice(0, 200)}).`, data: { ...f } }
          : {
              severity: f.status === 401 || f.status === 403 ? 'critical' : 'warning',
              code: f.status >= 500 ? 'WHOP_ERROR' : 'WHOP_REFUSED',
              message: `Whop answered ${f.status} to ${call}: ${f.message.slice(0, 300)}`,
              data: { ...f },
            },
      ))().catch(() => undefined);
  };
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

export function whopPayments(cfg: WhopConfig): PaymentsProvider {
  const call = whopClient(cfg);
  return {
    name: 'whop',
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
    async payWallet({ depositId, userId, amount, payer, quoteId, confirmationToken }) {
      const payment = await call<{ id?: string; status?: string; client_secret?: string | null }>('POST', '/payments', {
        // One charge per token: a retried request can't charge the same sheet twice.
        idempotencyKey: `wallet:${depositId}:${confirmationToken}`,
        body: {
          account_id: cfg.accountId,
          confirmation_token: confirmationToken,
          quote_id: quoteId,
          variant: depositVariant(amount),
          shipping_address: taxAddress(payer),
          email: payer.email,
          // Copied onto every webhook about the payment: the webhook credits the deposit.
          metadata: { deposit_id: depositId, user_id: userId },
          return_url: cfg.returnUrls.web,
        },
      });
      if (!payment.id) throw new Error('Whop returned no payment');
      return { paymentId: payment.id, status: payment.status ?? 'pending', clientSecret: payment.client_secret ?? null };
    },
    async refundPayment(paymentId) {
      const path = `/payments/${encodeURIComponent(paymentId)}`;
      const payment = await call<{ refunded_amount?: Money }>('GET', path);
      if ((centsFromDecimal(payment.refunded_amount?.amount) ?? 0n) > 0n) return null;
      // The key stops a repeated webhook refunding twice.
      await call('POST', `${path}/refund`, { idempotencyKey: `refund:${paymentId}`, body: {} });
      // Whop answers with the payment, not the refund: our record is keyed by the payment.
      return { kind: 'refund', refundId: `${paymentId}:refund`, amountCents: null };
    },
    async paymentStanding(paymentId) {
      const payment = await call<{ refunded_amount?: Money; status?: string }>('GET', `/payments/${encodeURIComponent(paymentId)}`);
      return payment.status === 'paid' && (centsFromDecimal(payment.refunded_amount?.amount) ?? 0n) === 0n;
    },
    async paidPayments(since) {
      type Row = { id?: string; status?: string; paid_at?: string | null; created_at?: string | null; currency?: string | null; metadata?: Record<string, unknown> | null; subtotal?: Money; refunded_amount?: Money };
      const out: PaidPayment[] = [];
      let after: string | null = null;
      // Newest first, a hundred a page; 20 pages is far past two days of deposits.
      for (let page = 0; page < 20; page++) {
        const query = new URLSearchParams({ account_id: cfg.accountId, 'statuses[]': 'paid', created_after: since.toISOString(), order: 'paid_at', direction: 'desc', first: '100' });
        if (after) query.set('after', after);
        const res: { data?: Row[]; page_info?: { has_next_page?: boolean; end_cursor?: string | null } } = await call('GET', `/payments?${query.toString()}`);
        for (const r of res.data ?? []) {
          const at = r.paid_at ?? r.created_at;
          if (!r.id || r.status !== 'paid' || !at) continue;
          const depositId = r.metadata?.deposit_id;
          out.push({
            paymentId: r.id,
            depositId: typeof depositId === 'string' ? depositId : null,
            // The same reading as the webhook's (whop-webhook.ts): the subtotal is what's credited.
            amountCents: centsFromDecimal(r.subtotal?.amount),
            currency: r.subtotal?.currency ?? r.currency ?? '',
            paidAt: new Date(at),
            refunded: (centsFromDecimal(r.refunded_amount?.amount) ?? 0n) > 0n,
          });
        }
        after = res.page_info?.has_next_page ? (res.page_info.end_cursor ?? null) : null;
        if (!after) break;
      }
      return out;
    },
  };
}

// ---------------------------------------------------------------------------
// Withdrawals: the player's bank as a recipient payout method, then a payout to it
// ---------------------------------------------------------------------------

/**
 * The player's saved bank at Whop, kept in users.payout_provider_account_id as `potk_…|Label` (the
 * label, e.g. "Chase ••1234", so showing it needs no call to Whop).
 */
export interface PayoutMethodStore {
  get(userId: string): Promise<PayoutAccount | null>;
  set(userId: string, account: PayoutAccount): Promise<void>;
}

export function dbPayoutMethodStore(ctx: CoreContext): PayoutMethodStore {
  return {
    async get(userId) {
      const [u] = await ctx.db
        .select({ ref: schema.users.payoutProviderAccountId, instant: schema.users.payoutInstantMethodId })
        .from(schema.users)
        .where(eq(schema.users.id, userId));
      const [token, ...label] = (u?.ref ?? '').split('|');
      return token?.startsWith('potk_') ? { token, label: label.join('|') || 'Bank', instantToken: u?.instant ?? null } : null;
    },
    async set(userId, account) {
      await ctx.db
        .update(schema.users)
        // A new bank clears the old one's instant method: it would pay the old bank.
        .set({ payoutProviderAccountId: `${account.token}|${account.label}`, payoutInstantMethodId: account.instantToken ?? null })
        .where(eq(schema.users.id, userId));
    },
  };
}

type RequiredField = { id?: string; type?: string; required?: boolean; options?: string[] | null; input_type?: string };
type SupportedMethod = {
  id?: string;
  name?: string | null;
  delivery_type?: string;
  category?: string | null;
  rail?: string | null;
  supports_standard_delivery?: boolean;
  supports_instant_delivery?: boolean;
  required_fields?: RequiredField[] | null;
};

/** How long Whop's answer to "are instant payouts on for us" is kept: it changes when Whop turns them on. */
const INSTANT_CAPABILITY_TTL_MS = 10 * 60_000;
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
 * Seen live 2026-12-12 on `wdrl_8JGiSO8ihpxWC`: created `requested` with no arrival estimate, then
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
  net_amount?: string | number | null;
  failure?: { code?: string | null; message?: string | null } | null;
  metadata?: Record<string, unknown> | null;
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

const dateOrNull = (v: unknown): Date | null => {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** A Whop payout as the withdrawal's view of it; null when it carries no id or no status. */
export function whopPayoutState(p: WhopPayout | null | undefined): PayoutState | null {
  if (!p || typeof p.id !== 'string' || !p.id || typeof p.status !== 'string' || !p.status) return null;
  const detail = typeof p.status_detail === 'string' && p.status_detail && p.status_detail !== p.status ? ` (${p.status_detail})` : '';
  const failure = [p.failure?.code, p.failure?.message].filter((v): v is string => typeof v === 'string' && v !== '').join(': ');
  const withdrawalId = p.metadata?.withdrawal_id;
  return {
    reference: p.id,
    phase: WHOP_PAYOUT_PHASE[p.status] ?? 'unknown',
    status: `${p.status}${detail}`.slice(0, 80),
    expectedAt: dateOrNull(p.estimated_arrival),
    expectedBy: dateOrNull(p.estimated_arrival_end),
    delayed: p.delayed === true,
    traceCode: typeof p.trace_code === 'string' && p.trace_code ? p.trace_code : null,
    receiveCents: centsFromDecimal(p.net_amount),
    failure: failure ? failure.slice(0, 300) : null,
    withdrawalId: typeof withdrawalId === 'string' ? withdrawalId : null,
  };
}

/** Pages of a hundred payouts looked through for a withdrawal's earlier payout before giving up (fail closed). */
const PAYOUT_LOOKUP_PAGES = 30;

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
  let usBank: { id: string; fields: RequiredField[] } | null = null;
  let instantBank: { id: string; fields: RequiredField[] } | null | undefined;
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
  // Whop's instant (real-time) bank method ("Bank Transfer - Instant", 2026-12-13): the same fields,
  // a separate saved method. Null when Whop lists none. Cached.
  const instantBankMethod = async () => {
    if (instantBank !== undefined) return instantBank;
    const pick = (await bankMethods()).find((m) => m.supports_instant_delivery === true);
    instantBank = pick?.id ? { id: pick.id, fields: await fieldsOf(pick.id) } : null;
    return instantBank;
  };
  // Whether Whop lets this business send instant payouts at all (the account's `instant_payout`
  // capability; inactive until Whop turns it on). Kept 10 minutes. Whop not answering: off for now.
  let instantOn: { on: boolean; at: number } | null = null;
  const instantEnabled = async () => {
    const age = instantOn ? Date.now() - instantOn.at : -1;
    if (instantOn && age >= 0 && age < INSTANT_CAPABILITY_TTL_MS) return instantOn.on;
    const on = await call<{ capabilities?: Record<string, string> }>('GET', `/accounts/${acct}`)
      .then((a) => a.capabilities?.instant_payout === 'active')
      .catch(() => null);
    if (on === null) return instantOn?.on ?? false;
    instantOn = { on, at: Date.now() };
    return on;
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

  /**
   * The payout Whop already has for a withdrawal, or null (we send the withdrawal id as metadata, and
   * Whop echoes metadata on every read). Looks through every payout on the account since the
   * withdrawal was asked for, less 10 minutes of clock skew, newest first. Not filtered by payout
   * method: Whop's filter wants a pytk_ id and an unknown id matches nothing. Throws when it can't
   * see them all: "none found" must mean none.
   */
  const earlierPayout = async (withdrawalId: string, createdAt?: Date): Promise<WhopPayout | null> => {
    const since = new Date((createdAt ?? new Date(Date.now() - 30 * 86_400_000)).getTime() - 10 * 60_000).toISOString();
    let after: string | null = null;
    for (let page = 0; page < PAYOUT_LOOKUP_PAGES; page++) {
      const listed: { data?: WhopPayout[]; page_info?: { has_next_page?: boolean; end_cursor?: string | null } } = await call<{ data?: WhopPayout[]; page_info?: { has_next_page?: boolean; end_cursor?: string | null } }>(
        'GET',
        `/payouts?account_id=${acct}&created_after=${encodeURIComponent(since)}&first=100${after ? `&after=${encodeURIComponent(after)}` : ''}`,
      ).catch((err: unknown) => {
        throw new Error(`could not list earlier Whop payouts: ${err instanceof Error ? err.message : String(err)}`);
      });
      const found = (listed.data ?? []).find((p) => p.metadata?.withdrawal_id === withdrawalId);
      if (found) return found;
      if (!listed.page_info?.has_next_page) return null;
      after = listed.page_info.end_cursor ?? null;
      if (!after) throw new Error('Whop says there are more payouts but gave no cursor: cannot rule out an earlier payout (ops: check Whop)');
    }
    throw new Error(`more than ${PAYOUT_LOOKUP_PAGES * 100} payouts since this withdrawal was asked for: cannot rule out an earlier one (ops: check Whop)`);
  };

  return {
    name: 'whop',
    auto: true,

    payoutAccount: (userId) => store.get(userId),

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
      // The same bank under Whop's instant method too, while Whop lets us send instant payouts. Not
      // every bank takes them: a refusal leaves this player on standard only (whopClient already told
      // ops), and never fails the save.
      let instantToken: string | null = null;
      if (await instantEnabled()) {
        try {
          const fast = await instantBankMethod();
          const filled = fast ? bankFields(fast.fields, bank, holder) : null;
          if (fast && filled && !filled.missing) instantToken = (await saveMethod(fast.id, filled.values, userId, recipient, 'Wildcard player instant')).id ?? null;
        } catch (err) {
          console.warn(`instant payout method not saved for ${userId}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      const account = { token: saved.id, label: labelOf(saved, bank.accountNumber), instantToken };
      await store.set(userId, account);
      return account;
    },

    async instant(account) {
      if (!(await instantEnabled())) return null;
      return account?.instantToken ? 'ready' : 'add_bank';
    },

    async quote({ amount, account, speed = 'standard' }) {
      const method = speed === 'instant' ? account.instantToken : account.token;
      if (!method) throw new DomainError('VALIDATION', "Instant isn't available for this bank");
      const q = await call<{ fee?: Money; net_amount?: Money }>('POST', '/payouts/quotes', {
        idempotencyKey: `quote:${method}:${amount}:${Date.now()}`,
        body: { account_id: cfg.accountId, payout_method_id: method, amount: dollars(amount), currency: 'usd', speed },
      });
      const fee = centsFromDecimal(q.fee?.amount) ?? 0n;
      const net = centsFromDecimal(q.net_amount?.amount) ?? amount - fee;
      return { amountCents: amount, feeCents: fee, receiveCents: net };
    },

    async sendPayout({ withdrawalId, userId, amount, account, createdAt, speed = 'standard' }) {
      // `account.token` is the method the withdrawal was asked for (its instant one, for instant).
      const payout = { account_id: cfg.accountId, payout_method_id: account.token, amount: dollars(amount), currency: 'usd', speed };
      const settle = (p: WhopPayout) => {
        if (!p.id) throw new Error('Whop returned no payout');
        if (p.status === 'failed' || p.status === 'denied' || p.status === 'canceled') throw new PayoutRefused(`payout ${p.id} is ${p.status}`);
        // Where it is and when it should land, as far as Whop says at this point (payout-watch.ts asks again).
        return { reference: p.id, state: whopPayoutState(p) ?? undefined };
      };
      // A retry after an unclear answer: the payout may already exist. Never send a second one. This
      // lookup is the guard (each attempt uses a new quote, so a new idempotency key): it fails closed,
      // and its own errors only ever mean "try again later", never "refused".
      const earlier = await earlierPayout(withdrawalId, createdAt);
      if (earlier) return settle(earlier);
      // Whop pays out of settled money only: short of it, the withdrawal waits (in progress) for the next
      // tick. A balance Whop won't show doesn't block it: Whop's own answer decides.
      // Instant payouts can draw on pending money too (Whop's docs): Whop's own answer decides those.
      const available = speed === 'instant' ? null : await availableCents().catch(() => null);
      if (available !== null && available < amount) throw new PayoutWaiting(`Whop balance available ${available}c, needs ${amount}c`);
      try {
        // The amount includes the fee: the player receives the quote's net amount. The payout body must
        // match its quote (Whop refuses a payout that adds fields such as statement_descriptor).
        const q = await call<{ quote_token?: string }>('POST', '/payouts/quotes', { idempotencyKey: `withdrawal:${withdrawalId}:quote:${Date.now()}`, body: payout });
        if (!q.quote_token) throw new Error('Whop returned no payout quote');
        const paid = await call<WhopPayout>('POST', '/payouts', {
          // One key per quote: Whop answers 400 idempotency_key_mismatch when a key comes back with a
          // different body (a new quote_token), which must never read as a refusal. The token's hash,
          // not the token: it is ~630 characters and Whop refuses a key over 255 bytes (which left
          // every withdrawal unpaid and retrying until 2026-12-11).
          idempotencyKey: `withdrawal:${withdrawalId}:${sha256(q.quote_token)}`,
          body: {
            ...payout,
            quote_token: q.quote_token,
            metadata: { withdrawal_id: withdrawalId, user_id: userId },
            notes: `Wildcard withdrawal ${withdrawalId}`,
          },
        });
        return settle(paid);
      } catch (err) {
        if (err instanceof WhopError) {
          const code = String((err.body as { error?: { code?: string } } | null)?.error?.code ?? '');
          // Whop answers 400 "insufficient balance" when settled money ran short in between: wait, don't refuse.
          if (err.permanent && /insufficient|balance/i.test(`${code} ${err.message}`)) throw new PayoutWaiting(err.message);
          // Idempotency trouble means "unclear", not "no": leave it in progress and look again next tick.
          if (/idempotency/i.test(`${code} ${err.message}`)) throw new Error(`Whop idempotency answer, retrying later: ${err.message}`);
          // Our key refused (revoked, a permission taken away) is our problem, never the player's: the
          // withdrawal waits while ops fix it (whopErrorAlerts already sent a critical alert), rather
          // than every withdrawal bouncing back to its player.
          if (err.status === 401 || err.status === 403) throw new Error(`Whop refused our API key (${err.status}), retrying later: ${err.message}`);
          if (err.permanent) throw new PayoutRefused(err.message);
        }
        throw err;
      }
    },

    async findPayout({ withdrawalId, createdAt }) {
      return whopPayoutState(await earlierPayout(withdrawalId, createdAt));
    },

    async payoutState(reference) {
      if (!WHOP_PAYOUT_ID.test(reference)) return null;
      const state = whopPayoutState(await call<WhopPayout>('GET', `/payouts/${encodeURIComponent(reference)}`));
      if (!state) throw new Error(`Whop returned no usable payout for ${reference}`);
      return state;
    },
  };
}

/** The account a quote or payout draws from, for ops checks: our Whop balance in USD. */
export async function whopBalance(cfg: WhopConfig): Promise<{ availableCents: Cents | null }> {
  const call = whopClient(cfg);
  const a = await call<{ balances?: { currency?: string; symbol?: string; breakdown?: { available?: string } }[] }>('GET', `/accounts/${encodeURIComponent(cfg.accountId)}`);
  const usd = a.balances?.find((b) => (b.currency ?? b.symbol ?? '').toLowerCase() === 'usd');
  return { availableCents: centsFromDecimal(usd?.breakdown?.available) };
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
    status?: string;
    currency?: string;
    metadata?: Record<string, unknown> | null;
    subtotal?: Money;
    failure_message?: string | null;
    decline_code?: string | null;
    /** Refunds: the payment refunded. */
    payment_id?: string | null;
    /** Disputes: the payment disputed. */
    payment?: { id?: string } | null;
    amount?: Money | number | string;
  };
}
