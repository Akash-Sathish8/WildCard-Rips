/**
 * Scheduled jobs, run inside the API container. The API Worker's 5-minute cron calls
 * POST /internal/jobs/tick (X-Job-Secret); each tick:
 *
 *  1. Rebalances any pack the EV guard or the rebalance paused (a pull of a top bottle can push a
 *     pack out of its band; this puts it back on sale within minutes).
 *  2. Re-solves any live pack whose payout drifted 0.5% or more off its target, and alerts
 *     (pack_ev_drift): every price change re-solves, so drift means one didn't.
 *  3. Once a day, after REPRICE_HOUR_UTC, reprices every bottle from PRICE_FEED (rounded up to the
 *     dollar) and re-solves every pack's odds. A job_runs row is the lease: one run per day, never
 *     two at once, and a failed run is retried by the next tick, and so is one that left a pack undone.
 */
import { and, asc, desc, eq, inArray, lt, lte, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  CATALOG_PRICE,
  compactAllPullSnapshots,
  itemCard,
  correctDrift,
  dropUnprovenStock,
  csvFeed,
  DEMO_ACCOUNT_FLAG,
  pruneExpired,
  formatUsd,
  PRICE_LOCK,
  PricesBusy,
  repriceAndRebalance,
  RepriceFailed,
  skuFeed,
  stockProven,
  STORE_CHECK_STALE_MS,
  isStoreReading,
  type Actor,
  type Alert,
  type AlertSink,
  type CoreContext,
  type PackDrift,
  type PriceFeed,
  type PackReport,
  type RebalanceReport,
  withPriceLock,
} from '@rip/core';
import { sendOwedAlerts, STORE_CHECK_CATEGORIES } from './stock-check';
import { UNAVAILABLE_ITEM } from './shipment-watch';
import { forgetReminders, ONCE_MS, reminderDue, remindersDue, sendAlertDelivered, sendAlertSafely, SENDING_MS, sendReminderAlert } from './reminders';

/**
 * One part of the jobs tick. Its failure doesn't stop the rest, and is logged; failing three ticks
 * running (15 minutes) tells ops, and again hourly while it keeps failing. If delivering the
 * `JOBS_FAILING` alert fails, it is retried on the next failing tick instead of waiting an hour.
 */
export function createJobStepRunner(
  alerts: AlertSink,
  log: { error: (obj: object, msg: string) => void },
): (name: string, run: () => Promise<unknown>) => Promise<void> {
  const failures = new Map<string, number>();
  const lastAlertedAt = new Map<string, number>();
  return async (name, run) => {
    try {
      await run();
      failures.delete(name);
      lastAlertedAt.delete(name);
    } catch (err) {
      const n = (failures.get(name) ?? 0) + 1;
      failures.set(name, n);
      log.error({ err, step: name, failures: n }, 'job tick step failed');
      const last = lastAlertedAt.get(name);
      if (n >= 3 && (last === undefined || n - last >= 12)) {
        const message = err instanceof Error ? err.message : String(err);
        const delivered = await sendAlertSafely(
          alerts,
          {
            severity: 'critical',
            code: 'JOBS_FAILING',
            message: `The jobs tick's ${name} has failed ${n} times in a row (every 5 minutes): ${message.slice(0, 300)}`,
            data: { step: name, failures: n },
          },
          (alertErr) => log.error({ err: alertErr, step: name }, 'could not send JOBS_FAILING alert'),
        );
        if (delivered) lastAlertedAt.set(name, n);
      }
    }
  };
}

const ACTOR: Actor = { type: 'system', name: 'reprice' };
/** A run still "running" after this long is assumed dead and may be taken over. */
const STALE_RUN_MS = 30 * 60 * 1000;
/** A day's run is retried at most this many times after errors (a feed outage, say). */
const MAX_ATTEMPTS = 6;

export interface JobsConfig {
  priceFeed: string | undefined;
  repriceHourUtc: number;
  /** Our product keys by supplier SKU, for `sku:` feeds (from the catalogs). */
  keysBySku?: () => Promise<ReadonlyMap<string, readonly string[]>>;
}

/**
 * PRICE_FEED as a feed, or null when none is configured. A comma-separated list of sources, each
 * `csv:<url>` (prices every category) or `<category>[+<category>]=csv:<url>` (only those
 * categories' packs; e.g. `fragrances=csv:https://a.example/feed.csv,makeup+bags=csv:https://b.example/x.csv`).
 * `sku:<url>` instead of `csv:` reads a supplier's own SKU-keyed price file (FragranceNet's
 * drop-ship feed) with the retail rule (packages/core/src/pricing/skuFeed.ts).
 * Categories no source covers are re-solved on their current prices.
 */
export function feedFromConfig(
  spec: string | undefined,
  fetchImpl: typeof fetch = fetch,
  keysBySku?: () => Promise<ReadonlyMap<string, readonly string[]>>,
  now: () => Date = () => new Date(),
): PriceFeed | null {
  const sources = (spec ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const m = /^(?:([a-z0-9+_-]+)=)?(?:(csv|sku):)?(https?:\/\/.+)$/.exec(entry);
      if (!m) throw new Error(`PRICE_FEED entry "${entry}" must be csv:<url>, sku:<url> or <category>=csv:<url>`);
      const url = m[3]!;
      const read = async () => {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
        if (!res.ok) throw new Error(`Price feed ${url} answered ${res.status}`);
        return res.text();
      };
      const name = new URL(url).hostname;
      if (m[2] === 'sku') {
        if (!keysBySku) throw new Error(`PRICE_FEED entry "${entry}" is a sku: feed, which needs the catalogs`);
        return { categories: m[1] ? m[1].split('+') : undefined, feed: skuFeed(name, read, keysBySku, now) };
      }
      return { categories: m[1] ? m[1].split('+') : undefined, feed: csvFeed(name, read) };
    });
  if (!sources.length) return null;
  if (sources.length === 1 && !sources[0]!.categories) return sources[0]!.feed;
  const everyCategory = sources.some((s) => !s.categories);
  return {
    name: sources.map((s) => (s.categories ? `${s.feed.name} (${s.categories.join('+')})` : s.feed.name)).join(', '),
    categories: everyCategory ? undefined : [...new Set(sources.flatMap((s) => s.categories!))],
    async load() {
      return (await Promise.all(sources.map((s) => s.feed.load()))).flat();
    },
  };
}

export const LANE_PREFIX = 'lane:';

/** One row per lane per UTC day, separate from the daily jobs' leases. */
export async function recordLaneCompletion(ctx: CoreContext, lane: string, startedAt: Date) {
  const finishedAt = ctx.now();
  const runDate = finishedAt.toISOString().slice(0, 10);
  const runs = schema.jobRuns;
  await ctx.db.insert(runs)
    .values({ job: LANE_PREFIX + lane, runDate, status: 'succeeded', startedAt, finishedAt })
    .onConflictDoUpdate({
      target: [runs.job, runs.runDate],
      set: { startedAt, finishedAt },
      setWhere: lt(runs.finishedAt, finishedAt),
    });
}

/** `told`: the holds and failures in the last summary sent. */
type RepriceLease = RebalanceReport & { told?: string };

/** Take that day's lease for `job`, or return null if it already ran or is running. `report`: a run that stopped half way, which is tried again however often. */
async function takeLease(ctx: CoreContext, job: string, runDate: string): Promise<{ id: string; report: RepriceLease | null } | null> {
  const now = ctx.now();
  const staleBefore = new Date(now.getTime() - STALE_RUN_MS).toISOString();
  const rows = await ctx.db.execute<{ id: string; report: RepriceLease | null }>(sql`
    INSERT INTO job_runs (job, run_date, status, started_at)
    VALUES (${job}, ${runDate}::date, 'running', ${now.toISOString()}::timestamptz)
    ON CONFLICT (job, run_date) DO UPDATE
      SET status = 'running', attempts = job_runs.attempts + 1, started_at = excluded.started_at, finished_at = NULL, error = NULL
      WHERE (job_runs.status = 'failed' AND (job_runs.attempts < ${MAX_ATTEMPTS} OR job_runs.report IS NOT NULL))
         OR (job_runs.status = 'running' AND job_runs.started_at < ${staleBefore}::timestamptz)
    RETURNING id, report`);
  return rows[0] ?? null;
}

async function finishLease(ctx: CoreContext, id: string, status: 'succeeded' | 'failed' | 'aborted', report: RebalanceReport | null, error: string | null) {
  await ctx.db
    .update(schema.jobRuns)
    .set({ status, finishedAt: ctx.now(), report: report as unknown as Record<string, unknown>, error })
    .where(and(eq(schema.jobRuns.id, id), eq(schema.jobRuns.status, 'running')));
}

export type SoldOutWinReason = 'sold_out' | 'stale_stock' | 'unverified_stock';

export interface SoldOutWinFlag {
  pullId: string;
  shipmentId: string | null;
  itemId: string;
  productKey: string;
  title: string;
  reason: SoldOutWinReason;
  stage: 'won' | 'ship_requested';
  source: string;
  asOf: string;
}

export interface TickResult {
  /** Null: another price command was running. */
  resumed: RebalanceReport | null;
  drifted: PackDrift[];
  soldOutWins: SoldOutWinFlag[];
  daily: { ran: boolean; report?: RebalanceReport; error?: string };
}

const unlessBusy = <T>(run: Promise<T>) => run.catch((err) => {
  if (err instanceof PricesBusy) return null;
  throw err;
});

/**
 * The tick's price work, in steps so that no failure stops another, or goes unheard (createJobStepRunner). First, prizes
 * no recent reading says are in stock leave, where that is the category's rule (soldOutLeaves). Purchases are refused until then.
 * Last, what ops are still owed about a store check.
 */
export async function pricingSteps(step: ReturnType<typeof createJobStepRunner>, ctx: CoreContext, config: JobsConfig, feed?: PriceFeed | null): Promise<void> {
  await step('stock', () => unlessBusy(dropUnprovenStock(ctx, ACTOR)));
  await step('pricing', () => runTick(ctx, config, feed));
  await step('store alerts', () => sendOwedAlerts(ctx));
}

export async function runTick(
  ctx: CoreContext,
  config: JobsConfig,
  feed: PriceFeed | null = feedFromConfig(config.priceFeed, fetch, config.keysBySku, () => ctx.now()),
): Promise<TickResult> {
  // 1. Packs the EV guard paused: re-solve on current prices and put them back on sale.
  // Both skipped while another price command runs: the next tick is five minutes away.
  const resumed = await unlessBusy(repriceAndRebalance(ctx, ACTOR, { feed: null, onlyAutoPaused: true }));
  if (!resumed) await watchPriceLock(ctx);

  // 2. Live packs whose payout drifted off target: re-solved, and ops told.
  const drifted = (await unlessBusy(correctDrift(ctx, ACTOR)))?.drifted ?? [];

  // 3. Sold-out or stale-stock wins: flag for manual sourcing and shipping.
  const soldOutWins = await watchSoldOutWins(ctx);

  // 4. The daily reprice.
  const now = ctx.now();
  // Before today's hour, the last run goes on if it isn't finished. Then today's replaces it.
  const isHour = now.getUTCHours() >= config.repriceHourUtc;
  const runs = schema.jobRuns;
  const day = isHour ? now.toISOString().slice(0, 10) : (await ctx.db.select({ day: runs.runDate }).from(runs).where(eq(runs.job, 'reprice')).orderBy(desc(runs.runDate)).limit(1))[0]?.day;
  // Check the evening upload independently of supplier feed retries.
  if (day && isHour) await checkStoreCheck(ctx, now, day);
  const lease = day ? await takeLease(ctx, 'reprice', day) : null;
  if (!lease) return { resumed, drifted, soldOutWins, daily: { ran: false } };
  const { id, report: before } = lease;
  const failedIn = (r: RebalanceReport) => r.packs.filter((p) => p.outcome === 'error');
  // A pack that fails (a purchase held it) is tried again by every tick, with all the others: they share products,
  // and the feed may have moved. Ops hear if it lasts, and that it was refused only once.
  const quiet = before ? ['rebalance_pack_failed', 'reprice_aborted'] : ['rebalance_pack_failed'];
  const sendDelivered = async (a: Alert) => quiet.includes(a.code) || sendAlertDelivered(ctx.alerts, a);
  const own: CoreContext = { ...ctx, alerts: { sendDelivered, send: async (a) => void (await sendDelivered(a)) } };
  // A retry sends its summary only if it changed something, or its holds or failures are others.
  let told = before?.told;
  const summarise = async (r: RebalanceReport) => {
    const { changed, text } = summarize(r);
    const news = JSON.stringify([r.aborted, failedIn(r).map((p) => [p.slug, p.failure]), r.held.map((h) => [h.productKey, h.toCents])]);
    if (!changed || (news === told && !r.packs.some(packMoved))) return;
    if (await sendAlertSafely(ctx.alerts, { severity: 'warning', code: 'daily_reprice', message: text }, () => undefined)) told = news;
  };
  const again = async (last: RebalanceReport, message: string) => {
    const left = { ...last, startedAt: before?.startedAt ?? last.startedAt, told };
    await finishLease(ctx, id, 'failed', left, message);
    const packs = failedIn(left).map((p) => p.slug).join(', ');
    const key = `daily_reprice_left:${day}`;
    if (now.getTime() - new Date(left.startedAt).getTime() < STALE_RUN_MS || !(await reminderDue(ctx.db, key, now, ONCE_MS, () => undefined))) return;
    await sendReminderAlert(ctx.db, ctx.alerts, [key], now, {
      severity: 'critical',
      code: 'daily_reprice_failed',
      message: `The daily reprice still hasn't ${packs ? `done ${packs}` : 'finished'} after 30 minutes (it retries every 5): ${message}`,
    });
  };
  try {
    // Prices must move with the supplier every day: no feed is never silent.
    if (!feed && !before) {
      await sendAlertSafely(
        ctx.alerts,
        { severity: 'warning', code: 'prices_not_refreshed', message: 'No PRICE_FEED is set, so bottle prices were not refreshed today (odds were re-solved on current prices). Set it to the supplier feed: docs/fragrance-prices.md.' },
        () => undefined,
      );
    }
    const askedAt = ctx.now();
    const rows = feed ? await feed.load() : null;
    // Worth a longer wait: once a day.
    const report = await withPriceLock(own, () => repriceAndRebalance(own, ACTOR, { feed: feed && rows ? { name: feed.name, rows, categories: feed.categories, askedAt } : null }), Math.max(PRICE_LOCK.waitMs, 120_000));
    await summarise(report);
    const error = report.aborted ?? failedIn(report).map((p) => `${p.slug} ${p.note}`).join('; ');
    if (error && (before || !report.aborted)) {
      await again(before && report.aborted ? before : report, error);
      return { resumed, drifted, soldOutWins, daily: { ran: true, report, error } };
    }
    // An abort is a data problem (the feed covers too little, bottles aren't linked): retrying won't help, and it already alerted.
    await finishLease(ctx, id, report.aborted ? 'aborted' : 'succeeded', report, report.aborted);
    return { resumed, drifted, soldOutWins, daily: { ran: true, report } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const partial = err instanceof RepriceFailed ? err.report : null;
    if (partial) await summarise(partial);
    if (before) await again(partial ?? before, message);
    else {
      await finishLease(ctx, id, 'failed', partial && ({ ...partial, told } as RepriceLease), message);
      await sendAlertSafely(
        ctx.alerts,
        { severity: 'critical', code: 'daily_reprice_failed', message: `The daily reprice failed (it retries every 5 minutes${partial ? '' : `, up to ${MAX_ATTEMPTS} times`}): ${message}` },
        () => undefined,
      );
    }
    return { resumed, drifted, soldOutWins, daily: { ran: true, error: message } };
  }
}

/** One price command has kept all others waiting for 30 minutes: it may be frozen. Ops are told once. */
async function watchPriceLock(ctx: CoreContext) {
  const [held] = await ctx.db.execute<{ turn: number }>(sql`SELECT attempts AS turn FROM job_runs WHERE job = 'lock:prices' AND started_at < now() - interval '30 minutes'`);
  if (!held) return;
  const now = ctx.now();
  const key = `prices_busy:${held.turn}`;
  if (!(await reminderDue(ctx.db, key, now, ONCE_MS, () => undefined))) return;
  await sendReminderAlert(ctx.db, ctx.alerts, [key], now, {
    severity: 'critical',
    code: 'prices_busy',
    message: 'One price command has been running for over 30 minutes, and no other can start: prices, odds and paused packs wait for it. If it is stuck, restart the API: it then stops before its next write.',
  });
}

/** Age at which a product's stock needs manual verification, independent of missed runs. */
export { STORE_CHECK_STALE_MS };

const SOLD_OUT_WIN_LISTED = 20;
const NEVER_READ = 'never read at its store';
const REASON_LABEL: Record<SoldOutWinReason, string> = {
  sold_out: 'out of stock at its store',
  stale_stock: 'stale stock check',
  unverified_stock: 'unverified stock',
};

export interface SoldOutWinRecord extends SoldOutWinFlag {
  createdAt: Date;
}

/**
 * List active (unsold, unshipped) wins whose latest product_prices row shows the product is sold
 * out, stale (>= STORE_CHECK_STALE_MS for a store-check source), or has unverified store-check
 * stock, or that a store check should read and never has. Shared by `watchSoldOutWins` and `ops launch` so alerts and ops reporting never drift.
 */
export async function findSoldOutWins(
  ctx: CoreContext,
  now: Date,
  opts: { includeDemo?: boolean } = {},
): Promise<SoldOutWinRecord[]> {
  const rows = await ctx.db
    .select({
      pullId: schema.pulls.id,
      pullStatus: schema.pulls.status,
      createdAt: schema.pulls.createdAt,
      item: schema.items,
      inStock: schema.productPrices.inStock,
      source: schema.productPrices.source,
      asOf: schema.productPrices.asOf,
      stock: schema.stockReadings,
      shipmentId: schema.shipments.id,
    })
    .from(schema.pulls)
    .innerJoin(schema.items, eq(schema.items.id, schema.pulls.itemId))
    .leftJoin(schema.productPrices, eq(schema.productPrices.productKey, schema.items.productKey))
    .leftJoin(schema.stockReadings, eq(schema.stockReadings.productKey, schema.items.productKey))
    .leftJoin(schema.shipments, and(eq(schema.shipments.pullId, schema.pulls.id), eq(schema.shipments.status, 'requested')))
    .where(
      and(
        inArray(schema.pulls.status, ['revealed', 'vaulted', 'ship_requested']),
        // A demo account's prize is never shipped: nothing to source.
        opts.includeDemo
          ? undefined
          : sql`NOT EXISTS (SELECT 1 FROM ${schema.featureFlagUsers} WHERE ${schema.featureFlagUsers.flag} = ${DEMO_ACCOUNT_FLAG} AND ${schema.featureFlagUsers.userId} = ${schema.pulls.userId} AND ${schema.featureFlagUsers.enabled})`,
      ),
    )
    .orderBy(asc(schema.pulls.createdAt), asc(schema.items.productKey), asc(schema.pulls.id));

  const flags: SoldOutWinRecord[] = [];
  const onlyInStock = new Set(ctx.registry.list().filter((c) => c.soldOutLeaves).map((c) => c.id));
  for (const { stock, ...price } of rows) {
    // Where only what stores have may be won, only what they said of the stock counts (stock_readings), for as long as it does for a purchase.
    const strict = onlyInStock.has(price.item.categoryId);
    const r = strict ? { ...price, inStock: stock?.inStock ?? null, source: stock?.source ?? null, asOf: stock?.readAt ?? null } : price;
    if (!r.item.productKey) continue;
    // No price row at all: normal for a category without a store check, unverified for one with.
    const neverRead = r.source === null || r.asOf === null || r.source === CATALOG_PRICE;
    if (neverRead && !STORE_CHECK_CATEGORIES.includes(r.item.categoryId)) continue;
    const asOfDate = new Date(r.asOf ?? 0);
    const isStoreCheck = isStoreReading(r.source ?? '');
    let reason: SoldOutWinReason | null = null;
    if (neverRead) reason = 'unverified_stock';
    else if (r.inStock === false) reason = 'sold_out';
    else if (strict ? !stockProven(stock ?? undefined, now) : isStoreCheck && now.getTime() - asOfDate.getTime() >= STORE_CHECK_STALE_MS) reason = 'stale_stock';
    // A price set by hand on a product no store check has read says nothing of its stock.
    else if ((isStoreCheck || (r.source === 'manual' && STORE_CHECK_CATEGORIES.includes(r.item.categoryId))) && r.inStock === null) reason = 'unverified_stock';
    if (!reason) continue;
    const stage: 'won' | 'ship_requested' = r.pullStatus === 'ship_requested' ? 'ship_requested' : 'won';
    flags.push({
      pullId: r.pullId,
      shipmentId: r.shipmentId ?? null,
      itemId: r.item.id,
      productKey: r.item.productKey,
      title: itemCard(ctx, r.item).display.fullLabel,
      reason,
      stage,
      source: neverRead ? NEVER_READ : r.source!,
      asOf: neverRead ? '' : asOfDate.toISOString().slice(0, 10),
      createdAt: new Date(r.createdAt),
    });
  }
  return flags;
}

/**
 * Flag active (unsold, unshipped) wins whose latest product_prices row shows the product is sold
 * out, stale (>= STORE_CHECK_STALE_MS for a store-check source), or has unverified store-check
 * stock, or that a store check should read and never has. Ops look for the same product at another store. Alerts once when won and once if shipment is
 * requested, deduplicated in alert_reminders. Demo accounts' wins are left out.
 */
export async function watchSoldOutWins(ctx: CoreContext): Promise<SoldOutWinFlag[]> {
  const now = ctx.now();
  const flags = await findSoldOutWins(ctx, now);

  const due: typeof flags = [];
  const told: string[] = [];
  for (const f of flags) {
    if (due.length >= SOLD_OUT_WIN_LISTED) break;
    const stageKey = f.stage === 'ship_requested' && f.shipmentId ? `ship_requested:${f.shipmentId}` : f.stage;
    const key = `sold_out_win:${f.pullId}:${stageKey}:${f.reason}`;
    if (await reminderDue(ctx.db, key, now, ONCE_MS, () => undefined)) {
      due.push(f);
      told.push(key);
    }
  }
  if (due.length) {
    const lines = due.map((f) => {
      const stageNote = f.stage === 'ship_requested' ? `shipment requested${f.shipmentId ? ` (${f.shipmentId})` : ''}` : 'won (in vault, not yet requested to ship)';
      return `${f.title} [${f.productKey}] — ${REASON_LABEL[f.reason]} (${f.source}${f.asOf && `, checked ${f.asOf}`}) · ${stageNote}\n  pull ${f.pullId}`;
    });
    const hasShip = due.some((f) => f.stage === 'ship_requested');
    const message =
      due.length === 1
        ? `Sold-out or stale-stock win needs manual sourcing: ${due[0]!.title} (${due[0]!.source === NEVER_READ ? NEVER_READ : REASON_LABEL[due[0]!.reason]})`
        : `${due.length} sold-out or stale-stock wins need manual sourcing`;
    await sendReminderAlert(ctx.db, ctx.alerts, told, now, {
      severity: 'warning',
      code: 'SOLD_OUT_WIN',
      message,
      data: {
        flags: due.map(({ createdAt: _createdAt, ...rest }) => rest),
      },
      text: [
        `${message}.`,
        'Source the exact item from another site. No substitutes.',
        '',
        ...lines,
        '',
        ...(hasShip ? ['Addresses: ops ship:list', 'When it ships: ops ship:mark <id> <carrier> <tracking number>', UNAVAILABLE_ITEM] : ['Wait for the player to request shipping before buying.']),
      ].join('\n'),
    });
  }

  return flags.map(({ createdAt: _createdAt, ...rest }) => rest);
}

/** Feed dates survive carry-forward. Fixed Apple pages and unverified catalog defaults aren't stock reads. */
export async function lastStoreReads(db: CoreContext['db']): Promise<Record<string, string | null>> {
  const p = schema.productPrices;
  const rows = await db
    .select({ source: p.source, last: sql<Date | string | null>`max(${p.asOf}) filter (where ${p.inStock} is not null)` })
    .from(p)
    .where(sql`${p.source} LIKE 'store-check:%' AND ${p.source} NOT LIKE '%-fixed'`)
    .groupBy(p.source)
    .orderBy(p.source);
  return Object.fromEntries(rows.map((r) => [r.source.slice('store-check:'.length), r.last ? new Date(r.last).toISOString().slice(0, 10) : null]));
}

/** The stores of the packs that only have what stores have (soldOutLeaves), those out of stock now too. */
async function storesInPacks(ctx: CoreContext): Promise<string[]> {
  const categories = ctx.registry.list().filter((c) => c.soldOutLeaves).map((c) => c.id);
  if (!categories.length) return [];
  const { items: i, poolEntries: e, packs } = schema;
  const rows = await ctx.db
    .selectDistinct({ store: sql<string | null>`${i.attributes} ->> 'retailer'` })
    .from(e)
    .innerJoin(i, eq(i.id, e.itemId))
    .innerJoin(packs, eq(packs.id, e.packId))
    .where(and(inArray(packs.categoryId, categories), inArray(packs.status, ['active', 'paused'])));
  return rows.flatMap((r) => r.store ?? []);
}

async function checkStoreCheck(ctx: CoreContext, now: Date, day: string) {
  // Once a day. A failed delivery releases just that warning for the next tick.
  const storesKey = `store_check_stale:${day}`;
  const productsKey = `store_check_stale_products:${day}`;
  const due = await remindersDue(ctx.db, [storesKey, productsKey], now, ONCE_MS, () => undefined);
  if (!due.length) return;

  const cutoff = new Date(now.getTime() - STORE_CHECK_STALE_MS);
  const [storeReads, neverRead, staleProductRows] = await Promise.all([
    lastStoreReads(ctx.db),
    storesInPacks(ctx),
    ctx.db
      .select({ productKey: schema.productPrices.productKey, source: schema.productPrices.source, asOf: schema.productPrices.asOf })
      .from(schema.productPrices)
      .where(and(sql`${schema.productPrices.source} LIKE 'store-check:%' AND ${schema.productPrices.source} NOT LIKE '%-fixed'`, lte(schema.productPrices.asOf, cutoff)))
      .orderBy(asc(schema.productPrices.asOf), asc(schema.productPrices.productKey)),
  ]).catch(async (err) => {
    await forgetReminders(ctx.db, due, now);
    throw err;
  });
  // A store whose prizes are in packs that only have what stores have, and that nobody ever read.
  for (const store of neverRead) storeReads[store] ??= null;
  const reads = Object.entries(storeReads);
  // At the morning tick, last evening's feed should be dated yesterday (or today if it ran late).
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const stale = reads.filter(([, last]) => !last || last < yesterday);
  const staleStores = new Set(stale.map(([store]) => `store-check:${store}`));
  if (due.includes(storesKey) && stale.length) {
    const all = stale.length === reads.length;
    const dates = stale.map(([store, last]) => `${store} ${last ?? 'never'}`).join(', ');
    await sendReminderAlert(ctx.db, ctx.alerts, [storesKey], now, {
      severity: 'warning',
      code: 'store_check_stale',
      message: `${all ? "The store check hasn't run successfully" : "The store check can't read " + stale.map(([store]) => store).join(', ')} since yesterday (last read: ${dates}). Check the Mac and its run log (docs/stock-check.md).`,
    }, () => undefined);
  }

  // Products whose individual reading went stale in a store that otherwise ran cleanly.
  const staleProducts = staleProductRows.filter((r) => !staleStores.has(r.source));
  if (due.includes(productsKey) && staleProducts.length) {
    const listed = staleProducts
      .slice(0, 10)
      .map((r) => `${r.productKey} (${r.source.slice('store-check:'.length)} ${new Date(r.asOf).toISOString().slice(0, 10)})`)
      .join(', ');
    await sendReminderAlert(ctx.db, ctx.alerts, [productsKey], now, {
      severity: 'warning',
      code: 'store_check_stale_products',
      message: `${staleProducts.length} store-check ${staleProducts.length === 1 ? 'product has' : 'products have'} stale readings (3+ days old): ${listed}${staleProducts.length > 10 ? `, and ${staleProducts.length - 10} more` : ''}. They leave their packs when the rest of their store is read, and wins are flagged for manual sourcing: docs/stock-check.md.`,
      data: { products: staleProducts.map((r) => ({ productKey: r.productKey, source: r.source, asOf: new Date(r.asOf).toISOString().slice(0, 10) })) },
    }, () => undefined);
  }
}

const pct = (bps: number | null) => (bps === null ? '—' : `${(bps / 100).toFixed(2)}%`);

const packMoved = (p: PackReport) => p.pricesChanged + p.pulled.length + p.restored.length + p.weightsChanged > 0 || p.statusAfter !== p.statusBefore;

/** A plain-text summary for the console and the alert email. */
export function summarize(report: RebalanceReport): { changed: boolean; text: string } {
  const lines: string[] = [];
  lines.push(`${report.dryRun ? 'DRY RUN: nothing was saved. ' : ''}Price feed: ${report.feed ?? 'none (odds rebalanced on current prices)'}${report.coverageBps !== null ? `, covering ${pct(report.coverageBps)} of products in packs` : ''}.`);
  if (report.aborted) {
    lines.push(`Aborted: ${report.aborted}`);
    return { changed: true, text: lines.join('\n') };
  }
  let changed = false;
  for (const p of report.packs) {
    changed ||= packMoved(p) || p.outcome === 'error';
    const status = p.statusAfter === p.statusBefore ? p.statusAfter : `${p.statusBefore} → ${p.statusAfter}`;
    const counts = [
      p.pricesChanged ? `${p.pricesChanged} prices` : '',
      p.pulled.length ? `${p.pulled.length} pulled` : '',
      p.restored.length ? `${p.restored.length} back` : '',
      p.weightsChanged ? `${p.weightsChanged} odds` : '',
    ].filter(Boolean);
    lines.push(
      `${p.name.padEnd(6)} ${p.slug.padEnd(18)} ${p.outcome.padEnd(10)} payout ${pct(p.ratioBpsBefore)} → ${pct(p.ratioBpsAfter)}  bottles ${p.poolSizeBefore} → ${p.poolSizeAfter}  ${status}${counts.length ? `  (${counts.join(', ')})` : ''}${p.note ? `  ${p.note}` : ''}${p.marginBps !== null ? `  margin ${pct(p.marginBps)}` : ''}${p.levelsBps && p.levelsBps.classic !== null ? `  steady/wild ${pct(p.levelsBps.steady)}/${pct(p.levelsBps.wild)}` : ''}`,
    );
  }
  const pulled = report.packs.flatMap((p) => p.pulled.map((x) => `${x.productKey ?? x.itemId} (${x.reason})`));
  if (pulled.length) lines.push(`Pulled until priced: ${[...new Set(pulled)].join(', ')}`);
  if (report.held.length) {
    lines.push(`Held for review (moved over ±50%; rerun with --accept-moves to apply): ${report.held.map((h) => `${h.productKey} ${formatUsd(BigInt(h.fromCents))} → ${formatUsd(BigInt(h.toCents))}`).join(', ')}`);
    changed = true;
  }
  for (const o of report.older ?? []) lines.push(`NOT APPLIED ${o.productKey}: its row (${o.source}) is dated ${o.asOf}, older than the price we hold, from ${o.heldAsOf}.`);
  if (report.otherItemsRepriced) lines.push(`Also repriced ${report.otherItemsRepriced} bottles outside packs (collections).`);
  return { changed, text: lines.join('\n') };
}

const ledgerDriftToldKey = (runDate: string) => `ledger_drift_told:${runDate}`;
/** Written once the alert is out. The key above only says someone is sending it, and they may have died on the way. */
const ledgerDriftDeliveredKey = (runDate: string) => `ledger_drift_delivered:${runDate}`;

async function sendLedgerDriftAlert(ctx: CoreContext, runDate: string, now: Date, problems: string[]): Promise<void> {
  const key = ledgerDriftToldKey(runDate);
  const delivered = ledgerDriftDeliveredKey(runDate);
  // If the database can't say, it is told again: twice beats never.
  const told = await ctx.db.select({ key: schema.alertReminders.key }).from(schema.alertReminders).where(eq(schema.alertReminders.key, delivered)).catch(() => []);
  if (told.length) return;
  if (!(await reminderDue(ctx.db, key, now, SENDING_MS, () => undefined))) return;
  const sent = await sendReminderAlert(
    ctx.db,
    ctx.alerts,
    [key],
    now,
    { severity: 'critical', code: 'LEDGER_DRIFT', message: `The ledger check failed: ${problems.join('; ')}. Look before anything else.`, data: { problems } },
    () => undefined,
  );
  if (sent) await reminderDue(ctx.db, delivered, now, ONCE_MS, () => undefined);
}

/**
 * Once a day, after `hourUtc`: recompute the ledger's invariants from every entry (balances equal
 * their entries, every transaction balances, nobody overdrawn). A failure means money moved wrongly
 * somewhere: ops must look before anything else. Failed LEDGER_DRIFT alert deliveries retry on
 * subsequent ticks via `alert_reminders` without re-running `verify()` or hitting `MAX_ATTEMPTS`.
 */
export async function runDbVerifyTick(ctx: CoreContext, verify: () => Promise<{ ok: boolean; problems: string[]; ms: number }>, hourUtc = 9): Promise<{ ran: boolean; ok?: boolean }> {
  const now = ctx.now();
  if (now.getUTCHours() < hourUtc) return { ran: false };
  const runDate = now.toISOString().slice(0, 10);
  const lease = await takeLease(ctx, 'db_verify', runDate);
  if (!lease) {
    // If today's audit already finished with drift but LEDGER_DRIFT failed to deliver, retry alerting.
    const [existing] = await ctx.db
      .select({ status: schema.jobRuns.status, error: schema.jobRuns.error, report: schema.jobRuns.report })
      .from(schema.jobRuns)
      .where(and(eq(schema.jobRuns.job, 'db_verify'), sql`${schema.jobRuns.runDate} = ${runDate}::date`))
      .limit(1);
    if (existing?.status === 'succeeded' && existing.error) {
      const stored = (existing.report as { problems?: unknown } | null)?.problems;
      const problems = Array.isArray(stored) && stored.every((p): p is string => typeof p === 'string') ? stored : [existing.error];
      await sendLedgerDriftAlert(ctx, runDate, now, problems);
    }
    return { ran: false };
  }
  try {
    const r = await verify();
    await finishLease(ctx, lease.id, 'succeeded', r as unknown as RebalanceReport, r.ok ? null : r.problems.join('; ').slice(0, 1000));
    if (!r.ok) await sendLedgerDriftAlert(ctx, runDate, now, r.problems);
    return { ran: true, ok: r.ok };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishLease(ctx, lease.id, 'failed', null, message);
    // A check that can't run is not a check that passed (it used to fail without a word).
    await sendAlertSafely(
      ctx.alerts,
      { severity: 'warning', code: 'LEDGER_CHECK_FAILED', message: `The daily ledger check could not run: ${message.slice(0, 300)}. It tries again on a later tick; ops db:verify runs it by hand.`, data: { error: message.slice(0, 1000) } },
      () => undefined,
    );
    return { ran: true, ok: false };
  }
}

/**
 * Once a day, after `hourUtc` (the quiet hour): move old pulls' inline pools to pool_snapshots and
 * delete expired sessions, sign-in codes and old idempotency keys (see @rip/core maintenance.ts).
 */
export async function runMaintenanceTick(ctx: CoreContext, hourUtc: number): Promise<{ ran: boolean; compacted?: number; pruned?: Awaited<ReturnType<typeof pruneExpired>> }> {
  const now = ctx.now();
  if (now.getUTCHours() < hourUtc) return { ran: false };
  const lease = await takeLease(ctx, 'maintenance', now.toISOString().slice(0, 10));
  if (!lease) return { ran: false };
  try {
    const compacted = await compactAllPullSnapshots(ctx);
    const pruned = await pruneExpired(ctx);
    await finishLease(ctx, lease.id, 'succeeded', { compacted, pruned } as unknown as RebalanceReport, null);
    return { ran: true, compacted, pruned };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishLease(ctx, lease.id, 'failed', null, message);
    await sendAlertSafely(ctx.alerts, { severity: 'warning', code: 'maintenance_failed', message: `The nightly housekeeping failed; the next tick retries: ${message}` }, () => undefined);
    return { ran: true };
  }
}
