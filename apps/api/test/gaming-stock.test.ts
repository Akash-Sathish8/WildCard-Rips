// Gaming only sells what its stores have: the real packs, from stocking through a store check to a sellout.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  ensureSystemAccounts, ensureUserCashAccount, inTransaction, loadActivePool, postDepositSettled, purchasePack, repriceAndRebalance, setPriceOverrides, STOCK_PROOF_MS,
  type Alert, type CoreContext, type DomainError,
} from '@rip/core';
import type { Env } from '../src/env';
import { loadCatalogs } from '../src/catalog';
import { runTick } from '../src/jobs';
import { makeOps } from '../src/ops/commands';
import { INSTALLED_CATEGORIES, buildRegistry } from '../src/registry';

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
const { productPrices: prices, poolEntries: entries, items, packs } = schema;

interface Product { key: string; store: string; cents: bigint; console: boolean }
let products: Product[] = [];
let player = '';
const at = (store: string) => products.filter((p) => p.store === store);
const consoles = () => products.filter((p) => p.console).map((p) => p.key);
/** What a Mac read at a store, sent as it sends it. */
async function check(store: string, soldOut: readonly string[] = [], skip: readonly string[] = []) {
  const { claim } = JSON.parse(await run('stock:claim', store)) as { claim: string };
  csv = ['product_key,retail_cents,cost_cents,in_stock,source,as_of,regular_cents', ...at(store).filter((p) => !skip.includes(p.key)).map((p) => [p.key, p.cents, p.cents, !soldOut.includes(p.key), `store-check:${store}`, `${claim}+0`, p.cents].join(','))].join('\n');
  return JSON.parse((await run('stock:upload', store, claim, '--feed', 'day.csv')).split('\n').at(-1)!) as { done: boolean; why: string | null };
}
/** Every product read as in stock now, without going through ten uploads. */
const allInStock = () =>
  handle.db.insert(prices).values(products.map((p) => ({ productKey: p.key, retailCents: p.cents, costCents: p.cents, inStock: true, source: `store-check:${p.store}`, asOf: clock.now, priceSource: `store-check:${p.store}`, priceAsOf: clock.now, updatedAt: clock.now })));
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
const tick = () => runTick(ctx, { repriceHourUtc: 24 } as Parameters<typeof runTick>[1], null);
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
  await handle.db.execute(sql.raw('delete from product_prices; delete from job_runs; delete from alert_reminders'));
  // Only what these tests change: copies handed to the player stay.
  await handle.db.execute(sql.raw('update packs p set status = s.status, paused_reason = s.paused_reason, paused_by = s.paused_by, paused_at = s.paused_at from stocked_packs s where s.id = p.id'));
  await handle.db.execute(sql.raw('update pool_entries p set status = s.status, removed_at = s.removed_at, removed_reason = s.removed_reason, weight = s.weight, weight_steady = s.weight_steady, weight_wild = s.weight_wild from stocked_pool_entries s where s.id = p.id'));
  await handle.db.execute(sql.raw('update items i set oracle_fmv_cents = s.oracle_fmv_cents, fmv_override_cents = s.fmv_override_cents from stocked_items s where s.id = i.id'));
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
    await handle.db.delete(prices);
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
    await handle.db.update(prices).set({ asOf: clock.now });
    await handle.db.update(prices).set({ asOf: T0, priceAsOf: T0 }).where(inArray(prices.productKey, at('stoneagegamer').map((p) => p.key)));
    expect(await check('stoneagegamer', consoles())).toMatchObject({ done: true });
    expect(await statuses()).toEqual(['paused', 'paused']);
    expect((await handle.db.select().from(prices).where(inArray(prices.productKey, consoles()))).map((p) => p.inStock)).toEqual(Array(5).fill(false));
    expect(codes()).toEqual(expect.arrayContaining(['pack_auto_paused', 'prizes_not_in_stock']));
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
    await tick();
    expect(await statuses()).toEqual(['paused', 'paused']);
    clock.now = new Date(clock.now.getTime() + 24 * HOUR);
    await handle.db.update(prices).set({ asOf: clock.now }).where(sql`${prices.source} <> 'store-check:stoneagegamer'`);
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

  it('believes a small store: two of three sold out leave, the third stays', async () => {
    await open();
    const [a, b, c] = at('hyte').map((p) => p.key);
    clock.now = new Date(T0.getTime() + HOUR);
    await check('hyte', [a!, b!]);
    expect((await inPack('gaming-25')).filter((k) => [a, b, c].includes(k))).toEqual([c]);
  });

  it('refuses a purchase between a sold-out reading and its pack’s new odds; the next tick takes the prize out', async () => {
    await open();
    const [sold] = consoles();
    await handle.db.update(prices).set({ inStock: false }).where(eq(prices.productKey, sold!));
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
    await tick();
    expect(await inPack('gaming-25')).not.toContain(sold);
    expect(await refusal('gaming-25')).toBe('bought');
  });

  it('drops a prize no store check reads any more, as one from an earlier catalog', async () => {
    await open();
    const [old] = at('powera').map((p) => p.key);
    await handle.db.delete(prices).where(eq(prices.productKey, old!));
    expect(await refusal('gaming-15')).toBe('PACK_UNAVAILABLE');
    await tick();
    expect([...(await inPack('gaming-15')), ...(await inPack('gaming-25'))]).not.toContain(old);
  });

  it('a price set by hand doesn’t keep a sold-out prize in, nor does a full feed that doesn’t know bring one back', async () => {
    await open();
    const [sold] = consoles();
    const ids = (await handle.db.select({ id: items.id }).from(items).where(and(eq(items.productKey, sold!), eq(items.status, 'available')))).map((r) => r.id);
    await setPriceOverrides(ctx, actor, ids, 6000n, 'test');
    await handle.db.update(prices).set({ inStock: false }).where(eq(prices.productKey, sold!));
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
    await handle.db.update(prices).set({ asOf: clock.now }).where(sql`${prices.source} <> 'store-check:steelseries'`);
    await handle.db.delete(prices).where(eq(prices.source, 'store-check:hyte'));
    expect(await refusal('gaming-25')).toBe('PACK_UNAVAILABLE');
    await runTick(ctx, { repriceHourUtc: 0 } as Parameters<typeof runTick>[1], null);
    expect((await inPack('gaming-25')).filter((k) => silent.includes(k))).toEqual([]);
    expect(await refusal('gaming-25')).toBe('bought');
    expect(alerts.find((a) => a.code === 'store_check_stale')?.message).toMatch(/hyte never/);
  });

  it('has a pool whose every entry can be won', async () => {
    await open();
    await tick();
    for (const p of await handle.db.select().from(packs)) expect((await loadActivePool(handle.db, p.id)).every((e) => e.weight >= 1)).toBe(true);
    expect(await statuses()).toEqual(['active', 'active']);
  });
});
