import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { and, eq, isNotNull } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { chaseChance, ensureSystemAccounts, loadActivePool, VOLATILITIES, type CoreContext } from '@rip/core';
import { INSTALLED_CATEGORIES, buildRegistry, type InstalledCategory } from '../src/registry';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';

const NEW = { steady: 1000, classic: 500, wild: 250 };
const RETRO = { steady: 400, classic: 200, wild: 100 };

// One tech pack with two chase groups: its two dearest products "new", the next two "retro".
const tech = INSTALLED_CATEGORIES.find((c) => c.id === 'tech')!;
const twoGroups: InstalledCategory = {
  ...tech,
  async catalog() {
    const catalog = await tech.catalog!();
    const spec = catalog.packs[0]!;
    const byValue = [...catalog.pools[spec.pool]!].sort((a, b) => Number(b.valueCents - a.valueCents));
    const group = new Map(byValue.slice(0, 4).map((p, i) => [p.key, i < 2 ? ('new' as const) : ('retro' as const)]));
    const pool = catalog.pools[spec.pool]!.map((p) => (group.has(p.key) ? Object.assign(Object.create(Object.getPrototypeOf(p) as object) as typeof p, p, { chase: group.get(p.key) }) : p));
    return { ...catalog, packs: [{ ...spec, chaseOneIn: { new: NEW, retro: RETRO } }], pools: { [spec.pool]: pool } };
  },
};

vi.mock('../src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/catalog')>();
  return { ...real, loadCatalogs: (registry: Parameters<typeof real.loadCatalogs>[0]) => real.loadCatalogs(registry, [twoGroups]) };
});

const handle = createTestDb();
const ctx: CoreContext = { db: handle.db, registry: buildRegistry({ SPOT_PRICES: 'off' }, [twoGroups]), seedKey: randomBytes(32), alerts: { send() {} }, now: () => new Date() };
const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: () => {}, err: () => {} }, 'admin@rip.local');

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
});
afterAll(() => handle.close());

async function expectExact(packId: string) {
  const pool = await loadActivePool(handle.db, packId);
  for (const level of VOLATILITIES) {
    const weights = pool.map((p) => (level === 'classic' ? p.weight : level === 'steady' ? p.weightSteady! : p.weightWild!));
    for (const [group, odds] of [['new', NEW], ['retro', RETRO]] as const) {
      const { num, den } = chaseChance(weights, pool.map((p) => p.chaseGroup), group);
      expect(den).toBe(num * BigInt(odds[level]));
    }
  }
  return pool;
}

it('catalog:stock publishes both groups, and catalog:restock brings each console back in its own group at exactly its chance', async () => {
  await ops['catalog:stock']!(['--images', 'https://img.example.com/items']);
  const [pack] = await handle.db.select().from(schema.packs).where(eq(schema.packs.categoryId, 'tech')).limit(1);
  expect(pack).toMatchObject({ chaseOneInClassic: 500, chaseRetroOneInClassic: 200, status: 'active' });
  const before = await expectExact(pack!.id);
  const groups = (rows: typeof before) => rows.filter((p) => p.chaseGroup).map((p) => `${p.title}:${p.chaseGroup}`).sort();
  expect(before.filter((p) => p.chaseGroup === 'new')).toHaveLength(2);
  expect(before.filter((p) => p.chaseGroup === 'retro')).toHaveLength(2);

  // As if the catalog had just gained them: the pack has never had any chase entry.
  await handle.db.delete(schema.poolEntries).where(and(eq(schema.poolEntries.packId, pack!.id), isNotNull(schema.poolEntries.chaseGroup)));
  await ops['catalog:restock']!(['--packs', pack!.slug, '--images', 'https://img.example.com/items']);

  const after = await expectExact(pack!.id);
  expect(groups(after)).toEqual(groups(before));
  const [again] = await handle.db.select().from(schema.packs).where(eq(schema.packs.id, pack!.id));
  expect(again!.status).toBe('active');
});

it('bad chase settings are refused before anything is booked, in a dry run too', async () => {
  const items = async () => (await handle.db.select({ id: schema.items.id }).from(schema.items)).length;
  const before = await items();
  const good = NEW.classic;
  NEW.classic = 1_000_001;
  try {
    for (const cmd of ['catalog:stock', 'catalog:restock']) {
      for (const dry of [['--dry-run'], []]) await expect(ops[cmd]!([...dry, '--images', 'https://img.example.com/items']), `${cmd} ${dry.join()}`).rejects.toThrow(/chase odds/);
    }
  } finally {
    NEW.classic = good;
  }
  expect(await items()).toBe(before);
});

it('a category off by default is stocked and restocked only when it is named', async () => {
  const out: string[] = [];
  const hidden: InstalledCategory = { ...twoGroups, plugin: (env) => ({ ...tech.plugin(env)!, defaultEnabled: false }) };
  const quiet = makeOps({ NODE_ENV: 'production' } as Env, { ...ctx, registry: buildRegistry({ SPOT_PRICES: 'off' }, [hidden]) }, { out: (...l) => void out.push(l.join(' ')), err: () => {} }, 'admin@rip.local');
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
  const images = ['--images', 'https://img.example.com/items'];
  const units = async () => (await handle.db.select({ id: schema.items.id }).from(schema.items)).length;

  await quiet['catalog:stock']!([...images, '--dry-run']);
  await quiet['catalog:stock']!(images);
  expect(await units()).toBe(0);
  expect(out.join('\n')).toContain('tech is off by default');
  await expect(quiet['catalog:stock']!(['--category', 'nope', ...images])).rejects.toThrow(/nope/);
  await expect(quiet['catalog:stock']!([...images, '--category'])).rejects.toThrow(/Usage/);

  await quiet['catalog:stock']!(['--category', 'tech', ...images]);
  const stocked = await units();
  expect(stocked).toBeGreaterThan(0);

  const [pack] = await handle.db.select().from(schema.packs).limit(1);
  await handle.db.delete(schema.poolEntries).where(and(eq(schema.poolEntries.packId, pack!.id), isNotNull(schema.poolEntries.chaseGroup)));
  await quiet['catalog:restock']!(images);
  expect(await units()).toBe(stocked);
  await quiet['catalog:restock']!(['--packs', pack!.slug, ...images]);
  expect(await units()).toBeGreaterThan(stocked);
});
