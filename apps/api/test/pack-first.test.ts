import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, getPackDetail, type CoreContext } from '@rip/core';
import { crossSection, groupOdds } from '../../web/src/features/packs/pool';
import { buildRegistry } from '../src/registry';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';

const handle = createTestDb();
const ctx: CoreContext = { db: handle.db, registry: buildRegistry({ SPOT_PRICES: 'off' }), seedKey: randomBytes(32), alerts: { send() {} }, now: () => new Date(), catalogCacheMs: 60_000 };

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
  await makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: () => {}, err: () => {} }, 'admin@rip.local')['catalog:stock']!(['--images', 'https://img.example.com/items']);
}, 120_000);
afterAll(() => handle.close());

/** As it travels, and as the web types it. */
const get = async (id: string, odds?: 'first') => JSON.parse(JSON.stringify(await getPackDetail(ctx, id, null, { odds }))) as Awaited<ReturnType<typeof getPackDetail>>;

it('every pack: the first answer shows what the whole one would, in a fraction of the rows', async () => {
  const packs = await handle.db.select({ id: schema.packs.id, slug: schema.packs.slug }).from(schema.packs);
  let cut = 0;
  for (const { id, slug } of packs) {
    const [all, first] = [await get(id), await get(id, 'first')];
    const { odds, ...page } = all;
    const { odds: some, oddsPartial, ...firstPage } = first;
    expect(firstPage, slug).toEqual(page);
    expect('oddsPartial' in all, slug).toBe(false);
    expect(oddsPartial ?? false, slug).toBe(some.length < odds.length);
    if (oddsPartial) cut++;

    const groups = groupOdds(odds);
    expect(all.products, slug).toBe(groups.length);
    // The rows on screen and the ones whose pictures are fetched ahead (PackExplorer.tsx).
    expect(groupOdds(some).slice(0, 18), slug).toEqual(groups.slice(0, 18));
    // What could be inside; also when a few of the likeliest have no 3D model.
    expect(crossSection(first, () => true), slug).toEqual(crossSection(all, () => true));
    const missing = new Set(crossSection(all, () => true).slice(0, 2).map((p) => p.row.item.title));
    expect(crossSection(first, (i) => !missing.has(i.title)), slug).toEqual(crossSection(all, (i) => !missing.has(i.title)));
    expect(groupOdds(some).length, slug).toBeLessThanOrEqual(18 + 16 + 6);
    for (const t of all.tierValues) {
      const values = odds.filter((r) => r.rarity === t.rarity).map((r) => Number(r.item.fmvCents));
      expect([Number(t.lowCents), Number(t.highCents)], `${slug} ${t.rarity}`).toEqual([Math.min(...values), Math.max(...values)]);
    }
    expect(new Set(all.tierValues.map((t) => t.rarity)), slug).toEqual(new Set(odds.map((r) => r.rarity)));
  }
  expect(cut).toBeGreaterThan(20);
});
