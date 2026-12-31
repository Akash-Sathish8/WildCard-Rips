import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type CoreContext } from '@rip/core';
import { INSTALLED_CATEGORIES, buildRegistry } from '../src/registry';
import { collectPackMix, formatPackMix } from '../src/ops/pack-mix';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';

const handle = createTestDb();
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}, INSTALLED_CATEGORIES.filter((c) => c.id === 'lego')),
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
    await expect(ops['catalog:stock']!([])).rejects.toThrow('Pass --images');
    await ops['catalog:stock']!(['--images', 'https://img.example.com/bottles']);
    expect(await handle.db.select().from(schema.packs)).toHaveLength(4);
    expect(out.at(-1)).toBe('Stocked 0 pack(s); 4 already there.');
  });

  it('accepts every seeded level and flags only the pack and level with a distorted weight', async () => {
    const report = () => collectPackMix(ctx, ctx.now());
    const healthy = await report();
    expect(healthy).toHaveLength(12);
    expect(healthy.every((r) => r.designRevision && r.mix?.review.length === 0)).toBe(true);
    const e = schema.poolEntries;
    const [entry] = await ctx.db.select({ id: e.id, weight: e.weight }).from(e)
      .innerJoin(schema.packs, eq(e.packId, schema.packs.id)).where(eq(schema.packs.slug, 'lego-deuce')).limit(1);
    try {
      await ctx.db.update(e).set({ weight: 1_000_000_000 }).where(eq(e.id, entry!.id));
      const flagged = (await report()).filter((r) => r.mix?.review.length);
      expect(flagged).toHaveLength(1);
      expect(flagged[0]).toMatchObject({ slug: 'lego-deuce', level: 'classic', mix: { review: expect.arrayContaining(['repeat', 'concentration']) } });
      // Each flag says what the figure was in the offer it is compared with.
      const before = healthy.find((r) => r.slug === 'lego-deuce' && r.level === 'classic')!.mix!;
      const line = formatPackMix(await report()).find((l) => l.includes('lego-deuce classic'))!;
      expect(line).toContain(`REVIEW repeat (was ${(before.repeatPpm / 10_000).toFixed(4)}%), concentration (was ${(before.topPpm / 10_000).toFixed(4)}%)`);
    } finally {
      await ctx.db.update(e).set({ weight: entry!.weight }).where(eq(e.id, entry!.id));
    }
  });

  it('keeps the same Classic weights when a newly stocked pack is rebalanced', async () => {
    const weights = async () => handle.db
      .select({ id: schema.poolEntries.id, weight: schema.poolEntries.weight })
      .from(schema.poolEntries)
      .innerJoin(schema.packs, eq(schema.poolEntries.packId, schema.packs.id))
      .where(inArray(schema.packs.slug, ['lego-deuce', 'lego-jack']))
      .orderBy(schema.poolEntries.id);
    const before = await weights();
    expect(before.length).toBeGreaterThan(200);
    await ops['rebalance']!([]);
    expect(await weights()).toEqual(before);
  });

  it('changes shape independently of target, preserving it through a later EV edit', async () => {
    const pack = async () => (await handle.db.select().from(schema.packs).where(eq(schema.packs.slug, 'lego-deuce')))[0]!;
    expect((await pack()).classicShape).toBe('centered');
    await ops['pack:ev']!(['lego-deuce', '89.4', '--shape=standard', 'Check rollback']);
    expect(await pack()).toMatchObject({ classicShape: 'standard', status: 'active', targetEvBps: 8940 });
    await ops['pack:ev']!(['lego-deuce', '89', 'Test target']);
    expect(await pack()).toMatchObject({ classicShape: 'standard', status: 'active', targetEvBps: 8900 });
    await ops['pack:ev']!(['lego-deuce', '89.4', '--shape=centered', 'Restore profile']);
    expect(await pack()).toMatchObject({ classicShape: 'centered', status: 'active', targetEvBps: 8940 });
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
    try {
      out.length = 0;
      await ops['catalog:check']!([]);
      expect(out[0]).toMatch(/ 0 products without a photo; 0 with an old title\.$/);

      await handle.db.update(schema.items).set({ title: 'Old Name Old Name', photos: [] }).where(eq(schema.items.id, row!.id));
      out.length = 0;
      await expect(ops['catalog:check']!([])).rejects.toThrow('1 without a photo, 1 with an old title');
      expect(out[0]).toMatch(/ 1 products without a photo; 1 with an old title\.$/);
      expect(out.join('\n')).toContain(`title: Old Name Old Name  ->  ${row!.title}`);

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
    await ops['catalog:restock']!(['--packs', pack!.slug, '--dry-run']);
    expect(out.at(-1)).toMatch(/^Dry run: 1 pack\(s\) would get \d+ units\. Nothing was saved, and whether their odds can be solved with them was not checked\.$/);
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
    const matches = await handle.db.select({ packId: schema.poolEntries.packId }).from(schema.poolEntries)
      .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
      .where(and(eq(schema.items.productKey, b!), eq(schema.poolEntries.status, 'active')));
    await ops['pool:remove']!(['--keys', `${dir}/keys.txt`, 'Not what the supplier sells']);
    expect(out[0]).toBe(`1 products: ${matches.length} pool entries removed from ${new Set(matches.map((r) => r.packId)).size} packs.`);
    expect(await active(b!)).toBe(0);

    out.length = 0;
    await ops['catalog:restock']!(['--packs', pack!.slug, '--images', 'https://img.example.com/bottles']);
    expect(out.at(-1)).toBe('0 pack(s) restocked with 0 units.');
  });

  it('catalog:restock --keys adds only the listed products, and refuses a list with a typo', async () => {
    const [pack] = await handle.db.select().from(schema.packs).limit(1);
    const rows = () =>
      handle.db
        .select({ id: schema.poolEntries.id, key: schema.items.productKey })
        .from(schema.poolEntries)
        .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
        .where(and(eq(schema.poolEntries.packId, pack!.id), eq(schema.poolEntries.status, 'active')));
    const before = await rows();
    const [a, b] = [...new Set(before.map((e) => e.key!))];
    await handle.db.delete(schema.poolEntries).where(inArray(schema.poolEntries.id, before.filter((e) => e.key === a || e.key === b).map((e) => e.id)));
    const files: Record<string, string> = { one: `# checked\n${a}\n`, typo: `${a}\n${b}x\n`, none: '# nothing\n' };
    const listed = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'admin@rip.local', undefined, { readTextFile: async (f) => files[f]! });
    const restock = (...args: string[]) => listed['catalog:restock']!(['--packs', pack!.slug, '--images', 'https://img.example.com/bottles', ...args]);

    await expect(restock('--keys', 'typo')).rejects.toThrow(`No pack's catalog lists ${b}x`);
    await expect(restock('--keys', 'none')).rejects.toThrow(/no product keys/);
    await expect(restock('--keys')).rejects.toThrow(/Usage/);
    const missing = async () => {
      const keys = new Set((await rows()).map((r) => r.key));
      return [a, b].filter((k) => !keys.has(k!));
    };
    expect(await missing()).toEqual([a, b]);

    out.length = 0;
    await restock('--keys', 'one');
    expect(out.join('\n')).not.toMatch(/not added/);
    expect(await missing()).toEqual([b]);
    // Again: nothing to add, and it says why.
    out.length = 0;
    await restock('--keys', 'one');
    expect(out.join('\n')).toContain(`not added, it has or had them already: ${a}`);
    // Without a list: everything the catalog has, as before.
    await restock();
    expect(await missing()).toEqual([]);
  });

  it('catalog:prune takes out of a pack the products its catalog pool no longer lists, and only there', async () => {
    const packs = await handle.db.select().from(schema.packs).where(eq(schema.packs.categoryId, 'lego'));
    const [one, other] = packs;
    const [unit] = await handle.db
      .select({ itemId: schema.poolEntries.itemId })
      .from(schema.poolEntries)
      .where(and(eq(schema.poolEntries.packId, one!.id), eq(schema.poolEntries.status, 'active')))
      .limit(1);
    // A product the catalog dropped from this pack (renamed here so no catalog pool lists it).
    await handle.db.update(schema.items).set({ productKey: 'lego-dropped-from-the-catalog' }).where(eq(schema.items.id, unit!.itemId));
    const activeIn = async (packId: string) =>
      (await handle.db.select({ id: schema.poolEntries.id }).from(schema.poolEntries).where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.status, 'active')))).length;
    const [before, otherBefore] = [await activeIn(one!.id), await activeIn(other!.id)];

    await expect(ops['catalog:prune']!(['--dry-run'])).rejects.toThrow(/Usage/);
    await expect(ops['catalog:prune']!(['--category', 'nope', 'why'])).rejects.toThrow(/No category nope/);
    out.length = 0;
    await ops['catalog:prune']!(['--category', 'lego', '--dry-run']);
    expect(out.join('\n')).toContain('lego-dropped-from-the-catalog');
    expect(out.at(-1)).toBe('Would take 1 product(s) out of 1 pack(s).');
    expect(await activeIn(one!.id)).toBe(before);

    out.length = 0;
    await ops['catalog:prune']!(['--category', 'lego', 'Not in the catalog any more']);
    expect(out.at(-1)).toBe('Took 1 product(s) out of 1 pack(s).');
    expect(await activeIn(one!.id)).toBe(before - 1);
    expect(await activeIn(other!.id)).toBe(otherBefore);
    expect((await handle.db.select().from(schema.packs).where(eq(schema.packs.id, one!.id)))[0]!.status).toBe('active');

    out.length = 0;
    await ops['catalog:prune']!(['--category', 'lego', 'again']);
    expect(out.at(-1)).toBe('Took 0 product(s) out of 0 pack(s).');
  });

  it('pool:remove --packs takes a product out of the named packs only', async () => {
    const packs = await handle.db.select().from(schema.packs).where(eq(schema.packs.categoryId, 'lego'));
    const keysOf = async (packId: string) =>
      new Set(
        (
          await handle.db
            .select({ key: schema.items.productKey })
            .from(schema.poolEntries)
            .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
            .where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.status, 'active')))
        ).map((r) => r.key!),
      );
    // A product two packs share.
    let shared: { key: string; a: string; b: string } | null = null;
    for (const a of packs) for (const b of packs) {
      if (shared || a.id === b.id) continue;
      const [ka, kb] = [await keysOf(a.id), await keysOf(b.id)];
      const key = [...ka].find((k) => kb.has(k));
      if (key) shared = { key, a: a.id, b: b.id };
    }
    expect(shared).not.toBeNull();
    const slugA = packs.find((p) => p.id === shared!.a)!.slug;
    const { writeFile, mkdtemp } = await import('node:fs/promises');
    const dir = await mkdtemp((await import('node:os')).tmpdir() + '/keys-');
    await writeFile(`${dir}/keys.txt`, `${shared!.key}\n`);
    await expect(ops['pool:remove']!(['--keys', `${dir}/keys.txt`, '--packs', 'no-such-pack', 'why'])).rejects.toThrow(/No pack no-such-pack/);
    out.length = 0;
    await ops['pool:remove']!(['--keys', `${dir}/keys.txt`, '--packs', slugA, 'Moved to the other pack']);
    expect(out[0]).toMatch(/^1 products: \d+ pool entries removed from 1 packs\.$/);
    expect((await keysOf(shared!.a)).has(shared!.key)).toBe(false);
    expect((await keysOf(shared!.b)).has(shared!.key)).toBe(true);
  });
});

describe('ops joker:draft', () => {
  it('only stages the three $5 fragrance and golf packs and never enables sales', async () => {
    const registry = buildRegistry({ SPOT_PRICES: 'off' });
    const jokerOps = makeOps({ NODE_ENV: 'production' } as Env, { ...ctx, registry }, {
      out: (...p) => void out.push(p.join(' ')), err: () => {},
    }, 'admin@rip.local');
    const draft = jokerOps['joker:draft']!;
    const before = await handle.db.select().from(schema.packs);
    await draft(['--dry-run']);
    expect(out.at(-1)).toContain('Would draft 3 Joker pack(s)');
    expect(await handle.db.select().from(schema.packs)).toHaveLength(before.length);
    // Production has existing store quotes. Intake rounds these up to the next dollar.
    await handle.db.insert(schema.productPrices).values({
      productKey: 'michael-kors-pour-homme-edp-5', retailCents: 1099n, source: 'test', asOf: new Date(),
    }).onConflictDoUpdate({ target: schema.productPrices.productKey, set: { retailCents: 1099n } });
    await draft([]);
    await draft([]);
    expect(out.at(-1)).toContain('Drafted 0 Joker pack(s). Skipped 3');
    const after = await handle.db.select().from(schema.packs);
    expect(after).toHaveLength(before.length + 3);
    expect(after).toEqual(expect.arrayContaining(before));
    const drafts = after.filter(p => p.tier === 'joker');
    expect(drafts.map(p => p.slug).sort()).toEqual(['golf-joker', 'her-joker', 'joker']);
    for (const pack of drafts) {
      expect(pack).toMatchObject({ priceCents: 500n, status: 'draft' });
      const entries = await handle.db.select({ photos: schema.items.photos, override: schema.items.fmvOverrideCents, value: schema.items.fmvCents }).from(schema.poolEntries)
        .innerJoin(schema.items, eq(schema.poolEntries.itemId, schema.items.id))
        .where(eq(schema.poolEntries.packId, pack.id));
      expect(entries).toHaveLength(({ joker: 11, 'her-joker': 13, 'golf-joker': 12 })[pack.slug]!);
      expect(entries.every(row => row.override !== null && row.override === row.value)).toBe(true);
      expect(entries.every(row => row.photos[0]?.startsWith('https://ripwildcard.com/assets/stills/'))).toBe(true);
    }
  });
});
