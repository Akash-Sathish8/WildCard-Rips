export type DomainErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'UNAUTHENTICATED'
  | 'INVALID_STATE'
  | 'CATEGORY_UNKNOWN'
  | 'INSUFFICIENT_FUNDS'
  | 'PACK_UNAVAILABLE'
  | 'PRICE_CHANGED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'LEDGER_UNBALANCED'
  | 'REGION_UNKNOWN'
  | 'REGION_BLOCKED'
  | 'FEATURE_DISABLED'
  | 'KYC_REQUIRED'
  | 'AGE_RESTRICTED'
  | 'ONBOARDING_REQUIRED'
  | 'LIMIT_EXCEEDED'
  | 'SELF_EXCLUDED'
  | 'COOL_OFF'
  | 'RATE_LIMITED'
  | 'USERNAME_TAKEN'
  | 'USERNAME_NOT_ALLOWED'
  | 'ADDRESS_REQUIRED'
  | 'SHIP_REGION_BLOCKED'
  | 'ACCOUNT_BLOCKED'
  | 'PAYOUT_ACCOUNT_REQUIRED'
  | 'INVITE_REQUIRED'
  | 'REAUTH_REQUIRED'
  | 'PAYMENT_DECLINED'
  | 'PAYMENT_UNCONFIRMED'
  | 'INTERNAL'
  | 'ODDS_CHANGED'
  | 'IDENTITY_DETAILS_REQUIRED'
  | 'CARD_FORM_UNSUPPORTED'
  | 'WRONG_PASSWORD'
  | 'PAYMENTS_HOLD'
  | 'BALANCE_CHANGED'
  | 'WITHDRAW_FIRST'
  | 'RIP_FIRST'
  | 'TERMS_REQUIRED';

const HTTP_STATUS: Record<DomainErrorCode, number> = {
  INTERNAL: 500,
  VALIDATION: 400,
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  UNAUTHENTICATED: 401,
  INVALID_STATE: 409,
  CATEGORY_UNKNOWN: 400,
  INSUFFICIENT_FUNDS: 402,
  PACK_UNAVAILABLE: 409,
  PRICE_CHANGED: 409,
  IDEMPOTENCY_CONFLICT: 422,
  LEDGER_UNBALANCED: 500,
  REGION_UNKNOWN: 451,
  REGION_BLOCKED: 451,
  FEATURE_DISABLED: 451,
  KYC_REQUIRED: 403,
  AGE_RESTRICTED: 403,
  ONBOARDING_REQUIRED: 403,
  LIMIT_EXCEEDED: 403,
  SELF_EXCLUDED: 403,
  COOL_OFF: 403,
  RATE_LIMITED: 429,
  USERNAME_TAKEN: 409,
  USERNAME_NOT_ALLOWED: 422,
  ADDRESS_REQUIRED: 409,
  SHIP_REGION_BLOCKED: 451,
  ACCOUNT_BLOCKED: 403,
  PAYOUT_ACCOUNT_REQUIRED: 409,
  INVITE_REQUIRED: 403,
  REAUTH_REQUIRED: 403,
  PAYMENT_DECLINED: 402,
  // The provider didn't say yes or no (timed out, failed on its side): the charge may have gone through.
  PAYMENT_UNCONFIRMED: 502,
  ODDS_CHANGED: 409,
  IDENTITY_DETAILS_REQUIRED: 409,
  CARD_FORM_UNSUPPORTED: 409,
  // Email sign-in: reported only after the emailed code proved the inbox.
  WRONG_PASSWORD: 401,
  PAYMENTS_HOLD: 403,
  BALANCE_CHANGED: 409,
  WITHDRAW_FIRST: 409,
  RIP_FIRST: 409,
  // The Terms changed since the user accepted them: POST /me/terms, then retry.
  TERMS_REQUIRED: 403,
};

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }

  get httpStatus(): number {
    return HTTP_STATUS[this.code];
  }
}

export function isDomainError(err: unknown, code?: DomainErrorCode): err is DomainError {
  return err instanceof DomainError && (code === undefined || err.code === code);
}
