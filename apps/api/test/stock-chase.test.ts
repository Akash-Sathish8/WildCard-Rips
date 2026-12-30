import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { chaseChance, ensureSystemAccounts, loadActivePool, type CoreContext } from '@rip/core';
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

it('catalog:restock brings a console back as a console, at exactly the published chance', async () => {
  await ops['catalog:stock']!(['--images', 'https://img.example.com/items']);
  const [pack] = await handle.db.select().from(schema.packs).where(eq(schema.packs.categoryId, 'gaming')).limit(1);
  const oneIn = BigInt(pack!.chaseOneInClassic!);
  const consoles = (await loadActivePool(handle.db, pack!.id)).filter((p) => p.chase);
  expect(consoles.length).toBeGreaterThan(0);

  // As if the catalog had just gained the consoles: the pack has never had them.
  await handle.db.delete(schema.poolEntries).where(and(eq(schema.poolEntries.packId, pack!.id), inArray(schema.poolEntries.itemId, consoles.map((c) => c.itemId))));
  await ops['catalog:restock']!(['--packs', pack!.slug, '--images', 'https://img.example.com/items']);

  const pool = await loadActivePool(handle.db, pack!.id);
  expect(pool.filter((p) => p.chase)).toHaveLength(consoles.length);
  const { num, den } = chaseChance(pool.map((p) => p.weight), pool.map((p) => p.chase));
  expect(den).toBe(num * oneIn);
  const [after] = await handle.db.select().from(schema.packs).where(eq(schema.packs.id, pack!.id));
  expect(after!.status).toBe('active');
});
