import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { runtimeOf, schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, feedPricesMoved, inTransaction, loadActivePool, repriceAndRebalance, type Actor, type CoreContext, type FeedRow, type Tx } from '@rip/core';
import { INSTALLED_CATEGORIES, buildRegistry, type InstalledCategory } from '../src/registry';
import { makeOps } from '../src/ops/commands';
import { restockCatalogPacks, stockCatalogPacks } from '../src/stock';
import type { Env } from '../src/env';

// The price feed saving new prices while a pack is being stocked or restocked.
const tech = INSTALLED_CATEGORIES.find((c) => c.id === 'tech')!;
/** Runs before each product is authenticated, with how many were before it. */
let onAuth: (n: number) => Promise<void> = async () => {};
let auths = 0;
const watched: InstalledCategory = {
  ...tech,
  plugin: (env) => {
    const p = tech.plugin(env)!;
    return Object.assign(Object.create(p) as typeof p, { authenticate: async (i: Parameters<typeof p.authenticate>[0]) => { await onAuth(auths++); return p.authenticate(i); } });
  },
  async catalog() {
    const c = await tech.catalog!();
    const spec = c.packs[0]!;
    return { ...c, packs: [spec], pools: { [spec.pool]: c.pools[spec.pool]! } };
  },
};
vi.mock('../src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/catalog')>();
  const loadCatalogs: typeof real.loadCatalogs = (registry, _, want) => real.loadCatalogs(registry, [watched], want);
  return { ...real, loadCatalogs };
});

const handle = createTestDb();
const { db } = handle;
const ctx: CoreContext = { db, registry: buildRegistry({ SPOT_PRICES: 'off' }, [watched]), seedKey: randomBytes(32), alerts: { send() {} }, now: () => new Date() };
const out: string[] = [];
const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...l) => void out.push(l.join(' ')), err: () => {} }, 'admin@rip.local');
const images = ['--images', 'https://img.example.com/items'];
const system: Actor = { type: 'system', name: 'test' };

beforeEach(async () => {
  await truncateAll();
  await ensureSystemAccounts(db);
  await db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
  onAuth = async () => {};
  auths = 0;
  out.length = 0;
});
afterAll(() => handle.close());

const products = async () => {
  const c = await watched.catalog!();
  return c.pools[c.packs[0]!.pool]!;
};
/** The daily reprice: every product at its catalog value, but `moved` 10% dearer (and a dollar for each `step`). */
const reprice = async (moved: readonly string[], step = 0) => {
  const rows: FeedRow[] = (await products()).map((p) => ({ productKey: p.key, retailCents: moved.includes(p.key) ? dearer(p.valueCents) + BigInt(step) * 100n : p.valueCents, costCents: null, inStock: true, source: 'test', asOf: new Date() }));
  const r = await repriceAndRebalance(ctx, system, { feed: { name: 'test', rows } });
  expect(r.aborted).toBeNull();
  return r;
};
const dearer = (cents: bigint) => ((cents * 11n) / 1000n + 1n) * 100n;
const count = async (table: string) => Number((await db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM ${sql.identifier(table)}`))[0]!.n);
const booked = async () => ({ items: await count('items'), postings: await count('ledger_transactions'), packs: await count('packs'), entries: await count('pool_entries'), quotes: await count('price_quotes') });
const pooled = async (packId: string, key: string) => (await db.select({ cents: schema.items.fmvCents }).from(schema.poolEntries).innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId)).where(and(eq(schema.poolEntries.packId, packId), eq(schema.items.productKey, key)))).map((r) => r.cents);
/** On sale, and re-solving on today's prices changes nothing. */
async function expectSettled(packId: string) {
  const odds = async () => (await loadActivePool(db, packId)).map((p) => [p.itemId, p.fmvCents, p.weight, p.weightSteady, p.weightWild]).sort();
  const was = await odds();
  const r = await repriceAndRebalance(ctx, system, { feed: null, packIds: [packId] });
  expect(r.packs[0]).toMatchObject({ statusAfter: 'active', weightsChanged: 0, pricesChanged: 0 });
  expect(await odds()).toEqual(was);
}
/** A stocked pack that has never had its catalog's first two products. */
async function missingTwo() {
  await ops['catalog:stock']!(images);
  const [pack] = await db.select().from(schema.packs);
  const keys = (await products()).slice(0, 2).map((p) => p.key);
  const gone = await db.select({ id: schema.poolEntries.id }).from(schema.poolEntries).innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId)).where(inArray(schema.items.productKey, keys));
  await db.delete(schema.poolEntries).where(inArray(schema.poolEntries.id, gone.map((g) => g.id)));
  await reprice([]);
  auths = 0;
  out.length = 0;
  return { pack: pack!, keys };
}
/** Waits until a statement is held up by a lock on the price table. */
async function heldUp() {
  await vi.waitFor(async () => expect(Number((await db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM pg_locks WHERE NOT granted AND relation = 'product_prices'::regclass`))[0]!.n)).toBe(1), { timeout: 5000 });
}

/** A transaction that has done `work` and stays open until `release`. */
async function holding(work: (tx: Tx) => Promise<unknown>) {
  let release!: () => void;
  const until = new Promise<void>((r) => (release = r));
  let saved!: Promise<void>;
  await new Promise<void>((ready, failed) => {
    saved = inTransaction(db, async (tx) => { await work(tx); ready(); await until; });
    saved.catch(failed);
  });
  return { release, saved };
}

it('a restock takes the price the feed saved while it was being prepared', async () => {
  const { pack, keys } = await missingTwo();
  onAuth = async (n) => { if (n === 1) await reprice([keys[0]!]); };
  await ops['catalog:restock']!(['--packs', pack.slug, ...images]);
  const [first] = await products();
  expect(await pooled(pack.id, keys[0]!)).toEqual([dearer(first!.valueCents)]);
  expect(out.join('\n')).toContain('preparing it again');
  expect(auths).toBe(4);
  await expectSettled(pack.id);
});

it('a restock leaves only what the pack really offered in its odds history', async () => {
  const { pack, keys } = await missingTwo();
  const history = () => db.select().from(schema.packOddsRevisions).where(eq(schema.packOddsRevisions.packId, pack.id)).orderBy(schema.packOddsRevisions.revision);
  const before = await history();
  await restockCatalogPacks(ctx, system, { ...opts, slugs: [pack.slug] });
  const added = (await history()).slice(before.length);
  expect(added.map((r) => [r.cause, r.status])).toEqual([['pack.rebalanced', 'active']]);
  const weights = new Map((await loadActivePool(db, pack.id)).map((p) => [p.itemId, p.weight]));
  expect(new Map(added[0]!.entries.map((e) => [e.itemId, e.weight]))).toEqual(weights);
  for (const key of keys) expect(await pooled(pack.id, key)).toHaveLength(1);
  expect(await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, pack.id), eq(schema.auditLog.action, 'pack.auto_paused')))).toEqual([]);
});

it('a restock the feed keeps overtaking gives up after three tries with nothing saved', async () => {
  const { pack, keys } = await missingTwo();
  let step = 0;
  onAuth = async (n) => { if (n % 2 === 1) await reprice([keys[0]!], ++step); };
  const before = await booked();
  await expect(ops['catalog:restock']!(['--packs', pack.slug, ...images])).rejects.toThrow(/3 times in a row .*Nothing was saved/);
  expect(auths).toBe(6);
  // Only the feed's own price changes were saved: no unit, posting or pool entry.
  const { quotes: _, ...after } = await booked();
  expect(before).toMatchObject(after);
  expect((await db.select().from(schema.packs))[0]!.status).toBe('active');
});

it('first-time stocking takes the price the feed saved while it was being prepared', async () => {
  const [first] = await products();
  onAuth = async (n) => { if (n === 1) await reprice([first!.key]); };
  await ops['catalog:stock']!(images);
  const [pack] = await db.select().from(schema.packs);
  expect(new Set(await pooled(pack!.id, first!.key))).toEqual(new Set([dearer(first!.valueCents)]));
  const n = (await loadActivePool(db, pack!.id)).length;
  expect(await booked()).toEqual({ items: n, postings: n, packs: 1, entries: n, quotes: n });
  await expectSettled(pack!.id);
});

it('after the check the feed waits for the stocking to be saved, for a product it never quoted too', async () => {
  const [first] = await products();
  const price = async () => (await db.select().from(schema.productPrices).where(eq(schema.productPrices.productKey, first!.key)))[0]?.retailCents;
  const { release, saved } = await holding(async (tx) => expect(await feedPricesMoved(tx, [{ productKey: first!.key, fedCents: null }])).toEqual([]));
  const feed = reprice([]);
  try {
    await heldUp();
    expect(await price()).toBeUndefined();
  } finally {
    release();
  }
  await Promise.all([saved, feed]);
  expect(await price()).toBe(first!.valueCents);
});

/** A feed that has listed the packs and saved nothing yet, until `release`. */
async function listedPacks(moved: readonly string[]) {
  const runtime = runtimeOf(db);
  const real = runtime.transaction.bind(runtime);
  let release!: () => void;
  const until = new Promise<void>((r) => (release = r));
  let feed!: Promise<unknown>;
  await new Promise<void>((listed, failed) => {
    // Its first transaction saves the prices.
    vi.spyOn(runtime, 'transaction').mockImplementationOnce(async (fn) => { listed(); await until; return real(fn); });
    feed = reprice(moved);
    feed.catch(failed);
  });
  return { release, feed };
}
const opts = { imageBaseUrl: images[1], hidePlaceholderCredit: false, log: () => {} };

it.each(['stocked', 'restocked'])('a pack %s while the feed is between listing the packs and saving its prices waits, then has them', async (how) => {
  const [first] = await products();
  const slug = how === 'restocked' ? (await missingTwo()).pack.slug : null;
  const before = await booked();
  const { release, feed } = await listedPacks([first!.key]);
  const stocking = slug ? restockCatalogPacks(ctx, system, { ...opts, slugs: [slug] }) : stockCatalogPacks(ctx, system, opts);
  try {
    await Promise.race([stocking, new Promise((r) => setTimeout(r, 1500))]);
    expect(await booked()).toEqual(before);
  } finally {
    release();
  }
  await Promise.all([feed, stocking]);
  const [pack] = await db.select().from(schema.packs);
  expect(new Set(await pooled(pack!.id, first!.key))).toEqual(new Set([dearer(first!.valueCents)]));
  await expectSettled(pack!.id);
});

it('a pack is stocked without a product whose price is held for review', async () => {
  const [first] = await products();
  const now = new Date();
  await db.insert(schema.productPrices).values({ productKey: first!.key, retailCents: first!.valueCents, inStock: true, source: 'test', asOf: now, priceSource: 'test', priceAsOf: now, heldCents: first!.valueCents * 3n, heldAsOf: now });
  const lines: string[] = [];
  const report = await stockCatalogPacks(ctx, system, { ...opts, log: (l) => void lines.push(l) });
  const [pack] = await db.select().from(schema.packs);
  // It says how many are on sale, and which are not.
  const onSale = (await loadActivePool(db, pack!.id)).length;
  expect(report.created[0]!.units).toBe(onSale);
  expect(lines.join('\n')).toMatch(new RegExp(`${onSale} items[^]*left out until priced or reviewed: ${first!.key} \\(held\\)`));
  expect(pack!.status).toBe('active');
  const entries = await db.select({ key: schema.items.productKey, status: schema.poolEntries.status }).from(schema.poolEntries).innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId));
  expect(new Set(entries.filter((e) => e.status === 'removed').map((e) => e.key))).toEqual(new Set([first!.key]));
  await expectSettled(pack!.id);
});
