import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { chaseChance, ensureSystemAccounts, loadActivePool, nextStockSeq, recordStock, repriceAndRebalance, type CoreContext } from '@rip/core';
import { INSTALLED_CATEGORIES, buildRegistry } from '../src/registry';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';

const handle = createTestDb();
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}, INSTALLED_CATEGORIES.filter((c) => c.id === 'gaming')),
  seedKey: randomBytes(32),
  alerts: { send() {} },
  now: () => new Date(),
};
const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: () => {}, err: () => {} }, 'admin@rip.local');

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
});
afterAll(() => handle.close());

it('catalog:restock brings each console back in its own group, each group at exactly its published chance', async () => {
  await ops['catalog:stock']!(['--category', 'gaming', '--images', 'https://img.example.com/items']);
  // Every product read as in stock: Gaming has nothing else in its packs.
  const keys = await handle.db.selectDistinct({ productKey: schema.items.productKey, retailCents: schema.items.oracleFmvCents }).from(schema.items);
  const now = new Date();
  await handle.db.insert(schema.productPrices).values(keys.map((k) => ({ productKey: k.productKey!, retailCents: k.retailCents!, source: 'store-check:test', asOf: now, priceSource: 'store-check:test', priceAsOf: now })));
  await recordStock(handle.db, keys.map((k) => ({ productKey: k.productKey!, source: 'store-check:test', inStock: true, readAt: now })), await nextStockSeq(handle.db), now);
  await repriceAndRebalance(ctx, { type: 'system', name: 'test' }, { feed: null });
  const [pack] = await handle.db.select().from(schema.packs).where(eq(schema.packs.categoryId, 'gaming')).limit(1);
  const published = { new: pack!.chaseOneInClassic, retro: pack!.chaseRetroOneInClassic };
  const groups = (['new', 'retro'] as const).filter((g) => published[g] !== null);
  expect(groups.length).toBeGreaterThan(0);
  const consoles = (await loadActivePool(handle.db, pack!.id)).filter((p) => p.chaseGroup);
  expect(new Set(consoles.map((c) => c.chaseGroup))).toEqual(new Set(groups));
  expect(consoles.length).toBeGreaterThan(0);

  // As if the catalog had just gained the consoles: the pack has never had them.
  await handle.db.delete(schema.poolEntries).where(and(eq(schema.poolEntries.packId, pack!.id), inArray(schema.poolEntries.itemId, consoles.map((c) => c.itemId))));
  await ops['catalog:restock']!(['--packs', pack!.slug, '--images', 'https://img.example.com/items']);

  const pool = await loadActivePool(handle.db, pack!.id);
  expect(pool.filter((p) => p.chaseGroup).map((p) => `${p.itemId}:${p.chaseGroup}`).length).toBe(consoles.length);
  for (const g of groups) expect(pool.filter((p) => p.chaseGroup === g)).toHaveLength(consoles.filter((c) => c.chaseGroup === g).length);
  for (const group of groups) {
    const { num, den } = chaseChance(pool.map((p) => p.weight), pool.map((p) => p.chaseGroup), group);
    expect(den).toBe(num * BigInt(published[group]!));
  }
  const [after] = await handle.db.select().from(schema.packs).where(eq(schema.packs.id, pack!.id));
  expect(after!.status).toBe('active');
});
