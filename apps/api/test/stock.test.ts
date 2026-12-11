import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type CoreContext } from '@rip/core';
import { INSTALLED_CATEGORIES, buildRegistry } from '../src/registry';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';

const handle = createTestDb();
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }, INSTALLED_CATEGORIES.filter((c) => c.id === 'lego')),
  seedKey: randomBytes(32),
  alerts: { send() {} },
  now: () => new Date(),
};
const out: string[] = [];
const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'admin@rip.local');

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
});
afterAll(() => handle.close());

describe('ops catalog:stock', () => {
  it('reports on a dry run, stocks what is missing, then skips what exists', async () => {
    await ops['catalog:stock']!(['--dry-run']);
    expect(await handle.db.select().from(schema.packs)).toEqual([]);
    expect(out.at(-1)).toMatch(/^Would stock 4 pack\(s\); 0 already there\. No --images/);

    out.length = 0;
    await ops['catalog:stock']!(['--images', 'https://img.example.com/bottles']);
    const packs = await handle.db.select().from(schema.packs);
    expect(packs).toHaveLength(4);
    expect(packs.every((p) => p.status === 'active' && p.categoryId === 'lego')).toBe(true);
    expect(out.at(-1)).toBe('Stocked 4 pack(s); 0 already there.');
    const [item] = await handle.db.select().from(schema.items).where(eq(schema.items.categoryId, 'lego')).limit(1);
    expect(item!.photos[0] ?? '').toMatch(/^(https:\/\/img\.example\.com\/bottles\/|$)/);

    out.length = 0;
    await ops['catalog:stock']!([]);
    expect(await handle.db.select().from(schema.packs)).toHaveLength(4);
    expect(out.at(-1)).toMatch(/^Stocked 0 pack\(s\); 4 already there\./);
  });

  it('catalog:photos moves items to a re-cut photo and leaves current ones alone', async () => {
    const [item] = await handle.db.select().from(schema.items).where(eq(schema.items.categoryId, 'lego')).limit(1);
    const old = 'https://img.example.com/bottles/dev/old.0000000000.webp';
    await handle.db.update(schema.items).set({ photos: [old] }).where(eq(schema.items.id, item!.id));

    out.length = 0;
    await ops['catalog:photos']!(['--images', 'https://img.example.com/bottles', '--dry-run']);
    expect(out.at(-1)).toMatch(/have a newer photo/);
    let [after] = await handle.db.select().from(schema.items).where(eq(schema.items.id, item!.id));
    expect(after!.photos).toEqual([old]);

    await ops['catalog:photos']!(['--images', 'https://img.example.com/bottles']);
    [after] = await handle.db.select().from(schema.items).where(eq(schema.items.id, item!.id));
    expect(after!.photos[0]).toMatch(/^https:\/\/img\.example\.com\/bottles\/dev\/.+\.[0-9a-f]{10}\.webp$/);
    expect(after!.photoCredit).toBeNull();

    out.length = 0;
    await ops['catalog:photos']!(['--images', 'https://img.example.com/bottles']);
    expect(out.at(-1)).toMatch(/; 0 \(0 products\) have a newer photo\.$/);
  });
});
