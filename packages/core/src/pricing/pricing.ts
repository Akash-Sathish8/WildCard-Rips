import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, type Actor, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { getItem, toPluginItem } from '../inventory/items';
import { ceilToDollar, maxCents, type Cents } from '../money';
import { enforceEvBand, packsContainingItems } from '../packs/pool';
import { feedPriceAppliesTo, isStaleQuote } from './applies';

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
 * store it, and re-run the EV guard on any pack holding the item.
 */
export async function refreshItemPrice(ctx: CoreContext, itemId: string): Promise<RefreshedPrice> {
  const row = await getItem(ctx.db, itemId);
  const plugin = ctx.registry.get(row.categoryId);
  const item = toPluginItem(ctx, row);

  // A product the price feed has quoted is priced from the feed (rounded up, like the daily job),
  // so intake of a new unit never undercuts or overrides the feed with the category's guide price.
  // Only a fresh quote, and only for a unit the feed's price fits (not a tester or vintage batch).
  const latest = row.productKey && feedPriceAppliesTo(ctx, row.categoryId, row.attributes)
    ? (await ctx.db.select().from(schema.productPrices).where(eq(schema.productPrices.productKey, row.productKey)))[0]
    : undefined;
  const fed = latest && !isStaleQuote(latest.asOf, ctx.now()) ? latest : undefined;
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
  for (const packId of packs) await enforceEvBand(ctx, packId, 'price_refresh');
  return { itemId, cents: effective, source, floorCents: floor, packsChecked: packs };
}

/** Manually set (or clear, with null) an item's FMV. A reason is mandatory and audited. */
export async function setPriceOverride(
  ctx: CoreContext,
  actor: Actor,
  itemId: string,
  cents: Cents | null,
  reason: string,
): Promise<void> {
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
  for (const packId of await packsContainingItems(ctx.db, [itemId])) {
    await enforceEvBand(ctx, packId, 'price_override');
  }
}
