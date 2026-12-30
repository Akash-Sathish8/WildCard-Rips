/**
 * Launch-day ops snapshot (O6): deposits, first-time and repeat depositors, withdrawals waiting,
 * API errors & p95, alerts today, active sold-out / stale-stock wins, and what each creator's link
 * brought (sign-ups, first deposits, rips) in one command.
 */
import { and, eq, gte, isNotNull, like, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { DEMO_ACCOUNT_FLAG, type CoreContext } from '@rip/core';
import { schema } from '@rip/db';
import { collectPackMix, formatPackMix, staleManualFeeds, type PackMixReport } from './pack-mix';
import { DEMO_EMAIL_DOMAIN } from '../demo';
import { findSoldOutWins, LANE_PREFIX, lastStoreReads, type SoldOutWinReason, type SoldOutWinRecord } from '../jobs';
import type { AlertHistory, AlertSummary, LaunchRequestMetrics, RequestMetrics } from '../metrics';

export interface LaunchMetrics {
  asOf: string;
  utcDay: string;
  withDemo: boolean;
  deposits: {
    today: { count: number; totalCents: bigint };
    pending: {
      count: number;
      totalCents: bigint;
      oldestAt: string | null;
      items?: { id: string; createdAt: Date; amountCents: bigint }[];
    };
    failedToday: number;
    allTime: { count: number; totalCents: bigint };
  };
  depositors: {
    firstTimeToday: number;
    returningToday: number;
    depositorsToday: number;
    totalAllTime: number;
    repeatAllTime: number;
  };
  withdrawalsWaiting: {
    count: number;
    totalCents: bigint;
    waitingForFunds: number;
    held: number;
    oldestAt: string | null;
  };
  soldOutWins: {
    openTotal: number;
    wonToday: number;
    shipRequested: number;
    byReason: Record<SoldOutWinReason, number>;
    items: SoldOutWinRecord[];
  };
  /** Players by the creator's link they signed up from (`users.signup_creator`), most sign-ups first. */
  creators: CreatorMetrics[];
  packMix: PackMixReport;
  staleManualFeeds: string[];
  jobLanes: Record<string, string | null>;
  storeReads: Record<string, string | null>;
  api: LaunchRequestMetrics | null;
  alerts: AlertSummary | null;
}

export interface CreatorMetrics {
  creator: string;
  /** Accounts created from this creator's link. */
  signUps: number;
  signUpsToday: number;
  /** Of those, the ones with at least one succeeded deposit; today: whose first one landed today. */
  firstDeposits: number;
  firstDepositsToday: number;
  /** Packs those players have ripped. */
  rips: number;
  ripsToday: number;
}

export interface CollectLaunchOptions {
  withDemo?: boolean;
  listPending?: boolean;
  metrics?: RequestMetrics;
  alertHistory?: AlertHistory;
}

const CREATOR_LINES = 20;
const toBigInt = (v: unknown) => BigInt(String(v ?? 0));
const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;
const fmtTs = (iso: string) => iso.slice(0, 16).replace('T', ' ') + 'Z';

export async function collectLaunchMetrics(
  ctx: CoreContext,
  now: Date,
  opts: CollectLaunchOptions = {},
): Promise<LaunchMetrics> {
  const db = ctx.db;
  const withDemo = opts.withDemo ?? false;
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const utcDay = startOfDay.toISOString().slice(0, 10);

  const realUser = (userId: PgColumn) =>
    withDemo
      ? undefined
      : sql`NOT EXISTS (
          SELECT 1 FROM ${schema.users}
          WHERE ${schema.users.id} = ${userId} AND ${schema.users.email} LIKE ${'%@' + DEMO_EMAIL_DOMAIN}
        ) AND NOT EXISTS (
          SELECT 1 FROM ${schema.featureFlagUsers}
          WHERE ${schema.featureFlagUsers.flag} = ${DEMO_ACCOUNT_FLAG}
            AND ${schema.featureFlagUsers.userId} = ${userId}
            AND ${schema.featureFlagUsers.enabled}
        )`;

  // `realUser`, for a query that reads `users` itself (its subquery on `users` would shadow the row).
  const realAccount = withDemo
    ? undefined
    : sql`${schema.users.email} NOT LIKE ${'%@' + DEMO_EMAIL_DOMAIN} AND NOT EXISTS (
        SELECT 1 FROM ${schema.featureFlagUsers}
        WHERE ${schema.featureFlagUsers.flag} = ${DEMO_ACCOUNT_FLAG}
          AND ${schema.featureFlagUsers.userId} = ${schema.users.id}
          AND ${schema.featureFlagUsers.enabled}
      )`;

  const perUser = db
    .select({
      userId: schema.deposits.userId,
      firstAt: sql<Date>`min(${schema.deposits.updatedAt})`.as('first_at'),
      totalCount: sql<number>`count(*)::int`.as('total_count'),
      todayCount: sql<number>`count(*) filter (where ${schema.deposits.updatedAt} >= ${startOfDay})::int`.as('today_count'),
    })
    .from(schema.deposits)
    .where(and(eq(schema.deposits.status, 'succeeded'), realUser(schema.deposits.userId)))
    .groupBy(schema.deposits.userId)
    .as('per_user');

  const firstDeposit = db
    .select({ userId: schema.deposits.userId, firstAt: sql<Date>`min(${schema.deposits.updatedAt})`.as('first_deposit_at') })
    .from(schema.deposits)
    .where(eq(schema.deposits.status, 'succeeded'))
    .groupBy(schema.deposits.userId)
    .as('first_deposit');
  const ripsPerUser = db
    .select({
      userId: schema.pulls.userId,
      total: sql<number>`count(*)::int`.as('rips_total'),
      today: sql<number>`count(*) filter (where ${schema.pulls.createdAt} >= ${startOfDay})::int`.as('rips_today'),
    })
    .from(schema.pulls)
    .groupBy(schema.pulls.userId)
    .as('rips_per_user');

  const pending = and(eq(schema.deposits.status, 'pending'), realUser(schema.deposits.userId));
  const [[depToday], [depPending], pendingItems, [depFailedToday], [depAllTime], [depUsers], [wdWaiting], soldOutList, creatorRows, lanes, storeReads, packMix] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int`, cents: sql<string>`coalesce(sum(${schema.deposits.amountCents}), 0)` })
      .from(schema.deposits)
      .where(and(eq(schema.deposits.status, 'succeeded'), gte(schema.deposits.updatedAt, startOfDay), realUser(schema.deposits.userId))),
    db
      .select({
        count: sql<number>`count(*)::int`,
        cents: sql<string>`coalesce(sum(${schema.deposits.amountCents}), 0)`,
        oldestAt: sql<Date | string | null>`min(${schema.deposits.createdAt})`,
      })
      .from(schema.deposits)
      .where(pending),
    opts.listPending
      ? db
          .select({ id: schema.deposits.id, createdAt: schema.deposits.createdAt, amountCents: schema.deposits.amountCents })
          .from(schema.deposits)
          .where(pending)
          .orderBy(schema.deposits.createdAt, schema.deposits.id)
      : undefined,
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.deposits)
      .where(and(eq(schema.deposits.status, 'failed'), gte(schema.deposits.updatedAt, startOfDay), realUser(schema.deposits.userId))),
    db
      .select({ count: sql<number>`count(*)::int`, cents: sql<string>`coalesce(sum(${schema.deposits.amountCents}), 0)` })
      .from(schema.deposits)
      .where(and(eq(schema.deposits.status, 'succeeded'), realUser(schema.deposits.userId))),
    db
      .select({
        firstTimeToday: sql<number>`count(*) filter (where ${perUser.firstAt} >= ${startOfDay})::int`,
        returningToday: sql<number>`count(*) filter (where ${perUser.firstAt} < ${startOfDay} and ${perUser.todayCount} > 0)::int`,
        depositorsToday: sql<number>`count(*) filter (where ${perUser.todayCount} > 0)::int`,
        totalAllTime: sql<number>`count(*)::int`,
        repeatAllTime: sql<number>`count(*) filter (where ${perUser.totalCount} >= 2)::int`,
      })
      .from(perUser),
    db
      .select({
        count: sql<number>`count(*)::int`,
        totalCents: sql<string>`coalesce(sum(${schema.withdrawals.amountCents}), 0)`,
        waitingForFunds: sql<number>`count(*) filter (where ${schema.withdrawals.payoutWaitingFor} = 'funds')::int`,
        held: sql<number>`count(*) filter (where ${schema.users.paymentsHoldAt} is not null or ${schema.users.blockedAt} is not null)::int`,
        oldestAt: sql<Date | string | null>`min(${schema.withdrawals.createdAt})`,
      })
      .from(schema.withdrawals)
      .innerJoin(schema.users, eq(schema.users.id, schema.withdrawals.userId))
      .where(and(eq(schema.withdrawals.status, 'requested'), realUser(schema.withdrawals.userId))),
    findSoldOutWins(ctx, now, { includeDemo: withDemo }),
    db
      .select({
        creator: schema.users.signupCreator,
        signUps: sql<number>`count(*)::int`,
        signUpsToday: sql<number>`count(*) filter (where ${schema.users.createdAt} >= ${startOfDay})::int`,
        firstDeposits: sql<number>`count(${firstDeposit.firstAt})::int`,
        firstDepositsToday: sql<number>`count(*) filter (where ${firstDeposit.firstAt} >= ${startOfDay})::int`,
        rips: sql<number>`coalesce(sum(${ripsPerUser.total}), 0)::int`,
        ripsToday: sql<number>`coalesce(sum(${ripsPerUser.today}), 0)::int`,
      })
      .from(schema.users)
      .leftJoin(firstDeposit, eq(firstDeposit.userId, schema.users.id))
      .leftJoin(ripsPerUser, eq(ripsPerUser.userId, schema.users.id))
      .where(and(isNotNull(schema.users.signupCreator), realAccount))
      .groupBy(schema.users.signupCreator)
      .orderBy(sql`count(*) desc`, schema.users.signupCreator),
    db
      .select({ job: schema.jobRuns.job, finishedAt: sql<Date | string>`max(${schema.jobRuns.finishedAt})` })
      .from(schema.jobRuns)
      .where(and(like(schema.jobRuns.job, LANE_PREFIX + '%'), isNotNull(schema.jobRuns.finishedAt)))
      .groupBy(schema.jobRuns.job),
    lastStoreReads(db),
    collectPackMix(ctx, now),
  ]);

  const jobLanes: LaunchMetrics['jobLanes'] = { tick: null, payouts: null };
  for (const lane of lanes) jobLanes[lane.job.slice(LANE_PREFIX.length)] = new Date(lane.finishedAt).toISOString();

  const byReason: Record<SoldOutWinReason, number> = { sold_out: 0, stale_stock: 0, unverified_stock: 0 };
  let wonToday = 0;
  let shipRequested = 0;
  for (const w of soldOutList) {
    byReason[w.reason]++;
    if (w.createdAt >= startOfDay) wonToday++;
    if (w.stage === 'ship_requested') shipRequested++;
  }

  return {
    asOf: now.toISOString(),
    utcDay,
    withDemo,
    deposits: {
      today: { count: depToday?.count ?? 0, totalCents: toBigInt(depToday?.cents) },
      pending: {
        count: depPending?.count ?? 0,
        totalCents: toBigInt(depPending?.cents),
        oldestAt: depPending?.oldestAt ? new Date(depPending.oldestAt).toISOString() : null,
        items: pendingItems,
      },
      failedToday: depFailedToday?.count ?? 0,
      allTime: { count: depAllTime?.count ?? 0, totalCents: toBigInt(depAllTime?.cents) },
    },
    depositors: {
      firstTimeToday: depUsers?.firstTimeToday ?? 0,
      returningToday: depUsers?.returningToday ?? 0,
      depositorsToday: depUsers?.depositorsToday ?? 0,
      totalAllTime: depUsers?.totalAllTime ?? 0,
      repeatAllTime: depUsers?.repeatAllTime ?? 0,
    },
    withdrawalsWaiting: {
      count: wdWaiting?.count ?? 0,
      totalCents: toBigInt(wdWaiting?.totalCents),
      waitingForFunds: wdWaiting?.waitingForFunds ?? 0,
      held: wdWaiting?.held ?? 0,
      oldestAt: wdWaiting?.oldestAt ? new Date(wdWaiting.oldestAt).toISOString() : null,
    },
    soldOutWins: {
      openTotal: soldOutList.length,
      wonToday,
      shipRequested,
      byReason,
      items: soldOutList,
    },
    creators: creatorRows.map((r) => ({ ...r, creator: r.creator! })),
    packMix,
    staleManualFeeds: staleManualFeeds(packMix),
    jobLanes,
    storeReads,
    api: opts.metrics ? opts.metrics.summary() : null,
    alerts: opts.alertHistory ? opts.alertHistory.summary() : null,
  };
}

export function formatLaunchReport(m: LaunchMetrics): string[] {
  const lines: string[] = [];
  lines.push(`Launch metrics (${m.utcDay} UTC, as of ${fmtTs(m.asOf)}) — ${m.withDemo ? 'including demo accounts' : 'real money only'}`);

  lines.push('');
  lines.push('Deposits');
  lines.push(`  Today (succeeded)       ${usd(m.deposits.today.totalCents)}  (${m.deposits.today.count})`);
  const pending = m.deposits.pending;
  const oldestPending = pending.oldestAt ? `, oldest ${fmtTs(pending.oldestAt)}` : '';
  lines.push(`  Pending now             ${usd(pending.totalCents)}  (${pending.count}${oldestPending}), failed today: ${m.deposits.failedToday}`);
  if (pending.count && !pending.items) lines.push('    List oldest first with ops launch --pending-deposits');
  for (const item of pending.items ?? []) lines.push(`    ${item.id}  ${fmtTs(item.createdAt.toISOString())}  ${usd(item.amountCents)}`);
  lines.push(`  All time (succeeded)    ${usd(m.deposits.allTime.totalCents)}  (${m.deposits.allTime.count})`);

  lines.push('');
  lines.push('Depositors');
  lines.push(`  First-time today        ${m.depositors.firstTimeToday}  (returning today: ${m.depositors.returningToday}, total today: ${m.depositors.depositorsToday})`);
  lines.push(`  All-time unique         ${m.depositors.totalAllTime}  (repeat 2+ deposits: ${m.depositors.repeatAllTime})`);

  lines.push('');
  lines.push('Withdrawals waiting');
  if (m.withdrawalsWaiting.count === 0) {
    lines.push('  Waiting now             0  ($0.00)');
  } else {
    const flags: string[] = [];
    if (m.withdrawalsWaiting.waitingForFunds > 0) flags.push(`${m.withdrawalsWaiting.waitingForFunds} waiting for funds`);
    if (m.withdrawalsWaiting.held > 0) flags.push(`${m.withdrawalsWaiting.held} on hold/blocked`);
    const extra = flags.length ? `  [${flags.join(', ')}]` : '';
    const oldest = m.withdrawalsWaiting.oldestAt ? `, oldest ${fmtTs(m.withdrawalsWaiting.oldestAt)}` : '';
    lines.push(`  Waiting now             ${usd(m.withdrawalsWaiting.totalCents)}  (${m.withdrawalsWaiting.count}${oldest})${extra}`);
  }

  lines.push('');
  lines.push('Sold-out wins (manual sourcing)');
  lines.push(
    `  Open now                ${m.soldOutWins.openTotal}  (won today: ${m.soldOutWins.wonToday}, ship requested: ${m.soldOutWins.shipRequested})`,
  );
  lines.push(
    `  By reason               sold_out=${m.soldOutWins.byReason.sold_out}, stale_stock=${m.soldOutWins.byReason.stale_stock}, unverified_stock=${m.soldOutWins.byReason.unverified_stock}`,
  );
  for (const item of m.soldOutWins.items.slice(0, 10)) {
    const stage = item.stage === 'ship_requested' ? `ship_requested${item.shipmentId ? ` ${item.shipmentId}` : ''}` : 'vaulted';
    lines.push(`    - ${item.title} [${item.productKey}] (${item.reason}, ${stage}, pull ${item.pullId})`);
  }
  if (m.soldOutWins.items.length > 10) {
    lines.push(`    … and ${m.soldOutWins.items.length - 10} more`);
  }

  lines.push('');
  lines.push('Creators (players who signed up from a creator link; all time, today in brackets)');
  if (m.creators.length === 0) {
    lines.push('  No sign-ups from a creator link yet.');
  } else {
    for (const c of m.creators.slice(0, CREATOR_LINES)) {
      lines.push(
        `  ${c.creator.padEnd(23)} sign-ups ${c.signUps} (${c.signUpsToday}), first deposits ${c.firstDeposits} (${c.firstDepositsToday}), rips ${c.rips} (${c.ripsToday})`,
      );
    }
    if (m.creators.length > CREATOR_LINES) lines.push(`    … and ${m.creators.length - CREATOR_LINES} more (--json lists all)`);
  }

  lines.push('');
  lines.push('Jobs last completed (UTC)');
  for (const [lane, at] of Object.entries(m.jobLanes)) lines.push(`  ${lane.padEnd(23)} ${at ? fmtTs(at) : 'no completion recorded'}`);

  lines.push('');
  lines.push('Last stock read by store (UTC)');
  for (const [store, day] of Object.entries(m.storeReads)) lines.push(`  ${store.padEnd(23)} ${day ?? 'no reading recorded'}`);
  if (!Object.keys(m.storeReads).length) lines.push('  No store readings recorded.');

  lines.push('');
  lines.push('API traffic (today UTC)');
  if (!m.api) {
    lines.push('  Process metrics unavailable locally (run with OPS_URL against the live API).');
  } else {
    const t = m.api.today;
    const errRate = t.requests > 0 ? ((t.s5xx / t.requests) * 100).toFixed(2) : '0.00';
    lines.push(`  Requests / errors       ${t.requests} req, ${t.s5xx} 5xx (${errRate}%), ${t.s429} 429, ${t.s4xx} 4xx, ${t.slow} slow (>1s)`);
    lines.push(`  Latency                 p50 ${t.p50} ms, p95 ${t.p95} ms, p99 ${t.p99} ms`);
    if (m.api.lastMinute) {
      const lm = m.api.lastMinute;
      lines.push(`  Last completed minute   ${lm.requests} req, ${lm.s5xx} 5xx, p95 ${lm.p95} ms`);
    }
  }

  lines.push('');
  lines.push('Alerts today (since UTC midnight / boot)');
  if (!m.alerts) {
    lines.push('  Process alert history unavailable locally (run with OPS_URL against the live API).');
  } else {
    lines.push(`  Total                   ${m.alerts.total}  (critical: ${m.alerts.critical}, warning: ${m.alerts.warning}, info: ${m.alerts.info})`);
    const codes = Object.entries(m.alerts.byCode).sort((a, b) => b[1] - a[1]);
    if (codes.length > 0) {
      lines.push(`  By code                 ${codes.map(([k, v]) => `${k}=${v}`).join(', ')}`);
    }
    for (const r of m.alerts.recent.slice(0, 5)) {
      lines.push(`    - [${r.severity}] ${fmtTs(r.at)} ${r.code}`);
    }
  }

  lines.push('', ...formatPackMix(m.packMix));
  return lines;
}
