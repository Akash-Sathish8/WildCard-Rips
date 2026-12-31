import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { chaseChance, ensureSystemAccounts, loadActivePool, VOLATILITIES, type CategoryPlugin, type CoreContext } from '@rip/core';
import { createGoldPlugin, fixedSpotProvider, type SpotPriceProvider } from '@rip/category-gold';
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

/** The categories whose catalogs are read. */
let installed: InstalledCategory[] = [twoGroups];
vi.mock('../src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/catalog')>();
  const loadCatalogs: typeof real.loadCatalogs = (registry, _, want) => real.loadCatalogs(registry, installed, want);
  return { ...real, loadCatalogs };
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
  expect((await loadActivePool(handle.db, pack!.id)).some((p) => p.chaseGroup)).toBe(false);
  await quiet['catalog:restock']!(['--packs', pack!.slug, ...images]);
  await expectExact(pack!.id);
  expect(await units()).toBeGreaterThan(stocked);
});

const images = ['--images', 'https://img.example.com/items'];
async function fresh() {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
}
/** Everything stocking writes. */
async function booked() {
  const count = async (table: string) => Number((await handle.db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM ${sql.identifier(table)}`))[0]!.n);
  return { items: await count('items'), postings: await count('ledger_transactions'), packs: await count('packs'), entries: await count('pool_entries'), quotes: await count('price_quotes') };
}
/** Runs `fn` while the database refuses `check` on `table`. */
async function refusing(table: string, check: string, fn: () => Promise<void>) {
  await handle.db.execute(sql.raw(`ALTER TABLE ${table} ADD CONSTRAINT test_refused CHECK (${check}) NOT VALID`));
  try {
    await fn();
  } finally {
    await handle.db.execute(sql.raw(`ALTER TABLE ${table} DROP CONSTRAINT test_refused`));
  }
}
const NOTHING = { items: 0, postings: 0, packs: 0, entries: 0, quotes: 0 };

it('chase odds its pool cannot carry are refused before anything is booked, in a dry run too', async () => {
  await fresh();
  // Each in range, together impossible; and possible on Classic, impossible on Steady.
  for (const bad of [{ steady: 2, classic: 2, wild: 2 }, { steady: 2 }]) {
    const [n, r] = [{ ...NEW }, { ...RETRO }];
    Object.assign(NEW, bad);
    Object.assign(RETRO, bad);
    try {
      for (const args of [[...images, '--dry-run'], images, images]) await expect(ops['catalog:stock']!(args)).rejects.toThrow(/can't reach|can't carry/);
    } finally {
      Object.assign(NEW, n);
      Object.assign(RETRO, r);
    }
  }
  expect(await booked()).toEqual(NOTHING);
});

it.each([
  ['an item', 'items', "storage_location NOT LIKE '%/030'"],
  ['the pack', 'packs', 'false'],
  ['its pool', 'pool_entries', 'false'],
  ['putting it on sale', 'packs', "status <> 'active'"],
])('stocking that fails at %s saves nothing, and the next run stocks one set', async (_, table, check) => {
  await fresh();
  await refusing(table, check, async () => {
    for (let i = 0; i < 2; i++) await expect(ops['catalog:stock']!(images)).rejects.toThrow();
  });
  expect(await booked()).toEqual(NOTHING);
  await ops['catalog:stock']!(images);
  const [pack] = await handle.db.select().from(schema.packs);
  expect(pack!.status).toBe('active');
  const pool = await expectExact(pack!.id);
  expect(await booked()).toEqual({ items: pool.length, postings: pool.length, packs: 1, entries: pool.length, quotes: pool.length });
});

it('two runs at once stock and restock one set', async () => {
  await fresh();
  await Promise.all([ops['catalog:stock']!(images), ops['catalog:stock']!(images)]);
  const [pack] = await handle.db.select().from(schema.packs);
  const whole = await expectExact(pack!.id);
  expect(await booked()).toMatchObject({ packs: 1, items: whole.length, entries: whole.length });

  const drop = () => handle.db.delete(schema.poolEntries).where(and(eq(schema.poolEntries.packId, pack!.id), isNotNull(schema.poolEntries.chaseGroup)));
  await drop();
  await Promise.all([ops['catalog:restock']!(images), ops['catalog:restock']!(images)]);
  expect(await expectExact(pack!.id)).toHaveLength(whole.length);
  expect((await booked()).items).toBe(whole.length + 4);

  // A restock that fails changes nothing.
  await drop();
  const before = await booked();
  const was = await handle.db.select().from(schema.packs);
  await refusing('pool_entries', 'false', async () => {
    for (let i = 0; i < 2; i++) await expect(ops['catalog:restock']!(images)).rejects.toThrow();
  });
  expect(await booked()).toEqual(before);
  expect(await handle.db.select().from(schema.packs)).toEqual(was);
});

it('a restock books its units before it locks the pack, and adds them in one statement', async () => {
  await fresh();
  await ops['catalog:stock']!(images);
  const [pack] = await handle.db.select().from(schema.packs);
  const whole = await loadActivePool(handle.db, pack!.id);
  await handle.db.delete(schema.poolEntries).where(and(eq(schema.poolEntries.packId, pack!.id), isNotNull(schema.poolEntries.chaseGroup)));
  // Only SELECT ... FOR UPDATE/SHARE takes RowShareLock on packs: held while an item is written, buyers would be waiting for it.
  await handle.db.execute(sql.raw(`
    CREATE SEQUENCE test_adds;
    CREATE FUNCTION test_watch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF TG_TABLE_NAME = 'pool_entries' THEN PERFORM nextval('test_adds');
      ELSIF EXISTS (SELECT 1 FROM pg_locks WHERE pid = pg_backend_pid() AND relation = 'packs'::regclass AND mode = 'RowShareLock') THEN RAISE EXCEPTION 'the pack is locked while its units are booked';
      END IF;
      RETURN NULL; END $$;
    CREATE TRIGGER test_items AFTER INSERT ON items FOR EACH STATEMENT EXECUTE FUNCTION test_watch();
    CREATE TRIGGER test_adds AFTER INSERT ON pool_entries FOR EACH STATEMENT EXECUTE FUNCTION test_watch();`));
  try {
    await ops['catalog:restock']!(images);
    expect((await handle.db.execute<{ n: string }>(sql`SELECT last_value AS n FROM test_adds WHERE is_called`)).map((r) => Number(r.n))).toEqual([1]);
  } finally {
    await handle.db.execute(sql.raw('DROP TRIGGER test_items ON items; DROP TRIGGER test_adds ON pool_entries; DROP FUNCTION test_watch(); DROP SEQUENCE test_adds;'));
  }
  expect(await expectExact(pack!.id)).toHaveLength(whole.length);
});

/** Runs `fn` while `action` (SQL) happens each time a restock books a unit. */
async function onBooking(action: string, fn: () => Promise<void>) {
  await handle.db.execute(sql.raw(`
    CREATE FUNCTION test_meanwhile() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${action}; RETURN NULL; END $$;
    CREATE TRIGGER test_meanwhile AFTER INSERT ON items FOR EACH ROW WHEN (NEW.storage_location LIKE '%/R%') EXECUTE FUNCTION test_meanwhile();`));
  try {
    await fn();
  } finally {
    await handle.db.execute(sql.raw('DROP TRIGGER test_meanwhile ON items; DROP FUNCTION test_meanwhile();'));
  }
}
const dropChase = (packId: string) => handle.db.delete(schema.poolEntries).where(and(eq(schema.poolEntries.packId, packId), isNotNull(schema.poolEntries.chaseGroup)));

it.each(['archived', 'paused'])('a pack %s by hand while its new units are booked gets none of them', async (status) => {
  await fresh();
  await ops['catalog:stock']!(images);
  const [pack] = await handle.db.select().from(schema.packs);
  await dropChase(pack!.id);
  const before = await booked();
  await onBooking(`UPDATE packs SET status = '${status}'`, () => expect(ops['catalog:restock']!(images)).rejects.toThrow(/changed by hand/));
  expect(await booked()).toEqual(before);
});

it('a pack already paused by hand is restocked, and the log says its odds are not solved yet', async () => {
  await fresh();
  const out: string[] = [];
  const loud = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...l) => void out.push(l.join(' ')), err: () => {} }, 'admin@rip.local');
  await loud['catalog:stock']!(images);
  const [pack] = await handle.db.select().from(schema.packs);
  await dropChase(pack!.id);
  await handle.db.update(schema.packs).set({ status: 'paused', pausedBy: 'an admin', pausedReason: 'counting stock' });
  await loud['catalog:restock']!(images);
  expect(out.join('\n')).toMatch(/paused by an admin: counting stock\. 4 units added, with no odds yet/);
  expect(out.join('\n')).not.toContain('0 in pool');
  await loud['pack:activate']!([pack!.slug]);
  await expectExact(pack!.id);
});

it('a restock of several packs that stops says which were changed and which were not tried', async () => {
  await fresh();
  installed = [tech];
  const many = makeOps({ NODE_ENV: 'production' } as Env, { ...ctx, registry: buildRegistry({ SPOT_PRICES: 'off' }, installed) }, { out: () => {}, err: () => {} }, 'admin@rip.local');
  try {
    await many['catalog:stock']!(images);
    const order = (await tech.catalog!()).packs.map((p) => p.slug);
    expect(order.length).toBeGreaterThan(2);
    // Each has lost one product.
    await handle.db.execute(sql`DELETE FROM pool_entries WHERE id IN (SELECT DISTINCT ON (pack_id) id FROM pool_entries ORDER BY pack_id, id)`);
    await onBooking(`UPDATE packs SET status = 'paused' WHERE slug = '${order[1]}' AND NEW.storage_location LIKE '%/${order[1]!.toUpperCase()}/%'`, async () => {
      await expect(many['catalog:restock']!(images)).rejects.toThrow(`${order[1]}: it was changed by hand while it was being restocked. Nothing was saved for this pack: run it again. Changed before it: ${order[0]}. Not tried: ${order.slice(2).join(', ')}.`);
    });
  } finally {
    installed = [twoGroups];
  }
});

it('a connection lost during the COMMIT is reported as unknown, and running again finishes it', async () => {
  await fresh();
  await ops['catalog:stock']!(images);
  const [pack] = await handle.db.select().from(schema.packs);
  const whole = await loadActivePool(handle.db, pack!.id);
  await dropChase(pack!.id);
  // Deferred: it runs inside the COMMIT.
  await handle.db.execute(sql.raw(`
    CREATE FUNCTION test_cut() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_terminate_backend(pg_backend_pid()); RETURN NULL; END $$;
    CREATE CONSTRAINT TRIGGER test_cut AFTER INSERT ON pool_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_cut();`));
  try {
    await expect(ops['catalog:restock']!(images)).rejects.toThrow(/may or may not be saved/);
  } finally {
    await handle.db.execute(sql.raw('DROP TRIGGER test_cut ON pool_entries; DROP FUNCTION test_cut();'));
  }
  await ops['catalog:restock']!(images);
  expect(await expectExact(pack!.id)).toHaveLength(whole.length);
});

it('a restock that would take a pack off sale adds nothing and leaves it on sale', async () => {
  await fresh();
  const catalog = await twoGroups.catalog!();
  const spec = catalog.packs[0]!;
  const { chaseOneIn: _, ...plain } = spec;
  const everyday = (p: (typeof catalog.pools)[string][number], valueCents = p.valueCents) => Object.assign(Object.create(Object.getPrototypeOf(p) as object) as typeof p, p, { chase: undefined, valueCents });
  const pool = catalog.pools[spec.pool]!.map((p) => everyday(p));
  installed = [{ ...tech, catalog: async () => ({ ...catalog, packs: [plain], pools: { [spec.pool]: pool } }) }];
  await ops['catalog:stock']!(images);
  const [pack] = await handle.db.select().from(schema.packs);
  // One more product, and the pack's target moved out of the pool's reach.
  const real = Object.values((await tech.catalog!()).pools).flat().find((p) => !pool.some((had) => had.key === p.key))!;
  const extra = Object.assign(everyday(pool[0]!), { key: real.key, title: 'Made-up extra' });
  const withExtra = (more: typeof extra): InstalledCategory => ({ ...tech, catalog: async () => ({ ...catalog, packs: [plain], pools: { [spec.pool]: [...pool, more] } }) });
  // One without a picture has no 3D model to be shown as: it is refused before anything else.
  installed = [withExtra(Object.assign(everyday(extra), { key: 'tech-made-up-extra' }))];
  const whole = await booked();
  await expect(ops['catalog:restock']!(images)).rejects.toThrow(/tech-made-up-extra has no picture/);
  expect(await booked()).toEqual(whole);
  installed = [withExtra(extra)];
  await handle.db.update(schema.packs).set({ priceCents: 1n });
  const before = await booked();
  try {
    await expect(ops['catalog:restock']!(images)).rejects.toThrow(/Nothing was added/);
  } finally {
    installed = [twoGroups];
  }
  expect(await booked()).toEqual(before);
  expect((await handle.db.select().from(schema.packs).where(eq(schema.packs.id, pack!.id)))[0]!.status).toBe('active');
});

it('a dry run uses the same live prices as the real one: chase odds that only work at catalog values are refused', async () => {
  await fresh();
  const gold = INSTALLED_CATEGORIES.find((c) => c.id === 'gold')!;
  const catalog = await gold.catalog!();
  const spec = catalog.packs.find((p) => p.slug === 'gold-deuce')!;
  const [dearest] = [...catalog.pools[spec.pool]!].sort((a, b) => Number(b.valueCents - a.valueCents));
  const pool = catalog.pools[spec.pool]!.map((p) => (p === dearest ? { ...p, chase: 'new' as const } : p));
  const run = (spot: SpotPriceProvider | null) => {
    installed = [{ ...gold, plugin: () => createGoldPlugin({ spot }) as CategoryPlugin, catalog: async () => ({ ...catalog, packs: [{ ...spec, chaseOneIn: { new: { steady: null, classic: 16, wild: null } } }], pools: { [spec.pool]: pool } }) }];
    return makeOps({ NODE_ENV: 'production' } as Env, { ...ctx, registry: buildRegistry({}, installed) }, { out: () => {}, err: () => {} }, 'admin@rip.local')['catalog:stock']!;
  };
  try {
    await run(null)(['--dry-run', ...images]); // at the catalog's values it works
    for (const dry of [['--dry-run'], []]) await expect(run(fixedSpotProvider({ gold: 400_000n, silver: 5_000n }))([...dry, ...images])).rejects.toThrow(/can't reach/);
  } finally {
    installed = [twoGroups];
  }
  expect(await booked()).toEqual(NOTHING);
});

it('a hidden category with a broken catalog does not stop the others', async () => {
  await fresh();
  const broken: InstalledCategory = { id: 'watches', plugin: () => ({ ...tech.plugin({})!, id: 'watches', defaultEnabled: false }), catalog: async () => { throw new Error('unreadable'); } };
  installed = [twoGroups, broken];
  const both = makeOps({ NODE_ENV: 'production' } as Env, { ...ctx, registry: buildRegistry({ SPOT_PRICES: 'off' }, installed) }, { out: () => {}, err: () => {} }, 'admin@rip.local');
  try {
    await both['catalog:stock']!(images);
    await both['catalog:restock']!(images);
    await expect(both['catalog:stock']!([...images, '--category', 'watches'])).rejects.toThrow('unreadable');
  } finally {
    installed = [twoGroups];
  }
  expect((await booked()).packs).toBe(1);
});
