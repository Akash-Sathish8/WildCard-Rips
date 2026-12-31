import { and, desc, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import { inTransaction, type CoreContext, type DbOrTx } from '../context';
import { enabledCategoriesFor } from '../compliance/regions';
import { DomainError } from '../errors';
import { itemCard, productKeyOf } from '../views/views';

/**
 * The want list: products a player marked to find again. Kept by product, not by stock unit or
 * price, so a reprice, a restock or another pack with the same product still shows the mark.
 * It is a bookmark and nothing else: no odds, draw or price reads it.
 */
export const WANT_LIST_MAX = 500;
/** Keys in one change: the web sends a browser's saves in lots of this many when they join an account. */
export const WANT_CHANGE_MAX = 100;
export const WANT_KEY_MAX = 400;

/** A product key as the web writes it: JSON of [category, title, subtitle, badges], in that exact form. */
export function isProductKey(key: string): boolean {
  if (key.length > WANT_KEY_MAX) return false;
  try {
    const v: unknown = JSON.parse(key);
    if (!Array.isArray(v) || v.length !== 4) return false;
    const [category, title, subtitle, badges] = v as unknown[];
    const words = (x: unknown): x is string => typeof x === 'string';
    return words(category) && category !== '' && words(title) && title !== '' && words(subtitle) && Array.isArray(badges) && badges.every(words) && JSON.stringify(v) === key;
  } catch {
    return false;
  }
}

async function keysOf(db: DbOrTx, userId: string): Promise<string[]> {
  const w = schema.wantedProducts;
  const rows = await db.select({ key: w.productKey }).from(w).where(eq(w.userId, userId)).orderBy(desc(w.createdAt), w.productKey);
  return rows.map((r) => r.key);
}

export interface WantList {
  /** Newest first. */
  keys: string[];
  /** Packs on sale (or paused) this player can see that hold any of them, and how many: `{ [packId]: products }`. */
  packs: Record<string, number>;
}

interface Viewer {
  userId: string;
  /** Where the request comes from (null: unknown), as the shelves are filtered. */
  region: string | null;
}

/** How many of these products each active or paused pack holds. A product with several units, or at two values, counts once. */
async function packsHolding(ctx: CoreContext, viewer: Viewer, keys: readonly string[]): Promise<Record<string, number>> {
  if (keys.length === 0) return {};
  // A hidden category's packs don't exist for this player: not their ids, not their counts.
  const visible = (await enabledCategoriesFor(ctx, viewer.region, viewer.userId)).map((c) => c.id);
  if (visible.length === 0) return {};
  const wanted = new Set(keys);
  const titles = [...new Set(keys.map((k) => (JSON.parse(k) as [string, string])[1]))];
  const { poolEntries: pe, items: i, packs: p } = schema;
  const rows = await ctx.db
    .select({ packId: pe.packId, weight: pe.weight, id: i.id, categoryId: i.categoryId, title: i.title, attributes: i.attributes, photos: i.photos, photoCredit: i.photoCredit, fmvCents: i.fmvCents })
    .from(pe)
    .innerJoin(i, eq(i.id, pe.itemId))
    .innerJoin(p, eq(p.id, pe.packId))
    .where(and(eq(pe.status, 'active'), inArray(p.status, ['active', 'paused']), inArray(p.categoryId, visible), inArray(i.title, titles)));
  const held = new Map<string, Set<string>>();
  for (const { packId, weight, ...item } of rows) {
    if (weight <= 0) continue;
    const key = productKeyOf(itemCard(ctx, item));
    if (!wanted.has(key)) continue;
    const had = held.get(packId);
    if (had) had.add(key);
    else held.set(packId, new Set([key]));
  }
  return Object.fromEntries([...held].map(([id, set]) => [id, set.size]));
}

export async function getWants(ctx: CoreContext, viewer: Viewer): Promise<WantList> {
  const keys = await keysOf(ctx.db, viewer.userId);
  return { keys, packs: await packsHolding(ctx, viewer, keys) };
}

/**
 * Add and remove in one step; saying the same thing twice changes nothing. Past WANT_LIST_MAX the
 * rest of `add` is left out: the answer is the list as it now stands, so the caller can see that.
 */
export async function changeWants(ctx: CoreContext, viewer: Viewer, change: { add?: readonly string[]; remove?: readonly string[] }): Promise<WantList> {
  const { userId } = viewer;
  const add = [...new Set(change.add ?? [])];
  const remove = [...new Set(change.remove ?? [])];
  if (![...add, ...remove].every(isProductKey)) throw new DomainError('VALIDATION', 'Not a product');
  const w = schema.wantedProducts;
  const keys = await inTransaction(ctx.db, async (tx) => {
    // One change at a time per player (the limit counts rows), and none for an account being deleted.
    // NO KEY UPDATE: a purchase or deposit that only refers to the user doesn't wait for it.
    const [user] = await tx.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, userId)).for('no key update');
    if (!user || user.deletedAt) throw new DomainError('NOT_FOUND', 'Account not found');
    if (remove.length > 0) await tx.delete(w).where(and(eq(w.userId, userId), inArray(w.productKey, remove)));
    if (add.length > 0) {
      const had = new Set(await keysOf(tx, userId));
      const fresh = add.filter((k) => !had.has(k)).slice(0, Math.max(0, WANT_LIST_MAX - had.size));
      if (fresh.length > 0) await tx.insert(w).values(fresh.map((productKey) => ({ userId, productKey, createdAt: ctx.now() })));
    }
    return keysOf(tx, userId);
  });
  return { keys, packs: await packsHolding(ctx, viewer, keys) };
}
