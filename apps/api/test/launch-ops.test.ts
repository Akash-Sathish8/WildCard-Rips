import { randomBytes, randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  DEMO_ACCOUNT_FLAG,
  activatePack,
  addToPool,
  createPack,
  ensureSystemAccounts,
  ensureUserCashAccount,
  inTransaction,
  intakeItem,
  postDepositSettled,
  purchasePack,
  requestShipment,
  markWithdrawalPaid,
  postWithdrawalRequested,
  reverseDeposit,
  reversePaidWithdrawal,
  systemAccountCode,
  sellBack,
  type Alert,
  type CoreContext,
} from '@rip/core';
import { buildApp } from '../src/app';
import { DEMO_EMAIL_DOMAIN } from '../src/demo';
import type { Env } from '../src/env';
import { STORE_CHECK_STALE_MS } from '../src/jobs';
import { AlertHistory, RequestMetrics, trackAlerts } from '../src/metrics';
import { makeOps } from '../src/ops/commands';
import { packMix } from '../src/ops/pack-mix';
import { opsRunner } from '../src/ops/run';
import { fakePayments, headerGeoProvider, type DeliverableAlertSink } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const clock = { now: new Date('2026-12-20T15:00:00.000Z') };
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send() {} },
  now: () => clock.now,
};

afterAll(() => handle.close());
beforeEach(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  clock.now = new Date('2026-12-20T15:00:00.000Z');
});

describe('RequestMetrics daily summary and AlertHistory', () => {
  it('keeps UTC-day request counts, 5xx, and p95 across minute take() resets and rolls over at UTC midnight', () => {
    let nowMs = Date.parse('2026-12-20T23:59:00.000Z');
    const m = new RequestMetrics(() => nowMs);

    for (let i = 0; i < 18; i++) m.record(200, 100);
    m.record(500, 1500);
    m.record(500, 1600);
    const firstMin = m.take();
    expect(firstMin.requests).toBe(20);
    expect(firstMin.s5xx).toBe(2);

    // Next minute (still same UTC day): current minute has 2 requests, today has 22.
    m.record(429, 50);
    m.record(400, 80);
    const s = m.summary();
    expect(s.sinceUtcDay).toBe('2026-12-20');
    expect(s.today.requests).toBe(22);
    expect(s.today.s5xx).toBe(2);
    expect(s.today.s429).toBe(1);
    expect(s.today.s4xx).toBe(1);
    expect(s.today.slow).toBe(2);
    expect(s.today.p95).toBe(1500);
    expect(s.today.p99).toBe(1600);
    expect(s.lastMinute?.requests).toBe(20);
    expect(s.currentMinute.requests).toBe(2);

    // Roll over to next UTC day.
    nowMs = Date.parse('2026-12-21T00:01:00.000Z');
    m.record(200, 42);
    const nextDay = m.summary();
    expect(nextDay.sinceUtcDay).toBe('2026-12-21');
    expect(nextDay.today.requests).toBe(1);
    expect(nextDay.today.s5xx).toBe(0);
    expect(nextDay.today.p95).toBe(42);
  });

  it('tracks alerts today by severity and code without double-counting DeliverableAlertSink', async () => {
    let nowMs = Date.parse('2026-12-20T15:00:00.000Z');
    const history = new AlertHistory(() => nowMs);
    const delivered: Alert[] = [];
    const base: DeliverableAlertSink = {
      async sendDelivered(alert) {
        delivered.push(alert);
        return true;
      },
      async send(alert) {
        await this.sendDelivered(alert);
      },
    };
    const wrapped = trackAlerts(base, history);

    await wrapped.send({ severity: 'critical', code: 'API_ERRORS', message: '5xx spike' });
    expect(await wrapped.sendDelivered({ severity: 'warning', code: 'SOLD_OUT_WIN', message: 'Needs sourcing' })).toBe(true);
    await wrapped.send({ severity: 'warning', code: 'SOLD_OUT_WIN', message: 'Another one' });
    await wrapped.send({ severity: 'info', code: 'WITHDRAWAL_SENT', message: 'Sent' });

    expect(delivered).toHaveLength(4);
    const summary = history.summary();
    expect(summary.total).toBe(4);
    expect(summary.critical).toBe(1);
    expect(summary.warning).toBe(2);
    expect(summary.info).toBe(1);
    expect(summary.byCode).toEqual({ API_ERRORS: 1, SOLD_OUT_WIN: 2, WITHDRAWAL_SENT: 1 });
    expect(summary.recent.map((r) => r.code)).toEqual(['SOLD_OUT_WIN', 'SOLD_OUT_WIN', 'API_ERRORS']);

    // Roll over to next UTC day.
    nowMs = Date.parse('2026-12-21T00:00:01.000Z');
    expect(history.summary().total).toBe(0);
  });
});

describe('pack mix', () => {
  const now = new Date('2026-12-20T15:00:00Z');
  const row = (itemId: string, title: string, weight: number, fmvCents: bigint) =>
    ({ itemId, title, productKey: title, weight, fmvCents, costCents: 950n, asOf: now });

  it('combines units for repeats, but uses each value for EV and conditional median shortfall', () => {
    const rows = [row('1', 'A', 4, 500n), row('2', 'A', 1, 1000n), row('3', 'B', 3, 999n), row('4', 'C', 2, 1400n)];
    expect(packMix(1000n, rows, now)).toMatchObject({
      mostLikely: 'A', topPpm: 500000, repeatPpm: 380000, belowPpm: 700000, medianShortfallCents: 500n,
      evCents: 879n, evPpm: 879700, grossMarginPpm: 50000, review: [],
    });
  });

  it('flags low margin and a three-day-old quote right at the freshness cutoff', () => {
    const rows = [{ ...row('1', 'A', 1, 1000n), costCents: 960n, asOf: new Date(now.getTime() - STORE_CHECK_STALE_MS) }];
    expect(packMix(1000n, rows, now)).toMatchObject({ grossMarginPpm: 40000, review: ['stale price', 'margin'] });
  });

  it('compares each level with its design and weights stale prices by chance, skipping fixed prices', () => {
    const old = new Date(now.getTime() - STORE_CHECK_STALE_MS);
    const a = { ...row('1', 'A', 9, 900n), asOf: old };
    const b = { ...row('2', 'B', 91, 1010n), pinned: true, asOf: old };
    const design = packMix(1000n, [a, b], now)!;
    expect(design).toMatchObject({ stalePpm: 90000, pinnedPpm: 910000, review: [] });
    expect(packMix(1000n, [a, b], now, design)?.review).toEqual([]);
    expect(packMix(1000n, [{ ...a, weight: 10 }, { ...b, weight: 90 }], now, design)?.review).toEqual(['stale price']);
    const broken = packMix(1000n, [{ ...a, weight: 99, fmvCents: 700n }, { ...b, weight: 1 }], now, design);
    expect(broken?.review).toEqual(['repeat', 'below price', 'shortfall', 'stale price']);
  });

  it('keeps tiny positive weights and handles no loss, missing costs and unpriced pools', () => {
    const rows = [row('1', 'A', 2_000_000_000, 1000n), { ...row('2', 'B', 1, 1001n), costCents: null, asOf: null }];
    expect(packMix(1000n, rows, now)).toMatchObject({
      repeatPpm: 999999, belowPpm: 0, medianShortfallCents: null, grossMarginPpm: null, missingPriceDates: 1,
      review: ['missing cost'],
    });
    expect(packMix(1000n, [{ ...rows[0]!, fmvCents: null }], now)).toBeNull();
    expect(packMix(1000n, [], now)).toBeNull();
  });
});

describe('ops launch (O6)', () => {
  const actor = { type: 'system', name: 'test' } as const;

  async function createUser(email: string, opts: { role?: 'admin' | 'user'; hold?: boolean; demoFlag?: boolean } = {}) {
    const [u] = await handle.db
      .insert(schema.users)
      .values({
        email,
        role: opts.role ?? 'user',
        homeRegion: 'NC',
        paymentsHoldAt: opts.hold ? new Date('2026-12-20T10:00:00.000Z') : null,
        holdReason: opts.hold ? 'review' : null,
      })
      .returning();
    if (opts.demoFlag) {
      await handle.db.insert(schema.featureFlagUsers).values({ userId: u!.id, flag: DEMO_ACCOUNT_FLAG, enabled: true });
    }
    return u!;
  }

  async function insertDeposit(
    userId: string,
    amountCents: bigint,
    status: 'pending' | 'succeeded' | 'failed',
    createdAt: Date,
    updatedAt: Date = createdAt,
  ) {
    const id = randomUUID();
    await handle.db.insert(schema.deposits).values({
      id,
      userId,
      provider: 'whop',
      providerRef: `pay_${randomUUID()}`,
      amountCents,
      status,
      idempotencyKey: `dep:${randomUUID()}`,
      createdAt,
      updatedAt,
    });
    return id;
  }

  async function insertWithdrawal(
    userId: string,
    amountCents: bigint,
    status: 'requested' | 'paid' | 'rejected',
    createdAt: Date,
    waitingFor: string | null = null,
  ) {
    await handle.db.insert(schema.withdrawals).values({
      userId,
      amountCents,
      status,
      idempotencyKey: `wd:${randomUUID()}`,
      payoutWaitingFor: waitingFor,
      createdAt,
    });
  }

  async function setupPackAndWin(userId: string, productKey: string, title: string, stock: { inStock: boolean | null; source: string; asOf: Date }, wonAt: Date) {
    const { item } = await intakeItem(ctx, actor, {
      categoryId: 'fragrances',
      productKey,
      title,
      attributes: {
        brand: 'House',
        name: title,
        concentration: 'edp',
        sizeMl: 100,
        condition: 'sealed',
        fillPercent: 100,
        family: 'woody',
        discontinued: false,
        guideValueCents: '2250',
      },
      costBasisCents: 1500n,
    });
    await handle.db
      .insert(schema.productPrices)
      .values({ productKey, retailCents: 2250n, costCents: 1500n, source: stock.source, inStock: stock.inStock, asOf: stock.asOf })
      .onConflictDoUpdate({
        target: schema.productPrices.productKey,
        set: { inStock: stock.inStock, source: stock.source, asOf: stock.asOf },
      });

    const pack = await createPack(ctx, actor, {
      slug: `pack-${randomUUID().slice(0, 8)}`,
      name: 'Launch Pack',
      categoryId: 'fragrances',
      tier: 'starter',
      priceCents: 2500n,
      targetEvBps: 9000,
      evBandLowBps: 8500,
      evBandHighBps: 9500,
    });
    await addToPool(ctx, actor, pack.id, [{ itemId: item.id, weight: 1000 }]);
    await activatePack(ctx, actor, pack.id);

    await inTransaction(handle.db, async (tx) => {
      await ensureUserCashAccount(tx, userId);
      await postDepositSettled(tx, { userId, amount: 10_000n, depositId: randomUUID(), provider: 'fake' });
    });

    const prevNow = clock.now;
    clock.now = wonAt;
    const { pullId } = await purchasePack(ctx, {
      userId,
      packId: pack.id,
      geo: { ipRegion: 'US-NC', addressRegion: 'US-NC' },
      idempotencyKey: `rip:${randomUUID()}`,
    });
    clock.now = prevNow;
    return pullId;
  }

  it('reports one stale manual feed across packs and identifies the comparison revision and date', async () => {
    const asOf = new Date('2026-11-01T00:00:00Z');
    for (const name of ['A', 'B']) {
      const user = await createUser(`${name}@example.com`);
      await setupPackAndWin(user.id, `manual-${name}`, name, { inStock: true, source: 'fragrancenet', asOf }, clock.now);
    }
    const run = opsRunner({ NODE_ENV: 'test' } as Env, ctx);
    const { output } = await run('launch', [], {});
    expect(output.match(/REVIEW stale price/g)).toHaveLength(1);
    expect(output).toContain('stale price feed: FragranceNet (manual refresh)');
    const data = JSON.parse((await run('launch', ['--json'], {})).output);
    expect(data.staleManualFeeds).toEqual(['FragranceNet']);
    expect(data.packMix.length).toBeGreaterThanOrEqual(2);
    for (const row of data.packMix) {
      expect(row.mix.review).toEqual([]);
      expect(row.mix.stalePpm).toBe(1_000_000);
      expect(row.designRevision).toBeGreaterThan(0);
      expect(row.designDate).toBe('2026-12-20');
      expect(output).toContain(`baseline revision ${row.designRevision} (2026-12-20 UTC)`);
    }
  });

  it('reports deposits, first-time and repeat depositors, waiting withdrawals, and sold-out wins (excluding demo by default)', async () => {
    const today = new Date('2026-12-20T12:00:00.000Z');
    const yesterday = new Date('2026-12-19T18:00:00.000Z');

    const alice = await createUser('alice@example.com');
    const bob = await createUser('bob@example.com');
    const carol = await createUser('carol@example.com', { hold: true });
    const demo = await createUser(`tester@${DEMO_EMAIL_DOMAIN}`, { demoFlag: true });

    // Alice: first-time depositor today, and deposited twice today ($25 + $50 = $75).
    await insertDeposit(alice.id, 2500n, 'succeeded', new Date('2026-12-20T09:00:00.000Z'));
    await insertDeposit(alice.id, 5000n, 'succeeded', new Date('2026-12-20T11:00:00.000Z'));
    // Bob: deposited yesterday ($100) and again today ($40) -> returning today, repeat all-time.
    await insertDeposit(bob.id, 10000n, 'succeeded', yesterday);
    await insertDeposit(bob.id, 4000n, 'succeeded', today);
    // Carol: deposited yesterday ($30) only; has a pending ($20) and failed ($15) deposit today.
    await insertDeposit(carol.id, 3000n, 'succeeded', yesterday);
    await insertDeposit(carol.id, 2000n, 'pending', today);
    await insertDeposit(carol.id, 1500n, 'failed', today);
    // Demo account: must be excluded by default, included with --with-demo.
    await insertDeposit(demo.id, 99900n, 'succeeded', today);

    // Withdrawals: 2 waiting (1 waiting for funds, 1 held user), 1 paid, 1 rejected, 1 demo waiting.
    await insertWithdrawal(alice.id, 3000n, 'requested', new Date('2026-12-20T10:00:00.000Z'), 'funds');
    await insertWithdrawal(carol.id, 1500n, 'requested', new Date('2026-12-20T13:00:00.000Z'), null);
    await insertWithdrawal(bob.id, 5000n, 'paid', today, null);
    await insertWithdrawal(bob.id, 2000n, 'rejected', today, null);
    await insertWithdrawal(demo.id, 5000n, 'requested', today, null);

    // Sold-out wins:
    // 1. Alice won a sold-out item today and requested shipment.
    const soldOutPullId = await setupPackAndWin(
      alice.id,
      'fragrances:sold-out',
      'Sold Out Scent',
      { inStock: false, source: 'store-check:nordstrom', asOf: today },
      new Date('2026-12-20T14:00:00.000Z'),
    );
    await handle.db
      .insert(schema.addresses)
      .values({ userId: alice.id, recipientName: 'Alice', line1: '1 Main St', city: 'Raleigh', region: 'US-NC', postalCode: '27601', country: 'US' });
    await requestShipment(ctx, {
      userId: alice.id,
      pullId: soldOutPullId,
      idempotencyKey: `ship:${randomUUID()}`,
      geo: { ipRegion: 'US-NC', addressRegion: 'US-NC' },
    });

    // 2. Bob won a stale-stock item yesterday (still vaulted, not sold).
    await setupPackAndWin(
      bob.id,
      'fragrances:stale',
      'Stale Scent',
      { inStock: true, source: 'store-check:sephora', asOf: new Date(clock.now.getTime() - STORE_CHECK_STALE_MS - 3_600_000) },
      yesterday,
    );

    // 3. Carol won a sold-out item today, then sold it back (should NOT count as open sold-out win).
    const soldBackPullId = await setupPackAndWin(
      carol.id,
      'fragrances:sold-back',
      'Sold Back Scent',
      { inStock: false, source: 'store-check:nordstrom', asOf: today },
      today,
    );
    await sellBack(ctx, {
      userId: carol.id,
      pullId: soldBackPullId,
      idempotencyKey: `sell:${randomUUID()}`,
      geo: { ipRegion: 'US-NC', addressRegion: 'US-NC' },
    });

    // 4. Demo account won a sold-out item today (excluded by default).
    await setupPackAndWin(
      demo.id,
      'fragrances:demo-sold-out',
      'Demo Sold Out',
      { inStock: false, source: 'store-check:nordstrom', asOf: today },
      today,
    );

    const runOps = async (args: string[]) => {
      const lines: string[] = [];
      const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void lines.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
      await ops.launch!(args);
      return lines.join('\n');
    };

    const rawJson = await runOps(['--json']);
    const data = JSON.parse(rawJson);

    expect(data.deposits.today).toEqual({ count: 3, totalCents: '11500' });
    expect(data.deposits.pending).toEqual({ count: 1, totalCents: '2000', oldestAt: today.toISOString() });
    expect(data.deposits.failedToday).toBe(1);
    expect(data.deposits.allTime).toEqual({ count: 5, totalCents: '24500' });

    expect(data.depositors).toEqual({
      firstTimeToday: 1,
      returningToday: 1,
      depositorsToday: 2,
      totalAllTime: 3,
      repeatAllTime: 2,
    });

    expect(data.withdrawalsWaiting).toEqual({
      count: 2,
      totalCents: '4500',
      waitingForFunds: 1,
      held: 1,
      oldestAt: '2026-12-20T10:00:00.000Z',
    });

    expect(data.packMix).toContainEqual(expect.objectContaining({
      level: 'classic', priceCents: '2500', mix: expect.objectContaining({
        mostLikely: 'House Stale Scent · Eau de Parfum · 100 ml', grossMarginPpm: 400000, medianShortfallCents: '250',
        review: ['stale price'],
      }),
    }));
    expect(data.soldOutWins.openTotal).toBe(2);
    expect(data.soldOutWins.wonToday).toBe(1);
    expect(data.soldOutWins.shipRequested).toBe(1);
    expect(data.soldOutWins.byReason).toEqual({ sold_out: 1, stale_stock: 1, unverified_stock: 0 });
    expect(data.api).toBeNull();
    expect(data.alerts).toBeNull();

    // Text output includes every launch-day section and notes local fallback for API/alerts.
    const text = await runOps([]);
    expect(text).toContain('Launch metrics');
    expect(text).toContain('$115.00');
    expect(text).toContain('First-time today');
    expect(text).toContain('Withdrawals waiting');
    expect(text).toContain('$45.00');
    expect(text).toContain('Sold-out wins');
    expect(text).toContain('top House Stale Scent · Eau de Parfum · 100 ml 100.0000%, below 100.0000%, median gap $2.50');
    expect(text).toContain('Sold Out Scent');
    expect(text).toContain('unavailable locally');

    // --with-demo includes the demo deposit, waiting withdrawal, and sold-out win.
    const withDemo = JSON.parse(await runOps(['--with-demo', '--json']));
    expect(withDemo.deposits.today).toEqual({ count: 4, totalCents: '111400' });
    expect(withDemo.withdrawalsWaiting.count).toBe(3);
    expect(withDemo.soldOutWins.openTotal).toBe(3);
  });

  it('lists pending deposits oldest first with only the deposit ID, time and amount', async () => {
    const alertHistory = new AlertHistory(() => clock.now.getTime());
    alertHistory.record({ severity: 'warning', code: 'KYC_REVIEW_REQUESTED', message: 'ID check requested by pending@example.com' });
    const run = opsRunner({ NODE_ENV: 'test' } as Env, ctx, undefined, { alertHistory });
    const launch = async (...args: string[]) => {
      const result = await run('launch', args, {});
      expect(result.ok, result.error).toBe(true);
      return result.output;
    };
    expect(JSON.parse(await launch('--json')).deposits.pending.oldestAt).toBeNull();
    const user = await createUser('pending@example.com');
    const demo = await createUser('flag@example.com', { demoFlag: true });
    const first = new Date('2026-12-19T23:55:00.000Z');
    const earlier = new Date('2026-12-18T12:00:00.000Z');
    const newer = await insertDeposit(user.id, 3000n, 'pending', clock.now);
    const oldest = await insertDeposit(user.id, 2000n, 'pending', first, clock.now);
    await insertDeposit(user.id, 1000n, 'failed', earlier);
    await insertDeposit(demo.id, 5000n, 'pending', earlier);
    const text = await launch();
    expect(text).toContain('oldest 2026-12-19 23:55Z');
    expect(text).toContain('ops launch --pending-deposits');
    expect(text).not.toContain(oldest);
    const list = await launch('--pending-deposits');
    expect(list).toContain(oldest);
    expect(list).toContain(newer);
    expect(list.indexOf(oldest)).toBeLessThan(list.indexOf(newer));
    expect(list).toContain('KYC_REVIEW_REQUESTED');
    expect(list).not.toContain(user.email);
    expect(list).not.toContain(user.id);
    const json = await launch('--pending-deposits', '--json');
    expect(json).not.toContain(user.email);
    const data = JSON.parse(json).deposits.pending;
    expect(data.items).toEqual([
      { id: oldest, createdAt: first.toISOString(), amountCents: '2000' },
      { id: newer, createdAt: clock.now.toISOString(), amountCents: '3000' },
    ]);
    const all = JSON.parse(await launch('--pending-deposits', '--with-demo', '--json')).deposits.pending;
    expect(all.oldestAt).toBe(earlier.toISOString());
    expect(all.items).toHaveLength(3);
  });

  it('reports sign-ups, first deposits and rips per creator, leaving demo accounts and other players out', async () => {
    const today = new Date('2026-12-20T12:00:00.000Z');
    const yesterday = new Date('2026-12-19T18:00:00.000Z');
    const from = async (email: string, creator: string | null, createdAt: Date, demoFlag = false) => {
      const [u] = await handle.db.insert(schema.users).values({ email, homeRegion: 'NC', signupCreator: creator, createdAt }).returning();
      if (demoFlag) await handle.db.insert(schema.featureFlagUsers).values({ userId: u!.id, flag: DEMO_ACCOUNT_FLAG, enabled: true });
      return u!;
    };
    const rip = (userId: string, at: Date) =>
      setupPackAndWin(userId, `fragrances:${randomUUID()}`, 'Scent', { inStock: true, source: 'store-check:sephora', asOf: clock.now }, at);

    // mia: signed up yesterday, first deposit yesterday, another today, ripped yesterday and today.
    const a1 = await from('a1@example.com', 'mia', yesterday);
    await insertDeposit(a1.id, 2500n, 'succeeded', yesterday);
    await insertDeposit(a1.id, 2500n, 'succeeded', today);
    await rip(a1.id, yesterday);
    await rip(a1.id, today);
    // mia: signed up today, first deposit today, one rip today.
    const a2 = await from('a2@example.com', 'mia', today);
    await insertDeposit(a2.id, 5000n, 'succeeded', today);
    await rip(a2.id, today);
    // mia: signed up today; a pending and a failed payment are not a first deposit.
    const a3 = await from('a3@example.com', 'mia', today);
    await insertDeposit(a3.id, 2500n, 'pending', today);
    await insertDeposit(a3.id, 2500n, 'failed', today);
    // mia's link, on demo accounts (by flag and by email): never counted unless --with-demo.
    const d1 = await from('d1@example.com', 'mia', today, true);
    await insertDeposit(d1.id, 99900n, 'succeeded', today);
    await rip(d1.id, today);
    await from(`d2@${DEMO_EMAIL_DOMAIN}`, 'mia', today);
    // zed: one sign-up yesterday, nothing else.
    await from('z1@example.com', 'zed', yesterday);
    // No creator: deposits and rips, in no creator's row.
    const n1 = await from('n1@example.com', null, today);
    await insertDeposit(n1.id, 2500n, 'succeeded', today);
    await rip(n1.id, today);

    const runOps = async (args: string[]) => {
      const lines: string[] = [];
      const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void lines.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
      await ops.launch!(args);
      return lines.join('\n');
    };

    expect(JSON.parse(await runOps(['--json'])).creators).toEqual([
      { creator: 'mia', signUps: 3, signUpsToday: 2, firstDeposits: 2, firstDepositsToday: 1, rips: 3, ripsToday: 2 },
      { creator: 'zed', signUps: 1, signUpsToday: 0, firstDeposits: 0, firstDepositsToday: 0, rips: 0, ripsToday: 0 },
    ]);

    const text = await runOps([]);
    expect(text).toContain('Creators');
    expect(text).toMatch(/mia\s+sign-ups 3 \(2\), first deposits 2 \(1\), rips 3 \(2\)/);
    expect(text).toMatch(/zed\s+sign-ups 1 \(0\), first deposits 0 \(0\), rips 0 \(0\)/);

    expect(JSON.parse(await runOps(['--with-demo', '--json'])).creators[0]).toEqual({
      creator: 'mia',
      signUps: 5,
      signUpsToday: 4,
      firstDeposits: 3,
      firstDepositsToday: 2,
      rips: 4,
      ripsToday: 3,
    });
  });

  const runAdmin = async (command: 'launch' | 'stats', args: string[]) => {
    const lines: string[] = [];
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void lines.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
    await ops[command]!(args);
    return lines;
  };

  it('leaves staff out of every count of players, and keeps them in what is waiting', async () => {
    const today = new Date('2026-12-20T12:00:00.000Z');
    const staff = await createUser('staff@example.com', { role: 'admin' });
    await handle.db.update(schema.users).set({ signupCreator: 'mia', createdAt: today }).where(eq(schema.users.id, staff.id));
    await insertDeposit(staff.id, 2500n, 'succeeded', today);
    await insertDeposit(staff.id, 2500n, 'failed', today);
    await insertDeposit(staff.id, 1000n, 'pending', today);
    await insertWithdrawal(staff.id, 1200n, 'requested', today);

    const data = JSON.parse((await runAdmin('launch', ['--json'])).join('\n'));
    expect(data.deposits.today).toEqual({ count: 0, totalCents: '0' });
    expect(data.deposits.allTime).toEqual({ count: 0, totalCents: '0' });
    expect(data.deposits.failedToday).toBe(0);
    expect(data.depositors).toEqual({ firstTimeToday: 0, returningToday: 0, depositorsToday: 0, totalAllTime: 0, repeatAllTime: 0 });
    expect(data.creators).toEqual([]);
    expect(data.deposits.pending.count).toBe(1);
    expect(data.withdrawalsWaiting.count).toBe(1);

    const all = JSON.parse((await runAdmin('launch', ['--with-demo', '--json'])).join('\n'));
    expect(all.deposits.today.count).toBe(1);
    expect(all.creators[0].signUps).toBe(1);
  });

  it('ops stats counts each thing on the day it happened, for players only', async () => {
    const today = new Date('2026-12-20T12:00:00.000Z');
    const yesterday = new Date('2026-12-19T18:00:00.000Z');
    const old = new Date('2026-12-01T12:00:00.000Z');
    const signedUp = async (email: string, at: Date, opts: Parameters<typeof createUser>[1] = {}) => {
      const u = await createUser(email, opts);
      await handle.db.update(schema.users).set({ createdAt: at }).where(eq(schema.users.id, u.id));
      return u;
    };
    /** A ledger row dated `at` (posting always dates it now, and rows can't be changed afterwards). */
    const ledgerAt = (kind: string, cents: bigint, at: Date, metadata: Record<string, unknown> = {}) =>
      inTransaction(handle.db, async (tx) => {
        const accounts = await tx.select().from(schema.ledgerAccounts).where(inArray(schema.ledgerAccounts.code, [systemAccountCode('processor_clearing'), systemAccountCode('pending_withdrawals')]));
        const [t] = await tx.insert(schema.ledgerTransactions).values({ kind, idempotencyKey: randomUUID(), metadata, createdAt: at }).returning();
        await tx.insert(schema.ledgerEntries).values(accounts.map((acc, i) => ({ transactionId: t!.id, accountId: acc.id, amount: i ? cents : -cents })));
        return t!.id;
      });
    /** Returned: the bank sent it back today, which moves `decided_at` and `status` but not when it was sent or arrived. */
    const paidOut = async (userId: string, amountCents: bigint, sentAt: Date, arrivedAt: Date | null, returned = false) =>
      handle.db.insert(schema.withdrawals).values({
        userId, amountCents, status: returned ? 'returned' : 'paid', idempotencyKey: randomUUID(), payoutMethod: 'whop_bank', createdAt: old,
        settleTransactionId: await ledgerAt('withdrawal_paid', amountCents, sentAt), decidedAt: returned ? today : sentAt, payoutArrivedAt: arrivedAt, payoutStatus: returned ? 'returned' : 'completed',
      });
    const refundedAt = async (userId: string, cents: bigint, at: Date) => {
      const depositId = await insertDeposit(userId, 5000n, 'succeeded', old);
      await ledgerAt('deposit_reversed', cents, at, { depositId, fromCashCents: String(cents - 100n), owedCents: '100' });
    };
    const lastOfYesterday = new Date('2026-12-19T23:59:59.999Z');
    const midnight = new Date('2026-12-20T00:00:00.000Z');
    const seed = async (userId: string) => {
      // Opened yesterday, paid today: today's deposit. The first ones were long ago.
      await insertDeposit(userId, 1000n, 'succeeded', old);
      await insertDeposit(userId, 2000n, 'succeeded', yesterday, today);
      // Each side of midnight UTC, sent and arrived.
      await paidOut(userId, 1100n, midnight, null);
      await paidOut(userId, 1200n, lastOfYesterday, midnight);
      await paidOut(userId, 1300n, old, lastOfYesterday);
      // Sent and arrived, then returned by the bank today: both still happened, when they did.
      await paidOut(userId, 1400n, old, yesterday, true);
      await refundedAt(userId, 500n, midnight);
      await refundedAt(userId, 700n, lastOfYesterday);
      await refundedAt(userId, 900n, old);
    };
    const ann = await signedUp('ann@example.com', old);
    await seed(ann.id);
    // Ben signed up today and paid twice today: one first-time depositor who is a repeat one too.
    const ben = await signedUp('ben@example.com', today);
    await insertDeposit(ben.id, 1000n, 'succeeded', today);
    const refunded = await insertDeposit(ben.id, 3000n, 'succeeded', new Date('2026-12-20T13:00:00.000Z'));
    // Demo by flag only, demo by email only, and staff: none of it counts.
    for (const u of [
      await signedUp('flagged@example.com', today, { demoFlag: true }),
      await signedUp(`plain@${DEMO_EMAIL_DOMAIN}`, today),
      await signedUp('staff@example.com', today, { role: 'admin' }),
    ])
      await seed(u.id);
    // Ann's parcel left yesterday and was marked delivered today.
    const pullId = await setupPackAndWin(ann.id, 'fragrances:parcel', 'Parcel', { inStock: true, source: 'store-check:sephora', asOf: today }, yesterday);
    const [pull] = await handle.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    await handle.db.insert(schema.shipments).values({
      userId: ann.id, pullId, itemId: pull!.itemId, status: 'delivered', feeCents: 999n, recipientName: 'Ann', line1: '1 Main St', city: 'Raleigh', region: 'US-NC', postalCode: '27601',
      createdAt: yesterday, shippedAt: yesterday, deliveredAt: today,
    });

    const lines = await runAdmin('stats', ['7']);
    const section = (label: string) => {
      const from = lines.indexOf(label);
      const end = lines.indexOf('', from);
      return lines.slice(from, end < 0 ? undefined : end).join('\n');
    };
    const day = section('Today (UTC)');
    expect(day).toMatch(/Deposits +\$60\.00 {2}3/);
    expect(day).toMatch(/Withdrawals sent +\$11\.00 {2}1/);
    expect(day).toMatch(/Payouts arrived +\$12\.00 {2}1/);
    expect(day).toMatch(/Refunds and disputes +\$5\.00 {2}1/);
    expect(day).toMatch(/Sign-ups +1$/m);
    expect(day).toMatch(/Depositors +1 first-time, 2 repeat/);
    expect(day).toMatch(/Parcels +0 shipped, 1 marked delivered/);
    const week = section('Last 7 days');
    expect(week).toMatch(/Withdrawals sent +\$23\.00 {2}2/);
    expect(week).toMatch(/Payouts arrived +\$39\.00 {2}3/);
    expect(week).toMatch(/Refunds and disputes +\$12\.00 {2}2/);
    expect(week).toMatch(/Depositors +1 first-time, 2 repeat/);
    expect(week).toMatch(/Parcels +1 shipped, 1 marked delivered/);
    const ever = section('All time');
    expect(ever).toMatch(/Deposits +\$220\.00 {2}7/);
    expect(ever).toMatch(/Withdrawals sent +\$50\.00 {2}4/);
    expect(ever).toMatch(/Payouts arrived +\$39\.00 {2}3/);
    expect(ever).toMatch(/Refunds and disputes +\$21\.00 {2}3/);
    expect(ever).toMatch(/Sign-ups +2$/m);
    expect(ever).toMatch(/Depositors +2 first-time, 2 repeat/);

    // The seeded ledger rows have the shape a real refund and a real payout leave.
    await inTransaction(handle.db, async (tx) => {
      await ensureUserCashAccount(tx, ben.id);
      await postDepositSettled(tx, { userId: ben.id, amount: 3000n, depositId: refunded, provider: 'whop' });
    });
    await reverseDeposit(ctx, actor, refunded, 'refund', { amountCents: 500n, eventKey: 'rfnd_1' });
    const [asked] = await handle.db.insert(schema.withdrawals).values({ userId: ann.id, amountCents: 1500n, idempotencyKey: randomUUID() }).returning();
    await inTransaction(handle.db, (tx) => postWithdrawalRequested(tx, { withdrawalId: asked!.id, userId: ann.id, amount: 1500n }));
    await markWithdrawalPaid(ctx, actor, asked!.id, 'po_1');
    // Posted now, which is after the report's clock: not in it yet.
    lines.splice(0, Infinity, ...(await runAdmin('stats', ['7'])));
    for (const label of ['Today (UTC)', 'Last 7 days', 'All time']) expect(section(label)).toMatch(label === 'All time' ? /disputes +\$21\.00 {2}3/ : label === 'Last 7 days' ? /disputes +\$12\.00 {2}2/ : /disputes +\$5\.00 {2}1/);
    expect(section('All time')).toMatch(/Withdrawals sent +\$50\.00 {2}4/);
    clock.now = new Date(Date.now() + 1000);
    lines.splice(0, Infinity, ...(await runAdmin('stats', ['7'])));
    expect(section('All time')).toMatch(/Refunds and disputes +\$26\.00 {2}4/);
    expect(section('All time')).toMatch(/Withdrawals sent +\$65\.00 {2}5/);
    await reversePaidWithdrawal(ctx, actor, asked!.id, 'bounced');
    lines.splice(0, Infinity, ...(await runAdmin('stats', ['7'])));
    expect(section('All time')).toMatch(/Withdrawals sent +\$65\.00 {2}5/);
  });

  it('ops stats still counts an item as kept when it was sold just after the report started', async () => {
    const at = clock.now;
    const cy = await createUser('cy@example.com');
    const pullId = await setupPackAndWin(cy.id, 'fragrances:late', 'Late', { inStock: true, source: 'store-check:sephora', asOf: at }, at);
    clock.now = new Date(at.getTime() + 32);
    await sellBack(ctx, { userId: cy.id, pullId, idempotencyKey: randomUUID(), geo: { ipRegion: 'US-NC', addressRegion: 'US-NC' } });
    const count = async (label: string) => (await runAdmin('stats', ['7'])).filter((l) => l.startsWith(`  ${label}`)).map((l) => /\$[\d.]+ {2}\d*/.exec(l)![0].trim());

    clock.now = at;
    expect(await count('Kept (value')).toEqual(['$22.50  1', '$22.50  1', '$22.50  1']);
    expect(await count('Sold back')).toEqual(['$0.00  0', '$0.00  0', '$0.00  0']);
    expect(await count('House kept')).toEqual(['$2.50', '$2.50', '$2.50']);
    clock.now = new Date(at.getTime() + 32);
    expect(await count('Kept (value')).toEqual(['$0.00  0', '$0.00  0', '$0.00  0']);
    expect((await count('Sold back')).every((l) => l.endsWith('  1'))).toBe(true);
  });

  it('says so when nobody has signed up from a creator link', async () => {
    await createUser('plain@example.com');
    const lines: string[] = [];
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void lines.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
    await ops.launch!([]);
    expect(lines.join('\n')).toContain('No sign-ups from a creator link yet.');
  });

  it('counts checkouts opened before UTC midnight on the day they settle', async () => {
    const dave = await createUser('dave@example.com');
    const openedYesterday = new Date('2026-12-19T23:59:00.000Z');
    const settledToday = new Date('2026-12-20T00:01:00.000Z');
    await insertDeposit(dave.id, 3500n, 'succeeded', openedYesterday, settledToday);
    await insertDeposit(dave.id, 1500n, 'failed', openedYesterday, settledToday);

    const lines: string[] = [];
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void lines.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
    await ops.launch!(['--json']);
    const data = JSON.parse(lines.join('\n'));

    expect(data.deposits.today).toEqual({ count: 1, totalCents: '3500' });
    expect(data.deposits.failedToday).toBe(1);
    expect(data.depositors).toEqual({
      firstTimeToday: 1,
      returningToday: 0,
      depositorsToday: 1,
      totalAllTime: 1,
      repeatAllTime: 0,
    });
  });

  it('reports live API errors, p95, and alerts today over POST /ops/run', async () => {
    const admin = await createUser('admin@rip.local', { role: 'admin' });
    expect(admin.role).toBe('admin');

    const metrics = new RequestMetrics(() => clock.now.getTime());
    const alertHistory = new AlertHistory(() => clock.now.getTime());
    const trackedAlerts = trackAlerts({ send() {} }, alertHistory);
    const liveCtx: CoreContext = { ...ctx, alerts: trackedAlerts };

    const secret = 'o'.repeat(40);
    const app = await buildApp({
      ctx: liveCtx,
      geo: headerGeoProvider,
      payments: fakePayments,
      email: { name: 'test', async sendLoginCode() {} },
      identity: (await testIdentity()).verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: true,
      logger: false,
      metrics,
      ops: {
        secret,
        actor: 'admin@rip.local',
        run: opsRunner({ NODE_ENV: 'test' } as Env, liveCtx, undefined, { actor: 'admin@rip.local', metrics, alertHistory }),
      },
    });

    // Generate some traffic and an alert on the live app.
    metrics.record(200, 120);
    metrics.record(200, 180);
    metrics.record(500, 1400);
    await trackedAlerts.send({ severity: 'critical', code: 'API_ERRORS', message: 'Elevated 5xx' });
    await trackedAlerts.send({ severity: 'warning', code: 'SOLD_OUT_WIN', message: 'Out of stock win' });

    const res = await app.inject({
      method: 'POST',
      url: '/ops/run',
      headers: { 'x-ops-secret': secret },
      payload: { command: 'launch', args: ['--json'] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; output: string };
    expect(body.ok).toBe(true);
    const data = JSON.parse(body.output);
    expect(data.api.today.requests).toBeGreaterThanOrEqual(3);
    expect(data.api.today.s5xx).toBe(1);
    expect(data.api.today.p95).toBeGreaterThanOrEqual(1400);
    expect(data.alerts.total).toBe(2);
    expect(data.alerts.critical).toBe(1);
    expect(data.alerts.warning).toBe(1);
    expect(data.alerts.byCode).toEqual({ API_ERRORS: 1, SOLD_OUT_WIN: 1 });

    // Also verify human-readable text over /ops/run.
    const textRes = await app.inject({
      method: 'POST',
      url: '/ops/run',
      headers: { 'x-ops-secret': secret },
      payload: { command: 'launch', args: [] },
    });
    expect(textRes.statusCode).toBe(200);
    const textBody = textRes.json() as { ok: boolean; output: string };
    expect(textBody.ok).toBe(true);
    expect(textBody.output).toContain('API traffic (today UTC)');
    expect(textBody.output).toContain('5xx');
    expect(textBody.output).toContain('p95');
    expect(textBody.output).toContain('Alerts today');
    expect(textBody.output).toContain('API_ERRORS');

    await app.close();
  });
});
