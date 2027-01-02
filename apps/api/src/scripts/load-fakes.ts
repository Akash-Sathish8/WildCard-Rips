/**
 * Stand-ins for Resend and Whop for a load test on this machine (never production), loaded before
 * the API so the real server.ts runs unchanged:
 *
 *   tsx --import ./src/scripts/load-fakes.ts src/server.ts     (see docs/load-test.md)
 *
 * They hold the API to the providers' real limits (CLAUDE.md rule 3) and fail the call when we
 * break them:
 *  - Resend: 10 requests a second for the whole team, 429 with retry-after past it; an
 *    Idempotency-Key over 256 characters is refused, a used key with another body gets a 409, and
 *    with the same body the first answer again.
 *  - Whop: LOAD_WHOP_PER_SECOND requests a second (default 20), 429 past it; the Bearer key, the
 *    pinned api-version-date and an Idempotency-Key of 1 to 255 bytes are required, and the same
 *    key answers with the same checkout.
 * Any other call out of this process is refused, so a load test can never reach a real provider.
 *
 * A small control port (LOAD_FAKES_PORT, default 4011, this machine only) plays what happens
 * outside the API: GET /code?email= is the sign-in code Resend "delivered", POST /pay {checkoutId}
 * is the player paying at Whop's checkout (Whop then sends its signed payment.succeeded webhook;
 * "webhook": false loses it, for the deposit watch and ops deposit:check to find),
 * GET /stats counts what each fake accepted and turned away.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { connectsLocally } from '../env';

if (process.env.NODE_ENV === 'production') throw new Error('load-fakes: never in production');
// A load test's secrets are written in docs/load-test.md, so its API listens on this machine only.
if (!['127.0.0.1', 'localhost'].includes(process.env.API_HOST ?? '')) throw new Error('load-fakes: API_HOST must be 127.0.0.1 (the default listens on every interface)');
if (!connectsLocally(process.env.DATABASE_URL ?? '')) throw new Error('load-fakes: DATABASE_URL must be a Postgres on this machine');

const RESEND_PER_SECOND = 10;
const WHOP_PER_SECOND = Number(process.env.LOAD_WHOP_PER_SECOND ?? 20);
const WHOP_API_VERSION = '2026-12-04';
const apiPort = Number(process.env.API_PORT ?? 4000);
const controlPort = Number(process.env.LOAD_FAKES_PORT ?? 4011);

/** At most `perSecond` in any second (a sliding window, as the providers count). */
class Limit {
  private readonly at: number[] = [];
  constructor(private readonly perSecond: number) {}
  allow(now = Date.now()): boolean {
    while (this.at.length && now - this.at[0]! >= 1000) this.at.shift();
    if (this.at.length >= this.perSecond) return false;
    this.at.push(now);
    return true;
  }
}

const stats = { resendSent: 0, resend429: 0, resendRefused: 0, whopOk: 0, whop429: 0, whopRefused: 0, webhooksSent: 0, webhooksFailed: 0, outsideCallsRefused: 0 };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const resendLimit = new Limit(RESEND_PER_SECOND);
const codes = new Map<string, string>();
const resendByKey = new Map<string, { body: string; id: string }>();
function resend(init: RequestInit): Response {
  const headers = new Headers(init.headers);
  if (!headers.get('authorization')?.startsWith('Bearer ')) return (stats.resendRefused++, json({ name: 'missing_api_key', message: 'Missing API key' }, 401));
  if ((headers.get('idempotency-key') ?? '').length > 256) return (stats.resendRefused++, json({ name: 'invalid_idempotency_key', message: 'The key must be between 1-256 chars.' }, 400));
  if (!resendLimit.allow()) return (stats.resend429++, json({ name: 'rate_limit_exceeded', message: 'Too many requests. You can only make 10 requests per second.' }, 429, { 'retry-after': '1' }));
  const key = headers.get('idempotency-key');
  const before = key ? resendByKey.get(key) : undefined;
  if (before && before.body !== String(init.body)) return (stats.resendRefused++, json({ name: 'invalid_idempotent_request', message: 'Same idempotency key used with a different request payload.' }, 409));
  if (before) return json({ id: before.id });
  const mail = JSON.parse(String(init.body)) as { to?: string | string[]; subject?: string; text?: string };
  const to = [mail.to].flat()[0];
  if (!to || !mail.subject) return (stats.resendRefused++, json({ name: 'validation_error', message: 'Missing `to` or `subject`.' }, 422));
  const code = /\b(\d{6})\b/.exec(`${mail.subject} ${mail.text ?? ''}`)?.[1];
  if (code) codes.set(to.toLowerCase(), code);
  stats.resendSent++;
  const id = randomUUID();
  if (key) resendByKey.set(key, { body: String(init.body), id });
  return json({ id });
}

const whopLimit = new Limit(WHOP_PER_SECOND);
interface Checkout {
  id: string;
  accountId: string;
  depositId: string;
  amount: string;
  paymentId: string | null;
  paidAt: string | null;
}
const checkouts = new Map<string, Checkout>();
const checkoutByKey = new Map<string, Checkout>();
const whopError = (status: number, type: string, message: string) => json({ error: { type, message } }, status);
function whop(path: string, init: RequestInit): Response {
  const headers = new Headers(init.headers);
  const refuse = (status: number, type: string, message: string) => (stats.whopRefused++, whopError(status, type, message));
  if (headers.get('authorization') !== `Bearer ${process.env.WHOP_API_KEY}`) return refuse(401, 'unauthorized', 'Invalid API key');
  if (headers.get('api-version-date') !== WHOP_API_VERSION) return refuse(400, 'bad_request', 'Unsupported api-version-date');
  if (!whopLimit.allow()) return (stats.whop429++, whopError(429, 'rate_limit', 'Too many requests'));
  const method = (init.method ?? 'GET').toUpperCase();
  if (method === 'POST' && path === '/checkout_configurations') {
    const key = headers.get('idempotency-key') ?? '';
    if (Buffer.byteLength(key) < 1 || Buffer.byteLength(key) > 255) return refuse(400, 'bad_request', 'Idempotency-Key must be 1-255 bytes');
    const body = JSON.parse(String(init.body)) as { account_id?: string; mode?: string; redirect_url?: string; metadata?: { deposit_id?: string }; variant?: { initial_price?: number | string; currency?: string } };
    const price = Number(body.variant?.initial_price);
    if (!body.account_id || body.mode !== 'payment' || !body.redirect_url || !body.metadata?.deposit_id || !(price > 0) || body.variant?.currency !== 'usd') {
      return refuse(400, 'bad_request', 'Invalid checkout configuration payload');
    }
    let checkout = checkoutByKey.get(key);
    if (!checkout) {
      checkout = { id: `ch_${randomUUID().replaceAll('-', '').slice(0, 14)}A1`, accountId: body.account_id, depositId: body.metadata.deposit_id, amount: price.toFixed(2), paymentId: null, paidAt: null };
      checkoutByKey.set(key, checkout);
      checkouts.set(checkout.id, checkout);
    }
    stats.whopOk++;
    return json({ id: checkout.id, purchase_url: `https://whop.com/checkout/${checkout.id}` });
  }
  // Before crediting a payment the API asks what of it was refunded: nothing, here.
  const paymentId = method === 'GET' ? /^\/payments\/(pay_[A-Za-z0-9]+)$/.exec(path)?.[1] : undefined;
  const paidWith = paymentId ? [...checkouts.values()].find((c) => c.paymentId === paymentId) : undefined;
  if (paidWith) return (stats.whopOk++, json(paymentOf(paidWith)));
  // The money watches (the jobs tick) list what was paid, newest first, a page at a time; no refunds or disputes here.
  if (method === 'GET' && path.startsWith('/payments?')) {
    const query = new URLSearchParams(path.split('?')[1]);
    const from = query.get('created_after') ?? '';
    const before = query.get('created_before') ?? '9999';
    const paid = [...checkouts.values()].filter((c) => c.paidAt && c.paidAt > from && c.paidAt < before).sort((a, b) => (a.paidAt! < b.paidAt! ? 1 : -1));
    const start = Number(query.get('after') ?? 0);
    const end = start + Math.min(Number(query.get('first') ?? 20), 100);
    stats.whopOk++;
    return json({ data: paid.slice(start, end).map(paymentOf), page_info: { has_next_page: end < paid.length, end_cursor: String(end) } });
  }
  if (method === 'GET' && /^\/(refunds|disputes)\?/.test(path)) return (stats.whopOk++, json({ data: [], page_info: { has_next_page: false, end_cursor: null } }));
  return refuse(404, 'not_found', `load-fakes has no ${method} ${path.split('?')[0]}`);
}

/** The payment as Whop shows it, on the webhook and on GET /payments/:id (tax on top: only the subtotal is the deposit). */
const paymentOf = (c: Checkout) => ({
  id: c.paymentId,
  account_id: c.accountId,
  status: 'paid',
  currency: 'usd',
  created_at: c.paidAt,
  paid_at: c.paidAt,
  metadata: { deposit_id: c.depositId },
  subtotal: { amount: c.amount, currency: 'usd' },
  total: { amount: (Number(c.amount) * 1.0725).toFixed(2), currency: 'usd' },
  refunded_amount: { amount: '0.00', currency: 'usd' },
});

/** The player paid at Whop's checkout: Whop's signed payment.succeeded, retried like Whop does while we answer 5xx. */
async function pay(checkoutId: string, webhook = true): Promise<{ status: number }> {
  const checkout = checkouts.get(checkoutId);
  if (!checkout) return { status: 404 };
  checkout.paymentId ??= `pay_${randomUUID().replaceAll('-', '').slice(0, 14)}A1`;
  checkout.paidAt ??= new Date().toISOString();
  if (!webhook) return { status: 200 };
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payment.succeeded', data: paymentOf(checkout) });
  let status = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const id = `msg_${randomUUID().replaceAll('-', '')}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', Buffer.from((process.env.WHOP_WEBHOOK_SECRET ?? '').split(',')[0]!, 'utf8')).update(`${id}.${timestamp}.${body}`).digest('base64');
    status = await realFetch(`http://127.0.0.1:${apiPort}/webhooks/whop`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': `v1,${signature}` },
      body,
      redirect: 'error',
    }).then(
      (r) => r.status,
      () => 0,
    );
    if (status > 0 && status < 500) break;
    await new Promise((done) => setTimeout(done, 500 * (attempt + 1)));
  }
  if (status === 200) stats.webhooksSent++;
  else stats.webhooksFailed++;
  return { status };
}

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname === 'api.resend.com' && url.pathname === '/emails') return resend(init);
  if (/^(sandbox-)?api\.whop\.com$/.test(url.hostname)) return whop(`${url.pathname.replace(/^\/api\/v1/, '')}${url.search}`, init);
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return realFetch(input, { ...init, redirect: 'error' });
  stats.outsideCallsRefused++;
  throw new Error(`load-fakes: refused a call to ${url.hostname} (a load test reaches no real provider)`);
}) as typeof fetch;
Object.assign(globalThis.fetch, { localLoadFake: true });

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const send = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  if (req.method === 'GET' && url.pathname === '/code') {
    const code = codes.get((url.searchParams.get('email') ?? '').toLowerCase());
    return send(code ? 200 : 404, { code: code ?? null });
  }
  if (req.method === 'GET' && url.pathname === '/stats') return send(200, stats);
  if (req.method === 'POST' && url.pathname === '/pay') {
    let text = '';
    req.on('data', (chunk: Buffer) => (text += chunk.toString()));
    req.on('end', () => {
      let checkoutId = '';
      let webhook = true;
      try {
        const body = JSON.parse(text) as { checkoutId?: unknown; webhook?: unknown };
        checkoutId = String(body.checkoutId ?? '');
        webhook = body.webhook !== false;
      } catch {
        // Not JSON: no such checkout.
      }
      void pay(checkoutId, webhook).then((r) => send(r.status === 200 ? 200 : 502, r));
    });
    return;
  }
  send(404, { error: 'not found' });
}).listen(controlPort, '127.0.0.1');
