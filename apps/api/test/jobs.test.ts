import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  activatePack,
  addToPool,
  cancelShipment,
  checkEvBand,
  createPack,
  ensureSystemAccounts,
  itemCard,
  ensureUserCashAccount,
  inTransaction,
  intakeItem,
  loadActivePool,
  postDepositSettled,
  purchasePack,
  repriceAndRebalance,
  requestShipment,
  sellBack,
  solveWeights,
  type Alert,
  type CoreContext,
  type PriceFeed,
} from '@rip/core';
import { buildApp } from '../src/app';
import { collectLaunchMetrics, formatLaunchReport } from '../src/ops/launch';
import { createJobStepRunner, feedFromConfig, runDbVerifyTick, runTick, summarize, watchSoldOutWins } from '../src/jobs';
import { ALERT_EMAILS_PER_HOUR, emailAlerts, type DeliverableAlertSink } from '../src/providers';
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
async function appWith(jobs?: { secret: string; tick: () => Promise<unknown>; lanes?: Record<string, () => Promise<unknown>> }) {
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

  it('reports each lane only once it finishes, across ticks and restarts', async () => {
    const verify = vi.fn(async () => ({ ok: true, problems: [], ms: 1 }));
    const tick = () => runDbVerifyTick(ctx, verify);
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    const payouts = vi.fn().mockReturnValueOnce(promise).mockRejectedValueOnce(new Error('failed'));
    const app = await appWith({ secret: SECRET, tick, lanes: { payouts } });
    const cron = () => app.inject({ method: 'POST', url: '/internal/jobs/tick', headers: { 'x-job-secret': SECRET } });
    const completions = async () => (await collectLaunchMetrics(ctx, clock.now)).jobLanes;

    expect((await cron()).statusCode).toBe(202);
    const first = clock.now.toISOString();
    await vi.waitFor(async () => expect(await completions()).toEqual({ tick: first, payouts: null }));
    clock.now = new Date('2026-11-20T14:02:00Z');
    resolve();
    const payoutsAt = clock.now.toISOString();
    await vi.waitFor(async () => expect(await completions()).toEqual({ tick: first, payouts: payoutsAt }));

    clock.now = new Date('2026-11-20T14:05:00Z');
    expect((await cron()).json().lanes).toEqual(['tick', 'payouts']);
    await vi.waitFor(async () => expect(await completions()).toEqual({ tick: clock.now.toISOString(), payouts: payoutsAt }));
    expect(verify).toHaveBeenCalledTimes(1);
    expect(await handle.db.select().from(schema.jobRuns)).toHaveLength(3); // two lanes and the daily check
    await app.close();

    const reader = createTestDb();
    try {
      const metrics = await collectLaunchMetrics({ ...ctx, db: reader.db }, new Date('2026-11-21T00:01:00Z'));
      const report = formatLaunchReport(metrics).join('\n');
      expect(report).toMatch(/tick +2026-11-20 14:05Z/);
      expect(report).toMatch(/payouts +2026-11-20 14:02Z/);
    } finally {
      await reader.close();
    }
  });

  // Fix plan #5: payout retries against a stuck provider used to hold the one tick, so every cron
  // call after it was answered "already running" and no deposit, refund or ledger check ran.
  it('a lane that is stuck never keeps the tick, or another lane, from running on the next calls', async () => {
    const ran = { tick: 0, payouts: 0, other: 0 };
    const app = await appWith({
      secret: SECRET,
      tick: async () => void ran.tick++,
      lanes: { payouts: () => new Promise(() => void ran.payouts++), other: async () => void ran.other++ },
    });
    const cron = () => app.inject({ method: 'POST', url: '/internal/jobs/tick', headers: { 'x-job-secret': SECRET } });
    const first = await cron();
    expect(first.statusCode).toBe(202);
    expect(first.json()).toEqual({ started: true, lanes: ['tick', 'payouts', 'other'] });
    await new Promise((r) => setTimeout(r, 10));
    for (let n = 2; n <= 3; n++) {
      const res = await cron();
      expect(res.statusCode).toBe(202);
      // The stuck lane is not started a second time.
      expect(res.json()).toEqual({ started: true, lanes: ['tick', 'other'] });
      await new Promise((r) => setTimeout(r, 10));
      expect(ran).toEqual({ tick: n, payouts: 1, other: n });
    }
  });

  it('a lane stuck for 15 minutes answers 503 so ops hear, and the tick is still started', async () => {
    const ran = { tick: 0 };
    const app = await appWith({ secret: SECRET, tick: async () => void ran.tick++, lanes: { payouts: () => new Promise(() => {}) } });
    const cron = () => app.inject({ method: 'POST', url: '/internal/jobs/tick', headers: { 'x-job-secret': SECRET } });
    expect((await cron()).statusCode).toBe(202);
    await new Promise((r) => setTimeout(r, 10));
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 16 * 60_000);
    try {
      const res = await cron();
      expect(res.statusCode).toBe(503);
      expect(res.json().error.message).toBe("The jobs tick's payouts has been running for 16 minutes");
    } finally {
      now.mockRestore();
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(ran.tick).toBe(2);
  });

  it('a tick still running is not started again; one stuck for 15 minutes answers 503', async () => {
    let ticks = 0;
    const app = await appWith({ secret: SECRET, tick: () => new Promise(() => void ticks++) });
    const cron = () => app.inject({ method: 'POST', url: '/internal/jobs/tick', headers: { 'x-job-secret': SECRET } });
    expect((await cron()).json()).toEqual({ started: true, lanes: ['tick'] });
    expect((await cron()).json()).toEqual({ started: false, reason: 'a tick is already running' });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 15 * 60_000);
    try {
      const res = await cron();
      expect(res.statusCode).toBe(503);
      expect(res.json().error.message).toBe('The jobs tick has been running for 15 minutes');
    } finally {
      now.mockRestore();
    }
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
      { productKey: 'lego-b', ...price, source: 'store-check:lego', asOf: new Date('2026-11-18T00:00:00.000Z') },
      { productKey: 'tech-a', ...price, source: 'store-check:target', asOf: new Date('2026-11-20T00:00:00.000Z') },
      // Another feed's fresher price says nothing about the store check.
      { productKey: 'frag-a', ...price, source: 'fragrancenet', asOf: new Date('2026-11-24T00:00:00.000Z') },
    ]);
    // Yesterday's readings are current, though lego-b is already 3 days old.
    clock.now = new Date('2026-11-21T13:05:00.000Z');
    await runTick(ctx, config, null);
    expect(alerts.filter((a) => a.code === 'store_check_stale')).toEqual([]);
    const staleProducts = alerts.filter((a) => a.code === 'store_check_stale_products');
    expect(staleProducts).toHaveLength(1);
    expect(staleProducts[0]!.message).toContain('lego-b');

    // One missed evening is enough to tell ops, even while individual readings carry.
    clock.now = new Date('2026-11-22T13:05:00.000Z');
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

  it('retries a missed check warning on the next tick without rerunning the daily reprice', async () => {
    await handle.db.insert(schema.productPrices).values({ productKey: 'part', retailCents: 1000n, inStock: true, source: 'store-check:apple', asOf: new Date('2026-11-18') });
    const send = vi.fn().mockRejectedValueOnce(new Error('mail down')).mockResolvedValue(undefined);
    const tick = () => runTick({ ...ctx, alerts: { send: (a) => a.code === 'store_check_stale' ? send(a) : undefined } }, config, null);
    expect((await tick()).daily.ran).toBe(true);
    expect((await tick()).daily.ran).toBe(false);
    await tick();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('shows the last stock read per store, ignoring fixed prices and unverified catalog defaults', async () => {
    const price = { retailCents: 1000n, inStock: true, asOf: clock.now };
    await handle.db.insert(schema.productPrices).values([
      { ...price, productKey: 'page', source: 'store-check:apple-fixed' },
      { ...price, productKey: 'part', source: 'store-check:apple', asOf: new Date('2026-11-18') },
      { ...price, productKey: 'unknown', source: 'store-check:apple', inStock: null },
      { ...price, productKey: 'set', source: 'store-check:lego', inStock: false },
      { ...price, productKey: 'bottle', source: 'fragrancenet' },
    ]);
    const metrics = await collectLaunchMetrics(ctx, clock.now);
    expect(metrics.storeReads).toEqual({ apple: '2026-11-18', lego: '2026-11-20' });
    expect(formatLaunchReport(metrics).join('\n')).toMatch(/apple +2026-11-18/);
  });

  it('retries a failed run on later ticks, at most six times a day, and alerts', async () => {
    // A supplier outage must not hide a missed store check or repeat its alert on every retry.
    await handle.db.insert(schema.productPrices).values({ productKey: 'set', retailCents: 1000n, inStock: true, source: 'store-check:lego', asOf: new Date('2026-11-18') });
    const broken: PriceFeed = { name: 'broken', load: async () => { throw new Error('feed is down'); } };
    for (let i = 0; i < 8; i++) {
      clock.now = new Date(clock.now.getTime() + 5 * 60_000);
      await runTick(ctx, config, broken);
    }
    const [run] = await handle.db.select().from(schema.jobRuns);
    expect(run).toMatchObject({ status: 'failed', attempts: 6, error: 'feed is down' });
    expect(alerts.filter((a) => a.code === 'daily_reprice_failed')).toHaveLength(6);
    expect(alerts.filter((a) => a.code === 'store_check_stale')).toHaveLength(1);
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

describe('watchSoldOutWins', () => {
  const actor = { type: 'system', name: 'test' } as const;
  const geo = { ipRegion: 'US-NC', addressRegion: null };

  async function winProduct(productKey: string, titleSuffix: string, opts: { valueCents?: bigint; priceCents?: bigint; beforePurchase?: (packId: string) => Promise<void> } = {}) {
    const valueCents = opts.valueCents ?? 2250n;
    const [user] = await handle.db.insert(schema.users).values({ email: `win-${titleSuffix}@rip.local`, displayName: 'Winner' }).returning();
    await handle.db.insert(schema.addresses).values({
      userId: user!.id,
      recipientName: 'Winner Name',
      line1: '123 Main St',
      city: 'Raleigh',
      region: 'US-NC',
      postalCode: '27601',
      country: 'US',
    });
    await inTransaction(handle.db, async (tx) => {
      await ensureUserCashAccount(tx, user!.id);
      const [dep] = await tx
        .insert(schema.deposits)
        .values({ userId: user!.id, amountCents: 10_000n, provider: 'fake', status: 'pending', idempotencyKey: randomUUID() })
        .returning();
      await postDepositSettled(tx, { depositId: dep!.id, userId: user!.id, amount: 10_000n, provider: 'fake' });
    });

    const { item } = await intakeItem(ctx, actor, {
      categoryId: 'fragrances',
      title: `Scent ${titleSuffix} EDP 100 ml`,
      attributes: {
        brand: 'House',
        name: `Scent ${titleSuffix}`,
        concentration: 'edp',
        sizeMl: 100,
        condition: 'sealed',
        fillPercent: 100,
        family: 'woody',
        discontinued: false,
        guideValueCents: valueCents.toString(),
      },
      costBasisCents: valueCents / 2n,
    });
    await handle.db.update(schema.items).set({ productKey }).where(eq(schema.items.id, item.id));
    const pack = await createPack(ctx, actor, {
      slug: `pack-${titleSuffix}`,
      name: `Pack ${titleSuffix}`,
      categoryId: 'fragrances',
      tier: 'starter',
      priceCents: opts.priceCents ?? 2500n,
      targetEvBps: 9000,
      evBandLowBps: 8500,
      evBandHighBps: 9500,
    });
    await addToPool(ctx, actor, pack.id, [{ itemId: item.id, weight: 100 }]);
    await activatePack(ctx, actor, pack.id);
    await opts.beforePurchase?.(pack.id);
    const { pullId } = await purchasePack(ctx, { userId: user!.id, packId: pack.id, idempotencyKey: randomUUID(), geo });
    return { userId: user!.id, pullId };
  }

  it('a product the store check reports sold out stays in its pack, is won, and sends one SOLD_OUT_WIN', async () => {
    const feed = {
      name: 'store-check',
      rows: [{ productKey: 'prod-kept', retailCents: 2700n, costCents: 1800n, inStock: false, source: 'store-check:target', asOf: clock.now }],
    };
    // $27 in a $30 pack: a whole-dollar value at the 90% target, so the reprice leaves the pack live.
    const win = await winProduct('prod-kept', 'kept', { valueCents: 2700n, priceCents: 3000n, beforePurchase });
    async function beforePurchase(packId: string) {
      const report = await repriceAndRebalance(ctx, actor, { feed });
      expect(report.packs.find((p) => p.packId === packId)!.pulled).toEqual([]);
      const [pack] = await handle.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
      expect(pack!.status).toBe('active');
    }
    const [pull] = await handle.db.select().from(schema.pulls).where(eq(schema.pulls.id, win.pullId));
    const [won] = await handle.db.select().from(schema.items).where(eq(schema.items.id, pull!.itemId));
    expect(won!.productKey).toBe('prod-kept');

    const flags = await watchSoldOutWins(ctx);
    expect(flags.map((w) => [w.productKey, w.reason, w.stage])).toEqual([['prod-kept', 'sold_out', 'won']]);
    const sent = alerts.filter((a) => a.code === 'SOLD_OUT_WIN');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain(itemCard(ctx, won!).display.fullLabel);
    expect(sent[0]!.text).toContain('prod-kept');
    expect(sent[0]!.text).toContain('Source the exact item from another site. No substitutes.');
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toHaveLength(1);
  });

  it('a demo account\'s win of a sold-out product sends nothing (a demo prize is never shipped); a real win of the same product still sends one SOLD_OUT_WIN', async () => {
    const demo = await winProduct('prod-demo', 'demowin');
    await handle.db.insert(schema.featureFlagUsers).values({ flag: 'demo_account', userId: demo.userId, enabled: true });
    await handle.db.insert(schema.productPrices).values({ productKey: 'prod-demo', retailCents: 2250n, costCents: 1800n, inStock: false, source: 'store-check:target', asOf: clock.now });

    expect(await watchSoldOutWins(ctx)).toEqual([]);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toEqual([]);

    const real = await winProduct('prod-demo', 'realwin');
    const flags = await watchSoldOutWins(ctx);
    expect(flags.map((w) => [w.pullId, w.productKey, w.reason, w.stage])).toEqual([[real.pullId, 'prod-demo', 'sold_out', 'won']]);
    const sent = alerts.filter((a) => a.code === 'SOLD_OUT_WIN');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain(real.pullId);
    expect(sent[0]!.text).not.toContain(demo.pullId);
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toHaveLength(1);
  });

  it('flags sold-out, stale-stock, and unverified-stock wins on every tick, re-flags on shipment request, deduplicates, and ignores sold/fresh wins', async () => {
    const soldOut = await winProduct('prod-soldout', 'soldout');
    await winProduct('prod-stale', 'stale');
    await winProduct('prod-unverified', 'unverified');
    await winProduct('prod-fresh', 'fresh');
    const soldBack = await winProduct('prod-soldback', 'soldback');
    await sellBack(ctx, { userId: soldBack.userId, pullId: soldBack.pullId, idempotencyKey: randomUUID(), geo });

    await handle.db.insert(schema.productPrices).values([
      { productKey: 'prod-soldout', retailCents: 2250n, costCents: 1800n, inStock: false, source: 'store-check:target', asOf: new Date('2026-11-20T00:00:00.000Z') },
      { productKey: 'prod-stale', retailCents: 2250n, costCents: 1800n, inStock: true, source: 'store-check:lego', asOf: new Date('2026-11-16T00:00:00.000Z') },
      { productKey: 'prod-unverified', retailCents: 2250n, costCents: 1800n, inStock: null, source: 'store-check:ulta', asOf: new Date('2026-11-20T00:00:00.000Z') },
      { productKey: 'prod-fresh', retailCents: 2250n, costCents: 1800n, inStock: true, source: 'store-check:lego', asOf: new Date('2026-11-20T00:00:00.000Z') },
      { productKey: 'prod-soldback', retailCents: 2250n, costCents: 1800n, inStock: false, source: 'store-check:target', asOf: new Date('2026-11-20T00:00:00.000Z') },
    ]);

    // Before daily reprice hour: runTick still checks sold-out/stale wins every 5-minute tick.
    clock.now = new Date('2026-11-20T12:30:00.000Z');
    const tick1 = await runTick(ctx, { priceFeed: undefined, repriceHourUtc: 13 }, null);
    expect(tick1.daily.ran).toBe(false);
    expect(tick1.soldOutWins.map((w) => [w.productKey, w.reason, w.stage])).toEqual([
      ['prod-soldout', 'sold_out', 'won'],
      ['prod-stale', 'stale_stock', 'won'],
      ['prod-unverified', 'unverified_stock', 'won'],
    ]);
    const wonAlerts = alerts.filter((a) => a.code === 'SOLD_OUT_WIN');
    expect(wonAlerts).toHaveLength(1);
    expect(wonAlerts[0]!.text).toContain('prod-soldout');
    expect(wonAlerts[0]!.text).toContain('prod-stale');
    expect(wonAlerts[0]!.text).toContain('prod-unverified');
    expect(wonAlerts[0]!.text).not.toContain('prod-fresh');
    expect(wonAlerts[0]!.text).not.toContain('prod-soldback');
    expect(wonAlerts[0]!.text).toMatch(/source.*another site|buy.*elsewhere/i);

    // Repeating the tick does not re-send the same alert.
    alerts.length = 0;
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toEqual([]);

    // Requesting shipment for the sold-out win alerts again with the shipment id and manual-sourcing instructions.
    const { shipment } = await requestShipment(ctx, { userId: soldOut.userId, pullId: soldOut.pullId, idempotencyKey: randomUUID(), geo });
    alerts.length = 0;
    const afterShip = await watchSoldOutWins(ctx);
    expect(afterShip.find((w) => w.pullId === soldOut.pullId)).toMatchObject({
      stage: 'ship_requested',
      shipmentId: shipment.id,
      reason: 'sold_out',
    });
    const shipAlerts = alerts.filter((a) => a.code === 'SOLD_OUT_WIN');
    expect(shipAlerts).toHaveLength(1);
    expect(shipAlerts[0]!.text).toContain(shipment.id);
    expect(shipAlerts[0]!.text).toContain('ops ship:mark');
    expect(shipAlerts[0]!.text).toMatch(/approval and tell the player first.*ship:cancel.*pull:buyout/);

    // No duplicate alert on subsequent ticks after shipment request.
    alerts.length = 0;
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toEqual([]);
  });

  it('retries the SOLD_OUT_WIN alert on the next tick when alert delivery throws', async () => {
    await winProduct('prod-retry', 'retry');
    await handle.db.insert(schema.productPrices).values([
      { productKey: 'prod-retry', retailCents: 2250n, costCents: 1800n, inStock: false, source: 'store-check:target', asOf: new Date('2026-11-20T00:00:00.000Z') },
    ]);

    const failingCtx: CoreContext = {
      ...ctx,
      alerts: {
        send: async () => {
          throw new Error('resend down');
        },
      },
    };
    await expect(watchSoldOutWins(failingCtx)).rejects.toThrow('resend down');

    alerts.length = 0;
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toHaveLength(1);
  });

  it('batches over 20 due wins across ticks without losing overflow wins', async () => {
    for (let i = 0; i < 22; i++) {
      const key = `prod-overflow-${String(i).padStart(2, '0')}`;
      await winProduct(key, `overflow-${i}`);
      await handle.db.insert(schema.productPrices).values({
        productKey: key,
        retailCents: 2250n,
        costCents: 1800n,
        inStock: false,
        source: 'store-check:target',
        asOf: new Date('2026-11-20T00:00:00.000Z'),
      });
    }

    await watchSoldOutWins(ctx);
    const first = alerts.filter((a) => a.code === 'SOLD_OUT_WIN');
    expect(first).toHaveLength(1);
    expect((first[0]!.data as { flags: unknown[] }).flags).toHaveLength(20);
    expect(first[0]!.text).toContain('prod-overflow-00');
    expect(first[0]!.text).toContain('prod-overflow-19');
    expect(first[0]!.text).not.toContain('prod-overflow-20');

    // Second tick sends the remaining 2 overflow wins, then third tick is silent.
    await watchSoldOutWins(ctx);
    const second = alerts.filter((a) => a.code === 'SOLD_OUT_WIN');
    expect(second).toHaveLength(2);
    expect((second[1]!.data as { flags: unknown[] }).flags).toHaveLength(2);
    expect(second[1]!.text).toContain('prod-overflow-20');
    expect(second[1]!.text).toContain('prod-overflow-21');

    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toHaveLength(2);
  });

  it('re-alerts when a canceled shipment is requested again and when a vault win transitions to a new sold-out reason', async () => {
    const win = await winProduct('prod-recheck', 'recheck');
    // Starts as unverified_stock in the vault.
    await handle.db.insert(schema.productPrices).values({
      productKey: 'prod-recheck',
      retailCents: 2250n,
      costCents: 1800n,
      inStock: null,
      source: 'store-check:ulta',
      asOf: new Date('2026-11-20T00:00:00.000Z'),
    });
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toHaveLength(1);

    // Comes back in stock, then later goes sold_out in the vault: must re-alert for the new reason.
    await handle.db
      .update(schema.productPrices)
      .set({ inStock: true })
      .where(eq(schema.productPrices.productKey, 'prod-recheck'));
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toHaveLength(1);

    await handle.db
      .update(schema.productPrices)
      .set({ inStock: false })
      .where(eq(schema.productPrices.productKey, 'prod-recheck'));
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toHaveLength(2);
    expect(alerts.at(-1)!.message).toContain('out of stock');

    // Request shipment #1 -> alerts; cancel it and request shipment #2 -> must alert again with shipment #2's id.
    const { shipment: ship1 } = await requestShipment(ctx, { userId: win.userId, pullId: win.pullId, idempotencyKey: randomUUID(), geo });
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toHaveLength(3);
    expect(alerts.at(-1)!.text).toContain(ship1.id);

    await cancelShipment(ctx, actor, ship1.id, 're-requesting');
    const { shipment: ship2 } = await requestShipment(ctx, { userId: win.userId, pullId: win.pullId, idempotencyKey: randomUUID(), geo });
    expect(ship2.id).not.toBe(ship1.id);
    await watchSoldOutWins(ctx);
    expect(alerts.filter((a) => a.code === 'SOLD_OUT_WIN')).toHaveLength(4);
    expect(alerts.at(-1)!.text).toContain(ship2.id);
  });

  it('retries SOLD_OUT_WIN with real emailAlerts after Resend 500 until delivered, then deduplicates', async () => {
    const win = await winProduct('prod-resend-500', 'resend500');
    await handle.db.insert(schema.productPrices).values({
      productKey: 'prod-resend-500',
      retailCents: 2250n,
      costCents: 1800n,
      inStock: false,
      source: 'store-check:target',
      asOf: new Date('2026-11-20T00:00:00.000Z'),
    });

    let fail = true;
    const delivered: { to: string[]; subject: string; text: string }[] = [];
    const doFetch = (async (_url: string, init: RequestInit) => {
      if (fail) return new Response('upstream error', { status: 500 });
      delivered.push(JSON.parse(String(init.body)));
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const realCtx: CoreContext = {
      ...ctx,
      alerts: emailAlerts('key', 'from@x', 'to@x', doFetch, () => ctx.now().getTime()),
    };
    const [origErr, origWarn] = [console.error, console.warn];
    console.error = () => {};
    console.warn = () => {};
    try {
      // Tick 1: Resend returns 500 (retried once inside emailAlerts, still fails). Reminder must NOT stick.
      await watchSoldOutWins(realCtx);
      expect(delivered).toEqual([]);

      // Tick 2: Resend recovers -> email goes out!
      fail = false;
      await watchSoldOutWins(realCtx);
      expect(delivered).toHaveLength(1);
      expect(delivered[0]!.to).toEqual(['to@x']);
      expect(delivered[0]!.subject).toContain('SOLD_OUT_WIN');
      expect(delivered[0]!.text).toContain('prod-resend-500');
      expect(delivered[0]!.text).toContain(win.pullId);

      // Tick 3: Now deduplicated.
      await watchSoldOutWins(realCtx);
      expect(delivered).toHaveLength(1);
    } finally {
      console.error = origErr;
      console.warn = origWarn;
    }
  });

  it('emails sold-out wins and missed store checks even at the hourly cap', async () => {
    await winProduct('prod-over-cap', 'overcap');
    await handle.db.insert(schema.productPrices).values({
      productKey: 'prod-over-cap',
      retailCents: 2250n,
      costCents: 1800n,
      inStock: false,
      source: 'store-check:target',
      asOf: new Date('2026-11-20T00:00:00.000Z'),
    });

    const deliveredSubjects: string[] = [];
    const doFetch = (async (_url: string, init: RequestInit) => {
      deliveredSubjects.push(JSON.parse(String(init.body)).subject);
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const sink = emailAlerts('key', 'from@x', 'to@x', doFetch, () => ctx.now().getTime());
    const realCtx: CoreContext = { ...ctx, alerts: sink };
    const origWarn = console.warn;
    console.warn = () => {};
    try {
      for (let i = 0; i < ALERT_EMAILS_PER_HOUR + 1; i++) {
        await sink.send({ severity: 'warning', code: 'PRICE_FEED', message: `routine ${i}` });
      }
      expect(deliveredSubjects.at(-1)).toContain('ALERTS_SUPPRESSED');

      await watchSoldOutWins(realCtx);
      expect(deliveredSubjects.some((s) => s.includes('SOLD_OUT_WIN'))).toBe(true);
      await sink.send({ severity: 'warning', code: 'store_check_stale', message: 'missed store check' });
      expect(deliveredSubjects.at(-1)).toContain('store_check_stale');
    } finally {
      console.warn = origWarn;
    }
  });
});

describe('summarize', () => {
  it('says nothing changed when nothing did', () => {
    const s = summarize({ feed: null, dryRun: false, startedAt: '', finishedAt: '', coverageBps: null, aborted: null, packs: [], held: [], otherItemsRepriced: 0 });
    expect(s.changed).toBe(false);
    expect(s.text).toMatch(/none/);
  });
});

describe('createJobStepRunner & LEDGER_DRIFT retry on failed alert delivery', () => {
  it('retries JOBS_FAILING on the next failing tick when alert delivery fails, then throttles hourly once delivered', async () => {
    let canDeliver = false;
    const delivered: Alert[] = [];
    const sink: DeliverableAlertSink = {
      send: async () => undefined,
      sendDelivered: async (a) => {
        if (!canDeliver) return false;
        delivered.push(a);
        return true;
      },
    };
    const step = createJobStepRunner(sink, { error() {} });
    const fail = () => Promise.reject(new Error('db timeout'));

    // Ticks 1-2: below threshold (3). Tick 3: attempts alert, fails delivery -> does NOT record lastAlertedAt.
    await step('payouts', fail);
    await step('payouts', fail);
    await step('payouts', fail);
    expect(delivered).toHaveLength(0);

    // Tick 4: Resend recovers -> retries immediately instead of waiting 12 ticks.
    canDeliver = true;
    await step('payouts', fail);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]!.code).toBe('JOBS_FAILING');

    // Ticks 5..15 (11 more ticks): hourly cooldown holds. Tick 16 (12 after tick 4): alerts again.
    for (let i = 0; i < 11; i++) await step('payouts', fail);
    expect(delivered).toHaveLength(1);
    await step('payouts', fail);
    expect(delivered).toHaveLength(2);
  });

  it('runDbVerifyTick retries LEDGER_DRIFT across >6 failed deliveries without re-running verify()', async () => {
    let canDeliver = false;
    let verifyCalls = 0;
    const delivered: Alert[] = [];
    const sink: DeliverableAlertSink = {
      send: async () => undefined,
      sendDelivered: async (a) => {
        if (!canDeliver) return false;
        delivered.push(a);
        return true;
      },
    };
    const drift = async () => {
      verifyCalls++;
      return { ok: false, problems: ['unbalanced tx'], ms: 1 };
    };
    const at = new Date('2026-11-20T10:00:00.000Z');
    const c: CoreContext = { ...ctx, alerts: sink, now: () => at };

    // Tick 1 runs verify() and fails delivery; ticks 2..10 retry alerting without re-running verify() or hitting MAX_ATTEMPTS=6.
    expect(await runDbVerifyTick(c, drift)).toEqual({ ran: true, ok: false });
    for (let i = 0; i < 9; i++) expect(await runDbVerifyTick(c, drift)).toEqual({ ran: false });
    expect(verifyCalls).toBe(1);
    expect(delivered).toHaveLength(0);

    // Tick 11: delivery recovers -> LEDGER_DRIFT delivered once; tick 12 does not duplicate.
    canDeliver = true;
    expect(await runDbVerifyTick(c, drift)).toEqual({ ran: false });
    expect(delivered.filter((a) => a.code === 'LEDGER_DRIFT')).toHaveLength(1);
    expect(await runDbVerifyTick(c, drift)).toEqual({ ran: false });
    expect(delivered.filter((a) => a.code === 'LEDGER_DRIFT')).toHaveLength(1);
    expect(verifyCalls).toBe(1);
  });
});
