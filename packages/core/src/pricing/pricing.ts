import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, type Actor, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { getItem, toPluginItem } from '../inventory/items';
import { ceilToDollar, maxCents, type Cents } from '../money';
import { packsContainingItems } from '../packs/pool';
import { repriceAndRebalance } from './rebalance';

export interface RefreshedPrice {
  itemId: string;
  cents: Cents;
  source: string;
  floorCents: Cents | null;
  /** Packs re-checked because this item sits in their pool. */
  packsChecked: string[];
}

/**
 * Pull a fresh quote from the category oracle, enforce the category floor,
 * store it, and re-solve the odds of any pack holding the item (so its payout stays on target).
 */
export async function refreshItemPrice(ctx: CoreContext, itemId: string): Promise<RefreshedPrice> {
  const row = await getItem(ctx.db, itemId);
  const plugin = ctx.registry.get(row.categoryId);
  const item = toPluginItem(ctx, row);

  // A product the price feed has quoted is priced from the feed (rounded up, like the daily job),
  // so intake of a new unit never undercuts or overrides the feed with the category's guide price.
  const fed = row.productKey
    ? (await ctx.db.select().from(schema.productPrices).where(eq(schema.productPrices.productKey, row.productKey)))[0]
    : undefined;
  const quote = fed
    ? { cents: ceilToDollar(fed.retailCents), source: `feed:${fed.source}`, asOf: fed.asOf, components: { retailCents: fed.retailCents.toString() } }
    : await plugin.priceOracle(item);
  const floor = plugin.valueFloor ? await plugin.valueFloor(item) : null;
  if (typeof quote.cents !== 'bigint' || quote.cents < 0n) throw new Error(`${plugin.id} oracle returned invalid cents`);
  const effective = floor === null ? quote.cents : maxCents(quote.cents, floor);
  const source = effective === quote.cents ? quote.source : 'value_floor';

  await inTransaction(ctx.db, async (tx) => {
    await tx.insert(schema.priceQuotes).values({
      itemId,
      cents: effective,
      floorCents: floor ?? quote.floorCents ?? null,
      source,
      asOf: quote.asOf,
      components: { ...(quote.components ?? {}), oracleCents: quote.cents.toString() },
    });
    await tx
      .update(schema.items)
      .set({ oracleFmvCents: effective, oracleFmvSource: source, oracleFmvAt: quote.asOf, updatedAt: ctx.now() })
      .where(eq(schema.items.id, itemId));
  });

  const packs = await packsContainingItems(ctx.db, [itemId]);
  await resolveOdds(ctx, { type: 'system', name: 'price_refresh' }, packs);
  return { itemId, cents: effective, source, floorCents: floor, packsChecked: packs };
}

/**
 * A value moved: re-solve these packs' odds on current prices, so the payout lands back on target
 * (not merely somewhere in the ±5% band). A pack whose odds can't is paused, with an alert.
 */
async function resolveOdds(ctx: CoreContext, actor: Actor, packIds: string[]): Promise<void> {
  if (packIds.length) await repriceAndRebalance(ctx, actor, { feed: null, packIds });
}

/**
 * Manually set (or clear, with null) an item's FMV. A reason is mandatory and audited. Every pack
 * holding the item has its odds re-solved for the new value.
 */
export async function setPriceOverride(ctx: CoreContext, actor: Actor, itemId: string, cents: Cents | null, reason: string): Promise<void> {
  await setPriceOverrides(ctx, actor, [itemId], cents, reason);
}

/**
 * The same price for several units (every unit of a product): all are set first, then their packs are
 * re-solved once, so no pack is ever solved on half the new prices.
 */
export async function setPriceOverrides(ctx: CoreContext, actor: Actor, itemIds: readonly string[], cents: Cents | null, reason: string): Promise<void> {
  for (const itemId of itemIds) await overrideOne(ctx, actor, itemId, cents, reason);
  await resolveOdds(ctx, actor, await packsContainingItems(ctx.db, [...itemIds]));
}

async function overrideOne(ctx: CoreContext, actor: Actor, itemId: string, cents: Cents | null, reason: string): Promise<void> {
  if (!reason.trim()) throw new DomainError('VALIDATION', 'A reason is required for a price override');
  if (cents !== null && cents < 0n) throw new DomainError('VALIDATION', 'Price cannot be negative');
  await inTransaction(ctx.db, async (tx) => {
    const [before] = await tx.select().from(schema.items).where(eq(schema.items.id, itemId)).for('update');
    if (!before) throw new DomainError('NOT_FOUND', 'Item not found');
    const now = ctx.now();
    await tx
      .update(schema.items)
      .set({ fmvOverrideCents: cents, fmvOverrideReason: cents === null ? null : reason, fmvOverrideAt: cents === null ? null : now, updatedAt: now })
      .where(eq(schema.items.id, itemId));
    if (cents !== null) {
      await tx.insert(schema.priceQuotes).values({
        itemId,
        cents,
        source: 'override',
        asOf: now,
        isOverride: true,
        reason,
        createdBy: actor.type === 'system' ? null : actor.userId,
      });
    }
    await writeAudit(tx, {
      actor,
      action: cents === null ? 'price.override_cleared' : 'price.override_set',
      entityType: 'item',
      entityId: itemId,
      before: { fmvOverrideCents: before.fmvOverrideCents, oracleFmvCents: before.oracleFmvCents },
      after: { fmvOverrideCents: cents },
      reason,
    });
  });
}
