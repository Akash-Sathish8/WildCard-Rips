/** How long before full value ends a screen reader is told, once. */
export const OFFER_WARNING_SECONDS = 30;

/**
 * What a screen reader hears as full value runs out: the clock on the Sell button ticks every
 * second, so it is shown, not read; this is said once, 30 seconds before the price drops.
 */
export function offerWarning(bps: number, nextBps: number | null, remainingSeconds: number | null): string {
  if (bps !== 10_000 || nextBps === null || remainingSeconds === null) return '';
  if (remainingSeconds <= 0 || remainingSeconds > OFFER_WARNING_SECONDS) return '';
  return `Full value ends in ${OFFER_WARNING_SECONDS} seconds. Then ${Math.round(nextBps / 100)}%.`;
}
