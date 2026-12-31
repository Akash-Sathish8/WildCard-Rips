import { and, eq, inArray, not, sql } from 'drizzle-orm';
import { schema, type Db, type DbOrTx, type Tx } from '@rip/db';
import { inTransaction } from '../context';

/**
 * What stores last said of their stock, for the categories that only have what their stores have (soldOutLeaves). Kept apart
 * from the price: one held, refused or set by hand says nothing here, and never hides a "no".
 */

/** How long a reading that says "in stock" counts: a daily check, and half a day for one that runs late. */
export const STOCK_PROOF_MS = 36 * 60 * 60 * 1000;
/** A reading dated later than this from now is a wrong clock's: an upload of one is refused, and a stored one counts for nothing. */
export const STOCK_AHEAD_MS = 5 * 60 * 1000;

export type StockReading = typeof schema.stockReadings.$inferSelect;
export type NewStockReading = Pick<StockReading, 'productKey' | 'source' | 'inStock' | 'readAt'>;

const iso = (now: Date, ms: number) => sql`${new Date(now.getTime() + ms).toISOString()}::timestamptz`;

/** Read as in stock, recently enough to sell on. */
export const stockProven = (r: Pick<StockReading, 'inStock' | 'readAt'> | undefined, now: Date) =>
  r?.inStock === true && r.readAt.getTime() > now.getTime() - STOCK_PROOF_MS && r.readAt.getTime() <= now.getTime() + STOCK_AHEAD_MS;

/** The next number: what is read after it was taken is newer than all that was noted before. */
export async function nextStockSeq(db: DbOrTx): Promise<bigint> {
  const [row] = await db.execute<{ seq: string }>(sql`SELECT nextval('stock_seq')::text AS seq`);
  return BigInt(row!.seq);
}

/**
 * Note what was read. The highest `seq` wins, and of two the same, the "no": so "in stock" only undoes a "sold out" noted
 * before its store check began. No clock decides it.
 *
 * Nothing waits for a purchase, nor a purchase for this. A purchase asks once more after its last wait and before its draw
 * (purchase.ts), in a statement of its own, so it sees every reading committed by then. A sale already past that look may
 * finish just after a "no" arrives; every later one is refused.
 */
export const recordStock = (db: Db, readings: readonly NewStockReading[], seq: bigint, now: Date): Promise<void> => inTransaction(db, (tx) => recordStockWithin(tx, readings, seq, now));

/** The same in the caller's transaction. */
export async function recordStockWithin(tx: Tx, readings: readonly NewStockReading[], seq: bigint, now: Date): Promise<void> {
  const s = schema.stockReadings;
  const byKey = new Map<string, NewStockReading>();
  for (const r of readings) if (!r.inStock || !byKey.has(r.productKey)) byKey.set(r.productKey, r);
  // In one order, so two writers never wait for each other.
  const rows = [...byKey.values()]
    .sort((a, b) => (a.productKey < b.productKey ? -1 : 1))
    .map(({ productKey, source, inStock, readAt }) => ({ productKey, source, inStock, seq, readAt: readAt > now ? now : readAt, updatedAt: now }));
  for (let i = 0; i < rows.length; i += 500) {
    await tx
      .insert(s)
      .values(rows.slice(i, i + 500))
      .onConflictDoUpdate({
        target: s.productKey,
        set: { source: sql`excluded.source`, inStock: sql`excluded.in_stock`, seq: sql`excluded.seq`, readAt: sql`excluded.read_at`, updatedAt: sql`excluded.updated_at` },
        setWhere: sql`excluded.seq > ${s.seq} OR (excluded.seq = ${s.seq} AND NOT excluded.in_stock)`,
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
