import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { checkLedgerInvariants, inTransaction, lockPack, lockUserCash, nextStockSeq, parseFeedCsv, purchasePack, recordStock, recordStockWithin, repriceAndRebalance, solveWeights, STOCK_PROOF_MS, stockProven, stockReadings, unprovenStock } from '../src/index';
import { createActivePack, createItems, createUser, GEO_NC, idem, makeEnv, resetData, widgetsPlugin } from './helpers';

const env = makeEnv();
/** In this test's own database: others run beside it. */
const WAITING = 'select count(*)::int as n from pg_locks l join pg_stat_activity a using (pid) where not l.granted and a.datname = current_database()';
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
  const say = (inStock: boolean, seq: bigint, minutes = -1) => recordStock(env.ctx.db, [{ productKey: 'k', source: 'store-check:x', inStock, readAt: at(minutes) }], seq, now);
  const held = async () => (await stockReadings(env.ctx.db, ['k'])).get('k');

  it('is the one with the highest number, in whatever order they come and whatever their times say, and the "no" of two the same', async () => {
    await say(true, 5n, -10);
    await say(false, 4n, -1);
    expect(await held()).toMatchObject({ inStock: true, seq: 5n, readAt: at(-10) });
    await say(false, 5n, -20);
    expect(await held()).toMatchObject({ inStock: false, seq: 5n });
    await say(true, 5n, 3);
    expect(await held()).toMatchObject({ inStock: false });
    await say(true, 6n, -30);
    expect(await held()).toMatchObject({ inStock: true, seq: 6n, readAt: at(-30) });
    await recordStock(env.ctx.db, [true, false, true].map((inStock) => ({ productKey: 'k', source: 'x', inStock, readAt: at(-1) })), 7n, now);
    expect(await held()).toMatchObject({ inStock: false, seq: 7n });
  });

  it('is never stored as read later than now', async () => {
    await say(true, 1n, 2);
    expect(await held()).toMatchObject({ readAt: now });
  });

  it('numbers go up, for everyone', async () => {
    const seqs = await Promise.all(Array.from({ length: 10 }, () => nextStockSeq(env.ctx.db)));
    expect(new Set(seqs).size).toBe(10);
    expect(await nextStockSeq(env.ctx.db)).toBeGreaterThan(seqs.reduce((a, b) => (a > b ? a : b)));
  });

  it.each([['"no"', false], ['"yes"', true]])('one that waits for the same product while a %s is written still goes by the number', async (_, first) => {
    await say(true, 1n);
    const [mine, theirs] = first ? [2n, 3n] : [3n, 2n];
    let isWritten = () => {};
    const written = new Promise<void>((r) => (isWritten = r));
    let letGo = () => {};
    const released = new Promise<void>((r) => (letGo = r));
    const holder = inTransaction(env.ctx.db, async (tx) => {
      await recordStockWithin(tx, [{ productKey: 'k', source: 'x', inStock: first, readAt: now }], mine, now);
      isWritten();
      await released;
    });
    await written;
    const waiting = say(!first, theirs);
    const waits = async () => (await env.ctx.db.execute<{ n: number }>(WAITING))[0]!.n;
    for (let i = 0; i < 100 && !(await waits()); i++) await new Promise((r) => setTimeout(r, 20));
    expect(await waits()).toBeGreaterThan(0);
    letGo();
    await Promise.all([holder, waiting]);
    expect(await held()).toMatchObject({ inStock: false, seq: 3n });
  });

  it('counts for nothing from the future or too long ago, and keeps nothing newer out', async () => {
    const [id] = await createItems(env, [900n]);
    await env.ctx.db.update(schema.items).set({ productKey: 'k' }).where(eq(schema.items.id, id!));
    const packId = await createActivePack(env, [{ itemId: id!, weight: 1 }], { priceCents: 1000n, target: 9000, low: 8500, high: 9500 });
    const proven = async () => {
      const js = stockProven(await held(), now);
      expect((await unprovenStock(env.ctx.db, [packId], now)).length === 0).toBe(js);
      return js;
    };
    await env.ctx.db.insert(schema.stockReadings).values({ productKey: 'k', source: 'x', inStock: true, seq: 1n, readAt: at(600) });
    expect(await proven()).toBe(false);
    await say(false, 2n);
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
    await recordStock(env.ctx.db, ids.map((_, i) => ({ productKey: `k${i}`, source: 'store-check:x', inStock: true, readAt: start })), await nextStockSeq(env.ctx.db), start);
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
      const queued = async () => (await env.ctx.db.execute<{ n: number }>(WAITING))[0]!.n;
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

describe('a sellout while a buyer waits', () => {
  /** A strict pack of five, all in stock, and a buyer. */
  async function onSale() {
    widgetsPlugin.soldOutLeaves = true;
    const values = [400n, 600n, 900n, 1500n, 3000n];
    const ids = await createItems(env, values);
    for (const [i, id] of ids.entries()) await env.ctx.db.update(schema.items).set({ productKey: `k${i}` }).where(eq(schema.items.id, id));
    const solved = solveWeights(values, { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 });
    if (!solved.ok) throw new Error('not solvable');
    const packId = await createActivePack(env, ids.map((itemId, i) => ({ itemId, weight: solved.weights[i]! })), { priceCents: 1000n, target: 9000, low: 8500, high: 9500 });
    const say = async (inStock: boolean, readAt = env.clock.now) => recordStock(env.ctx.db, values.map((_, i) => ({ productKey: `k${i}`, source: 'store-check:x', inStock, readAt })), await nextStockSeq(env.ctx.db), env.clock.now);
    await say(true);
    const user = await createUser(env, 50_000n);
    const buy = (userId = user) => purchasePack(env.ctx, { userId, packId, idempotencyKey: idem(), geo: GEO_NC }).then(() => 'bought', (e: Error & { code?: string }) => e.code ?? e.message);
    return { packId, user, buy, say };
  }
  const waiters = async () => (await env.ctx.db.execute<{ n: number }>(WAITING))[0]!.n;
  const untilWaiting = async (n = 1) => {
    for (let i = 0; i < 100 && (await waiters()) < n; i++) await new Promise((r) => setTimeout(r, 20));
    expect(await waiters()).toBeGreaterThanOrEqual(n);
  };
  /** Run `meanwhile` with a lock held by someone else. */
  async function holding(lock: (tx: Parameters<Parameters<typeof inTransaction>[1]>[0]) => Promise<unknown>, meanwhile: () => Promise<void>) {
    let isHeld = () => {};
    const held = new Promise<void>((r) => (isHeld = r));
    let letGo = () => {};
    const released = new Promise<void>((r) => (letGo = r));
    const holder = inTransaction(env.ctx.db, async (tx) => {
      await lock(tx);
      isHeld();
      await released;
    });
    await held;
    try {
      await meanwhile();
    } finally {
      letGo();
      await holder;
    }
  }
  const pulls = async () => (await env.ctx.db.select().from(schema.pulls)).length;

  it('refuses the purchase that waited for its cash, and takes no money', async () => {
    const { user, buy, say } = await onSale();
    let waiting!: Promise<string>;
    await holding((tx) => lockUserCash(tx, user), async () => {
      waiting = buy();
      await untilWaiting();
      await say(false);
    });
    expect(await waiting).toBe('PACK_UNAVAILABLE');
    expect(await pulls()).toBe(0);
    expect(await inTransaction(env.ctx.db, (tx) => lockUserCash(tx, user))).toMatchObject({ available: 50_000n });
  });

  it('refuses it too when the readings ran out meanwhile', async () => {
    const { user, buy } = await onSale();
    const start = env.clock.now;
    let waiting!: Promise<string>;
    try {
      await holding((tx) => lockUserCash(tx, user), async () => {
        waiting = buy();
        await untilWaiting();
        env.clock.now = new Date(start.getTime() + STOCK_PROOF_MS + 1000);
      });
      expect(await waiting).toBe('PACK_UNAVAILABLE');
      expect(await pulls()).toBe(0);
    } finally {
      env.clock.now = start;
    }
  });

  it('a "no" waits for no purchase: one past its last look goes through, and every later one is refused, not charged', async () => {
    const { buy, say } = await onSale();
    const later = await Promise.all(Array.from({ length: 7 }, () => createUser(env, 50_000n)));
    let first!: Promise<string>;
    let refused: string[] = [];
    // The first has drawn, and waits to book the prize.
    await holding((tx) => tx.execute(sql`SELECT 1 FROM ledger_accounts WHERE code = 'system:inventory' FOR UPDATE`), async () => {
      first = buy();
      await untilWaiting();
      // Had it to wait for that sale, it would never end here.
      await say(false);
      expect((await stockReadings(env.ctx.db, ['k0'])).get('k0')).toMatchObject({ inStock: false });
      expect(await waiters()).toBe(1);
      refused = await Promise.all(later.map((u) => buy(u)));
    });
    expect(refused).toEqual(Array(7).fill('PACK_UNAVAILABLE'));
    expect(await first).toBe('bought');
    expect(await pulls()).toBe(1);
    for (const u of later) expect(await inTransaction(env.ctx.db, (tx) => lockUserCash(tx, u))).toMatchObject({ available: 50_000n });
  });

  it('two that write the same products the other way round don’t wait for each other in a ring', async () => {
    const keys = Array.from({ length: 1200 }, (_, i) => `w${String(i).padStart(4, '0')}`);
    const rows = keys.map((productKey) => ({ productKey, source: 'store-check:x', inStock: true, readAt: env.clock.now }));
    for (let i = 0; i < 3; i++) await Promise.all([rows, [...rows].reverse(), rows, [...rows].reverse()].map(async (r) => recordStock(env.ctx.db, r, await nextStockSeq(env.ctx.db), env.clock.now)));
    expect((await stockReadings(env.ctx.db, keys)).size).toBe(1200);
  });

  it('many buyers, readings and re-solves at once: none deadlocks', async () => {
    const { buy, say, packId } = await onSale();
    const buyers = await Promise.all(Array.from({ length: 6 }, () => createUser(env, 50_000n)));
    const results = await Promise.all([
      ...buyers.flatMap((u) => [buy(u), buy(u), buy(u)]),
      ...Array.from({ length: 10 }, (_, i) => say(true, new Date(env.clock.now.getTime() + i)).then(() => 'said', (e: Error) => e.message)),
      repriceAndRebalance(env.ctx, env.admin, { feed: { name: 'hand', rows: [{ productKey: 'k0', retailCents: 500n, costCents: null, inStock: null, source: 'manual', asOf: new Date(0) }] }, onlyListed: true }).then(() => 'solved', (e: Error) => e.message),
    ]);
    expect(new Set(results)).toEqual(new Set(['bought', 'said', 'solved']));
    expect(await pulls()).toBe(18);
    expect((await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId)))[0]!.status).toBe('active');
    expect(await checkLedgerInvariants(env.ctx.db)).toEqual({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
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
    await recordStock(env.ctx.db, values.map((_, i) => ({ productKey: `k${i}`, source: 'store-check:x', inStock: true, readAt: start })), await nextStockSeq(env.ctx.db), start);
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
  it('takes a row without a price only of a product that may say its stock alone, under a claim, and only as sold out or gone', () => {
    const claim = { id: 'c1', at: new Date('2026-12-31T00:00:00Z'), stockOnly: (k: string) => k !== 'lego' };
    const [soldOut, gone] = parseFeedCsv(`${header}\nk,,,false,fx,c1+5\nj,,,gone,fx,c1+6`, claim);
    expect(soldOut).toMatchObject({ retailCents: 0n, inStock: false, asOf: new Date('2026-12-31T00:00:05Z') });
    expect(soldOut!.gone).toBeUndefined();
    expect(gone).toMatchObject({ retailCents: 0n, inStock: false, gone: true });
    for (const stock of ['true', '']) expect(() => parseFeedCsv(`${header}\nk,,,${stock},fx,c1+5`, claim)).toThrow(/positive/);
    expect(() => parseFeedCsv(`${header}\nk,0,,false,fx,c1+5`, claim)).toThrow(/positive/);
    expect(() => parseFeedCsv(`${header}\nlego,,,false,fx,c1+5`, claim)).toThrow(/positive/);
    expect(() => parseFeedCsv(`${header}\nlego,100,,gone,fx,c1+5`, claim)).toThrow(/in_stock/);
    expect(() => parseFeedCsv(`${header}\nk,,,false,fx,2026-11-20`)).toThrow(/positive/);
    expect(() => parseFeedCsv(`${header}\nk,100,,gone,fx,2026-11-20`)).toThrow(/in_stock/);
  });
});
