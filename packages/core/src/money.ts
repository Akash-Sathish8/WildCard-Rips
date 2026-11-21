/**
 * Money is integer cents held in a `bigint`. Never a JS `number`, never a float.
 * Ratios are basis points (1 bps = 0.01%) held in a safe-integer `number`.
 */
export type Cents = bigint;

export const BPS_DENOMINATOR = 10_000;
const BPS = 10_000n;

const INT_RE = /^-?\d+$/;

/** Build a Cents value from a bigint, an integer string, or a safe integer. Rejects anything fractional. */
export function cents(value: bigint | string | number): Cents {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string') {
    if (!INT_RE.test(value)) throw new RangeError(`Not an integer cents string: "${value}"`);
    return BigInt(value);
  }
  if (!Number.isSafeInteger(value)) throw new RangeError(`Not a safe integer cents value: ${value}`);
  return BigInt(value);
}

export function assertBps(bps: number, label = 'bps'): void {
  if (!Number.isSafeInteger(bps) || bps < 0) {
    throw new RangeError(`${label} must be a non-negative integer, got ${bps}`);
  }
}

/** amount * bps / 10000, rounded toward zero. Used for buyback offers (never over-pays). */
export function applyBps(amount: Cents, bps: number): Cents {
  assertBps(bps);
  return (amount * BigInt(bps)) / BPS;
}

/** floor(numerator / denominator * 10000) as basis points. Inputs must be non-negative. */
export function ratioBps(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) throw new RangeError('ratioBps denominator must be positive');
  if (numerator < 0n) throw new RangeError('ratioBps numerator must be non-negative');
  const bps = (numerator * BPS) / denominator;
  if (bps > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('ratio overflow');
  return Number(bps);
}

/** Round up to the next whole dollar: $79.99 -> $80.00, $80.00 stays. Shown values are whole dollars. */
export function ceilToDollar(amount: Cents): Cents {
  if (amount <= 0n) return amount;
  return ((amount + 99n) / 100n) * 100n;
}

export function minCents(a: Cents, b: Cents): Cents {
  return a < b ? a : b;
}

export function maxCents(a: Cents, b: Cents): Cents {
  return a > b ? a : b;
}

/** "$1,234.56" / "-$0.05". Pure integer formatting. */
export function formatUsd(amount: Cents): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const dollars = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const rem = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}$${dollars}.${rem}`;
}

/** Parse "12", "12.3", "12.34", "1,234.50" or "$5" into cents. Rejects more than 2 decimals. */
export function parseUsd(input: string): Cents {
  const s = input.trim().replace(/^(-?)\$/, '$1').replace(/,/g, '');
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new RangeError(`Not a dollar amount: "${input}"`);
  const sign = m[1];
  const whole = m[2] ?? '0';
  const frac = (m[3] ?? '').padEnd(2, '0');
  const value = BigInt(whole) * 100n + BigInt(frac);
  return sign ? -value : value;
}
