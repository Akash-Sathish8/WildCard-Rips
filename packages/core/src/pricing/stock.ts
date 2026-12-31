import { and, eq, inArray, not, sql } from 'drizzle-orm';
import { schema, type Db, type DbOrTx, type Tx } from '@rip/db';
import { inTransaction } from '../context';

/**
 * What stores last said of their stock, for the categories that only have what their stores have (soldOutLeaves). Kept apart
 * from the price: one held, refused or set by hand says nothing here, and never hides a "no".
 */

/** How long a reading that says "in stock" counts: a daily check, and half a day for one that runs late. */
export const STOCK_PROOF_MS = 36 * 60 * 60 * 1000;
/** A reading dated later than this from now is a wrong clock's: it is refused, and a stored one counts for nothing. */
export const STOCK_AHEAD_MS = 5 * 60 * 1000;

export type StockReading = typeof schema.stockReadings.$inferSelect;
export type NewStockReading = Pick<StockReading, 'productKey' | 'source' | 'inStock' | 'readAt'>;

const iso = (now: Date, ms: number) => sql`${new Date(now.getTime() + ms).toISOString()}::timestamptz`;

/** Read as in stock, recently enough to sell on. */
export const stockProven = (r: Pick<StockReading, 'inStock' | 'readAt'> | undefined, now: Date) =>
  r?.inStock === true && r.readAt.getTime() > now.getTime() - STOCK_PROOF_MS && r.readAt.getTime() <= now.getTime() + STOCK_AHEAD_MS;

/**
 * Purchases and new readings take turns: a purchase holds this (shared, so buyers don't wait for each other) from its last
 * look at the stock until it commits, and what a store says is written holding it alone. So a "no" comes before that look, or
 * after the sale. Whoever writes must lock no pack, cash or ledger row after it: a purchase already has its own.
 */
const TURN = sql`hashtextextended('stock_readings', 0)`;
/** Before a purchase's last look at the stock (unprovenStock, in a statement of its own after this). */
export const holdStock = async (tx: Tx): Promise<void> => void (await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(${TURN})`));

/** Note what was read. The newest reading wins, by when it was read; of two as new, the "no". */
export const recordStock = (db: Db, readings: readonly NewStockReading[], now: Date): Promise<void> => inTransaction(db, (tx) => recordStockWithin(tx, readings, now));

/** The same in the caller's transaction, which must do nothing else after it. */
export async function recordStockWithin(tx: Tx, readings: readonly NewStockReading[], now: Date): Promise<void> {
  const s = schema.stockReadings;
  const newest = new Map<string, NewStockReading>();
  for (const r of readings) {
    if (r.readAt.getTime() > now.getTime() + STOCK_AHEAD_MS) continue;
    const other = newest.get(r.productKey);
    if (!other || r.readAt > other.readAt || (r.readAt.getTime() === other.readAt.getTime() && !r.inStock)) newest.set(r.productKey, r);
  }
  if (!newest.size) return;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${TURN})`);
  const rows = [...newest.values()].map(({ productKey, source, inStock, readAt }) => ({ productKey, source, inStock, readAt, updatedAt: now }));
  for (let i = 0; i < rows.length; i += 500) {
    await tx
      .insert(s)
      .values(rows.slice(i, i + 500))
      .onConflictDoUpdate({
        target: s.productKey,
        set: { source: sql`excluded.source`, inStock: sql`excluded.in_stock`, readAt: sql`excluded.read_at`, updatedAt: sql`excluded.updated_at` },
        setWhere: sql`excluded.read_at > ${s.readAt} OR (excluded.read_at = ${s.readAt} AND NOT excluded.in_stock) OR ${s.readAt} > ${iso(now, STOCK_AHEAD_MS)}`,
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
