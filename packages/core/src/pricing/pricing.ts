import { eq, inArray, sql } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, joinTransaction, type Actor, type CoreContext } from '../context';
import type { Item } from '../categories/plugin';
import { DomainError } from '../errors';
import { getItem, toPluginItem } from '../inventory/items';
import { maxCents, type Cents } from '../money';
import { packsContainingItems } from '../packs/pool';
import { acceptedPrices, pricedBy } from './accepted';
import { repriceAndRebalance } from './rebalance';

export interface RefreshedPrice {
  itemId: string;
  cents: Cents;
  source: string;
  floorCents: Cents | null;
  /** Packs re-checked because this item sits in their pool. */
  packsChecked: string[];
}

/** What a unit is worth now, not saved yet. */
export interface ItemQuote {
  cents: Cents;
  source: string;
  floorCents: Cents | null;
  /** The floor the oracle or the category gave, as stored with the quote. */
  storedFloorCents: Cents | null;
  asOf: Date;
  components: Record<string, unknown>;
  /** The feed's price it was made from, or null when the feed had none. Not stored. */
  fedCents: Cents | null;
}

/** Ask for a unit's value (it may call an outside service, so never inside a transaction). Saves nothing. */
export async function quoteItem(ctx: CoreContext, item: Item, productKey: string | null): Promise<ItemQuote> {
  const plugin = ctx.registry.get(item.categoryId);
  // A product the price feed has quoted is priced from the feed (rounded up, like the daily job),
  // so intake of a new unit never undercuts or overrides the feed with the category's guide price.
  // One held for review is nobody's yet: a new unit is worth what the others are.
  const fed = productKey ? (await acceptedPrices(ctx.db, [productKey])).get(productKey) : undefined;
  const quote = fed?.row
    ? { cents: fed.cents, source: `feed:${pricedBy(fed.row).source}`, asOf: pricedBy(fed.row).at, components: { retailCents: fed.row.retailCents.toString() } }
    : await plugin.priceOracle(item);
  const floor = plugin.valueFloor ? await plugin.valueFloor(item) : null;
  if (typeof quote.cents !== 'bigint' || quote.cents < 0n) throw new Error(`${plugin.id} oracle returned invalid cents`);
  const effective = floor === null ? quote.cents : maxCents(quote.cents, floor);
  const source = effective === quote.cents ? quote.source : 'value_floor';

  return {
    cents: effective, source, floorCents: floor, storedFloorCents: floor ?? quote.floorCents ?? null, asOf: quote.asOf,
    components: { ...(quote.components ?? {}), oracleCents: quote.cents.toString() },
    fedCents: fed?.row?.retailCents ?? null,
  };
}

/**
 * The products whose feed price is no longer what these quotes were made from. Until the caller's transaction
 * ends no feed can save prices: one that comes after waits, then prices what the caller saved, except in a
 * new pack the job had not listed yet (that one gets the next feed's prices). Call it last, with the pack
 * locked. The reprice job saves prices before it locks any pack, so neither holds what the other is waiting for.
 */
export async function feedPricesMoved(tx: Tx, quotes: ReadonlyArray<{ productKey: string; fedCents: Cents | null }>): Promise<string[]> {
  if (!quotes.length) return [];
  await tx.execute(sql`LOCK TABLE ${schema.productPrices} IN SHARE MODE`);
  const p = schema.productPrices;
  const rows = await tx.select({ productKey: p.productKey, retailCents: p.retailCents }).from(p).where(inArray(p.productKey, [...new Set(quotes.map((q) => q.productKey))]));
  const now = new Map(rows.map((r) => [r.productKey, r.retailCents]));
  return [...new Set(quotes.filter((q) => (now.get(q.productKey) ?? null) !== q.fedCents).map((q) => q.productKey))];
}

/** Save a unit's quote as its value. */
export async function saveQuote(tx: Tx, itemId: string, q: ItemQuote, now: Date): Promise<void> {
  await tx.insert(schema.priceQuotes).values({ itemId, cents: q.cents, floorCents: q.storedFloorCents, source: q.source, asOf: q.asOf, components: q.components });
  await tx
    .update(schema.items)
    .set({ oracleFmvCents: q.cents, oracleFmvSource: q.source, oracleFmvAt: q.asOf, updatedAt: now })
    .where(eq(schema.items.id, itemId));
}

/**
 * Pull a fresh quote from the category oracle, enforce the category floor,
 * store it, and re-solve the odds of any pack holding the item (so its payout stays on target).
 */
export async function refreshItemPrice(ctx: CoreContext, itemId: string): Promise<RefreshedPrice> {
  const row = await getItem(ctx.db, itemId);
  const quote = await quoteItem(ctx, toPluginItem(ctx, row), row.productKey);
  await inTransaction(ctx.db, (tx) => saveQuote(tx, itemId, quote, ctx.now()));

  const packs = await packsContainingItems(ctx.db, [itemId]);
  await resolveOdds(ctx, { type: 'system', name: 'price_refresh' }, packs);
  return { itemId, cents: quote.cents, source: quote.source, floorCents: quote.floorCents, packsChecked: packs };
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
  await joinTransaction(ctx.db, async (tx) => {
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
