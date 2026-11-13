/**
 * Money as the screens show it ("$1,234.56"; compact drops ".00": "$15"). Written here rather
 * than imported from src/lib/money so the tests check the app's formatting instead of sharing it.
 */
export function formatUsd(cents: bigint, compact = false): string {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  const dollars = Number(abs / 100n).toLocaleString('en-US');
  const rem = abs % 100n;
  if (compact && rem === 0n) return `${sign}$${dollars}`;
  return `${sign}$${dollars}.${rem.toString().padStart(2, '0')}`;
}
