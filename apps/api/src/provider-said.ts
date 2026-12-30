/**
 * What alerts, logs and records may carry of a provider's answer (Whop, Resend). Its own words can
 * repeat anything we sent it, in any form, so they are left out: only what is listed here gets
 * through, and how much was left out is said. Code that decides anything reads the answer itself.
 */
import { ACCOUNT_DELETED_REASON } from '@rip/core';
import { REFUNDED_BEFORE_CREDIT } from './deposit-credit';

const words = (list: string): string[] => list.trim().split(/\s+/);

/**
 * The codes and types we know, from Whop's docs and API reference and Resend's error list (read
 * 2026-12-30), and what Whop has answered us (the test fakes). A code that isn't here is said to be
 * unlisted, however it looks: `ada_lovelace` reads like a code too. Add one once the docs name it.
 */
const CODES = new Set(
  words(`
  api_error bad_request conflict forbidden gone internal_server_error invalid_request invalid_request_error not_cancelable not_found payment_required
  rate_limit rate_limit_exceeded service_unavailable too_many_requests unauthorized unprocessable_entity

  address_country_sanctioned amount_below_minimum approved_verification_update_unavailable bank_warning_not_acknowledged business_two_factor_required
  card_declined confirm_in_progress idempotency_key_mismatch idempotency_request_in_progress insufficient_balance insufficient_funds
  insufficient_scope invalid_api_key invalid_api_version invalid_key invalid_payout_quote invalid_request invalid_timestamp new_payout_method_hold
  parameter_missing payout_amount_above_method_maximum payout_amount_below_method_minimum payout_method_invalid payout_method_speed_unsupported
  payout_quote_amount_conflict payout_quote_recipient_amount_invalid promo_invalid purchase_amount_below_minimum quote_mismatch
  recipient_payout_requires_platform saved_payment_method_buyer_present session_not_open transfer_balance_unverified
  transfer_destination_bank_deposit_only transfer_unavailable verification_denied_after_review withdrawal_amount_over_available

  account_closed beneficiary_name_mismatch charge_disputed expired_or_canceled_card invalid_account lost_or_stolen_card merchant_request
  not_refundable provider_daily_limit_reached returned_after_review review_denied send_reverted

  application_error concurrent_idempotent_requests daily_quota_exceeded email_above_quota invalid_api_key invalid_attachment invalid_idempotency_key
  invalid_idempotent_request invalid_parameter invalid_permission method_not_allowed missing_api_key missing_required_field missing_required_parameter
  monthly_quota_exceeded not_found rate_limit_exceeded resource_in_use resource_locked restricted_api_key service_unavailable suspended_api_key
  validation_error

  authentication_required bank_account_closed bank_account_frozen bank_account_holder_deceased bank_account_not_found bank_amount_error
  bank_authorization_revoked bank_declined bank_details_invalid bank_duplicate bank_generic_decline bank_insufficient_funds
  bank_invalid_routing_number bank_non_transaction_account bank_not_authorized bank_payment_stopped bank_processing_error bank_regulatory_blocked
  blocked_by_cardholder cannot_authorize card_declined_by_issuer card_not_activated card_not_supported card_type_not_supported card_velocity_exceeded
  closed_account contact_issuer currency_not_supported duplicate_transaction expired_card generic_decline high_risk incorrect_pin insufficient_funds
  invalid_account invalid_amount invalid_billing_address invalid_card_holder_name invalid_card_number invalid_country invalid_cvc
  invalid_cvc_or_expiration invalid_expiry invalid_expiry_month invalid_expiry_year invalid_pin invalid_transaction invalid_zip issuer_error
  issuer_not_found issuer_unavailable lost_card merchant_blacklist no_accounts pin_required pin_required_as pin_try_exceeded processing_error
  provider_declined reenter_transaction regulatory_blocked restricted_card sepa_disputed sepa_generic_decline sepa_invalid_iban
  sepa_mandate_data_invalid sepa_no_mandate sepa_refused_by_customer stolen_card suspected_fraud test_mode_decline test_mode_test_card
  three_d_secure_canceled three_d_secure_card_not_enrolled three_d_secure_failed three_d_secure_fraud three_d_secure_generic_error
  three_d_secure_invalid_card_number three_d_secure_rejected_by_bank three_d_secure_reported_lost_or_stolen three_d_secure_success
  three_d_secure_timeout three_d_secure_too_many_attempts transaction_cancelled transaction_not_allowed transaction_not_permitted transaction_stopped
  try_again_later withdrawal_count_limit_exceeded
  `),
);

/** Whop's statuses, the phases under them, and what an ID check can ask for. */
const STATUSES = new Set(
  words(`
  awaiting_provider_acceptance bank_statement canceled completed denied failed id_document identity_document in_review in_transit pending
  pending_debit processing proof_of_address proof_of_identity requested reversed risk_review security_review succeeded
  `),
);

export const UNLISTED_CODE = "a code we don't list";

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

/** A code when we know it; that there is one when we don't. */
const codeOf = (v: unknown): string | null => (typeof v === 'string' && CODES.has(v) ? v : v === null || v === undefined || v === '' ? null : UNLISTED_CODE);

/** A provider's status ("processing", "in_transit"), or `unlisted`. */
export const statusSaid = (v: unknown): string => (typeof v === 'string' && STATUSES.has(v) ? v : 'unlisted');

/** A status as withdrawals.payout_status keeps it: `processing (in_transit)`, or our own `untracked`. */
export function recordedStatus(text: string): string {
  if (text === 'untracked' || text === 'unlisted') return text;
  const [status, detail] = text.replace(/\)$/, '').split(' (', 2);
  return `${statusSaid(status)}${detail === undefined ? '' : ` (${statusSaid(detail)})`}`;
}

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
  /** Characters of the message left out. */
  hidden: number;
}

const NOTHING: Said = { type: null, code: null, message: null, about: [], hidden: 0 };

/** An error answer: Whop's `{ error: { type, code, message, param } }` or Resend's `{ name, message }`. Never throws. */
export function whatWasSaid(body: unknown): Said {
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
      hidden: message === null ? text.length : 0,
    };
  } catch {
    return NOTHING;
  }
}

/** `Whop error 400: Insufficient balance (invalid_request)`. Without `full`, only what is the same each time it happens. */
export function inWords(what: string, s: Said, full = true): string {
  const notes = [
    ...new Set([s.code, s.type]),
    s.about.length ? `about ${s.about.join(', ')}` : null,
    full && s.hidden ? `${s.hidden} characters not shown` : null,
  ].filter(Boolean);
  return `${what}${s.message ? `: ${s.message}` : ''}${notes.length ? ` (${notes.join(', ')})` : ''}`;
}

/** Said of a decline or a failure whose words aren't listed. */
export const UNLISTED_REASON = "a reason we don't list: see Whop's dashboard";

/** Why Whop declined a payment, or failed a payout or a transfer: its code and its message. Null when it gave neither. */
export function reasonSaid(code: unknown, message: unknown): string | null {
  const s = whatWasSaid({ code, message });
  const known = s.code === UNLISTED_CODE ? null : s.code;
  if (s.message) return known ? `${s.message} (${known})` : s.message;
  return known ?? (code || message ? UNLISTED_REASON : null);
}

/** Reasons of our own that sit beside the provider's in the same columns. */
const OURS = new Set<string>([ACCOUNT_DELETED_REASON, UNLISTED_REASON, 'declined', 'an earlier try was refused']);
const PAYOUT_STATUS = /^payout ((?:wdrl|po)_[A-Za-z0-9]{1,40}) is ([a-z_]{1,40})$/;

/**
 * A reason read back from a deposit, a decline or a refused payout, for an alert. Rows written before
 * reasons were made here hold the provider's words as they came: only what would be written today gets through.
 */
export function recordedReason(text: string): string {
  if (OURS.has(text) || text === REFUNDED_BEFORE_CREDIT || MESSAGES.has(text) || CODES.has(text)) return text;
  const payout = PAYOUT_STATUS.exec(text);
  if (payout) return `payout ${payout[1]} is ${statusSaid(payout[2])}`;
  // `Whop error 400: <message> (<notes>)`, or `<message> (<code>)`.
  const status = /^Whop error \d{3}(?!\d)/.exec(text)?.[0] ?? '';
  const rest = text.slice(status.length).replace(/^: /, '').trim();
  if (status && !rest) return status;
  const at = rest.endsWith(')') ? rest.lastIndexOf('(') : -1;
  const message = (at < 0 ? rest : rest.slice(0, at)).trim();
  const notes = at < 0 ? [] : rest.slice(at + 1, -1).split(', ');
  const listed = notes.every((n) => {
    const name = n.replace(/^about /, '');
    return n === UNLISTED_CODE || CODES.has(n) || PERMISSIONS.has(name) || fieldOf(name) !== null || /^\d{1,9} characters not shown$/.test(n);
  });
  if (listed && (message === '' ? status !== '' : MESSAGES.has(message))) return text;
  return status ? `${status} (${UNLISTED_REASON})` : UNLISTED_REASON;
}

const ERROR_NAMES = new Set(['AbortError', 'Error', 'RangeError', 'SyntaxError', 'TimeoutError', 'TypeError']);
const NETWORK_CODES = new Set(
  words(`
  EAI_AGAIN ECONNABORTED ECONNREFUSED ECONNRESET EHOSTUNREACH ENETUNREACH ENOTFOUND EPIPE EPROTO ETIMEDOUT
  CERT_HAS_EXPIRED CERT_NOT_YET_VALID DEPTH_ZERO_SELF_SIGNED_CERT ERR_INVALID_ARG_TYPE ERR_INVALID_CHAR ERR_TLS_CERT_ALTNAME_INVALID
  SELF_SIGNED_CERT_IN_CHAIN UNABLE_TO_GET_ISSUER_CERT_LOCALLY UNABLE_TO_VERIFY_LEAF_SIGNATURE
  UND_ERR_BODY_TIMEOUT UND_ERR_CONNECT_TIMEOUT UND_ERR_HEADERS_OVERFLOW UND_ERR_HEADERS_TIMEOUT UND_ERR_INVALID_ARG UND_ERR_SOCKET
  `),
);

/** Why a call got no answer: the kind of error and the network's code (`TypeError, ECONNRESET`). Never throws. */
export function whyNoAnswer(err: unknown): string {
  try {
    const e = (err ?? {}) as { name?: unknown; code?: unknown; cause?: { code?: unknown } | null };
    const name = ERROR_NAMES.has(e.name as string) ? (e.name as string) : 'an error';
    const code = [e.code, e.cause?.code].find((c) => typeof c === 'string' && NETWORK_CODES.has(c)) as string | undefined;
    return code ? `${name}, ${code}` : name;
  } catch {
    return 'an error';
  }
}
