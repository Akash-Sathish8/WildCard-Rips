import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type CoreContext } from '@rip/core';
import { buildRegistry } from '../src/registry';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';

// The first product of each $5 pool becomes a chase product, so a reused draft unit has a chase flag to keep.
vi.mock('../src/joker', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/joker')>();
  return {
    ...m,
    jokerCatalogs: (base: Parameters<typeof m.jokerCatalogs>[0]) => m.jokerCatalogs(base).map((c) => ({
      ...c,
      pools: Object.fromEntries(Object.entries(c.pools).map(([k, pool]) => [k, pool.map((p, i) => (i === 0 ? Object.assign(Object.create(Object.getPrototypeOf(p) as object) as typeof p, p, { chase: 'new' as const }) : p))])),
    })),
  };
});

const handle = createTestDb();
const ctx: CoreContext = { db: handle.db, registry: buildRegistry({ SPOT_PRICES: 'off' }), seedKey: randomBytes(32), alerts: { send() {} }, now: () => new Date() };
const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: () => {}, err: () => {} }, 'admin@rip.local');

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
});
afterAll(() => handle.close());

const entriesOf = async (slug: string) => {
  const [pack] = await handle.db.select().from(schema.packs).where(eq(schema.packs.slug, slug));
  const rows = await handle.db.select({ itemId: schema.poolEntries.itemId, chase: schema.poolEntries.chaseGroup }).from(schema.poolEntries).where(eq(schema.poolEntries.packId, pack!.id));
  return { pack: pack!, rows: rows.sort((a, b) => a.itemId.localeCompare(b.itemId)) };
};

describe('joker:draft after an attempt that booked inventory but no pack', () => {
  it('reuses the unpooled units and keeps their chase flag', async () => {
    const draft = ops['joker:draft']!;
    await draft([]);
    const first = await entriesOf('joker');
    expect(first.rows.filter((r) => r.chase === 'new').length).toBeGreaterThan(0);
    await handle.db.delete(schema.poolEntries).where(eq(schema.poolEntries.packId, first.pack.id));
    await handle.db.delete(schema.packOddsRevisions).where(eq(schema.packOddsRevisions.packId, first.pack.id));
    await handle.db.delete(schema.packs).where(eq(schema.packs.id, first.pack.id));
    const items = (await handle.db.select({ id: schema.items.id }).from(schema.items)).length;
    await draft([]);
    const again = await entriesOf('joker');
    expect((await handle.db.select({ id: schema.items.id }).from(schema.items)).length).toBe(items);
    expect(again.rows).toEqual(first.rows);
    expect(again.pack.status).toBe('draft');
  });
});
