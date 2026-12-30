/**
 * Integer cents. The API sends money as a decimal string ("2500" = $25.00); it never touches
 * floating point. Ported from apps/ios/Rip/Core/Money.swift.
 */
export type Cents = bigint;

export const MIN_DEPOSIT: Cents = 1_000n;
/** The smallest withdrawal (core MIN_WITHDRAWAL_CENTS; also Whop's floor for a bank payout). */
export const MIN_WITHDRAWAL: Cents = 1_000n;
export const MAX_DEPOSIT: Cents = 250_000n; // $2,500, the server's MAX_DEPOSIT_CENTS

/** From the API's string form. Throws on anything but an integer. */
export function cents(raw: string): Cents {
  if (!/^-?\d+$/.test(raw)) throw new TypeError(`Cents must be an integer string, got "${raw}"`);
  return BigInt(raw);
}

/** value * bps / 10000, rounded toward zero (matches the server). */
export function applyBps(value: Cents, bps: number): Cents {
  return (value * BigInt(bps)) / 10_000n;
}

/** "$1,234.56", "-$0.05". */
export function formatMoney(value: Cents): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const dollars = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const rem = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}$${dollars}.${rem}`;
}

/** Drops ".00" on whole-dollar amounts ("$25", "$3,050"); keeps real cents ("$22.69"). */
export function formatMoneyCompact(value: Cents): string {
  const full = formatMoney(value);
  return value % 100n === 0n ? full.slice(0, -3) : full;
}

/**
 * Parses "25", "25.5", "25.50", "$1,000". Rejects more than two decimals and negatives.
 * A phone set to a comma-decimal region has only a "," key on the decimal pad: "10,50" and
 * "1.000,50" are $10.50 and $1,000.50 (a comma with one or two digits after it, and no point after
 * it, is the decimal mark). It read "10,50" as $1,050 before (2026-12-13 audit).
 */
export function parseMoney(input: string): Cents | null {
  let s = input.trim().replaceAll('$', '').replaceAll(' ', '').replaceAll('\u00a0', '');
  if (/,\d{1,2}$/.test(s)) s = s.replaceAll('.', '').replace(/,(\d{1,2})$/, '.$1');
  s = s.replaceAll(',', '');
  const parts = s.split('.');
  if (parts.length > 2) return null;
  const [whole, frac] = parts as [string, string | undefined];
  if (!/^\d+$/.test(whole)) return null;
  let f = 0n;
  if (frac !== undefined) {
    if (!/^\d{1,2}$/.test(frac)) return null;
    f = BigInt(frac.length === 1 ? `${frac}0` : frac);
  }
  return BigInt(whole) * 100n + f;
}

/** Ratio.swift: "90.2%" from basis points. */
export function percentFromBps(bps: number, decimals = 1): string {
  return `${(bps / 100).toFixed(decimals)}%`;
}

/** "1.25%" from parts per million; "<0.01%" for tiny odds. */
export function percentFromPpm(ppm: number): string {
  if (ppm === 0) return '0%';
  if (ppm < 100) return '<0.01%';
  const pct = ppm / 10_000;
  return pct >= 10 ? `${pct.toFixed(1)}%` : `${pct.toFixed(2)}%`;
}

/** "1 in 48" style odds. */
export function oneIn(ppm: number): string {
  if (ppm <= 0) return '—';
  const n = Math.floor((1_000_000 + Math.floor(ppm / 2)) / ppm);
  return `1 in ${n.toLocaleString('en-US')}`;
}

/** The N of "1 in N", short enough for a small label: "1 in 48", "1 in 1,204", "1 in 29K", "1 in 2.9M". */
export function oneInShort(n: number): string {
  const short = (v: number, unit: string) => `${v < 10 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)}${unit}`;
  // 999,500 and up would round to "1000K".
  if (n >= 999_500_000) return `1 in ${short(n / 1e9, 'B')}`;
  if (n >= 999_500) return `1 in ${short(n / 1e6, 'M')}`;
  if (n >= 10_000) return `1 in ${Math.round(n / 1000)}K`;
  return `1 in ${n.toLocaleString('en-US')}`;
}

/** "Pay" says what the card is charged: tax is added on top, so the total once known, else "+ tax" (Whop's checkout adds it). */
export function payLabel(amount: Cents, tax: Cents | null): string {
  return tax === null ? `Pay ${formatMoney(amount)} + tax` : `Pay ${formatMoney((amount + tax) as Cents)}`;
}
