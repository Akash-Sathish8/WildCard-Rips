import { and, eq, inArray, isNull, like, not, sql } from 'drizzle-orm';
import { schema, type DbOrTx } from '@rip/db';
import { ceilToDollar, type Cents } from '../money';

/** A price may move at most this much (in bps of the last accepted one) in one run without review. */
export const MAX_MOVE_BPS = 5_000;

export function movedTooFar(from: Cents, to: Cents): boolean {
  if (from <= 0n) return false;
  const diff = to > from ? to - from : from - to;
  return diff * 10_000n > from * BigInt(MAX_MOVE_BPS);
}

/** Read from a store by the evening check. Its "-fixed" products aren't read: a person checks them. */
export const isStoreReading = (source: string) => source.startsWith('store-check:') && !source.endsWith('-fixed');

/** A store-check reading this much older than the last time its store was read is not trusted (tooOld). */
export const STORE_CHECK_STALE_MS = 3 * 24 * 60 * 60 * 1000;

/** How long a reading that says "in stock" counts, where the category only has what its stores have (soldOutLeaves): a daily check, and half a day for one that runs late. */
export const STOCK_PROOF_MS = 36 * 60 * 60 * 1000;

/** Read as in stock, recently enough to sell on. */
export const stockProven = (row: Pick<StoredPrice, 'inStock' | 'asOf'> | undefined, now: Date) => row?.inStock === true && now.getTime() - row.asOf.getTime() < STOCK_PROOF_MS;

/** The active products of these packs without such a reading (stockProven), as stored now: what a purchase asks inside the pack's lock. */
export async function unprovenStock(db: DbOrTx, packIds: readonly string[], now: Date): Promise<Array<{ packId: string; productKey: string | null }>> {
  if (!packIds.length) return [];
  const { productPrices: p, items: i, poolEntries: e } = schema;
  const proven = sql`coalesce(${p.inStock} and ${p.asOf} > ${new Date(now.getTime() - STOCK_PROOF_MS).toISOString()}::timestamptz, false)`;
  return db
    .selectDistinct({ packId: e.packId, productKey: i.productKey })
    .from(e)
    .innerJoin(i, eq(i.id, e.itemId))
    .leftJoin(p, eq(p.productKey, i.productKey))
    .where(and(inArray(e.packId, [...packIds]), eq(e.status, 'active'), not(proven)));
}

/** A store, and when enough of it was read to say what is missing. */
export interface StoreRead {
  store: string;
  at: Date;
}

/** Each store's last such reading: the upload notes it on its claim (apps/api/src/stock-check.ts). */
async function lastReads(db: DbOrTx): Promise<StoreRead[]> {
  const r = schema.jobRuns;
  const at = sql<string>`max(${r.report} ->> 'readAt')`;
  const rows = await db.select({ store: sql<string>`split_part(${r.job}, ':', 2)`, at }).from(r).where(and(like(r.job, 'store_check:%'), sql`${r.report} ->> 'readAt' IS NOT NULL`)).groupBy(sql`1`);
  return rows.map((x) => ({ store: x.store, at: new Date(x.at) }));
}

export type StoredPrice = typeof schema.productPrices.$inferSelect;

/**
 * Who set a product's price and when. The previous version of the API writes only the stock's columns, and
 * stored prices it held for review too: `accepted` is a price this one stored, and it only stores those.
 */
export const pricedBy = (p: Pick<StoredPrice, 'asOf' | 'source' | 'priceAsOf' | 'priceSource' | 'regularCents'>) =>
  p.priceAsOf && p.priceAsOf >= p.asOf ? { at: p.priceAsOf, source: p.priceSource ?? p.source, regular: p.regularCents, accepted: true } : { at: p.asOf, source: p.source, regular: null, accepted: false };

export interface AcceptedPrice {
  /** The last accepted price, in whole dollars: what every unit is worth, in every pack. */
  cents: Cents;
  /** A price over the limit, waiting for a person: the product is out of its packs until then. */
  held: Cents | null;
  /**
   * Its row is the previous version's, which kept no regular price: a rise may be the end of a sale. So nothing
   * takes it out of the packs it is in, or moves it there, before it is read again. Not one already out as held.
   */
  old?: boolean;
  /**
   * Its store was read 3 days or more after we last read it there: it is out of every pack until it is read again.
   * A store nobody could read since makes nothing too old: old prices beat empty packs.
   */
  tooOld?: boolean;
  /** A full feed left it out, and no price was accepted since: it is out of every pack until one is. */
  omitted?: boolean;
  /** Its product_prices row, if it has one. */
  row?: StoredPrice;
}

/**
 * The one price of each product (all we hold a price for, or these). A row the previous version wrote may be a
 * price it held: that is judged here, by what the product is worth in its packs. So is one without a row.
 * `reading`: a store being read now, not noted yet.
 */
export async function acceptedPrices(db: DbOrTx, keys?: readonly string[], reading?: StoreRead): Promise<Map<string, AcceptedPrice>> {
  const { productPrices: p, items: i, poolEntries: e, packs } = schema;
  const out = new Map<string, AcceptedPrice>();
  if (keys && !keys.length) return out;
  const rows = new Map((await db.select().from(p).where(keys && inArray(p.productKey, [...keys]))).map((r) => [r.productKey, r]));
  const reads = new Map([...(rows.size ? await lastReads(db) : []), ...(reading ? [reading] : [])].map((x) => [`store-check:${x.store}`, x.at.getTime()]));
  const tooOld = (row: StoredPrice) => {
    const { at, source } = pricedBy(row);
    // One held for review was read all the same.
    return (reads.get(source) ?? 0) - Math.max(at.getTime(), row.heldAsOf?.getTime() ?? 0) >= STORE_CHECK_STALE_MS;
  };
  const state = (row: StoredPrice) => ({ row, tooOld: tooOld(row), omitted: row.omittedAt !== null });
  for (const [key, row] of rows) if (pricedBy(row).accepted) out.set(key, { cents: ceilToDollar(row.retailCents), held: row.heldCents, ...state(row) });
  const unsure = [...(keys ?? rows.keys())].filter((k) => !out.has(k));
  // What its units are worth, by where they are: on sale, else in a pack, else last out as held, else anywhere.
  // One with a price of its own (an override) says nothing of the product's.
  const rank = sql<number>`min(CASE WHEN ${e.status} = 'active' AND ${packs.status} = 'active' THEN 0 WHEN ${e.status} = 'active' THEN 1 WHEN ${e.removedReason} = 'held' THEN 2 ELSE 3 END)::int`;
  const units = unsure.length
    ? await db
        .select({ key: i.productKey, cents: i.oracleFmvCents, rank })
        .from(i)
        .leftJoin(e, eq(e.itemId, i.id))
        .leftJoin(packs, eq(packs.id, e.packId))
        .where(and(inArray(i.productKey, unsure), eq(i.status, 'available'), isNull(i.fmvOverrideCents), sql`${i.oracleFmvCents} > 0`))
        .groupBy(i.id)
    : [];
  const unitsOf = new Map<string, typeof units>();
  for (const u of units) unitsOf.set(u.key!, [...(unitsOf.get(u.key!) ?? []), u]);
  for (const key of unsure) {
    const row = rows.get(key);
    const stored = row && ceilToDollar(row.retailCents);
    const own = unitsOf.get(key) ?? [];
    const best = Math.min(...own.map((u) => u.rank));
    const counts = new Map<Cents, number>();
    for (const u of own) if (u.rank === best) counts.set(u.cents!, (counts.get(u.cents!) ?? 0) + 1);
    // The value most of them have; of two as common, the one nearer the stored price, then the lower.
    const off = (c: Cents) => (stored === undefined ? 0n : c > stored ? c - stored : stored - c);
    const unit = [...counts].sort(([a, n], [b, m]) => m - n || Number(off(a) - off(b)) || Number(a - b))[0]?.[0];
    if (stored === undefined) {
      if (unit !== undefined) out.set(key, { cents: unit, held: null });
      continue;
    }
    const old = best !== 2;
    if (unit !== undefined && movedTooFar(unit, stored)) out.set(key, { cents: unit, held: row!.retailCents, old, ...state(row!) });
    else out.set(key, { cents: stored, held: row!.heldCents, old, ...state(row!) });
  }
  return out;
}
