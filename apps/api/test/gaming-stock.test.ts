// Gaming only sells what its stores have: the real packs, from stocking through a store check to a sellout.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  ensureSystemAccounts, ensureUserCashAccount, inTransaction, loadActivePool, nextStockSeq, postDepositSettled, purchasePack, recordStock, repriceAndRebalance, setPriceOverrides, STOCK_PROOF_MS,
  type Alert, type CoreContext, type DomainError,
} from '@rip/core';
import type { Env } from '../src/env';
import { loadCatalogs } from '../src/catalog';
import { createJobStepRunner, findSoldOutWins, pricingSteps } from '../src/jobs';
import { makeOps } from '../src/ops/commands';
import { INSTALLED_CATEGORIES, buildRegistry } from '../src/registry';
import { seedMayAssumeStock } from '../src/stock';
import { claimStore, sendOwedAlerts, uploadStore } from '../src/stock-check';
import definition from '../src/store-check.json' with { type: 'json' };

const handle = createTestDb();
const HOUR = 3_600_000;
const T0 = new Date('2026-12-31T23:05:00Z');
const clock = { now: T0 };
const alerts: Alert[] = [];
const ctx: CoreContext = { db: handle.db, registry: buildRegistry({}, INSTALLED_CATEGORIES.filter((c) => c.id === 'gaming')), seedKey: randomBytes(32), alerts: { send: (a) => void alerts.push(a) }, now: () => clock.now };
const actor = { type: 'system', name: 'test' } as const;
const out: string[] = [];
let csv = '';
const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'admin@rip.local', undefined, { readTextFile: async () => csv });
const run = async (command: string, ...args: string[]) => {
  out.length = 0;
  await ops[command]!(args);
  return out.join('\n');
};
const { productPrices: prices, stockReadings: stock, poolEntries: entries, items, packs } = schema;

interface Product { key: string; store: string; cents: bigint; console: boolean }
let products: Product[] = [];
let player = '';
const at = (store: string) => products.filter((p) => p.store === store);
const consoles = () => products.filter((p) => p.console).map((p) => p.key);
/** What a Mac read at a store, sent as it sends it. */
async function check(store: string, soldOut: readonly string[] = [], skip: readonly string[] = []) {
  return send(store, at(store).filter((p) => !skip.includes(p.key)).map((p) => ({ ...p, says: String(!soldOut.includes(p.key)), price: p.cents })));
}
/** The same, row by row. `price`: null where it only says the stock. */
async function send(store: string, rows: Array<{ key: string; says: string; price: bigint | null; after?: number }>, ...args: string[]) {
  const { claim } = JSON.parse(await run('stock:claim', store)) as { claim: string };
  csv = ['product_key,retail_cents,cost_cents,in_stock,source,as_of,regular_cents', ...rows.map((p) => [p.key, p.price ?? '', p.price ?? '', p.says, `store-check:${store}`, `${claim}+${p.after ?? 0}`, p.price ?? ''].join(','))].join('\n');
  return JSON.parse((await run('stock:upload', store, claim, '--feed', 'day.csv', ...args)).split('\n').at(-1)!) as { done: boolean; why: string | null };
}
/** Every product read as in stock now, without going through ten uploads. */
const allInStock = async () => {
  await handle.db.insert(prices).values(products.map((p) => ({ productKey: p.key, retailCents: p.cents, costCents: p.cents, inStock: true, source: `store-check:${p.store}`, asOf: clock.now, priceSource: `store-check:${p.store}`, priceAsOf: clock.now, updatedAt: clock.now })));
  await inStock(products);
};
const inStock = async (list: Product[], is = true) => recordStock(handle.db, list.map((p) => ({ productKey: p.key, source: `store-check:${p.store}`, inStock: is, readAt: clock.now })), await nextStockSeq(handle.db), clock.now);
/** On sale, everything in stock. */
const open = async () => {
  await allInStock();
  await tick();
  expect(await statuses()).toEqual(['active', 'active']);
  alerts.length = 0;
};
const pack = async (slug: string) => (await handle.db.select().from(packs).where(eq(packs.slug, slug)))[0]!;
const statuses = async () => (await handle.db.select({ status: packs.status }).from(packs)).map((p) => p.status);
const inPack = async (slug: string) => (await handle.db.select({ key: items.productKey }).from(entries).innerJoin(items, eq(items.id, entries.itemId)).where(and(eq(entries.packId, (await pack(slug)).id), eq(entries.status, 'active')))).map((r) => r.key!);
const buy = async (slug: string) => purchasePack(ctx, { userId: player, packId: (await pack(slug)).id, idempotencyKey: randomUUID(), geo: { ipRegion: 'US-NC', addressRegion: null } });
const refusal = (slug: string) => buy(slug).then(() => 'bought', (e: DomainError) => e.code);
const codes = () => alerts.map((a) => a.code);
const failed: string[] = [];
const step = createJobStepRunner(ctx.alerts, { error: (o) => void failed.push((o as { step: string }).step) });
const tick = (repriceHourUtc = 24) => pricingSteps(step, ctx, { priceFeed: undefined, repriceHourUtc }, null);
const pulls = async () => (await handle.db.select().from(schema.pulls)).length;

/** Tests start from the packs as `catalog:stock` leaves them: copied once, as stocking is slow. */
const kept = ['packs', 'items', 'pool_entries'];
beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
  const [u] = await handle.db.insert(schema.users).values({ email: 'player@rip.local', displayName: 'Player' }).returning();
  player = u!.id;
  await handle.db.insert(schema.featureFlagUsers).values({ flag: 'category:gaming', userId: player, enabled: true });
  await inTransaction(handle.db, async (tx) => {
    const amount = 100_000n;
    const [d] = await tx.insert(schema.deposits).values({ userId: player, provider: 'test', amountCents: amount, idempotencyKey: randomUUID(), status: 'succeeded' }).returning();
    await ensureUserCashAccount(tx, player);
    await postDepositSettled(tx, { depositId: d!.id, userId: player, amount, provider: 'test' });
  });
  await ops['catalog:stock']!(['--category', 'gaming', '--images', 'https://img.example.com/items']);
  const seen = new Map<string, Product>();
  for (const c of await loadCatalogs(ctx.registry)) for (const p of Object.values(c.pools).flat()) seen.set(p.key, { key: p.key, store: (p.unitAttributes(0) as { retailer: string }).retailer, cents: p.valueCents, console: !!p.chase });
  products = [...seen.values()];
  for (const t of kept) await handle.db.execute(sql.raw(`create table stocked_${t} as table ${t}`));
}, 120_000);
afterAll(async () => {
  for (const t of kept) await handle.db.execute(sql.raw(`drop table if exists stocked_${t}`));
  await handle.close();
});
beforeEach(async () => {
  clock.now = T0;
  alerts.length = 0;
  failed.length = 0;
  await handle.db.execute(sql.raw('delete from stock_readings; delete from product_prices; delete from job_runs; delete from alert_reminders'));
  // Only what these tests change: copies handed to the player stay.
  await handle.db.execute(sql.raw('update packs p set status = s.status, paused_reason = s.paused_reason, paused_by = s.paused_by, paused_at = s.paused_at from stocked_packs s where s.id = p.id'));
  await handle.db.execute(sql.raw('update pool_entries p set status = s.status, removed_at = s.removed_at, removed_reason = s.removed_reason, weight = s.weight, weight_steady = s.weight_steady, weight_wild = s.weight_wild from stocked_pool_entries s where s.id = p.id'));
  await handle.db.execute(sql.raw('update items i set oracle_fmv_cents = s.oracle_fmv_cents, fmv_override_cents = s.fmv_override_cents from stocked_items s where s.id = i.id'));
});

it('the check, the API and the seed agree on where only stock counts', () => {
  expect(definition.categories.filter((c) => 'onlyInStock' in c && c.onlyInStock).map((c) => c.id)).toEqual(buildRegistry({}).list().filter((c) => c.soldOutLeaves).map((c) => c.id));
  expect([undefined, '', 'production', 'staging', 'development', 'test'].map(seedMayAssumeStock)).toEqual([false, false, false, false, true, true]);
});

describe('a Gaming pack sells only what its stores have', () => {
  it('is stocked off sale, and goes on sale by itself once every store was read, at its published console odds', async () => {
    expect(await statuses()).toEqual(['paused', 'paused']);
    await tick();
    expect(await statuses()).toEqual(['paused', 'paused']);
    expect(await refusal('gaming-15')).toBe('PACK_UNAVAILABLE');
    for (const store of new Set(products.map((p) => p.store))) expect(await check(store), store).toMatchObject({ done: true });
    expect(await statuses()).toEqual(['active', 'active']);
    expect((await inPack('gaming-25')).filter((k) => consoles().includes(k))).toHaveLength(5);
    expect([await refusal('gaming-15'), await refusal('gaming-25')]).toEqual(['bought', 'bought']);
  }, 60_000);

  it('can’t be bought on readings we don’t have: no money taken, and ops told once', async () => {
    await open();
    await handle.db.delete(stock);
    const before = [await pulls(), await handle.db.select().from(schema.ledgerAccounts)];
    expect([await refusal('gaming-15'), await refusal('gaming-15')]).toEqual(['PACK_UNAVAILABLE', 'PACK_UNAVAILABLE']);
    expect([await pulls(), await handle.db.select().from(schema.ledgerAccounts)]).toEqual(before);
    expect(codes()).toEqual(['pack_stock_unproven']);
    await tick();
    expect(await statuses()).toEqual(['paused', 'paused']);
  });

  it('stops at once when all its consoles sell out in one evening, and comes back with them', async () => {
    await open();
    clock.now = new Date(T0.getTime() + 24 * HOUR);
    await inStock(products.filter((p) => p.store !== 'stoneagegamer'));
    expect(await check('stoneagegamer', consoles())).toMatchObject({ done: true });
    expect(await statuses()).toEqual(['paused', 'paused']);
    expect((await handle.db.select().from(stock).where(inArray(stock.productKey, consoles()))).map((p) => p.inStock)).toEqual(Array(5).fill(false));
    expect(codes()).toEqual(expect.arrayContaining(['pack_auto_paused', 'prizes_not_in_stock']));
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
    await tick();
    expect(await statuses()).toEqual(['paused', 'paused']);
    clock.now = new Date(clock.now.getTime() + 24 * HOUR);
    await inStock(products.filter((p) => p.store !== 'stoneagegamer'));
    expect(await check('stoneagegamer')).toMatchObject({ done: true });
    expect(await statuses()).toEqual(['active', 'active']);
  });

  it('takes out any number of sold-out prizes without waiting for a person', async () => {
    await open();
    const gone = at('miniaturemarket').slice(0, 15).map((p) => p.key);
    clock.now = new Date(T0.getTime() + HOUR);
    expect(await check('miniaturemarket', gone)).toMatchObject({ done: true });
    for (const slug of ['gaming-15', 'gaming-25']) expect((await inPack(slug)).filter((k) => gone.includes(k))).toEqual([]);
    expect(await refusal('gaming-15')).toBe('bought');
  });

  it('believes a small store: all but one sold out leave, that one stays', async () => {
    await open();
    const [stays, ...sold] = at('retrofighters').map((p) => p.key);
    clock.now = new Date(T0.getTime() + HOUR);
    await check('retrofighters', sold);
    await isOut(...sold);
    expect([...(await inPack('gaming-15')), ...(await inPack('gaming-25'))]).toContain(stays);
  });

  it('refuses a purchase between a sold-out reading and its pack’s new odds; the next tick takes the prize out', async () => {
    await open();
    const [sold] = consoles();
    await inStock(products.filter((p) => p.key === sold), false);
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
    await tick();
    expect(await inPack('gaming-25')).not.toContain(sold);
    expect(await refusal('gaming-25')).toBe('bought');
  });

  it('drops a prize no store check reads any more, as one from an earlier catalog', async () => {
    await open();
    const [old] = at('powera').map((p) => p.key);
    await handle.db.delete(stock).where(eq(stock.productKey, old!));
    expect(await refusal('gaming-15')).toBe('PACK_UNAVAILABLE');
    await tick();
    expect([...(await inPack('gaming-15')), ...(await inPack('gaming-25'))]).not.toContain(old);
  });

  it('a price set by hand doesn’t keep a sold-out prize in, nor does a full feed that doesn’t know bring one back', async () => {
    await open();
    const [sold] = consoles();
    const ids = (await handle.db.select({ id: items.id }).from(items).where(and(eq(items.productKey, sold!), eq(items.status, 'available')))).map((r) => r.id);
    await setPriceOverrides(ctx, actor, ids, 6000n, 'test');
    await inStock(products.filter((p) => p.key === sold), false);
    await tick();
    expect([...(await inPack('gaming-15')), ...(await inPack('gaming-25'))]).not.toContain(sold);
    const rows = products.map((p) => ({ productKey: p.key, retailCents: p.cents, costCents: p.cents, inStock: p.key === sold ? null : true, source: 'feed', asOf: clock.now }));
    await repriceAndRebalance(ctx, actor, { feed: { name: 'full', rows, categories: ['gaming'] } });
    expect([...(await inPack('gaming-15')), ...(await inPack('gaming-25'))]).not.toContain(sold);
  });

  it('a store nobody reads any more: its prizes leave after 36 hours, and ops hear of it, never read included', async () => {
    await open();
    const silent = at('steelseries').map((p) => p.key);
    clock.now = new Date(T0.getTime() + STOCK_PROOF_MS);
    await inStock(products.filter((p) => p.store !== 'steelseries'));
    await handle.db.delete(prices).where(eq(prices.source, 'store-check:retrofighters'));
    await handle.db.delete(stock).where(eq(stock.source, 'store-check:retrofighters'));
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
    await tick(0);
    expect((await inPack('gaming-25')).filter((k) => silent.includes(k))).toEqual([]);
    expect(await refusal('gaming-25')).toBe('bought');
    expect(alerts.find((a) => a.code === 'store_check_stale')?.message).toMatch(/retrofighters never/);
  });

  /** In no pack any more, and Gaming still sells. */
  const isOut = async (...keys: string[]) => {
    for (const slug of ['gaming-15', 'gaming-25']) expect((await inPack(slug)).filter((k) => keys.includes(k))).toEqual([]);
    expect(await refusal('gaming-15')).toBe('bought');
  };
  const later = (ms: number) => void (clock.now = new Date(clock.now.getTime() + ms));

  it('believes "sold out" from a store read too little, or that blocked us, and nothing else of it', async () => {
    await open();
    const [a, b, c] = at('miniaturemarket');
    later(HOUR);
    expect(await send('miniaturemarket', [{ ...a!, says: 'false', price: null }])).toMatchObject({ done: false });
    await isOut(a!.key);
    later(2 * HOUR);
    // Half of it and then a block: its "no" counts, and what it didn't say stays.
    expect(await send('miniaturemarket', [{ ...b!, says: 'false', price: b!.cents }, { ...c!, says: 'true', price: c!.cents }], '--blocked', 'the store refused us')).toMatchObject({ done: false });
    await isOut(a!.key, b!.key);
    expect([...(await inPack('gaming-15')), ...(await inPack('gaming-25'))]).toContain(c!.key);
    expect(codes()).not.toContain('store_check_gone');
  });

  it('a price held for review doesn’t hide "sold out", in a read store or a blocked one', async () => {
    await open();
    const [a, b, ...rest] = at('miniaturemarket');
    later(HOUR);
    await send('miniaturemarket', [{ ...a!, says: 'false', price: a!.cents * 3n }], '--blocked', 'the store refused us');
    await isOut(a!.key);
    later(25 * HOUR);
    await inStock(products.filter((p) => p.store !== 'miniaturemarket'));
    await send('miniaturemarket', [{ ...b!, says: 'false', price: b!.cents * 3n }, ...rest.map((p) => ({ ...p, says: 'true', price: p.cents }))]);
    await isOut(b!.key);
  });

  it('a price set by hand after "sold out" doesn’t bring the prize back', async () => {
    await open();
    const [a] = at('miniaturemarket');
    later(HOUR);
    await send('miniaturemarket', [{ ...a!, says: 'false', price: null }]);
    later(HOUR);
    for (const inStock of [null, true]) {
      await repriceAndRebalance(ctx, actor, { feed: { name: 'hand', rows: [{ productKey: a!.key, retailCents: a!.cents, costCents: null, inStock, source: 'manual', asOf: clock.now }] }, onlyListed: true });
      await isOut(a!.key);
    }
  });

  it('a page that is gone takes its prize out at once; most of a store’s gone tells ops too, once', async () => {
    await open();
    const [a, ...rest] = at('retrofighters');
    later(HOUR);
    await send('retrofighters', [{ ...a!, says: 'gone', price: null }, ...rest.map((p) => ({ ...p, says: 'true', price: p.cents }))]);
    await isOut(a!.key);
    expect(codes()).not.toContain('store_check_gone');
    later(24 * HOUR);
    await inStock(products.filter((p) => p.store !== 'retrofighters'));
    const gone = at('retrofighters').map((p) => ({ ...p, says: 'gone', price: null }));
    expect(await send('retrofighters', gone)).toMatchObject({ done: false });
    await isOut(...gone.map((p) => p.key));
    expect(codes().filter((x) => x === 'store_check_gone')).toHaveLength(1);
  });

  it('tells ops when most of a store turns sold out in one check, not when it still is', async () => {
    await open();
    const all = at('retrofighters').map((p) => p.key);
    const half = all.slice(0, all.length / 2);
    later(HOUR);
    await check('retrofighters', half);
    expect(codes()).not.toContain('store_check_sold_out');
    later(24 * HOUR);
    await inStock(products);
    await check('retrofighters', all.slice(0, half.length + 1));
    expect(alerts.filter((a) => a.code === 'store_check_sold_out').map((a) => a.message)).toEqual([expect.stringContaining(`${half.length + 1} of the ${all.length} products we read at retrofighters were in stock`)]);
    later(24 * HOUR);
    await check('retrofighters', all.slice(0, half.length + 1));
    expect(codes().filter((x) => x === 'store_check_sold_out')).toHaveLength(1);
  });

  it('an old "in stock" that comes in late doesn’t undo a newer "sold out"', async () => {
    await open();
    const [a] = at('retrofighters');
    later(HOUR);
    const { claim } = JSON.parse(await run('stock:claim', 'retrofighters')) as { claim: string };
    later(HOUR);
    await inStock([a!], false);
    csv = ['product_key,retail_cents,cost_cents,in_stock,source,as_of', ...at('retrofighters').map((p) => `${p.key},${p.cents},,true,store-check:retrofighters,${claim}+5`)].join('\n');
    await run('stock:upload', 'retrofighters', claim, '--feed', 'day.csv');
    await isOut(a!.key);
  });

  it('a reading sent again after a failure isn’t lost, and a preview notes nothing', async () => {
    await open();
    const [a] = at('retrofighters');
    later(HOUR);
    await send('retrofighters', [{ ...a!, says: 'false', price: null }], '--dry-run');
    expect([...(await inPack('gaming-15')), ...(await inPack('gaming-25'))]).toContain(a!.key);
    expect(out.join('\n')).toContain(`Not in stock, would leave their packs: ${a!.key}`);
  });

  it('a clock a second ahead loses no "sold out"; one far ahead refuses the upload, which can be sent again', async () => {
    await open();
    const [a, b] = at('retrofighters');
    later(HOUR);
    await send('retrofighters', [{ ...a!, says: 'false', price: null, after: 1 }]);
    await isOut(a!.key);
    later(2 * HOUR);
    const { claim } = JSON.parse(await run('stock:claim', 'retrofighters')) as { claim: string };
    csv = `product_key,retail_cents,cost_cents,in_stock,source,as_of\n${b!.key},,,false,store-check:retrofighters,${claim}+600`;
    const again = () => run('stock:upload', 'retrofighters', claim, '--feed', 'day.csv');
    alerts.length = 0;
    await expect(again()).rejects.toThrow(/sold out or gone, at a time that can't be right/);
    await expect(again()).rejects.toThrow(/Nothing was changed/);
    expect(codes()).toEqual(['store_check_failed']);
    later(600_000);
    await again();
    await isOut(a!.key, b!.key);
  });

  /** Each prize's last reading: is it in stock? */
  const said = async (...keys: string[]) => (await handle.db.select().from(stock).where(inArray(stock.productKey, keys))).map((r) => r.inStock);
  /** The five consoles' store, as read `after` seconds into the claim. */
  const consoleRows = (claim: string, says: boolean, after: number) =>
    ['product_key,retail_cents,cost_cents,in_stock,source,as_of', ...at('stoneagegamer').map((p) => `${p.key},${p.cents},,${p.console ? says : true},store-check:stoneagegamer,${claim}+${p.console ? after : 0}`)].join('\n');

  it('"sold out" sent by hand beats an "in stock" dated ahead of it, now and after the next tick', async () => {
    await open();
    later(HOUR);
    const { claim } = await claimStore(ctx, 'stoneagegamer');
    later(60_000);
    expect(await uploadStore(ctx, actor, { store: 'stoneagegamer', claim: claim!, csv: consoleRows(claim!, true, 180) })).toMatchObject({ done: true });
    later(60_000);
    csv = ['product_key,retail_cents,cost_cents,in_stock,source,as_of', ...products.filter((p) => p.console).map((p) => `${p.key},${p.cents},,false,manual,${clock.now.toISOString()}`)].join('\n');
    await run('reprice', '--category', 'gaming', '--only-listed', '--feed', 'day.csv');
    expect(await said(...consoles())).toEqual(Array(5).fill(false));
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
    later(5 * 60_000);
    await tick();
    expect((await inPack('gaming-25')).filter((k) => consoles().includes(k))).toEqual([]);
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
  });

  /** "Sold out", sent by hand for all five. */
  const soldOutByHand = async () => {
    csv = ['product_key,retail_cents,cost_cents,in_stock,source,as_of', ...products.filter((p) => p.console).map((p) => `${p.key},${p.cents},,false,manual,${clock.now.toISOString()}`)].join('\n');
    await run('reprice', '--category', 'gaming', '--only-listed', '--feed', 'day.csv');
  };
  const stayOut = async () => {
    expect(await said(...consoles())).toEqual(Array(5).fill(false));
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
    later(5 * 60_000);
    await tick();
    expect((await inPack('gaming-25')).filter((k) => consoles().includes(k))).toEqual([]);
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
  };
  /** While `fn` runs, nothing can be written to this table. */
  const unwritable = async (table: string, fn: () => Promise<unknown>) => {
    await handle.db.execute(sql.raw(`alter table ${table} add constraint broken check (false) not valid`));
    await fn().finally(() => handle.db.execute(sql.raw(`alter table ${table} drop constraint broken`)));
  };

  it.each([['dated ahead', 72, 10_000], ['on time', 30, 10_000], ['our clock set back since', 60, -1000]])('the same file sent again after a failure doesn’t undo a "sold out" from in between (%s)', async (_, after, passed) => {
    await open();
    later(HOUR);
    const { claim } = await claimStore(ctx, 'stoneagegamer');
    later(60_000);
    const upload = () => uploadStore(ctx, actor, { store: 'stoneagegamer', claim: claim!, csv: consoleRows(claim!, true, after) });
    await unwritable('product_prices', () => expect(upload()).rejects.toThrow(/preview failed/));
    expect(await said(...consoles())).toEqual(Array(5).fill(true));
    later(passed);
    await soldOutByHand();
    later(15_000);
    expect(await upload()).toMatchObject({ done: true });
    await stayOut();
  });

  /** A file of the consoles' store refused for one other prize, "sold out" at a time that can't be right. */
  const refusedRows = (claim: string, ahead: number, says = false) => {
    const other = at('stoneagegamer').find((p) => !p.console)!;
    const row = (is: boolean, after: number) => `${other.key},${other.cents},,${is},store-check:stoneagegamer,${claim}+${after}`;
    return consoleRows(claim, true, 72).replace(row(true, 0), row(says, ahead));
  };
  it.each([
    ['the same', (c: string) => refusedRows(c, 361), 1],
    ['with other line endings', (c: string) => refusedRows(c, 361).replaceAll('\n', '\r\n'), 1],
    ['corrected', (c: string) => refusedRows(c, 30), 1],
    ['the first of two refused', (c: string) => refusedRows(c, 361), 2],
  ])('nor does one refused at first for its time, sent again %s', async (_, again, refused) => {
    await open();
    later(HOUR);
    const { claim } = await claimStore(ctx, 'stoneagegamer');
    later(60_000);
    const upload = (csv: string) => uploadStore(ctx, actor, { store: 'stoneagegamer', claim: claim!, csv });
    for (let i = 0; i < refused; i++) await expect(upload(refusedRows(claim!, 361 + i))).rejects.toThrow(/can't be right/);
    later(10_000);
    await soldOutByHand();
    later(15_000);
    expect(await upload(again(claim!))).toMatchObject({ done: true });
    expect(await said(at('stoneagegamer').find((p) => !p.console)!.key)).toEqual([false]);
    await stayOut();
  });

  it('one refused for its time can be sent again corrected, and its "sold out" counts', async () => {
    await open();
    later(HOUR);
    const { claim } = await claimStore(ctx, 'stoneagegamer');
    later(60_000);
    const upload = (after: number) => uploadStore(ctx, actor, { store: 'stoneagegamer', claim: claim!, csv: consoleRows(claim!, false, after) });
    await expect(upload(600)).rejects.toThrow(/can't be right/);
    expect(await said(...consoles())).toEqual(Array(5).fill(true));
    later(10_000);
    expect(await upload(30)).toMatchObject({ done: true });
    await stayOut();
  });

  it('a check begun after "sold out" brings the prizes back, also with our clock set back', async () => {
    await open();
    later(HOUR);
    await soldOutByHand();
    later(-60_000);
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
    expect(await check('stoneagegamer')).toMatchObject({ done: true });
    expect(await said(...consoles())).toEqual(Array(5).fill(true));
    expect((await inPack('gaming-25')).filter((k) => consoles().includes(k))).toHaveLength(5);
    expect(await refusal('gaming-25')).toBe('bought');
  });

  it.each([
    ['the older last', 'no', [1, 0], true], ['the older last', 'yes', [1, 0], false],
    ['the newer last', 'no', [0, 1], true], ['the newer last', 'yes', [0, 1], false],
    ['both at once', 'no', null, true], ['both at once', 'yes', null, false],
  ] as const)('of two checks of a store the one begun last counts: %s, the older says %s', async (_, __, order, newerSays) => {
    await open();
    later(HOUR);
    // Only one is let in at a time: the first is put aside while the second begins.
    const older = await claimStore(ctx, 'stoneagegamer');
    const its = eq(schema.jobRuns.job, `store_check:stoneagegamer:${older.claim}`);
    await handle.db.update(schema.jobRuns).set({ startedAt: new Date(clock.now.getTime() - 48 * HOUR) }).where(its);
    const newer = await claimStore(ctx, 'stoneagegamer');
    await handle.db.update(schema.jobRuns).set({ startedAt: clock.now }).where(its);
    later(60_000);
    // The older one's times say it is the newer.
    const send = [
      () => uploadStore(ctx, actor, { store: 'stoneagegamer', claim: older.claim!, csv: consoleRows(older.claim!, !newerSays, 50) }),
      () => uploadStore(ctx, actor, { store: 'stoneagegamer', claim: newer.claim!, csv: consoleRows(newer.claim!, newerSays, 5) }),
    ];
    if (order) for (const i of order) await send[i]!();
    else await Promise.all(send.map((f) => f()));
    expect(await said(...consoles())).toEqual(Array(5).fill(newerSays));
    expect(await refusal('gaming-25')).toBe(newerSays ? 'bought' : 'PACK_UNAVAILABLE');
  });

  it('a claim without a number, from before an update, can say "sold out" but not "in stock"', async () => {
    await open();
    const [a, ...rest] = consoles();
    const unnumbered = async (rows: (claim: string) => string) => {
      later(HOUR + 60_000);
      const { claim } = await claimStore(ctx, 'stoneagegamer');
      await handle.db.update(schema.jobRuns).set({ report: null }).where(eq(schema.jobRuns.job, `store_check:stoneagegamer:${claim}`));
      return uploadStore(ctx, actor, { store: 'stoneagegamer', claim: claim!, csv: rows(claim!) });
    };
    await inStock(products.filter((p) => p.key === a), false);
    // Not done for today: it is read again in an hour, with a number.
    expect(await unnumbered((c) => consoleRows(c, true, 0))).toMatchObject({ done: false, why: expect.stringContaining('before an update') });
    expect(await said(a!)).toEqual([false]);
    expect(await said(...rest)).toEqual(Array(4).fill(true));
    await unnumbered((c) => consoleRows(c, false, 0));
    await stayOut();
  });

  it('tells ops when what a store said before can’t be read', async () => {
    await open();
    later(HOUR);
    const { claim } = await claimStore(ctx, 'stoneagegamer');
    const upload = () => uploadStore(ctx, actor, { store: 'stoneagegamer', claim: claim!, csv: consoleRows(claim!, false, 0) });
    await handle.db.execute(sql.raw('alter table stock_readings rename to stock_away'));
    try {
      await expect(upload()).rejects.toThrow(/could not be saved.*still open/s);
      await expect(upload()).rejects.toThrow(/could not be saved/);
    } finally {
      await handle.db.execute(sql.raw('alter table stock_away rename to stock_readings'));
    }
    expect(codes()).toEqual(['store_check_failed']);
    expect(await upload()).toMatchObject({ done: true });
    await stayOut();
  });

  it.each(['the next tick', 'the same upload sent again'])('an alert about most of a store that couldn’t be sent goes with %s, once', async (how) => {
    await open();
    later(HOUR);
    const { claim } = await claimStore(ctx, 'retrofighters');
    const rows = ['product_key,retail_cents,cost_cents,in_stock,source,as_of', ...at('retrofighters').map((p) => `${p.key},${p.cents},,false,store-check:retrofighters,${claim}+0`)].join('\n');
    const upload = (c = ctx) => uploadStore(c, actor, { store: 'retrofighters', claim: claim!, csv: rows });
    const down: CoreContext = { ...ctx, alerts: { send: (a) => { if (a.code === 'store_check_sold_out') throw new Error('mail is down'); alerts.push(a); } } };
    const told = () => alerts.filter((a) => a.code === 'store_check_sold_out').map((a) => a.message);
    // The rest of that upload fails too, so what it changed is saved and a second try finds nothing new.
    await unwritable('product_prices', () => expect(upload(down)).rejects.toThrow(/preview failed/));
    expect(await upload(down)).toMatchObject({ done: true });
    expect(told()).toEqual([]);
    later(5 * 60_000);
    if (how === 'the next tick') await tick();
    else await upload();
    expect(told()).toEqual([expect.stringContaining(`${at('retrofighters').length} of the ${at('retrofighters').length} products we read at retrofighters were in stock`)]);
    later(HOUR);
    await tick();
    await upload();
    await tick();
    expect(told()).toHaveLength(1);
  });

  it('an alert whose sender died is sent by a later tick, not by two at once', async () => {
    const alert = { severity: 'critical', code: 'store_check_gone', message: 'm' };
    await handle.db.insert(schema.jobRuns).values({ job: 'store_alert:x', runDate: '2026-12-31', status: 'running', startedAt: clock.now, report: alert });
    later(5 * 60_000);
    await tick();
    expect(codes()).not.toContain('store_check_gone');
    later(5 * 60_000);
    await Promise.all([sendOwedAlerts(ctx), sendOwedAlerts(ctx)]);
    expect(alerts.filter((a) => a.code === 'store_check_gone')).toEqual([alert]);
  });

  it('a clock set back in the middle of an upload loses no "sold out"', async () => {
    await open();
    later(HOUR);
    const { claim } = await claimStore(ctx, 'stoneagegamer');
    later(60_000);
    // At the very edge of what is taken as our clocks differing, by the time the upload began.
    const upload = { store: 'stoneagegamer', claim: claim!, csv: consoleRows(claim!, false, 360) };
    let asked = 0;
    const back = { ...ctx, now: () => new Date(clock.now.getTime() - (asked++ ? 1000 : 0)) };
    expect(await uploadStore(back, actor, upload)).toMatchObject({ done: true });
    expect(await said(...consoles())).toEqual(Array(5).fill(false));
    expect(await statuses()).toEqual(['paused', 'paused']);
    later(5000);
    expect(await uploadStore(ctx, actor, upload)).toMatchObject({ done: true, notes: ['Already uploaded.'] });
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
  });

  it('tells ops the first time "sold out" can’t be saved, and takes it when it is sent again', async () => {
    await open();
    later(HOUR);
    const { claim } = await claimStore(ctx, 'stoneagegamer');
    const upload = () => uploadStore(ctx, actor, { store: 'stoneagegamer', claim: claim!, csv: consoleRows(claim!, false, 0) });
    await handle.db.execute(sql.raw('alter table stock_readings add constraint broken check (in_stock) not valid'));
    try {
      await expect(upload()).rejects.toThrow(/could not be saved.*still open/s);
      expect(codes()).toEqual(['store_check_failed']);
      expect(alerts[0]!.message).toContain(consoles()[0]);
      await expect(upload()).rejects.toThrow(/could not be saved/);
      expect(codes()).toEqual(['store_check_failed']);
    } finally {
      await handle.db.execute(sql.raw('alter table stock_readings drop constraint broken'));
    }
    expect(await upload()).toMatchObject({ done: true });
    expect(await said(...consoles())).toEqual(Array(5).fill(false));
  });

  it('doesn’t take "in stock" from a run that read too little of the store, nor call it done', async () => {
    await open();
    const [a] = at('retrofighters');
    later(HOUR);
    await send('retrofighters', [{ ...a!, says: 'false', price: null }]);
    later(2 * HOUR);
    expect(await send('retrofighters', [{ ...a!, says: 'true', price: a!.cents }])).toMatchObject({ done: false, why: `only 1 of the ${at('retrofighters').length} products we read there got a price` });
    await isOut(a!.key);
    later(2 * HOUR);
    expect(await check('retrofighters')).toMatchObject({ done: true });
    expect([...(await inPack('gaming-15')), ...(await inPack('gaming-25'))]).toContain(a!.key);
  });

  it('flags a win once its reading is too old to sell on', async () => {
    await open();
    await buy('gaming-25');
    const flagged = async () => [...new Set((await findSoldOutWins(ctx, clock.now)).map((w) => w.reason))];
    expect(await flagged()).toEqual([]);
    later(STOCK_PROOF_MS);
    expect(await flagged()).toEqual(['stale_stock']);
  });

  it('flags a win of a prize whose last word was "sold out", whatever its price says since', async () => {
    await open();
    await buy('gaming-25');
    const [won] = (await handle.db.select({ key: items.productKey }).from(schema.pulls).innerJoin(items, eq(items.id, schema.pulls.itemId)).orderBy(sql`${schema.pulls.createdAt} desc`).limit(1)).map((r) => r.key!);
    await inStock(products.filter((p) => p.key === won), false);
    expect((await handle.db.select().from(prices).where(eq(prices.productKey, won!)))[0]!.inStock).toBe(true);
    expect((await findSoldOutWins(ctx, clock.now)).filter((w) => w.productKey === won)).not.toEqual([]);
  });

  it('a failure to drop them stops nothing else of the tick, and ops hear of it', async () => {
    await open();
    // The first thing a tick asks is which categories this step is for.
    const broken = () => {
      let asked = false;
      const list = () => {
        if (asked) return ctx.registry.list();
        asked = true;
        throw new Error('broken');
      };
      return { ...ctx, registry: Object.assign(Object.create(ctx.registry) as typeof ctx.registry, { list }) };
    };
    for (let i = 0; i < 3; i++) await pricingSteps(step, broken(), { priceFeed: undefined, repriceHourUtc: 24 }, null);
    expect(failed).toEqual(['stock', 'stock', 'stock']);
    expect(alerts.find((a) => a.code === 'JOBS_FAILING')?.message).toMatch(/stock has failed 3 times/);
    const ran: string[] = [];
    await pricingSteps(async (name) => void ran.push(name), ctx, { priceFeed: undefined, repriceHourUtc: 24 }, null);
    expect(ran).toEqual(['stock', 'pricing', 'store alerts']);
  });

  it('has a pool whose every entry can be won', async () => {
    await open();
    await tick();
    for (const p of await handle.db.select().from(packs)) expect((await loadActivePool(handle.db, p.id)).every((e) => e.weight >= 1)).toBe(true);
    expect(await statuses()).toEqual(['active', 'active']);
  });
});
