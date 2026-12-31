import { and, eq, inArray, not, sql } from 'drizzle-orm';
import { schema, type Db, type DbOrTx, type Tx } from '@rip/db';
import { inTransaction } from '../context';

/**
 * What stores last said of their stock, for the categories that only have what their stores have (soldOutLeaves). Kept apart
 * from the price: one held, refused or set by hand says nothing here, and never hides a "no".
 */

/** How long a reading that says "in stock" counts: a daily check, and half a day for one that runs late. */
export const STOCK_PROOF_MS = 36 * 60 * 60 * 1000;
/** A reading dated later than this from now is a wrong clock's: it is not taken, and a stored one counts for nothing. */
export const STOCK_AHEAD_MS = 5 * 60 * 1000;

export type StockReading = typeof schema.stockReadings.$inferSelect;
export type NewStockReading = Pick<StockReading, 'productKey' | 'source' | 'inStock' | 'readAt'>;

const iso = (now: Date, ms: number) => sql`${new Date(now.getTime() + ms).toISOString()}::timestamptz`;

/** Read as in stock, recently enough to sell on. */
export const stockProven = (r: Pick<StockReading, 'inStock' | 'readAt'> | undefined, now: Date) =>
  r?.inStock === true && r.readAt.getTime() > now.getTime() - STOCK_PROOF_MS && r.readAt.getTime() <= now.getTime() + STOCK_AHEAD_MS;

/**
 * Note what was read. The newest reading wins, by when it was read; of two as new, the "no".
 *
 * Nothing waits for a purchase, nor a purchase for this. A purchase asks once more after its last wait and before its draw
 * (purchase.ts), in a statement of its own, so it sees every reading committed by then. A sale already past that look may
 * finish just after a "no" arrives; every later one is refused.
 */
export const recordStock = (db: Db, readings: readonly NewStockReading[], now: Date): Promise<void> => inTransaction(db, (tx) => recordStockWithin(tx, readings, now));

/** The same in the caller's transaction. `now`: the one time the caller judged these readings by. */
export async function recordStockWithin(tx: Tx, readings: readonly NewStockReading[], now: Date): Promise<void> {
  const s = schema.stockReadings;
  const newest = new Map<string, NewStockReading>();
  for (const r of readings) {
    if (r.readAt.getTime() > now.getTime() + STOCK_AHEAD_MS) {
      if (r.inStock) continue;
      throw new Error(`"${r.productKey}" was read as sold out at ${r.readAt.toISOString()}, which is still to come. No reading was noted.`);
    }
    // One a little ahead is from now: stored as it says, it would beat a "no" read after it.
    const readAt = r.readAt > now ? now : r.readAt;
    const other = newest.get(r.productKey);
    if (!other || readAt > other.readAt || (readAt.getTime() === other.readAt.getTime() && !r.inStock)) newest.set(r.productKey, { ...r, readAt });
  }
  // In one order, so two writers never wait for each other.
  const rows = [...newest.values()].sort((a, b) => (a.productKey < b.productKey ? -1 : 1)).map(({ productKey, source, inStock, readAt }) => ({ productKey, source, inStock, readAt, updatedAt: now }));
  for (let i = 0; i < rows.length; i += 500) {
    await tx
      .insert(s)
      .values(rows.slice(i, i + 500))
      .onConflictDoUpdate({
        target: s.productKey,
        set: { source: sql`excluded.source`, inStock: sql`excluded.in_stock`, readAt: sql`excluded.read_at`, updatedAt: sql`excluded.updated_at` },
        // One stored in the future (our clock was set back since) keeps no "no" out, and nothing at all once it counts for nothing.
        setWhere: sql`excluded.read_at > ${s.readAt} OR (NOT excluded.in_stock AND (excluded.read_at = ${s.readAt} OR ${s.readAt} > ${iso(now, 0)})) OR ${s.readAt} > ${iso(now, STOCK_AHEAD_MS)}`,
      });
  }
}

/** The last reading of each of these products. */
export async function stockReadings(db: DbOrTx, keys: readonly string[]): Promise<Map<string, StockReading>> {
  if (!keys.length) return new Map();
  const rows = await db.select().from(schema.stockReadings).where(inArray(schema.stockReadings.productKey, [...keys]));
  return new Map(rows.map((r) => [r.productKey, r]));
}

/** The active products of these packs without such a reading (stockProven), as stored now: what a purchase asks inside the pack's lock. */
export async function unprovenStock(db: DbOrTx, packIds: readonly string[], now: Date): Promise<Array<{ packId: string; productKey: string | null }>> {
  if (!packIds.length) return [];
  const { stockReadings: s, items: i, poolEntries: e } = schema;
  const proven = sql`coalesce(${s.inStock} AND ${s.readAt} > ${iso(now, -STOCK_PROOF_MS)} AND ${s.readAt} <= ${iso(now, STOCK_AHEAD_MS)}, false)`;
  return db
    .selectDistinct({ packId: e.packId, productKey: i.productKey })
    .from(e)
    .innerJoin(i, eq(i.id, e.itemId))
    .leftJoin(s, eq(s.productKey, i.productKey))
    .where(and(inArray(e.packId, [...packIds]), eq(e.status, 'active'), not(proven)));
}
