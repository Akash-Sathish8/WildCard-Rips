import type { CoreContext } from '../context';

/** Supplier quotes older than this count as missing: a frozen feed must not keep old prices alive. */
export const DEFAULT_MAX_FEED_AGE_DAYS = 3;

/**
 * Whether a supplier feed price for this unit's product applies to this unit, by its category's
 * rule (fragrance: sealed, full, current production only). Unknown categories and categories
 * without a rule take the feed price; attributes that don't parse don't.
 */
export function feedPriceAppliesTo(ctx: Pick<CoreContext, 'registry'>, categoryId: string, attributes: unknown): boolean {
  if (!ctx.registry.has(categoryId)) return true;
  const plugin = ctx.registry.get(categoryId);
  if (!plugin.feedPriceApplies) return true;
  const parsed = plugin.itemSchema.safeParse(attributes);
  return parsed.success ? plugin.feedPriceApplies(parsed.data) : false;
}

/** True when a quote is older than the allowed age (quotes dated ahead of `now` are fresh). */
export function isStaleQuote(asOf: Date, now: Date, maxAgeDays = DEFAULT_MAX_FEED_AGE_DAYS): boolean {
  return now.getTime() - asOf.getTime() > maxAgeDays * 86_400_000;
}
