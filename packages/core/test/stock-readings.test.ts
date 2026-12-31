import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { inTransaction, lockPack, parseFeedCsv, purchasePack, recordStock, repriceAndRebalance, solveWeights, STOCK_PROOF_MS, stockProven, stockReadings, unprovenStock } from '../src/index';
import { createActivePack, createItems, createUser, GEO_NC, idem, makeEnv, resetData, widgetsPlugin } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(async () => {
  await resetData(env);
  env.alerts.length = 0;
});
afterEach(() => {
  delete widgetsPlugin.soldOutLeaves;
});

describe('what a store said of its stock', () => {
  const now = new Date('2026-12-31T12:00:00Z');
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const say = (inStock: boolean, minutes: number) => recordStock(env.ctx.db, [{ productKey: 'k', source: 'store-check:x', inStock, readAt: at(minutes) }], now);
  const held = async () => (await stockReadings(env.ctx.db, ['k'])).get('k');

  it('is the newest reading, in whatever order they come, and the "no" of two as new', async () => {
    await say(true, -10);
    await say(false, -20);
    expect(await held()).toMatchObject({ inStock: true, readAt: at(-10) });
    await say(false, -10);
    expect(await held()).toMatchObject({ inStock: false });
    await say(true, -10);
    expect(await held()).toMatchObject({ inStock: false });
    await say(true, -5);
    expect(await held()).toMatchObject({ inStock: true, readAt: at(-5) });
    await recordStock(env.ctx.db, [true, false, true].map((inStock) => ({ productKey: 'k', source: 'x', inStock, readAt: at(-1) })), now);
    expect(await held()).toMatchObject({ inStock: false, readAt: at(-1) });
  });

  it('is never one from the future, and one already stored doesn’t keep out the real ones after it', async () => {
    await say(true, 6);
    expect(await held()).toBeUndefined();
    const [id] = await createItems(env, [900n]);
    await env.ctx.db.update(schema.items).set({ productKey: 'k' }).where(eq(schema.items.id, id!));
    const packId = await createActivePack(env, [{ itemId: id!, weight: 1 }], { priceCents: 1000n, target: 9000, low: 8500, high: 9500 });
    const proven = async () => {
      const js = stockProven(await held(), now);
      expect((await unprovenStock(env.ctx.db, [packId], now)).length === 0).toBe(js);
      return js;
    };
    await env.ctx.db.insert(schema.stockReadings).values({ productKey: 'k', source: 'x', inStock: true, readAt: at(600) });
    expect(await proven()).toBe(false);
    await say(false, -1);
    expect(await held()).toMatchObject({ inStock: false, readAt: at(-1) });
    for (const [minutes, is] of [[4, true], [6, false], [-36 * 60 + 1, true], [-36 * 60, false]] as const) {
      await env.ctx.db.update(schema.stockReadings).set({ inStock: true, readAt: at(minutes) });
      expect(await proven(), `${minutes} minutes`).toBe(is);
    }
  });
});

describe('a purchase', () => {
  it('asks for the time once it has the pack: a reading that ran out while it waited doesn’t count', async () => {
    widgetsPlugin.soldOutLeaves = true;
    const values = [400n, 600n, 900n, 1500n, 3000n];
    const ids = await createItems(env, values);
    for (const [i, id] of ids.entries()) await env.ctx.db.update(schema.items).set({ productKey: `k${i}` }).where(eq(schema.items.id, id));
    const solved = solveWeights(values, { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 });
    if (!solved.ok) throw new Error('not solvable');
    const packId = await createActivePack(env, ids.map((itemId, i) => ({ itemId, weight: solved.weights[i]! })), { priceCents: 1000n, target: 9000, low: 8500, high: 9500 });
    const user = await createUser(env, 5_000n);
    const start = env.clock.now;
    await recordStock(env.ctx.db, ids.map((_, i) => ({ productKey: `k${i}`, source: 'store-check:x', inStock: true, readAt: start })), start);
    const buy = () => purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    try {
      env.clock.now = new Date(start.getTime() + STOCK_PROOF_MS - 1000);
      await buy();
      let isLocked = () => {};
      const locked = new Promise<void>((r) => (isLocked = r));
      let letGo = () => {};
      const released = new Promise<void>((r) => (letGo = r));
      const holder = inTransaction(env.ctx.db, async (tx) => {
        await lockPack(tx, packId);
        isLocked();
        await released;
      });
      await locked;
      const waiting = buy().then(() => 'bought', (e: Error & { code?: string }) => e.code ?? e.message);
      const queued = async () => (await env.ctx.db.execute<{ n: number }>('select count(*)::int as n from pg_locks where not granted'))[0]!.n;
      for (let i = 0; i < 100 && !(await queued()); i++) await new Promise((r) => setTimeout(r, 20));
      expect(await queued()).toBeGreaterThan(0);
      env.clock.now = new Date(start.getTime() + STOCK_PROOF_MS + 1000);
      letGo();
      await holder;
      expect(await waiting).toBe('PACK_UNAVAILABLE');
    } finally {
      env.clock.now = start;
    }
  });
});

describe('a price set by hand', () => {
  it('says "sold out" too, and never "in stock"', async () => {
    widgetsPlugin.soldOutLeaves = true;
    const values = [400n, 600n, 900n, 1500n, 3000n];
    const ids = await createItems(env, values);
    for (const [i, id] of ids.entries()) await env.ctx.db.update(schema.items).set({ productKey: `k${i}` }).where(eq(schema.items.id, id));
    const solved = solveWeights(values, { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 });
    if (!solved.ok) throw new Error('not solvable');
    const packId = await createActivePack(env, ids.map((itemId, i) => ({ itemId, weight: solved.weights[i]! })), { priceCents: 1000n, target: 9000, low: 8500, high: 9500 });
    const start = env.clock.now;
    await recordStock(env.ctx.db, values.map((_, i) => ({ productKey: `k${i}`, source: 'store-check:x', inStock: true, readAt: start })), start);
    const left = async () => (await env.ctx.db.select().from(schema.poolEntries).where(eq(schema.poolEntries.packId, packId))).filter((e) => e.status === 'removed').map((e) => ids.indexOf(e.itemId));
    const byHand = (inStock: boolean | null, retailCents = 1500n) =>
      repriceAndRebalance(env.ctx, env.admin, { feed: { name: 'hand', rows: [{ productKey: 'k3', retailCents, costCents: null, inStock, source: 'manual', asOf: new Date(0) }] }, onlyListed: true });
    // Its price is over 50% away, so held; what it says of the stock counts all the same.
    await byHand(false, 7000n);
    expect(await left()).toEqual([3]);
    expect((await stockReadings(env.ctx.db, ['k3'])).get('k3')).toMatchObject({ inStock: false, source: 'manual' });
    env.clock.now = new Date(start.getTime() + 1000);
    try {
      await byHand(true);
      await byHand(null);
      expect(await left()).toEqual([3]);
    } finally {
      env.clock.now = start;
    }
  });
});

describe('parseFeedCsv', () => {
  const header = 'product_key,retail_cents,cost_cents,in_stock,source,as_of';
  it('takes a row without a price under a claim only, and only one that says sold out or gone', () => {
    const claim = { id: 'c1', at: new Date('2026-12-31T00:00:00Z') };
    const [soldOut, gone] = parseFeedCsv(`${header}\nk,,,false,fx,c1+5\nj,,,gone,fx,c1+6`, claim);
    expect(soldOut).toMatchObject({ retailCents: 0n, inStock: false, asOf: new Date('2026-12-31T00:00:05Z') });
    expect(soldOut!.gone).toBeUndefined();
    expect(gone).toMatchObject({ retailCents: 0n, inStock: false, gone: true });
    for (const stock of ['true', '']) expect(() => parseFeedCsv(`${header}\nk,,,${stock},fx,c1+5`, claim)).toThrow(/positive/);
    expect(() => parseFeedCsv(`${header}\nk,0,,false,fx,c1+5`, claim)).toThrow(/positive/);
    expect(() => parseFeedCsv(`${header}\nk,,,false,fx,2026-11-20`)).toThrow(/positive/);
    expect(() => parseFeedCsv(`${header}\nk,100,,gone,fx,2026-11-20`)).toThrow(/in_stock/);
  });
});
