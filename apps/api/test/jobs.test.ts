import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, checkEvBand, createPack, ensureSystemAccounts, intakeItem, loadActivePool, solveWeights, type Alert, type CoreContext, type PriceFeed } from '@rip/core';
import { buildApp } from '../src/app';
import { feedFromConfig, runTick, summarize } from '../src/jobs';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const clock = { now: new Date('2026-11-20T14:00:00.000Z') };
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => clock.now,
};
afterAll(() => handle.close());
beforeEach(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  alerts.length = 0;
  clock.now = new Date('2026-11-20T14:00:00.000Z');
});

const SECRET = 's'.repeat(40);
async function appWith(jobs?: { secret: string; tick: () => Promise<unknown> }) {
  return buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: false,
    logger: false,
    ...(jobs ? { jobs } : {}),
  });
}

describe('POST /internal/jobs/tick', () => {
  it("doesn't exist without a JOB_SECRET", async () => {
    const app = await appWith();
    const res = await app.inject({ method: 'POST', url: '/internal/jobs/tick', headers: { 'x-job-secret': SECRET } });
    expect(res.statusCode).toBe(404);
  });

  it('answers 404 to a wrong or missing secret, and starts the tick with the right one', async () => {
    let ticks = 0;
    const app = await appWith({ secret: SECRET, tick: async () => void ticks++ });
    expect((await app.inject({ method: 'POST', url: '/internal/jobs/tick' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/internal/jobs/tick', headers: { 'x-job-secret': 'nope' } })).statusCode).toBe(404);
    const ok = await app.inject({ method: 'POST', url: '/internal/jobs/tick', headers: { 'x-job-secret': SECRET } });
    expect(ok.statusCode).toBe(202);
    await new Promise((r) => setTimeout(r, 10));
    expect(ticks).toBe(1);
  });
});

describe('runTick', () => {
  const config = { priceFeed: undefined, repriceHourUtc: 13 };

  it('runs the daily reprice once per day, after the set hour', async () => {
    clock.now = new Date('2026-11-20T12:30:00.000Z');
    expect((await runTick(ctx, config, null)).daily.ran).toBe(false);
    clock.now = new Date('2026-11-20T13:05:00.000Z');
    expect((await runTick(ctx, config, null)).daily.ran).toBe(true);
    clock.now = new Date('2026-11-20T13:10:00.000Z');
    expect((await runTick(ctx, config, null)).daily.ran).toBe(false);
    clock.now = new Date('2026-11-21T13:05:00.000Z');
    expect((await runTick(ctx, config, null)).daily.ran).toBe(true);
    const runs = await handle.db.select().from(schema.jobRuns);
    expect(runs.map((r) => [r.runDate, r.status])).toEqual([
      ['2026-11-20', 'succeeded'],
      ['2026-11-21', 'succeeded'],
    ]);
    // With no feed, prices weren't refreshed: one alert per daily run, never silent.
    expect(alerts.filter((a) => a.code === 'prices_not_refreshed')).toHaveLength(2);
  });

  it('re-solves a live pack whose payout drifted off target, every tick, and tells ops', async () => {
    const actor = { type: 'system', name: 'test' } as const;
    const units: { id: string; fmv: bigint }[] = [];
    for (const [i, guide] of [1200, 1800, 2400, 3600, 7000].entries()) {
      const { item } = await intakeItem(ctx, actor, {
        categoryId: 'fragrances',
        title: `Drift House Scent ${i} EDP 100 ml`,
        attributes: { brand: 'Drift House', name: `Scent ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: String(guide) },
        costBasisCents: BigInt(guide) / 2n,
      });
      units.push({ id: item.id, fmv: item.fmvCents! });
    }
    const band = { priceCents: 2500n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };
    const solved = solveWeights(units.map((u) => u.fmv), band);
    if (!solved.ok) throw new Error('fixture pool not solvable');
    const pack = await createPack(ctx, actor, { slug: 'drift', name: 'Drift', categoryId: 'fragrances', tier: 'starter', ...band });
    await addToPool(ctx, actor, pack.id, units.map((u, i) => ({ itemId: u.id, weight: solved.weights[i]! })));
    await activatePack(ctx, actor, pack.id);

    // A price moved without the odds being re-solved (straight in the database).
    await handle.db.update(schema.items).set({ oracleFmvCents: units[3]!.fmv + 400n }).where(eq(schema.items.id, units[3]!.id));
    const payout = async () => checkEvBand(band, await loadActivePool(handle.db, pack.id)).ratioBps!;
    expect(await payout()).toBeGreaterThanOrEqual(9050);

    clock.now = new Date('2026-11-20T12:30:00.000Z'); // before the daily reprice: only the tick's own checks run
    const tick = await runTick(ctx, config, null);
    expect(tick.daily.ran).toBe(false);
    expect(tick.drifted.map((d) => d.slug)).toContain('drift');
    expect(Math.abs((await payout()) - 9000)).toBeLessThanOrEqual(10);
    expect(alerts.filter((a) => a.code === 'pack_ev_drift')).toHaveLength(1);

    expect((await runTick(ctx, config, null)).drifted).toEqual([]);
    expect(alerts.filter((a) => a.code === 'pack_ev_drift')).toHaveLength(1);
  });

  it('says when the store check stops, or one store stops being read, once it has run', async () => {
    clock.now = new Date('2026-11-20T13:05:00.000Z');
    await runTick(ctx, config, null);
    expect(alerts.filter((a) => a.code === 'store_check_stale')).toEqual([]);

    const price = { retailCents: 1000n, costCents: 1000n, inStock: true };
    await handle.db.insert(schema.productPrices).values([
      { productKey: 'lego-a', ...price, source: 'store-check:lego', asOf: new Date('2026-11-20T00:00:00.000Z') },
      { productKey: 'lego-b', ...price, source: 'store-check:lego', asOf: new Date('2026-11-19T00:00:00.000Z') },
      { productKey: 'tech-a', ...price, source: 'store-check:target', asOf: new Date('2026-11-20T00:00:00.000Z') },
      // Another feed's fresher price says nothing about the store check.
      { productKey: 'frag-a', ...price, source: 'fragrancenet', asOf: new Date('2026-11-24T00:00:00.000Z') },
    ]);
    // One evening missed: fine (readings carry over).
    clock.now = new Date('2026-11-22T13:05:00.000Z');
    await runTick(ctx, config, null);
    expect(alerts.filter((a) => a.code === 'store_check_stale')).toEqual([]);

    // Two: say so.
    clock.now = new Date('2026-11-23T13:05:00.000Z');
    await runTick(ctx, config, null);
    let stale = alerts.filter((a) => a.code === 'store_check_stale');
    expect(stale).toHaveLength(1);
    expect(stale[0]).toMatchObject({ severity: 'warning', message: expect.stringMatching(/^The store check hasn't run .*lego 2026-11-20, target 2026-11-20/) });

    // The check runs again but can't read Target: name Target.
    await handle.db.update(schema.productPrices).set({ asOf: new Date('2026-11-24T00:00:00.000Z') }).where(sql`source = 'store-check:lego'`);
    alerts.length = 0;
    clock.now = new Date('2026-11-24T13:05:00.000Z');
    await runTick(ctx, config, null);
    stale = alerts.filter((a) => a.code === 'store_check_stale');
    expect(stale).toHaveLength(1);
    expect(stale[0]!.message).toMatch(/^The store check can't read target .*\(last read: target 2026-11-20\)/);
  });

  it('retries a failed run on later ticks, at most six times a day, and alerts', async () => {
    const broken: PriceFeed = { name: 'broken', load: async () => { throw new Error('feed is down'); } };
    for (let i = 0; i < 8; i++) {
      clock.now = new Date(clock.now.getTime() + 5 * 60_000);
      await runTick(ctx, config, broken);
    }
    const [run] = await handle.db.select().from(schema.jobRuns);
    expect(run).toMatchObject({ status: 'failed', attempts: 6, error: 'feed is down' });
    expect(alerts.filter((a) => a.code === 'daily_reprice_failed')).toHaveLength(6);
  });

  it('reads a csv: feed over HTTPS', async () => {
    const feed = feedFromConfig('csv:https://prices.example.com/feed.csv', (async () =>
      new Response('product_key,retail_cents,cost_cents,in_stock,source,as_of\nk,1999,,,fx,2026-11-20\n')) as unknown as typeof fetch);
    expect(feed?.name).toBe('prices.example.com');
    expect(await feed!.load()).toMatchObject([{ productKey: 'k', retailCents: 1999n }]);
    expect(feedFromConfig(undefined)).toBeNull();
  });

  it('reads several feeds, each for its own categories', async () => {
    const bodies: Record<string, string> = {
      'https://a.example.com/f.csv': 'product_key,retail_cents,cost_cents,in_stock,source,as_of\nfrag,1999,,,a,2026-11-20\n',
      'https://b.example.com/f.csv': 'product_key,retail_cents,cost_cents,in_stock,source,as_of\nlip,2500,,,b,2026-11-20\n',
    };
    const fetchImpl = (async (url: string) => new Response(bodies[url]!)) as unknown as typeof fetch;
    const feed = feedFromConfig('fragrances=csv:https://a.example.com/f.csv, makeup+bags=csv:https://b.example.com/f.csv', fetchImpl)!;
    expect(feed.categories).toEqual(['fragrances', 'makeup', 'bags']);
    expect((await feed.load()).map((r) => r.productKey)).toEqual(['frag', 'lip']);
    // An untagged source prices every category.
    expect(feedFromConfig('csv:https://a.example.com/f.csv,makeup=csv:https://b.example.com/f.csv', fetchImpl)!.categories).toBeUndefined();
    expect(() => feedFromConfig('makeup=ftp://x')).toThrow(/PRICE_FEED entry/);
  });

  it("reads a supplier's sku: feed with the retail rule, keyed to our products by SKU", async () => {
    const fetchImpl = (async () => new Response('SKU,Retail Price,Our Price,Qty\n115521,$495.00,$389.99,2\n424242,$20,$10,1\n')) as unknown as typeof fetch;
    const keysBySku = async () => new Map([['115521', ['creed-aventus-edp-100']]]);
    const feed = feedFromConfig('fragrances=sku:https://feeds.example.com/fn.csv', fetchImpl, keysBySku)!;
    expect(feed.categories).toEqual(['fragrances']);
    expect(await feed.load()).toMatchObject([{ productKey: 'creed-aventus-edp-100', retailCents: 49500n, costCents: 38999n, inStock: true }]);
    expect(() => feedFromConfig('sku:https://feeds.example.com/fn.csv', fetchImpl)).toThrow(/needs the catalogs/);
  });
});

describe('summarize', () => {
  it('says nothing changed when nothing did', () => {
    const s = summarize({ feed: null, dryRun: false, startedAt: '', finishedAt: '', coverageBps: null, aborted: null, packs: [], held: [], otherItemsRepriced: 0 });
    expect(s.changed).toBe(false);
    expect(s.text).toMatch(/none/);
  });
});
