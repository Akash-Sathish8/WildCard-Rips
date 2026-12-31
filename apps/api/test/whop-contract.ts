/**
 * Strict Whop API v1 wire-contract wrapper for test fakes (CLAUDE.md rule 3).
 *
 * Enforces the real limits and refusal semantics Whop enforces in production:
 * - Bearer authorization and pinned `api-version-date` header on every request.
 * - `content-type: application/json` on JSON POSTs.
 * - `Idempotency-Key` 1..255 non-blank UTF-8 bytes, exact-body replay (`idempotent-replayed: true`),
 *   stored 4xx replay (excluding 409/429), and `400 idempotency_key_mismatch` on parameter drift.
 * - Required request fields, quote-to-charge variant parity, $10 payout minimum, sub-account
 *   metadata refusal, and notes <= 255 characters.
 * - `acknowledge_bank_warning` on a payout to a bank that couldn't confirm the holder's name.
 * - Quotes that run out, are used once, and must match the payout; keys forgotten after 24 hours.
 * - Faults on demand (`fail`): answers lost before or after Whop acted, requests that arrive late, crashes
 *   that leave a key in progress, a web page with a 200, lists that aren't whole pages, 4xx that say nothing.
 */
import { WHOP_API_VERSION, WHOP_IDEMPOTENCY_KEY_MAX_BYTES } from '../src/whop';

export const whopUsd = (amount: string) => ({ currency: 'usd', amount, decimals: 2, display_decimals: 2 });

export interface WhopContractOptions {
  apiKey: string;
  primaryAccountId: string;
  apiVersion?: string;
  /** Payout methods whose bank couldn't confirm the holder's name. */
  unconfirmedMethods?: ReadonlySet<string>;
  /** Whop's clock (tests move it). */
  now?: () => number;
}

/**
 * What can go wrong with one call:
 *  - lost_before: no answer, and Whop never got it. lost_after: no answer, and Whop did it.
 *  - late: no answer, and Whop does it later (`arriveLate`).
 *  - down: a 500, nothing done. crash_after: a 500 once it is done, and the key stays in progress for
 *    24 hours (Whop's docs: "if the first request failed with an unknown outcome").
 *  - page: done, and the answer is a web page with a 200. no_id: done, and the answer has no id.
 *  - no_data, no_page_info, no_fields: a list without its rows, its paging, or what its rows are known by.
 *  - page_4xx, empty_error: nothing done; a 4xx that isn't one of Whop's refusals.
 *  - unauthorized, forbidden: our key refused before anything else is looked at, a remembered key included.
 *  - forbidden_after: done, and the answer is a 403 as for a key without the permission.
 *  - odd_code: done, and the answer is a 400 with a code Whop doesn't document.
 *  - swapped: done, and the answer is another withdrawal's record, failed.
 *  - bank_warning: the bank can't confirm the name, said before a remembered key is looked at.
 */
export type WhopFault = 'lost_before' | 'lost_after' | 'late' | 'down' | 'crash_after' | 'page' | 'no_id' | 'no_data' | 'no_page_info' | 'no_fields' | 'page_4xx' | 'empty_error' | 'unauthorized' | 'forbidden' | 'forbidden_after' | 'bank_warning' | 'odd_code' | 'swapped';
const HTML = '<!doctype html><html><body>Just a moment...</body></html>';
const KEY_REMEMBERED_MS = 24 * 60 * 60_000;

interface StoredIdempotent {
  at: number;
  /** The first request with this key never finished, as far as Whop knows. */
  inProgress?: boolean;
  bodyKey: string;
  status: number;
  text: string;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

function whopErrorResponse(status: number, type: string, message: string, code?: string): Response {
  return new Response(JSON.stringify({ error: { type, message, ...(code ? { code } : {}) } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * POST /payouts to a bank that couldn't confirm its holder's name (Whop's OpenAPI, 2026-12-25):
 * `acknowledge_bank_warning` false is refused with this code, true goes on, left out skips the check.
 * The docs give the code but not its status or words: 400 is their "cannot be fulfilled".
 */
export function bankWarningRefusal(body: Record<string, unknown> | undefined, unconfirmed: ReadonlySet<string>): Response | null {
  if (body?.acknowledge_bank_warning !== false || !unconfirmed.has(String(body.payout_method_id))) return null;
  return whopErrorResponse(400, 'bad_request', 'Refused by the fake', 'bank_warning_not_acknowledged');
}

function readHeader(headers: RequestInit['headers'], name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  if (headers instanceof Headers) return headers.get(target) ?? undefined;
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k?.toLowerCase() === target);
    return found?.[1];
  }
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (k.toLowerCase() === target && typeof v === 'string') return v;
  }
  return undefined;
}

function apiPath(url: string): string {
  return url.replace(/^https:\/\/(sandbox-)?api\.whop\.com\/api\/v1/, '').split('?')[0] ?? url;
}

/**
 * Whop's metadata: string values. Its docs give no limit for the API; the checkout element's is "up to 40
 * string pairs" (elements/latest/checkout/overview, read 2026-12-30), and the fake holds the API to it too.
 */
const badMetadata = (m: unknown) => m !== undefined && (m === null || typeof m !== 'object' || Array.isArray(m) || Object.keys(m).length > 40 || Object.values(m).some((v) => typeof v !== 'string'));

function validateEndpointPayload(
  method: string,
  path: string,
  body: Record<string, unknown> | undefined,
  primaryAccountId: string,
  quotedVariants: Map<string, string>,
): Response | null {
  if (method !== 'POST') return null;
  if (path === '/checkout_configurations') {
    const v = body?.variant as Record<string, unknown> | undefined;
    const pmc = body?.payment_method_configuration as Record<string, unknown> | undefined;
    if (
      typeof body?.account_id !== 'string' ||
      body.mode !== 'payment' ||
      typeof body.redirect_url !== 'string' ||
      !v ||
      typeof v.initial_price !== 'number' ||
      v.initial_price <= 0 ||
      v.currency !== 'usd' ||
      !Array.isArray(pmc?.enabled)
    ) {
      return whopErrorResponse(400, 'bad_request', 'Invalid checkout configuration payload', 'invalid_request');
    }
  }
  if (path === '/payment_quotes') {
    const v = body?.variant as Record<string, unknown> | undefined;
    const addr = body?.shipping_address as Record<string, unknown> | undefined;
    if (
      typeof body?.account_id !== 'string' ||
      !v ||
      typeof v.initial_price !== 'number' ||
      v.initial_price <= 0 ||
      v.currency !== 'usd' ||
      (v.override_tax_type !== 'exclusive' && v.override_tax_type !== 'inclusive') ||
      !addr ||
      typeof addr.line1 !== 'string' ||
      typeof addr.postal_code !== 'string' ||
      typeof addr.country !== 'string'
    ) {
      return whopErrorResponse(400, 'bad_request', 'Invalid payment quote payload', 'invalid_request');
    }
  }
  if ((path === '/payments' || path === '/checkout_configurations') && badMetadata(body?.metadata)) {
    return whopErrorResponse(400, 'bad_request', 'metadata must be string values', 'invalid_request');
  }
  if (path === '/payments') {
    const v = body?.variant as Record<string, unknown> | undefined;
    if (
      typeof body?.account_id !== 'string' ||
      typeof body.confirmation_token !== 'string' ||
      body.confirmation_token.length === 0 ||
      typeof body.quote_id !== 'string' ||
      !v ||
      typeof body.email !== 'string' ||
      !body.shipping_address
    ) {
      return whopErrorResponse(400, 'bad_request', 'Invalid payment payload', 'invalid_request');
    }
    const quoted = quotedVariants.get(body.quote_id);
    if (quoted && quoted !== stableStringify(v)) {
      return whopErrorResponse(400, 'invalid_request', 'Payment variant does not match quote', 'quote_mismatch');
    }
  }
  if (path === '/payouts') {
    if (
      typeof body?.account_id !== 'string' ||
      typeof body.payout_method_id !== 'string' ||
      typeof body.quote_token !== 'string' ||
      body.quote_token.length === 0 ||
      body.currency !== 'usd' ||
      typeof body.amount !== 'number'
    ) {
      return whopErrorResponse(400, 'bad_request', 'Invalid payout payload', 'invalid_request');
    }
    if (body.account_id !== primaryAccountId && body.metadata !== undefined) {
      return whopErrorResponse(400, 'bad_request', 'Metadata is not supported on this payout.');
    }
    if (body.notes !== undefined && body.notes !== null && (typeof body.notes !== 'string' || body.notes.length > 255)) {
      return whopErrorResponse(400, 'bad_request', 'Notes must be at most 255 characters');
    }
    if (body.acknowledge_bank_warning !== undefined && typeof body.acknowledge_bank_warning !== 'boolean') {
      return whopErrorResponse(400, 'bad_request', 'acknowledge_bank_warning must be a boolean');
    }
    if (Math.round(body.amount * 100) < 1000) {
      return whopErrorResponse(400, 'invalid_request', 'Amount is below the minimum of $10.00 for this payout method', 'amount_below_minimum');
    }
  }
  if (path === '/transfers') {
    if (
      body?.type !== 'balance' ||
      body.currency !== 'usd' ||
      typeof body.origin_id !== 'string' ||
      typeof body.destination_id !== 'string' ||
      typeof body.amount !== 'number' ||
      body.amount <= 0 ||
      typeof body.idempotence_key !== 'string' ||
      Buffer.byteLength(body.idempotence_key) < 1 ||
      Buffer.byteLength(body.idempotence_key) > WHOP_IDEMPOTENCY_KEY_MAX_BYTES
    ) {
      return whopErrorResponse(400, 'bad_request', 'Invalid transfer');
    }
  }
  return null;
}

export function withWhopContract(
  handler: (url: string, init: RequestInit) => Promise<Response>,
  opts: WhopContractOptions,
) {
  const expectedVersion = opts.apiVersion ?? WHOP_API_VERSION;
  const idempotency = new Map<string, StoredIdempotent>();
  const quotedVariants = new Map<string, string>();
  const dropOncePaths = new Set<string>();
  const now = opts.now ?? (() => Date.now()); // read each time: tests replace Date
  /** Quotes that carry an `expires_at`: held to it, to one payout, and to the payout they were made for. */
  const payoutQuotes = new Map<string, { ends: number; used: boolean; of: string }>();
  const quotedPart = (b: Record<string, unknown> | undefined) => stableStringify([b?.account_id, b?.payout_method_id, b?.amount, b?.currency, b?.speed, b?.platform_covers_fees]);
  const faults = new Map<string, WhopFault[]>();
  let late: (() => Promise<unknown>)[] = [];

  /** Whop gives an expired, used or changed quote a 400 with no code (its docs name none). */
  const quoteRefusal = (body: Record<string, unknown> | undefined): Response | null => {
    const q = payoutQuotes.get(String(body?.quote_token));
    return q && (q.used || now() >= q.ends || q.of !== quotedPart(body)) ? whopErrorResponse(400, 'bad_request', 'Create a new quote and submit that.') : null;
  };

  const answer = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init.method ?? 'GET').toUpperCase();
    const path = apiPath(url);

    // 1. Authorization & API version header contract.
    if (readHeader(init.headers, 'authorization') !== `Bearer ${opts.apiKey}`) {
      return whopErrorResponse(401, 'unauthorized', 'Invalid API key', 'invalid_api_key');
    }
    if (readHeader(init.headers, 'api-version-date') !== expectedVersion) {
      return whopErrorResponse(400, 'bad_request', `Unsupported api-version-date (expected ${expectedVersion})`, 'invalid_api_version');
    }

    // 2. Content-Type & JSON parsing on POST.
    let parsedBody: Record<string, unknown> | undefined;
    if (init.body !== undefined) {
      const ct = readHeader(init.headers, 'content-type') ?? '';
      if (!ct.toLowerCase().startsWith('application/json')) {
        return whopErrorResponse(415, 'bad_request', 'Content-Type must be application/json');
      }
      try {
        parsedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
      } catch {
        return whopErrorResponse(400, 'bad_request', 'Invalid JSON body');
      }
    }

    // 3. Idempotency-Key size limit and replay/mismatch contract.
    const idem = readHeader(init.headers, 'idempotency-key');
    const bodyKey = stableStringify(parsedBody ?? null);
    if (idem !== undefined) {
      const bytes = Buffer.byteLength(idem, 'utf8');
      if (bytes < 1 || bytes > WHOP_IDEMPOTENCY_KEY_MAX_BYTES || idem.trim().length === 0) {
        return whopErrorResponse(400, 'bad_request', 'Idempotency-Key must be 1-255 non-blank bytes', 'invalid_key');
      }
    }
    const cacheKey = method === 'POST' && idem ? `${method} ${path} ${idem}` : null;
    if (cacheKey) {
      if (now() - (idempotency.get(cacheKey)?.at ?? now()) >= KEY_REMEMBERED_MS) idempotency.delete(cacheKey);
      const prior = idempotency.get(cacheKey);
      if (prior?.inProgress && prior.bodyKey === bodyKey) return whopErrorResponse(409, 'conflict', 'A request with this key is in progress', 'idempotency_request_in_progress');
      if (prior) {
        if (prior.bodyKey !== bodyKey) {
          return whopErrorResponse(400, 'invalid_request', 'Keys for idempotent requests can only be used with the same parameters', 'idempotency_key_mismatch');
        }
        return new Response(prior.text, {
          status: prior.status,
          headers: { 'content-type': 'application/json', 'idempotent-replayed': 'true' },
        });
      }
    }

    // 4. Endpoint payload contract checks.
    const invalid =
      validateEndpointPayload(method, path, parsedBody, opts.primaryAccountId, quotedVariants) ??
      (method === 'POST' && path === '/payouts' ? quoteRefusal(parsedBody) : null) ??
      (method === 'POST' && path === '/payouts' ? bankWarningRefusal(parsedBody, opts.unconfirmedMethods ?? new Set()) : null);
    if (invalid) {
      if (cacheKey) {
        idempotency.set(cacheKey, { at: now(), bodyKey, status: invalid.status, text: await invalid.clone().text() });
      }
      return invalid;
    }

    // 5. Execute underlying fake handler.
    const res = await handler(url, init);
    const text = await res.clone().text();

    if (method === 'POST' && path === '/payouts/quotes' && res.ok) {
      const q = JSON.parse(text) as { quote_token: string; expires_at?: string };
      if (q.expires_at) payoutQuotes.set(q.quote_token, { ends: Date.parse(q.expires_at), used: false, of: quotedPart(parsedBody) });
    }
    if (method === 'POST' && path === '/payouts' && res.ok) {
      const q = payoutQuotes.get(String(parsedBody?.quote_token));
      if (q) q.used = true;
    }

    // Record issued quote variants so POST /payments must match the quote.
    if (method === 'POST' && path === '/payment_quotes' && res.ok && parsedBody?.variant) {
      try {
        const q = JSON.parse(text) as { id?: unknown };
        if (typeof q.id === 'string') quotedVariants.set(q.id, stableStringify(parsedBody.variant));
      } catch {
        // Ignore non-JSON bodies.
      }
    }

    // Store idempotent 2xx and cacheable 4xx (excluding 409/429).
    if (cacheKey && ((res.status >= 200 && res.status < 300) || (res.status >= 400 && res.status < 500 && res.status !== 409 && res.status !== 429))) {
      idempotency.set(cacheKey, { at: now(), bodyKey, status: res.status, text });
    }

    // Optional post-accept timeout simulation: Whop accepted & stored the result, but the client timed out.
    if (dropOncePaths.delete(`${method} ${path}`) || dropOncePaths.delete(path)) {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    }

    return res;
  }) as typeof fetch;

  const noAnswer = () => new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  const wrappedFetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    // One transfer or payout read by its id: `GET /transfers/:id`.
    const call = `${(init.method ?? 'GET').toUpperCase()} ${apiPath(url).replace(/\/(ctt|wdrl)_\w+$/, '/:id')}`;
    const fault = faults.get(call)?.shift();
    if (!fault) return answer(input, init);
    if (fault === 'lost_before') throw noAnswer();
    if (fault === 'down') return whopErrorResponse(500, 'api_error', 'Something went wrong');
    if (fault === 'unauthorized') return whopErrorResponse(401, 'unauthorized', 'Invalid API key');
    if (fault === 'forbidden') return whopErrorResponse(403, 'forbidden', 'Missing permission');
    if (fault === 'bank_warning') return whopErrorResponse(400, 'bad_request', 'Refused by the fake', 'bank_warning_not_acknowledged');
    if (fault === 'page_4xx') return new Response(HTML, { status: 403 });
    if (fault === 'empty_error') return new Response('{"error":{}}', { status: 400 });
    if (fault === 'late') {
      late.push(() => answer(input, init));
      throw noAnswer();
    }
    const res = await answer(input, init);
    if (fault === 'lost_after') throw noAnswer();
    if (fault === 'crash_after') {
      const stored = idempotency.get(`${call} ${readHeader(init.headers, 'idempotency-key')}`);
      if (stored && res.ok) stored.inProgress = true;
      return whopErrorResponse(500, 'api_error', 'Something went wrong');
    }
    if (fault === 'page') return new Response(HTML, { status: 200 });
    if (fault === 'forbidden_after') return whopErrorResponse(403, 'forbidden', 'Missing permission');
    if (fault === 'odd_code') return whopErrorResponse(400, 'bad_request', 'x', 'upstream_timeout');
    const body = (await res.json()) as Record<string, unknown>;
    if (fault === 'swapped' && res.ok) Object.assign(body, { status: 'failed', notes: null, metadata: { withdrawal_id: '00000000-0000-4000-8000-000000000000', leg: 'out' } });
    if (fault === 'no_id') delete body.id;
    if (fault === 'no_data') delete body.data;
    if (fault === 'no_page_info') delete body.page_info;
    if (fault === 'no_fields' && Array.isArray(body.data)) body.data = [{ object: 'payout' }];
    return new Response(JSON.stringify(body), { status: res.status });
  }) as typeof fetch;

  return {
    fetch: wrappedFetch,
    /** Drop the next response for `'POST /path'` (or `'/path'`) AFTER Whop accepted and stored the idempotent result. */
    dropNextResponse(methodAndPath: string) {
      dropOncePaths.add(methodAndPath);
    },
    /** The next calls of `'POST /path'` go wrong like this, in order. */
    fail(methodAndPath: string, ...kinds: WhopFault[]) {
      faults.set(methodAndPath, [...(faults.get(methodAndPath) ?? []), ...kinds]);
    },
    /** No more faults: Whop is well again. */
    heal() {
      faults.clear();
    },
    /** What was on its way (`late`) reaches Whop now. */
    async arriveLate() {
      const arriving = late;
      late = [];
      for (const go of arriving) await go();
    },
    /** Reset idempotency and quote state between independent test cases. */
    reset() {
      idempotency.clear();
      quotedVariants.clear();
      dropOncePaths.clear();
      payoutQuotes.clear();
      faults.clear();
      late = [];
    },
  };
}
