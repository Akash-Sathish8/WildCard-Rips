import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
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

  it('catalog:titles brings a stored title up to the catalog; catalog:check finds it and a pooled bottle with no photo', async () => {
    const [row] = await handle.db
      .select({ id: schema.items.id, title: schema.items.title, photos: schema.items.photos })
      .from(schema.poolEntries)
      .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
      .innerJoin(schema.packs, eq(schema.packs.id, schema.poolEntries.packId))
      .where(eq(schema.packs.status, 'active'))
      .limit(1);
    const before = process.exitCode;
    try {
      out.length = 0;
      process.exitCode = undefined;
      await ops['catalog:check']!([]);
      expect(out[0]).toMatch(/ 0 products without a photo; 0 with an old title\.$/);
      expect(process.exitCode).toBeUndefined();

      await handle.db.update(schema.items).set({ title: 'Old Name Old Name', photos: [] }).where(eq(schema.items.id, row!.id));
      out.length = 0;
      await ops['catalog:check']!([]);
      expect(out[0]).toMatch(/ 1 products without a photo; 1 with an old title\.$/);
      expect(out.join('\n')).toContain(`title: Old Name Old Name  ->  ${row!.title}`);
      expect(process.exitCode).toBe(1);

      out.length = 0;
      await ops['catalog:titles']!(['--dry-run']);
      expect(out[0]).toMatch(/; 1 \(1 products\) have a different title in the catalog\.$/);
      let [after] = await handle.db.select().from(schema.items).where(eq(schema.items.id, row!.id));
      expect(after!.title).toBe('Old Name Old Name');
      await ops['catalog:titles']!([]);
      [after] = await handle.db.select().from(schema.items).where(eq(schema.items.id, row!.id));
      expect(after!.title).toBe(row!.title);
    } finally {
      await handle.db.update(schema.items).set({ title: row!.title, photos: row!.photos }).where(eq(schema.items.id, row!.id));
      process.exitCode = before;
    }
  });

  it('catalog:restock adds catalog products a pack lacks, re-solves it, and leaves pool:remove removals out', async () => {
    const [pack] = await handle.db.select().from(schema.packs).limit(1);
    const entries = await handle.db
      .select({ id: schema.poolEntries.id, key: schema.items.productKey })
      .from(schema.poolEntries)
      .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
      .where(eq(schema.poolEntries.packId, pack!.id));
    const [a, b] = [...new Set(entries.map((e) => e.key!))];
    // A product new to the catalog: the pack has never had it.
    await handle.db.delete(schema.poolEntries).where(inArray(schema.poolEntries.id, entries.filter((e) => e.key === a).map((e) => e.id)));

    out.length = 0;
    await ops['catalog:restock']!(['--packs', pack!.slug, '--images', 'https://img.example.com/bottles']);
    expect(out.at(-1)).toMatch(/^1 pack\(s\) restocked with \d+ units\.$/);
    const active = async (key: string) =>
      (
        await handle.db
          .select({ id: schema.poolEntries.id })
          .from(schema.poolEntries)
          .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
          .where(and(eq(schema.poolEntries.packId, pack!.id), eq(schema.items.productKey, key), eq(schema.poolEntries.status, 'active')))
      ).length;
    expect(await active(a!)).toBeGreaterThan(0);
    expect((await handle.db.select().from(schema.packs).where(eq(schema.packs.id, pack!.id)))[0]!.status).toBe('active');

    const { writeFile, mkdtemp } = await import('node:fs/promises');
    const dir = await mkdtemp((await import('node:os')).tmpdir() + '/keys-');
    await writeFile(`${dir}/keys.txt`, `# removed\n${b}\tnot what the supplier sells\n`);
    out.length = 0;
    await ops['pool:remove']!(['--keys', `${dir}/keys.txt`, 'Not what the supplier sells']);
    expect(out[0]).toMatch(/^1 products: \d+ pool entries removed from 1 packs\.$/);
    expect(await active(b!)).toBe(0);

    out.length = 0;
    await ops['catalog:restock']!(['--packs', pack!.slug, '--images', 'https://img.example.com/bottles']);
    expect(out.at(-1)).toBe('0 pack(s) restocked with 0 units.');
  });
});
