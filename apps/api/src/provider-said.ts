/**
 * What alerts, logs and records may carry of a provider's answer (Whop, Resend). Its own words can
 * repeat anything we sent it, in any form, so they are left out: only what is listed here gets
 * through, and how much was left out is said. Code that decides anything reads the answer itself.
 */

/** One-word codes and types: any other single word could be a name. Longer ones have a `_` (MACHINE_CODE). */
const ONE_WORD_CODES = new Set([
  'conflict', 'declined', 'duplicate', 'expired', 'failed', 'forbidden', 'fraudulent', 'internal', 'invalid', 'rejected',
  'required', 'revoked', 'timeout', 'unauthorized', 'unauthenticated', 'unavailable', 'unsupported',
]);

/** A short lowercase code (`insufficient_balance`, `idempotency_key_mismatch`), with no long number in it. */
const MACHINE_CODE = /^(?=.{3,64}$)\d?[a-z]{1,24}\d{0,2}(?:_\d?[a-z]{1,24}\d{0,2}){1,8}$/;
/** A status or a step: the same, or one word (`processing`). */
const STATUS = /^(?=.{2,40}$)[a-z]{1,24}(?:_[a-z]{1,24}){0,5}$/;

/** The fields we send that a provider can find fault with. */
const FIELDS = new Set([
  'account_id', 'account_number', 'account_type', 'actions', 'address', 'amount', 'api_version_date', 'billing_type', 'city', 'confirmation_token',
  'country', 'created_after', 'currency', 'date_of_birth', 'destination_id', 'email', 'external_id', 'fields', 'first_name', 'from', 'idempotence_key',
  'initial_price', 'kind', 'last_name', 'line1', 'line2', 'metadata', 'mode', 'name', 'notes', 'origin_id', 'override_tax_type',
  'payment_method_configuration', 'payout_method_id', 'plaid_public_token', 'postal_code', 'quote_id', 'quote_token', 'redirect_url', 'release_method',
  'return_url', 'routing_number', 'shipping_address', 'speed', 'state', 'subject', 'supported_method_id', 'text', 'title', 'to', 'type', 'variant',
]);

/** The permissions our key needs (docs/runbook.md, the key), as a 403 names the missing one. */
const PERMISSIONS = new Set([
  'access_pass:create', 'access_pass:update', 'checkout_configuration:basic:read', 'checkout_configuration:create', 'company:create_child',
  'identity:read', 'identity:write', 'payment:basic:read', 'payment:charge', 'payment:manage', 'payout:create', 'payout:destination:read', 'payout:transfer:read',
  'payout:transfer_funds', 'payout:withdraw_funds', 'plan:create',
]);

/** Whole messages that say nothing about anyone. Only an exact match gets through. */
const MESSAGES = new Set([
  'API key is invalid',
  'Do not honor.',
  'Idempotency-Key must be 1-255 non-blank bytes',
  'Insufficient balance',
  'Insufficient funds.',
  'Invalid API key',
  'Invalid payout quote',
  'Keys for idempotent requests can only be used with the same parameters',
  'Metadata is not supported on this payout',
  'Metadata is not supported on this payout.',
  'Payment is already refunded',
  'Payment not found',
  'Payment variant does not match quote',
  'Payout not found',
  'Something went wrong',
  'This payout method does not support the requested speed. Choose a supported speed or a different payout method.',
  'Too many requests',
  'Your card was declined.',
]);

const REQUEST_ID = /^(?:req_[A-Za-z0-9]{8,40}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

const codeOf = (v: unknown): string | null => (typeof v === 'string' && (ONE_WORD_CODES.has(v) || MACHINE_CODE.test(v)) ? v : null);

/** A provider's status ("processing", "in_transit"), or `unlisted` when it doesn't look like one. */
export const statusSaid = (v: unknown): string => (typeof v === 'string' && STATUS.test(v) ? v : 'unlisted');

/** `address.postal_code`, `fields[0].value`: kept when every name in it is one of ours. */
function fieldOf(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 100) return null;
  const names = v.replace(/\[\d{1,2}\]/g, '').split('.');
  return names.every((n) => FIELDS.has(n)) ? names.join('.') : null;
}

/** What may be shown of one answer. */
export interface Said {
  type: string | null;
  code: string | null;
  /** The message, when it is one of MESSAGES. */
  message: string | null;
  /** Fields at fault and permissions missing, by our names for them. */
  about: string[];
  requestId: string | null;
  /** Characters of the message left out. */
  hidden: number;
}

const NOTHING: Said = { type: null, code: null, message: null, about: [], requestId: null, hidden: 0 };

/** An error answer: Whop's `{ error: { type, code, message, param } }` or Resend's `{ name, message }`. Never throws. */
export function whatWasSaid(body: unknown, requestId?: string | null): Said {
  try {
    const top = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const e = (top.error && typeof top.error === 'object' ? top.error : top) as Record<string, unknown>;
    const text = typeof e.message === 'string' ? e.message : typeof top.error === 'string' ? top.error : '';
    const listed = Array.isArray(e.params) ? e.params.slice(0, 20) : [];
    // A message is only looked through for names already on our lists: what comes out is ours.
    const named = text.slice(0, 2_000).match(/[a-z][a-z0-9]*(?:[_:][a-z0-9]+)+/g) ?? [];
    const about = [...[e.param, ...listed].map(fieldOf), ...named.filter((n) => FIELDS.has(n) || PERMISSIONS.has(n))].filter((n): n is string => n !== null);
    const message = MESSAGES.has(text) ? text : null;
    return {
      type: codeOf(e.type ?? e.name),
      code: codeOf(e.code),
      message,
      about: [...new Set(about)].slice(0, 5),
      requestId: requestId && REQUEST_ID.test(requestId) ? requestId : null,
      hidden: message === null ? text.length : 0,
    };
  } catch {
    return NOTHING;
  }
}

/** `Whop error 400: Insufficient balance (invalid_request)`. Without `full`, only what is the same each time it happens. */
export function inWords(what: string, s: Said, full = true): string {
  const notes = [
    s.code,
    s.type,
    s.about.length ? `about ${s.about.join(', ')}` : null,
    full && s.hidden ? `${s.hidden} characters not shown` : null,
    full && s.requestId ? `request ${s.requestId}` : null,
  ].filter(Boolean);
  return `${what}${s.message ? `: ${s.message}` : ''}${notes.length ? ` (${notes.join(', ')})` : ''}`;
}

/** Said of a decline or a failure whose words aren't listed. */
export const UNLISTED_REASON = "a reason we don't list: see Whop's dashboard";

/** Why Whop declined a payment, or failed a payout or a transfer: its code and its message. Null when it gave neither. */
export function reasonSaid(code: unknown, message: unknown): string | null {
  const s = whatWasSaid({ code, message });
  if (s.message) return s.code ? `${s.message} (${s.code})` : s.message;
  return s.code ?? (code || message ? UNLISTED_REASON : null);
}

const ERROR_NAMES = new Set(['AbortError', 'Error', 'RangeError', 'SyntaxError', 'TimeoutError', 'TypeError']);
const NETWORK_CODE = /^(?:E(?:AI_AGAIN|CONNABORTED|CONNREFUSED|CONNRESET|HOSTUNREACH|NETUNREACH|NOTFOUND|PIPE|PROTO|TIMEDOUT)|CERT_[A-Z_]{3,40}|DEPTH_ZERO_SELF_SIGNED_CERT|ERR_(?:INVALID|SSL|TLS)_[A-Z_]{3,40}|UND_ERR_[A-Z_]{3,40})$/;

/** Why a call got no answer: the kind of error and the network's code (`TypeError, ECONNRESET`). Never throws. */
export function whyNoAnswer(err: unknown): string {
  try {
    const e = (err ?? {}) as { name?: unknown; code?: unknown; cause?: { code?: unknown } | null };
    const name = ERROR_NAMES.has(e.name as string) ? (e.name as string) : 'an error';
    const code = [e.code, e.cause?.code].find((c) => typeof c === 'string' && NETWORK_CODE.test(c)) as string | undefined;
    return code ? `${name}, ${code}` : name;
  } catch {
    return 'an error';
  }
}
