// The API's side of the evening store check: claims, partial uploads and readings that go stale.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, createPack, ensureSystemAccounts, intakeItem, PRICE_LOCK, refreshItemPrice, repriceAndRebalance, solveWeights, withPriceLock, type Alert, type CoreContext } from '@rip/core';
import type { Env } from '../src/env';
import { makeOps } from '../src/ops/commands';
import { buildRegistry } from '../src/registry';
import { lastStoreReads, runTick } from '../src/jobs';

/** The catalog the check reads: k0-k79 at LEGO, `elsewhere` at another store. */
const elsewhere: Record<string, string> = {};
vi.mock('../src/catalog', async (original) => ({
  ...(await original<object>()),
  loadCatalogs: async (_: unknown, __: unknown, want: (id: string) => boolean = () => true) => [
    {
      categoryId: 'lego',
      packs: [],
      pools: { all: Array.from({ length: 80 }, (_, i) => ({ key: `k${i}`, valueCents: [400n, 600n, 900n, 1500n, 3000n][i % 5]!, unitAttributes: () => ({ retailer: elsewhere[`k${i}`] ?? 'lego', retailerSku: `k${i}` }) })) },
    },
    { categoryId: 'bags', packs: [], pools: { all: [{ key: 'bag', valueCents: 3000n, unitAttributes: () => ({ retailer: 'lego', retailerSku: 'bag' }) }] } },
  ].filter((c) => want(c.categoryId)),
}));

const handle = createTestDb();
const HOUR = 3_600_000;
const T0 = new Date('2026-12-30T23:05:00Z'); // 6:05 PM Eastern
const clock = { now: T0 };
const alerts: Alert[] = [];
const ctx: CoreContext = { db: handle.db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts: { send: (a) => void alerts.push(a) }, now: () => clock.now };
const out: string[] = [];
let csv = '';
const opsAs = (email: string) => makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, email, undefined, { readTextFile: async () => csv });
const ops = opsAs('admin@rip.local');
const run = async (command: string, ...args: string[]) => {
  out.length = 0;
  await ops[command]!(args);
  return out.join('\n');
};
type Answer = { claimed: boolean; why: string | null; done: boolean; claim: string | null };
const claim = async (store: string) => JSON.parse(await run('stock:claim', store)) as Answer;
/** Claim it, for its id. */
const open = async (store = 'lego') => {
  const id = (await claim(store)).claim!;
  opened.set(id, clock.now);
  return id;
};
/** When each claim was given: a reading is sent as seconds since. */
const opened = new Map<string, Date>();

type Row = [key: string, cents: number, opts?: { stock?: boolean | ''; source?: string; at?: Date | string; regular?: number }];
const file = (rows: Row[], since?: Date, id = '') => {
  const at = (o: { at?: Date | string }) => (typeof o.at === 'string' ? o.at : since ? `${id}+${((o.at ?? clock.now).getTime() - since.getTime()) / 1000}` : (o.at ?? clock.now).toISOString());
  csv = ['product_key,retail_cents,cost_cents,in_stock,source,as_of,regular_cents', ...rows.map(([k, c, o = {}]) => [k, c, c, o.stock ?? true, o.source ?? 'store-check:lego', at(o), o.regular ?? c].join(','))].join('\n');
};
/** What a Mac does with a store it read. The last line of the answer says how it went. */
const upload = async (id: string, rows: Row[], ...args: string[]) => {
  file(rows, opened.get(id) ?? clock.now, id);
  const text = await run('stock:upload', 'lego', id, '--feed', 'day.csv', ...args);
  return { text, ...(JSON.parse(text.split('\n').at(-1)!) as { done: boolean; why: string | null }) };
};
/** A person's file. */
const byHand = (rows: Row[], ...args: string[]) => {
  file(rows.map(([k, c, o]) => [k, c, { source: 'manual', stock: '', ...o }]));
  return run('reprice', '--feed', 'day.csv', '--only-listed', ...args);
};
const later = (hours: number) => void (clock.now = new Date(T0.getTime() + hours * HOUR));
const daysAgo = (n: number) => new Date(clock.now.getTime() - n * 24 * HOUR);

const VALUES = [400n, 600n, 900n, 1500n, 3000n];
const unit = async (key: string, value: bigint, retailer = 'lego') => {
  const { item } = await intakeItem(ctx, { type: 'system', name: 'test' }, {
    categoryId: 'lego', title: `Set ${key}`, costBasisCents: value / 2n,
    attributes: { brand: 'LEGO', product: `Set ${key}`, type: 'City', spec: null, condition: 'new', retailer, retailerSku: key, serial: `${key}-${randomBytes(4).toString('hex')}`, valueCents: value.toString(), aspectMilli: null, tint: null },
  });
  await handle.db.update(schema.items).set({ productKey: key }).where(eq(schema.items.id, item.id));
  return item.id;
};
/** A $10 pack on sale with these products (k0, k1...). `elsewhere`: those sold by another store. */
async function pack(values = VALUES, stores: Record<string, string> = {}, { slug = 'test-pack', from = 0, keys = [] as string[] } = {}) {
  Object.assign(elsewhere, stores);
  const key = (i: number) => keys[i] ?? `k${i + from}`;
  const actor = { type: 'system', name: 'test' } as const;
  const band = { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };
  const solved = solveWeights(values, band);
  if (!solved.ok) throw new Error('not solvable');
  const ids: string[] = [];
  for (const [i, v] of values.entries()) ids.push(await unit(key(i), v, stores[key(i)]));
  const p = await createPack(ctx, actor, { slug, name: slug, categoryId: 'lego', tier: 'starter', ...band });
  await addToPool(ctx, actor, p.id, ids.map((itemId, i) => ({ itemId, weight: solved.weights[i]! })));
  await activatePack(ctx, actor, p.id);
  return { id: p.id, ids };
}
const many = (n: number) => Array.from({ length: n }, (_, i) => VALUES[i % 5]!);
const rowsOf = (values: bigint[], times = 1): Row[] => values.map((v, i) => [`k${i}`, Number(v) * times]);
const saved = (rows: Array<{ key: string; cents: bigint; asOf: Date; inStock?: boolean; source?: string; regular?: bigint; updatedAt?: Date }>) =>
  handle.db.insert(schema.productPrices).values(rows.map((r) => ({ productKey: r.key, retailCents: r.cents, costCents: r.cents, inStock: r.inStock ?? true, source: r.source ?? 'store-check:lego', asOf: r.asOf, updatedAt: r.updatedAt, ...(r.regular ? { priceAsOf: r.asOf, priceSource: 'store-check:lego', regularCents: r.regular } : {}) })));
const price = async (key: string) => (await handle.db.select().from(schema.productPrices).where(eq(schema.productPrices.productKey, key)))[0];
const entry = async (key: string) => {
  const [r] = await handle.db
    .select({ status: schema.poolEntries.status, reason: schema.poolEntries.removedReason, cents: schema.items.oracleFmvCents })
    .from(schema.poolEntries).innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId)).where(eq(schema.items.productKey, key));
  return r!;
};
/** What it is worth in the packs it is in. */
const inPack = async (key: string) =>
  (await handle.db.select({ cents: schema.items.oracleFmvCents }).from(schema.poolEntries).innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId)).where(and(eq(schema.items.productKey, key), eq(schema.poolEntries.status, 'active')))).map((r) => r.cents);
const takeOut = async (key: string, removedReason = 'unpriced') => {
  const ids = (await handle.db.select({ id: schema.items.id }).from(schema.items).where(eq(schema.items.productKey, key))).map((r) => r.id);
  await handle.db.update(schema.poolEntries).set({ status: 'removed', removedReason, removedAt: clock.now }).where(inArray(schema.poolEntries.itemId, ids));
};
const packStatus = async () => (await handle.db.select().from(schema.packs))[0]!.status;
const leavingAlerts = () => alerts.filter((a) => a.code === 'store_check_leaving').length;
const rest: Row[] = [['k0', 400], ['k1', 600], ['k2', 900], ['k3', 1500]];
const all: Row[] = [...rest, ['k4', 3000]];

afterAll(() => handle.close());
beforeEach(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values([{ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' }, { email: 'player@rip.local', displayName: 'Player' }]);
  clock.now = T0;
  alerts.length = 0;
  for (const k of Object.keys(elsewhere)) delete elsewhere[k];
});

describe('claiming a store', () => {
  it('is held until it ends; then an hour passes before the next', async () => {
    const first = await claim('nordstrom');
    expect(first).toMatchObject({ claimed: true, why: null, done: false });
    later(2); // well over an hour, but still being read
    expect(await claim('nordstrom')).toEqual({ claimed: false, why: 'being read since 120 min ago', done: false, claim: null });
    expect((await claim('lego')).claimed).toBe(true);
    await run('stock:release', 'nordstrom', first.claim!);
    later(2.9);
    expect((await claim('nordstrom')).why).toBe('read 54 min ago (an hour apart at least)');
    later(3);
    expect((await claim('nordstrom')).claimed).toBe(true);
  });

  it('expires after 3 hours, and the hour runs from then', async () => {
    await claim('nordstrom');
    later(3.5);
    expect((await claim('nordstrom')).claimed).toBe(false);
    later(4);
    expect((await claim('nordstrom')).claimed).toBe(true);
  });

  it('two at the same moment: one gets it', async () => {
    const io = () => { const lines: string[] = []; return { lines, ops: makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void lines.push(p.join(' ')), err: () => {} }, 'admin@rip.local') }; };
    const five = Array.from({ length: 5 }, io);
    await Promise.all(five.map((m) => m.ops['stock:claim']!(['nordstrom'])));
    expect(five.filter((m) => JSON.parse(m.lines[0]!).claimed)).toHaveLength(1);
  });

  it('the hour holds across midnight', async () => {
    clock.now = new Date('2026-12-31T04:30:00Z'); // 11:30 PM Eastern
    const id = await open('nordstrom');
    clock.now = new Date('2026-12-31T04:55:00Z');
    await run('stock:release', 'nordstrom', id);
    clock.now = new Date('2026-12-31T05:54:00Z');
    expect((await claim('nordstrom')).claimed).toBe(false);
    clock.now = new Date('2026-12-31T05:55:00Z');
    expect((await claim('nordstrom')).claimed).toBe(true);
  });

  it('a store read is done for the Eastern day; a dry run is not', async () => {
    await pack();
    const id = await open();
    expect(await upload(id, all, '--dry-run')).toMatchObject({ done: true });
    expect(await price('k0')).toBeUndefined();
    expect(await upload(id, all)).toMatchObject({ done: true });
    later(4); // the next UTC day, the same Eastern one
    expect(await claim('lego')).toMatchObject({ claimed: false, why: 'already read today', done: true });
    later(24);
    expect((await claim('lego')).claimed).toBe(true);
  });

  it('a store that blocked one Mac is left by every Mac for the rest of the Eastern day, and an hour', async () => {
    const id = await open('nordstrom');
    await run('stock:blocked', 'nordstrom', id, 'the', 'store', 'asked', 'for', 'a', 'human', 'check');
    later(3); // 9:05 PM
    expect(await claim('nordstrom')).toMatchObject({ claimed: false, why: 'left alone today: the store asked for a human check', done: true });
    clock.now = new Date('2026-12-31T05:05:00Z'); // 12:05 AM
    const next = await open('nordstrom');
    clock.now = new Date('2026-12-31T05:10:00Z');
    await run('stock:blocked', 'nordstrom', next, 'slow down');
    later(20);
    expect((await claim('nordstrom')).claimed).toBe(false);
  });

  it('takes what was read before the block, with the block', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(4) }]);
    expect(await upload(await open(), rest, '--blocked', 'HTTP 403')).toMatchObject({ done: false });
    expect((await price('k0'))!.retailCents).toBe(400n);
    expect((await entry('k4')).status).toBe('active');
    later(2);
    expect((await claim('lego')).why).toBe('left alone today: HTTP 403');
  });

  it('only the open claim is accepted, once, and only from an admin', async () => {
    await pack();
    await expect(upload('made-up', all)).rejects.toThrow('not the open claim');
    const id = await open();
    for (const bad of ['made-up', '']) {
      await expect(upload(bad, all)).rejects.toThrow(/not the open claim|Usage/);
      await expect(run('stock:blocked', 'lego', bad, 'x')).rejects.toThrow(/not the open claim|Usage/);
    }
    expect(await price('k0')).toBeUndefined();
    await run('stock:release', 'lego', id);
    await expect(upload(id, all)).rejects.toThrow('not the open claim');
    await expect(run('stock:blocked', 'lego', id, 'x')).rejects.toThrow('not the open claim');
    later(1);
    const expired = await open();
    later(4.1); // 3 hours after it was claimed
    await expect(upload(expired, all)).rejects.toThrow('not the open claim');
    const player = opsAs('player@rip.local');
    for (const c of ['stock:claim', 'stock:blocked', 'stock:release', 'stock:upload']) await expect(player[c]!(['lego', 'id', 'x'])).rejects.toThrow('not an admin');
    await expect(ops['stock:claim']!(["le'go"])).rejects.toThrow('not a store');
  });
});

describe('what an upload may change', () => {
  it('refuses a file with a row that has no price, sold out or gone too, and leaves nothing behind', async () => {
    const id = await open();
    const state = async () => JSON.stringify([await handle.db.select().from(schema.jobRuns).where(sql`${schema.jobRuns.job} LIKE 'store_check:%'`), await handle.db.select().from(schema.productPrices), await handle.db.select().from(schema.stockReadings), await handle.db.select().from(schema.items), await handle.db.select().from(schema.poolEntries)], (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v));
    const before = await state();
    const rows = VALUES.map((v, i): Row => [`k${i}`, Number(v)]);
    for (const [price, says, why] of [['', 'false', 'retail_cents'], ['', 'gone', 'retail_cents'], ['400', 'gone', 'in_stock']] as const) {
      file(rows, opened.get(id)!, id);
      csv = csv.replace(/^k0,.*$/m, `k0,${price},,${says},store-check:lego,${id}+0,`);
      await expect(run('stock:upload', 'lego', id, '--feed', 'day.csv')).rejects.toThrow(`line 2: ${why}`);
      expect(await state()).toBe(before);
    }
  });

  it("refuses another store's product or reading, changing nothing", async () => {
    await pack(VALUES, { k0: 'target' });
    const id = await open();
    await expect(upload(id, all)).rejects.toThrow("not lego's: k0");
    await expect(upload(id, [['k1', 600, { source: 'store-check:ulta' }]])).rejects.toThrow("not lego's: k1");
    await expect(upload(id, [['k1', 600, { source: 'manual' }]])).rejects.toThrow("not lego's: k1");
    expect(await price('k1')).toBeUndefined();
    expect(await upload(id, all.slice(1))).toMatchObject({ done: true });
  });

  it('under 80% of its products in packs: prices apply, nothing leaves, and it is not done', async () => {
    await pack();
    await saved([{ key: 'k3', cents: 1500n, asOf: daysAgo(4) }, { key: 'k4', cents: 3000n, asOf: daysAgo(4) }]);
    expect(await upload(await open(), [['k0', 500], ['k1', 600], ['k2', 900]])).toMatchObject({ done: false, why: 'only 3 of its 5 products in packs got a price' });
    expect((await entry('k0')).cents).toBe(500n);
    expect((await entry('k4')).status).toBe('active');
    later(1);
    expect((await claim('lego')).claimed).toBe(true);
  });

  it('a product with a 4-day-old price leaves when the rest of its store is read, and comes back once read', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(4), inStock: false }]);
    const { text, done } = await upload(await open(), rest);
    expect([done, text.includes('k4 (unpriced)')]).toEqual([true, true]);
    expect(await entry('k4')).toMatchObject({ status: 'removed', reason: 'unpriced' });
    expect(await price('k4')).toMatchObject({ retailCents: 3000n, inStock: false, asOf: daysAgo(4) });
    later(24);
    await upload(await open(), all);
    expect((await entry('k4')).status).toBe('active');
  });

  it('a product read 2 days ago, or never, stays; the never-read one is listed', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(2) }]);
    expect((await upload(await open(), rest)).text).not.toContain('never read');
    expect((await entry('k4')).status).toBe('active');
    await handle.db.delete(schema.productPrices).where(eq(schema.productPrices.productKey, 'k4'));
    later(24);
    expect((await upload(await open(), rest)).text).toContain('never read, still at their catalog price: k4');
  });

  it('takes no dates of its own: a reading is so many seconds after the claim', async () => {
    await pack();
    await saved([{ key: 'k3', cents: 1500n, asOf: daysAgo(4) }]);
    await takeOut('k3');
    const id = await open();
    await expect(upload(id, [...rest.slice(0, 3), ['k3', 1500, { at: '2026-12-26' }]])).rejects.toThrow(`as_of "2026-12-26" was not read under the claim ${id}`);
    expect((await entry('k3')).status).toBe('removed');
    later(1);
    await upload(id, all.map(([k, c]) => [k, c, { at: new Date(T0.getTime() + 90_000) }]));
    expect((await price('k0'))!.asOf).toEqual(new Date(T0.getTime() + 90_000));
    file(all, T0, id);
    await expect(run('reprice', '--feed', 'day.csv')).rejects.toThrow(`as_of "${id}+3600" is not a date`);
  });

  it("refuses a file read under another claim: yesterday's prices are not today's", async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(4) }]);
    await takeOut('k4');
    const first = await open();
    file(all, clock.now, first);
    const old = csv;
    await run('stock:release', 'lego', first);
    later(24);
    const id = await open();
    csv = old;
    await expect(run('stock:upload', 'lego', id, '--feed', 'day.csv')).rejects.toThrow(`was not read under the claim ${id}`);
    expect((await entry('k4')).status).toBe('removed');
    expect(await upload(id, all)).toMatchObject({ done: true });
  });

  it('ignored rows count for nothing: a stale product among them still leaves', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(4) }]);
    const { text } = await upload(await open(), [...rest, ['k4', 3000, { at: new Date(clock.now.getTime() + HOUR) }]]);
    expect(text).toContain('Ignored, not read under this claim: k4');
    expect(await entry('k4')).toMatchObject({ status: 'removed', reason: 'unpriced' });
  });

  it("counts only what the check reads: not another category's, nor a pack that isn't on sale", async () => {
    await pack();
    await pack(VALUES, {}, { slug: 'bags', keys: ['bag', 'gone1', 'gone2', 'gone3', 'gone4'] });
    const off = await pack(VALUES, {}, { slug: 'off', from: 10 });
    await handle.db.update(schema.packs).set({ status: 'paused', pausedBy: 'admin', pausedReason: 'test' }).where(eq(schema.packs.id, off.id));
    expect(await upload(await open(), all)).toMatchObject({ done: true });
  });

  it('partly read, or blocked: a held price is not applied, and its product stays', async () => {
    await pack();
    for (const [i, extra] of [[], ['--blocked', 'HTTP 403']].entries()) {
      later(24 * i);
      const { text, done } = await upload(await open(), [['k0', 500 + i * 100], ['k1', 600], ['k4', 7500]], ...extra);
      expect([done, text.includes('k4 $30.00 → $75.00')]).toEqual([false, true]);
      expect([(await entry('k0')).cents, await entry('k4'), (await price('k4'))?.retailCents]).toEqual([500n + BigInt(i) * 100n, { status: 'active', reason: null, cents: 3000n }, undefined]);
    }
    expect(alerts.filter((a) => a.code === 'reprice_held').map((a) => a.message)).toEqual([expect.stringContaining('stay in their packs at the old price')]);
    // Nor does it bring back one a whole list left out.
    await takeOut('k4');
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(1), regular: 3000n, updatedAt: daysAgo(1) }]);
    await handle.db.update(schema.productPrices).set({ omittedAt: clock.now });
    later(48);
    await upload(await open(), [['k0', 600], ['k1', 600], ['k4', 7500]]);
    expect(await entry('k4')).toMatchObject({ status: 'removed', reason: 'unpriced' });
  });

  it('above 40% sold out, takes the prices, not the stock, and is not done', async () => {
    await pack();
    await saved([{ key: 'k0', cents: 400n, asOf: daysAgo(1) }]);
    const r = await upload(await open(), all.map(([k, c], i) => [k, c + 100, { stock: i > 2 }]));
    expect(r).toMatchObject({ done: false, why: '3 of 5 read as sold out: stock not believed' });
    expect(await price('k0')).toMatchObject({ retailCents: 500n, inStock: true, asOf: daysAgo(1), priceAsOf: clock.now });
  });
});

describe('more than ten out at once', () => {
  it('stale: nothing changes, ops are told, and a person can insist', async () => {
    const values = many(60);
    await pack(values);
    await saved(values.slice(49).map((cents, i) => ({ key: `k${i + 49}`, cents, asOf: daysAgo(4) })));
    const id = await open();
    const rows = rowsOf(values).slice(0, 49).map(([k, c]) => [k, c + 100] as Row);
    expect(await upload(id, rows)).toMatchObject({ done: false, why: 'it would take 11 products out of their packs' });
    expect([await price('k0'), (await entry('k0')).cents, (await entry('k50')).status, leavingAlerts()]).toEqual([undefined, 400n, 'active', 1]);
    // The answer was lost and the Mac asks again: told once.
    await upload(id, rows);
    expect(leavingAlerts()).toBe(1);
    const at = clock.now;
    later(12);
    const again = rows.map(([k, c]) => [k, c, { at }] as Row);
    expect(await upload(id, again, '--accept-removals')).toMatchObject({ done: true });
    expect([(await entry('k0')).cents, (await entry('k50')).status]).toEqual([500n, 'removed']);
  });

  it('prices misread fourfold: nothing is held, and the pack stays on sale', async () => {
    const values = many(16);
    await pack(values);
    expect(await upload(await open(), rowsOf(values, 4))).toMatchObject({ done: false });
    expect([(await entry('k0')).status, await packStatus(), await price('k0'), leavingAlerts()]).toEqual(['active', 'active', undefined, 1]);
  });

  it('a preview that fails changes nothing, and ops are told once', async () => {
    await pack();
    const id = await open();
    await handle.db.execute(`create or replace function no_odds() returns trigger language plpgsql as $$ begin raise exception 'no room'; end $$`);
    await handle.db.execute('create trigger no_odds before insert on pack_odds_revisions for each row execute function no_odds()');
    try {
      const rows = all.map(([k, c]) => [k, c + 100] as Row);
      for (let n = 0; n < 2; n++) await expect(upload(id, rows)).rejects.toThrow('Nothing was changed');
      expect([await price('k0'), alerts.filter((a) => a.code === 'store_check_failed').length]).toEqual([undefined, 1]);
    } finally {
      await handle.db.execute('drop trigger no_odds on pack_odds_revisions; drop function no_odds()');
    }
  });

  it('the approval works until the time in the alert, though the store was claimed again', async () => {
    const values = many(16);
    await pack(values);
    const id = await open();
    const rows = rowsOf(values, 4).map(([k, c]) => [k, c, { at: T0 }] as Row);
    await upload(id, rows);
    expect(alerts.at(-1)!.message).toContain('until 2026-12-31 23:05 UTC');
    later(2);
    const next = await claim('lego');
    expect(next.claimed).toBe(true);
    clock.now = new Date(T0.getTime() + 24 * HOUR + 60_000);
    await expect(upload(id, rows, '--accept-removals')).rejects.toThrow('could be accepted until 2026-12-31 23:05 UTC');
    later(23.9);
    expect(await upload(id, rows, '--accept-removals')).toMatchObject({ done: true });
    expect(await price('k0')).toMatchObject({ retailCents: 400n, heldCents: 1600n });
    expect(await packStatus()).toBe('paused');
  });

  it('fewer, but a pack would pause: the same', async () => {
    await pack();
    const r = await upload(await open(), rowsOf(VALUES, 4));
    expect(r).toMatchObject({ done: false, why: expect.stringContaining('pause test-pack') });
    expect([await packStatus(), await price('k0'), leavingAlerts()]).toEqual(['active', undefined, 1]);
  });
});

describe('prices and stock', () => {
  it('a manual price without stock keeps the stock and its own date, and its alerts', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(4) }]);
    await byHand([['k4', 2700, { at: '2026-12-30' }]]);
    expect(await price('k4')).toMatchObject({ retailCents: 2700n, inStock: true, source: 'store-check:lego', asOf: daysAgo(4), priceSource: 'manual', priceAsOf: clock.now });
    expect(await lastStoreReads(handle.db)).toEqual({ lego: '2026-12-26' });
    const fresh = await unit('k4', 3000n);
    expect(await refreshItemPrice(ctx, fresh)).toMatchObject({ cents: 2700n, source: 'feed:manual' });
    // It never leaves for its age, whatever its stock's.
    later(120);
    await upload(await open(), rest);
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 2700n });
  });

  it('a manual price wins over a reading from a Mac whose clock runs ahead', async () => {
    await pack();
    await upload(await open(), all.map(([k, c]) => [k, c, { at: new Date(clock.now.getTime() + 60_000) }]));
    await byHand([['k4', 2700]]);
    expect([(await entry('k4')).cents, (await price('k4'))!.priceSource]).toEqual([2700n, 'manual']);
  });

  it('a manual price on a product never read says nothing of its stock', async () => {
    await pack();
    await byHand([['k4', 2700]]);
    expect(await price('k4')).toMatchObject({ inStock: null, source: 'manual' });
  });

  it('a read taken before a manual price and uploaded after it is ignored', async () => {
    await pack();
    const id = await open();
    const at = clock.now;
    later(1);
    await byHand([['k4', 2700]]);
    later(2);
    expect((await upload(id, all.map(([k, c]) => [k, c, { at }]))).text).toContain('NOT APPLIED k4');
    expect([(await entry('k4')).cents, (await price('k4'))!.retailCents]).toEqual([2700n, 2700n]);
  });

  it('a held reading changes neither the price we hold nor its date', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(2), regular: 3000n }]);
    const before = (await price('k4'))!;
    await upload(await open(), [...rest, ['k4', 7500, { stock: false }]]);
    expect(await price('k4')).toMatchObject({ retailCents: 3000n, inStock: true, source: before.source, asOf: before.asOf, priceAsOf: before.asOf, heldCents: 7500n });
    expect((await entry('k4')).reason).toBe('held');
  });

  it('a price the old API stored while holding it is nobody\'s: the product stays out, and new units don\'t get it', async () => {
    await pack();
    await takeOut('k4', 'held');
    await saved([{ key: 'k4', cents: 7500n, asOf: daysAgo(1) }]);
    expect((await refreshItemPrice(ctx, await unit('k4', 3000n))).cents).toBe(3000n);
    for (const n of [0, 1]) {
      later(24 * n);
      expect((await upload(await open(), [...rest, ['k4', 7500]])).text).toContain('k4 $30.00 → $75.00');
      expect((await handle.db.select().from(schema.items).where(eq(schema.items.productKey, 'k4'))).map((i) => i.oracleFmvCents)).toEqual([3000n, 3000n]);
    }
    expect((await price('k4'))!.retailCents).toBe(3000n);
    // Not even as a sale: it is out for a person, or a reading near its last price.
    later(48);
    await upload(await open(), [...rest, ['k4', 1200, { regular: 3000 }]]);
    expect(await inPack('k4')).toEqual([]);
    later(72);
    await upload(await open(), [...rest, ['k4', 3300]]);
    expect(await inPack('k4')).toEqual([3300n]);
  });

  it('while the product is still in its pack: it stays, at what it is worth there, and is held', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 7500n, asOf: daysAgo(1) }]);
    expect((await upload(await open(), [...rest, ['k4', 7500]])).text).toContain('k4 $30.00 → $75.00');
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 3000n });
    expect(await price('k4')).toMatchObject({ retailCents: 3000n, heldCents: 7500n });
  });

  it("a unit with a price of its own never speaks for its product, nor does the odd one out", async () => {
    // As an earlier version left it: $36 in two packs, and one unit pinned at $11.99.
    const values = [400n, 600n, 900n, 1500n, 3600n];
    await pack(values);
    await pack(values, {}, { slug: 'second', keys: ['s0', 's1', 's2', 's3', 'k4'] });
    await pack(values, {}, { slug: 'third', keys: ['t0', 't1', 't2', 't3', 'k4'] });
    const k4 = (await handle.db.select().from(schema.items).where(eq(schema.items.productKey, 'k4'))).sort((a, b) => (a.id < b.id ? -1 : 1));
    await saved([{ key: 'k4', cents: 3600n, asOf: daysAgo(1) }]);
    // The first by id, both ways: pinned, then only at another value.
    for (const set of [{ oracleFmvCents: 1199n, fmvOverrideCents: 1199n, fmvOverrideReason: 'test' }, { oracleFmvCents: 1200n, fmvOverrideCents: null, fmvOverrideReason: null }]) {
      await handle.db.update(schema.items).set(set).where(eq(schema.items.id, k4[0]!.id));
      const text = await run('rebalance');
      expect(text).not.toContain('Held');
      expect(await inPack('k4')).toHaveLength(3);
      expect((await refreshItemPrice(ctx, await unit('k4', 3600n))).cents).toBe(3600n);
    }
    // Two of three at the lower one: that is what it is worth.
    await handle.db.update(schema.items).set({ oracleFmvCents: 1200n }).where(eq(schema.items.id, k4[1]!.id));
    expect((await refreshItemPrice(ctx, await unit('k4', 3600n))).cents).toBe(1200n);
    // Only pinned ones left: the stored price stands.
    await handle.db.update(schema.items).set({ oracleFmvCents: 1199n, fmvOverrideCents: 1199n, fmvOverrideReason: 'test' }).where(eq(schema.items.productKey, 'k4'));
    expect((await refreshItemPrice(ctx, await unit('k4', 3600n))).cents).toBe(3600n);
    expect((await upload(await open(), [...rest, ['k4', 3700]])).text).not.toContain('Held');
    expect((await price('k4'))!.retailCents).toBe(3700n);
  });

  it('a held product, read since at a good price, is back unless its store was read much later without it; on a person\'s price it is back anyway', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(1), regular: 3000n }]);
    await upload(await open(), [...rest, ['k4', 7500]]);
    expect((await entry('k4')).reason).toBe('held');
    await run('pack:pause', 'test-pack', 'looking');
    later(24);
    await upload(await open(), [...rest, ['k4', 3300]]);
    // Nobody could read the store for days: it is as good as the rest.
    later(24 * 5);
    await run('pack:activate', 'test-pack');
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 3300n });
    await run('pack:pause', 'test-pack', 'looking');
    await pack(VALUES, {}, { slug: 'other', keys: ['k0', 'k1', 'k2', 'k3', 'k9'] });
    later(24 * 6);
    expect((await upload(await open(), [...rest, ['k9', 3000]])).done).toBe(true);
    await run('pack:activate', 'test-pack');
    expect(await entry('k4')).toMatchObject({ status: 'removed', reason: 'unpriced' });
    await run('pack:pause', 'test-pack', 'looking');
    later(24 * 7);
    await byHand([['k4', 3300]]);
    later(24 * 10);
    await run('pack:activate', 'test-pack');
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 3300n });
  });

  it('approving an older upload does not end a hold a newer one made', async () => {
    const values = many(16);
    await pack(values);
    await pack(VALUES, {}, { slug: 'other', keys: ['k70', 'k71', 'k72', 'k73', 'k74'] });
    const id = await open();
    const far = [...rowsOf(values, 4), ['k74', 3100]] as Row[];
    expect((await upload(id, far.map(([k, c]) => [k, c, { at: T0 }]))).text).toContain('NOTHING WAS CHANGED');
    later(2);
    await upload(await open(), [['k74', 7500], ['k70', 400], ['k71', 600], ['k72', 900], ['k73', 1500], ...rowsOf(values)]);
    expect((await entry('k74')).reason).toBe('held');
    later(3);
    expect((await upload(id, far.map(([k, c]) => [k, c, { at: T0 }]), '--accept-removals')).text).toContain('NOT APPLIED k74');
    expect((await entry('k74')).reason).toBe('held');
    expect(await price('k74')).toMatchObject({ heldCents: 7500n });
  });

  it('nor does one read before a whole list left the product out bring it back', async () => {
    await pack();
    const id = await open();
    const before = clock.now;
    later(1);
    const left = rest.map(([key, cents]) => ({ productKey: key, retailCents: BigInt(cents), costCents: null, inStock: true, source: 'supplier', asOf: before }));
    await repriceAndRebalance(ctx, { type: 'system', name: 'test' }, { feed: { name: 'supplier', categories: ['lego'], rows: left } });
    expect((await entry('k4')).reason).toBe('unpriced');
    later(2);
    expect((await upload(id, all.map(([k, c]) => [k, c, { at: before }]))).text).toContain('NOT APPLIED k4');
    expect((await entry('k4')).reason).toBe('unpriced');
    later(4);
    await upload(await open(), all);
    expect(await entry('k4')).toEqual({ status: 'active', reason: null, cents: 3000n });
  });

  it("a person's file can't pass for a reading", async () => {
    await pack();
    for (const flags of [[], ['--only-listed']]) {
      file(all);
      await expect(run('reprice', '--feed', 'day.csv', ...flags)).rejects.toThrow('source "manual"');
    }
    expect(await price('k0')).toBeUndefined();
  });
});

describe('one price command at a time', () => {
  /** Someone else holds the lock until `release`. */
  const hold = async () => {
    let release!: () => void;
    let held!: Promise<unknown>;
    await new Promise<void>((got) => {
      held = withPriceLock(ctx, async () => {
        got();
        await new Promise<void>((r) => (release = r));
      });
    });
    return async () => {
      release();
      await held;
    };
  };

  it('waits for the one before it, then prices the packs from what that one stored', async () => {
    await pack();
    const release = await hold();
    const waiting = byHand([['k4', 2700]]);
    await new Promise((r) => setTimeout(r, 300));
    expect(await price('k4')).toBeUndefined();
    await release();
    await waiting;
    expect((await entry('k4')).cents).toBe(2700n);
  });

  it('says so when it waited long enough, and has changed nothing', async () => {
    await pack();
    const id = await open();
    const release = await hold();
    PRICE_LOCK.waitMs = 200;
    try {
      await expect(upload(id, all)).rejects.toThrow('Another price command is running');
      await expect(byHand([['k4', 2700]])).rejects.toThrow('Another price command is running');
      // The tick goes on with everything else, and tries prices again in five minutes.
      expect(await runTick(ctx, { priceFeed: undefined, repriceHourUtc: 24 }, null)).toMatchObject({ resumed: null, drifted: [], soldOutWins: [] });
      // Ops hear, once, when the same one has it for half an hour.
      const busy = () => alerts.filter((a) => a.code === 'prices_busy').length;
      expect(busy()).toBe(0);
      await handle.db.execute(sql`update job_runs set started_at = now() - interval '31 minutes' where job = 'lock:prices'`);
      for (let i = 0; i < 2; i++) await runTick(ctx, { priceFeed: undefined, repriceHourUtc: 24 }, null);
      expect(busy()).toBe(1);
    } finally {
      PRICE_LOCK.waitMs = 20_000;
      await release();
    }
    expect(await price('k4')).toBeUndefined();
    expect(await upload(id, all)).toMatchObject({ done: true });
  });

  it('two uploads at once under one claim, with different prices: one is taken', async () => {
    await pack();
    const id = await open();
    const send = (cents: number) => {
      file(all.map(([k, c]) => [k, c + cents]), clock.now, id);
      const text = csv;
      const lines: string[] = [];
      return makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...x) => void lines.push(x.join(' ')), err: () => {} }, 'admin@rip.local', undefined, { readTextFile: async () => text })['stock:upload']!(['lego', id, '--feed', 'x']);
    };
    const both = await Promise.allSettled([send(100), send(200)]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(String((both.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason)).toContain('already sent a different file');
    const cents = both[0]!.status === 'fulfilled' ? 3100n : 3200n;
    expect([(await price('k4'))!.retailCents, (await entry('k4')).cents]).toEqual([cents, cents]);
  });
});

describe('a pack that was not on sale while prices moved', () => {
  it('goes back on sale at the prices of today', async () => {
    await pack();
    await run('pack:pause', 'test-pack', 'looking');
    await upload(await open(), all.map(([k, c]) => [k, c + 100]));
    expect((await entry('k4')).cents).toBe(3000n);
    await run('pack:activate', 'test-pack');
    expect([await packStatus(), (await entry('k0')).cents, (await entry('k4')).cents]).toEqual(['active', 500n, 3100n]);
  });

  it("takes back what an earlier version removed as sold out, at a price it stored in the last 3 days", async () => {
    await pack();
    await run('pack:pause', 'test-pack', 'looking');
    await takeOut('k3', 'out_of_stock');
    await takeOut('k4', 'out_of_stock');
    await takeOut('k0', 'unpriced');
    await saved([
      { key: 'k3', cents: 1500n, asOf: daysAgo(1), inStock: false },
      { key: 'k4', cents: 3000n, asOf: daysAgo(3), inStock: false },
      { key: 'k0', cents: 400n, asOf: daysAgo(1) },
    ]);
    await run('pack:activate', 'test-pack');
    expect([await packStatus(), await entry('k3'), (await entry('k4')).reason, (await entry('k0')).reason]).toEqual(['active', { status: 'active', reason: null, cents: 1500n }, 'out_of_stock', 'unpriced']);
  });

  it('a draft too, and one the tick brings back', async () => {
    const { id } = await pack();
    for (const state of [{ status: 'draft' as const }, { status: 'paused' as const, pausedBy: 'ev_guard', pausedReason: 'test' }]) {
      later(state.status === 'draft' ? 0 : 24);
      const cents = state.status === 'draft' ? 100 : 200;
      await handle.db.update(schema.packs).set({ status: 'paused', pausedBy: 'admin', pausedReason: 'test' }).where(eq(schema.packs.id, id));
      await upload(await open(), all.map(([k, c]) => [k, c + cents]));
      await handle.db.update(schema.packs).set(state).where(eq(schema.packs.id, id));
      if (state.status === 'draft') await run('pack:activate', 'test-pack');
      else await runTick(ctx, { priceFeed: undefined, repriceHourUtc: 24 }, null);
      expect([await packStatus(), (await entry('k4')).cents]).toEqual(['active', 3000n + BigInt(cents)]);
    }
  });

  it('not at a stored price nobody accepted: at what it is worth there', async () => {
    const { id } = await pack();
    await handle.db.update(schema.packs).set({ status: 'paused', pausedBy: 'admin', pausedReason: 'test' }).where(eq(schema.packs.id, id));
    await saved([{ key: 'k4', cents: 7500n, asOf: daysAgo(1) }]);
    await run('pack:activate', 'test-pack');
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 3000n });
  });
});

describe('a product in two packs, one of them paused', () => {
  /** $30 in both. */
  const two = async () => {
    await pack();
    await pack(VALUES, {}, { slug: 'paused', keys: ['p0', 'p1', 'p2', 'p3', 'k4'] });
    await run('pack:pause', 'paused', 'looking');
  };
  const night = async (n: number, cents: number) => {
    later(24 * n);
    return (await upload(await open(), [...rest, ['k4', cents]])).text;
  };
  const worth = async (slug: string) =>
    (await handle.db.select({ status: schema.poolEntries.status, reason: schema.poolEntries.removedReason, cents: schema.items.oracleFmvCents })
      .from(schema.poolEntries).innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId)).innerJoin(schema.packs, eq(schema.packs.id, schema.poolEntries.packId))
      .where(and(eq(schema.items.productKey, 'k4'), eq(schema.packs.slug, slug))))[0]!;

  it('has one price: small moves add up, and both sell it at the last one', async () => {
    await two();
    expect(await night(0, 4200)).not.toContain('Held');
    expect(await night(1, 4600)).not.toContain('Held');
    expect((await price('k4'))!.retailCents).toBe(4600n);
    await run('pack:activate', 'paused');
    expect([(await worth('test-pack')).cents, (await worth('paused')).cents]).toEqual([4600n, 4600n]);
  });

  it('too old to stay in one, it is out of the other too when that goes back on sale; read again, it is back in both', async () => {
    await two();
    await night(0, 3000);
    later(24 * 4);
    expect((await upload(await open(), rest)).done).toBe(true);
    await run('pack:activate', 'paused');
    for (const slug of ['test-pack', 'paused']) expect(await worth(slug)).toMatchObject({ status: 'removed', reason: 'unpriced' });
    await run('pack:pause', 'paused', 'looking');
    await night(5, 3100);
    await run('pack:activate', 'paused');
    for (const slug of ['test-pack', 'paused']) expect(await worth(slug)).toEqual({ status: 'active', reason: null, cents: 3100n });
  });

  it('a store nobody could read since keeps its products, however old, in a pack that goes back on sale', async () => {
    await two();
    await night(0, 3000);
    later(24 * 9);
    expect((await upload(await open(), [['k0', 400]])).done).toBe(false);
    await run('pack:activate', 'paused');
    for (const slug of ['test-pack', 'paused']) expect((await worth(slug)).status).toBe('active');
  });

  it("out as too old, a person's price brings it back in both", async () => {
    await two();
    await run('pack:activate', 'paused');
    await night(0, 3000);
    later(24 * 4);
    await upload(await open(), rest);
    await run('pack:pause', 'paused', 'looking');
    later(24 * 4 + 1);
    await byHand([['k4', 3200]]);
    await run('pack:activate', 'paused');
    for (const slug of ['test-pack', 'paused']) expect(await worth(slug)).toEqual({ status: 'active', reason: null, cents: 3200n });
  });

  it('priced before this version, keeps its value in both until a price is accepted, then has that in both', async () => {
    await two();
    const loose = await unit('k4', 3000n);
    const looseWorth = async () => (await handle.db.select().from(schema.items).where(eq(schema.items.id, loose)))[0]!.oracleFmvCents;
    await handle.db.update(schema.items).set({ oracleFmvCents: 2997n }).where(eq(schema.items.productKey, 'k4'));
    await saved([{ key: 'k4', cents: 2997n, asOf: daysAgo(1) }]);
    await run('pack:activate', 'paused');
    expect(await night(0, 7500)).toContain('Held');
    for (const slug of ['test-pack', 'paused']) expect((await worth(slug)).cents).toBe(2997n);
    expect(await looseWorth()).toBe(2997n);
    await night(1, 2997);
    expect(await looseWorth()).toBe(3000n);
    for (const slug of ['test-pack', 'paused']) expect((await worth(slug)).cents).toBe(3000n);
  });

  it('is held for both, though never read before; once a person accepts it, for both too', async () => {
    await two();
    expect(await night(0, 7500)).toContain('k4 $30.00 → $75.00');
    expect(await price('k4')).toMatchObject({ retailCents: 3000n, inStock: null, source: 'catalog', heldCents: 7500n });
    await run('pack:activate', 'paused');
    for (const slug of ['test-pack', 'paused']) expect(await worth(slug)).toEqual({ status: 'removed', reason: 'held', cents: 3000n });
    // Not by itself, on another run.
    await run('pack:pause', 'paused', 'looking');
    await run('rebalance');
    await run('pack:activate', 'paused');
    for (const slug of ['test-pack', 'paused']) expect((await worth(slug)).status).toBe('removed');
    await run('pack:pause', 'paused', 'looking');
    later(1);
    await byHand([['k4', 7500]], '--accept-moves');
    expect(await worth('test-pack')).toEqual({ status: 'active', reason: null, cents: 7500n });
    expect((await worth('paused')).status).toBe('removed');
    await run('pack:activate', 'paused');
    expect(await worth('paused')).toEqual({ status: 'active', reason: null, cents: 7500n });
  });
});

describe('sales', () => {
  const night = async (n: number, row: Row) => {
    later(24 * n);
    return (await upload(await open(), [...rest, row])).text;
  };
  it('is one only if the store shows a higher regular price, near the catalog\'s', async () => {
    await pack();
    expect(await night(0, ['k4', 1200, { regular: 3000 }])).not.toContain('Held');
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 1200n });
    // Back to full price: it was on sale.
    expect(await night(1, ['k4', 3000])).not.toContain('Held');
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 3000n });
  });

  it('a sale that ended before the first reading since the update: stays in at the old price, and ops are told, until a sale or a person says more', async () => {
    const legacy = async () => {
      await handle.db.delete(schema.productPrices);
      await handle.db.update(schema.items).set({ oracleFmvCents: 1200n }).where(eq(schema.items.productKey, 'k4'));
      await saved([{ key: 'k4', cents: 1200n, asOf: new Date(clock.now.getTime() - 24 * HOUR) }]);
    };
    await pack();
    await legacy();
    for (const n of [0, 1, 4]) {
      alerts.length = 0;
      expect(await night(n, ['k4', 3000])).toContain('k4 $12.00 → $30.00');
      expect(await entry('k4')).toMatchObject({ status: 'active', cents: 1200n });
      expect(await price('k4')).toMatchObject({ retailCents: 1200n, heldCents: 3000n });
      expect(alerts.filter((a) => a.code === 'reprice_held').map((a) => a.message)).toEqual(n === 0 ? [expect.stringContaining('stay in their packs at the old price')] : []);
      await run('rebalance');
      expect((await entry('k4')).status).toBe('active');
    }
    // Its page doesn't load one evening: it was read the day before, so it isn't too old.
    later(24 * 5);
    await upload(await open(), rest);
    expect((await entry('k4')).status).toBe('active');
    // On sale again, with its regular price: now its end is known for one.
    expect(await night(6, ['k4', 1300, { regular: 3000 }])).not.toContain('Held');
    expect(await price('k4')).toMatchObject({ retailCents: 1300n, regularCents: 3000n, heldCents: null });
    expect(await night(7, ['k4', 3000])).not.toContain('Held');
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 3000n });
    // Or a person.
    later(24 * 8);
    await legacy();
    await upload(await open(), [...rest, ['k4', 3000]]);
    await byHand([['k4', 3000]], '--accept-moves');
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 3000n });
    expect((await price('k4'))!.heldCents).toBeNull();
    // A fall is held as ever.
    later(24 * 9);
    await legacy();
    await upload(await open(), [...rest, ['k4', 500]]);
    expect(await entry('k4')).toMatchObject({ status: 'removed', reason: 'held' });
  });

  it('several that ended at once: the store is read all the same', async () => {
    await pack();
    await handle.db.update(schema.items).set({ oracleFmvCents: 600n }).where(eq(schema.items.productKey, 'k3'));
    await handle.db.update(schema.items).set({ oracleFmvCents: 1200n }).where(eq(schema.items.productKey, 'k4'));
    await saved([{ key: 'k3', cents: 600n, asOf: daysAgo(1) }, { key: 'k4', cents: 1200n, asOf: daysAgo(1) }]);
    expect(await upload(await open(), all)).toMatchObject({ done: true });
    expect([(await entry('k3')).status, (await entry('k4')).status]).toEqual(['active', 'active']);
  });

  it('a full price near the catalog is held when the price before it was no sale', async () => {
    await pack();
    await byHand([['k4', 1800]]);
    expect(await night(1, ['k4', 3300])).toContain('k4 $18.00 → $33.00');
    expect(await entry('k4')).toMatchObject({ status: 'removed', reason: 'held', cents: 1800n });
    expect((await price('k4'))!.retailCents).toBe(1800n);
  });

  it('a big fall without a regular price, from a far regular price, or to almost nothing is held', async () => {
    await pack();
    for (const [i, row] of ([['k4', 1200], ['k4', 1200, { regular: 9000 }], ['k4', 300, { regular: 3000 }]] as Row[]).entries()) {
      expect(await night(i, row)).toContain('Held for review');
    }
    expect((await entry('k4')).cents).toBe(3000n);
  });

  it('a further fall is not the end of a sale, nor is a rise to some other price', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, regular: 3300n, asOf: daysAgo(1) }]);
    expect(await night(0, ['k4', 1200])).toContain('k4 $30.00 → $12.00');
    await handle.db.delete(schema.productPrices);
    const k4 = (await handle.db.select().from(schema.items).where(eq(schema.items.productKey, 'k4')))[0]!;
    await handle.db.update(schema.items).set({ oracleFmvCents: 1200n }).where(eq(schema.items.id, k4.id));
    await saved([{ key: 'k4', cents: 1200n, regular: 3000n, asOf: daysAgo(1) }]);
    expect(await night(1, ['k4', 2200])).toContain('k4 $12.00 → $22.00');
    // Out as held now: even the regular price waits for a person.
    expect(await night(2, ['k4', 3100])).toContain('k4 $12.00 → $31.00');
    await byHand([['k4', 3100]], '--accept-moves');
    expect(await entry('k4')).toMatchObject({ status: 'active', cents: 3100n });
  });

  it('a misread $75 is held every evening, and never becomes the price of anything', async () => {
    await pack();
    await saved([{ key: 'k4', cents: 3000n, asOf: daysAgo(1), regular: 3000n }]);
    for (let i = 0; i < 3; i++) {
      expect(await night(i, ['k4', 7500])).toContain('k4 $30.00 → $75.00');
      expect(await entry('k4')).toMatchObject({ status: 'removed', reason: 'held', cents: 3000n });
      expect((await price('k4'))!.retailCents).toBe(3000n);
    }
    expect((await refreshItemPrice(ctx, await unit('k4', 3000n))).cents).toBe(3000n);
    await byHand([['k4', 7500]], '--accept-moves');
    expect((await price('k4'))!.retailCents).toBe(7500n);
  });
});

describe('an upload that fails half way', () => {
  it('stops at once when it loses the lock: no more prices, and the claim is not finished', async () => {
    await pack();
    await pack(VALUES, {}, { slug: 'test-pack-2', from: 5 });
    const id = await open();
    const rows: Row[] = Array.from({ length: 10 }, (_, i) => [`k${i}`, Number(VALUES[i % 5]) + 100]);
    // The first pack's own transaction ends the lock's connection.
    await handle.db.execute(`create or replace function cut() returns trigger language plpgsql as $$ begin
      if exists (select 1 from product_prices) then
        perform pg_terminate_backend(pid) from pg_locks where locktype = 'advisory' and granted and pid <> pg_backend_pid() and database = (select oid from pg_database where datname = current_database());
        perform pg_sleep(0.2);
      end if; return new; end $$`);
    await handle.db.execute('create trigger cut before insert on pack_odds_revisions for each row execute function cut()');
    try {
      await expect(upload(id, rows)).rejects.toThrow();
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      await handle.db.execute('drop trigger cut on pack_odds_revisions; drop function cut()');
    }
    expect((await entry('k5')).cents).toBe(400n);
    expect((await claim('lego')).why).toContain('being read');
    expect(await upload(id, rows)).toMatchObject({ done: true });
    expect([(await entry('k0')).cents, (await entry('k5')).cents]).toEqual([500n, 500n]);
  });

  it('sent again, still knows what it held on the first try', async () => {
    await pack();
    const id = await open();
    const far: Row[] = [...rest, ['k4', 7500]];
    await handle.db.execute(`create or replace function no_odds() returns trigger language plpgsql as $$ begin if exists (select 1 from product_prices) then raise exception 'no room'; end if; return new; end $$`);
    await handle.db.execute('create trigger no_odds before insert on pack_odds_revisions for each row execute function no_odds()');
    try {
      await expect(upload(id, far)).rejects.toThrow('test-pack');
    } finally {
      await handle.db.execute('drop trigger no_odds on pack_odds_revisions; drop function no_odds()');
    }
    const { text } = await upload(id, far);
    expect(text).toContain('k4 $30.00 → $75.00');
    expect(text).not.toContain('NOT APPLIED');
    expect((await entry('k4')).reason).toBe('held');
  });

  it('never sent again: what it found too old is out of the pack that failed too, at the next re-solve', async () => {
    await pack();
    await pack(VALUES, {}, { slug: 'zz-pack', keys: ['k0', 'k1', 'k2', 'k3', 'k4'] });
    await upload(await open(), all);
    later(24 * 4);
    const zz = (await handle.db.select().from(schema.packs).where(eq(schema.packs.slug, 'zz-pack')))[0]!.id;
    await handle.db.execute(`create or replace function no_odds() returns trigger language plpgsql as $$ begin if new.pack_id = '${zz}' and exists (select 1 from product_prices where retail_cents = 1600) then raise exception 'no room'; end if; return new; end $$`);
    await handle.db.execute('create trigger no_odds before insert on pack_odds_revisions for each row execute function no_odds()');
    try {
      await expect(upload(await open(), [...rest.slice(0, 3), ['k3', 1600]])).rejects.toThrow('zz-pack');
    } finally {
      await handle.db.execute('drop trigger no_odds on pack_odds_revisions; drop function no_odds()');
    }
    expect(await inPack('k4')).toEqual([3000n]);
    later(24 * 4 + 5);
    await run('rebalance');
    expect(await inPack('k4')).toEqual([]);
  });

  it('leaves the claim open, and sending it again finishes the job', async () => {
    await pack();
    const id = await open();
    const sale: Row[] = [...rest, ['k4', 1200, { regular: 3000 }]];
    await handle.db.execute(`create or replace function no_odds() returns trigger language plpgsql as $$ begin if exists (select 1 from product_prices) then raise exception 'no room'; end if; return new; end $$`);
    await handle.db.execute('create trigger no_odds before insert on pack_odds_revisions for each row execute function no_odds()');
    try {
      await expect(upload(id, sale, '--accept-removals')).rejects.toThrow('test-pack');
    } finally {
      await handle.db.execute('drop trigger no_odds on pack_odds_revisions; drop function no_odds()');
    }
    expect([(await price('k4'))!.retailCents, (await entry('k4')).cents]).toEqual([1200n, 3000n]);
    expect((await claim('lego')).why).toContain('being read');
    expect(await upload(id, sale)).toMatchObject({ done: true });
    expect([(await entry('k4')).cents, (await price('k4'))!.regularCents]).toEqual([1200n, 3000n]);
    // The answer was lost: asking again changes nothing and says the same.
    expect(await upload(id, sale)).toMatchObject({ done: true });
    expect((await price('k4'))!.retailCents).toBe(1200n);
  });
});
