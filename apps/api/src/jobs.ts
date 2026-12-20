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
 *     two at once, and a failed run is retried by the next tick.
 */
import { and, eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  compactAllPullSnapshots,
  correctDrift,
  csvFeed,
  pruneExpired,
  formatUsd,
  repriceAndRebalance,
  skuFeed,
  type Actor,
  type CoreContext,
  type PackDrift,
  type PriceFeed,
  type RebalanceReport,
} from '@rip/core';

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

/** Take today's lease for `job`, or return null if it already ran today or is running. */
async function takeLease(ctx: CoreContext, job: string, runDate: string): Promise<string | null> {
  const now = ctx.now();
  const staleBefore = new Date(now.getTime() - STALE_RUN_MS).toISOString();
  const rows = await ctx.db.execute<{ id: string }>(sql`
    INSERT INTO job_runs (job, run_date, status, started_at)
    VALUES (${job}, ${runDate}::date, 'running', ${now.toISOString()}::timestamptz)
    ON CONFLICT (job, run_date) DO UPDATE
      SET status = 'running', attempts = job_runs.attempts + 1, started_at = excluded.started_at, finished_at = NULL, error = NULL
      WHERE (job_runs.status = 'failed' AND job_runs.attempts < ${MAX_ATTEMPTS})
         OR (job_runs.status = 'running' AND job_runs.started_at < ${staleBefore}::timestamptz)
    RETURNING id`);
  return rows[0]?.id ?? null;
}

async function finishLease(ctx: CoreContext, id: string, status: 'succeeded' | 'failed' | 'aborted', report: RebalanceReport | null, error: string | null) {
  await ctx.db
    .update(schema.jobRuns)
    .set({ status, finishedAt: ctx.now(), report: report as unknown as Record<string, unknown>, error })
    .where(and(eq(schema.jobRuns.id, id), eq(schema.jobRuns.status, 'running')));
}

export interface TickResult {
  resumed: RebalanceReport;
  drifted: PackDrift[];
  daily: { ran: boolean; report?: RebalanceReport; error?: string };
}

export async function runTick(
  ctx: CoreContext,
  config: JobsConfig,
  feed: PriceFeed | null = feedFromConfig(config.priceFeed, fetch, config.keysBySku, () => ctx.now()),
): Promise<TickResult> {
  // 1. Packs the EV guard paused: re-solve on current prices and put them back on sale.
  const resumed = await repriceAndRebalance(ctx, ACTOR, { feed: null, onlyAutoPaused: true });

  // 2. Live packs whose payout drifted off target: re-solved, and ops told.
  const { drifted } = await correctDrift(ctx, ACTOR);

  // 3. The daily reprice.
  const now = ctx.now();
  if (now.getUTCHours() < config.repriceHourUtc) return { resumed, drifted, daily: { ran: false } };
  const lease = await takeLease(ctx, 'reprice', now.toISOString().slice(0, 10));
  if (!lease) return { resumed, drifted, daily: { ran: false } };
  try {
    // Prices must move with the supplier every day: no feed is never silent.
    if (!feed) await ctx.alerts.send({ severity: 'warning', code: 'prices_not_refreshed', message: 'No PRICE_FEED is set, so bottle prices were not refreshed today (odds were re-solved on current prices). Set it to the supplier feed: docs/fragrance-prices.md.' });
    const rows = feed ? await feed.load() : null;
    const report = await repriceAndRebalance(ctx, ACTOR, { feed: feed && rows ? { name: feed.name, rows, categories: feed.categories } : null });
    // An abort is a data problem (the feed covers too little, bottles aren't linked): retrying won't help, and it already alerted.
    await finishLease(ctx, lease, report.aborted ? 'aborted' : 'succeeded', report, report.aborted);
    const summary = summarize(report);
    if (summary.changed) await ctx.alerts.send({ severity: 'warning', code: 'daily_reprice', message: summary.text });
    await checkStoreCheck(ctx);
    return { resumed, drifted, daily: { ran: true, report } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishLease(ctx, lease, 'failed', null, message);
    await ctx.alerts.send({ severity: 'critical', code: 'daily_reprice_failed', message: `The daily reprice failed (it retries every 5 minutes, up to ${MAX_ATTEMPTS} times a day): ${message}` });
    return { resumed, drifted, daily: { ran: true, error: message } };
  }
}

/** The store check (tools/stock-check) runs on a Mac each evening: a store whose newest reading is
 * this old was missed two evenings running (the check stopped, or that store blocks it). */
export const STORE_CHECK_STALE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Once the store check has run, a gap in it is never silent: sold-out items would stay in packs and
 * prices would drift. Each price carries the date it was read (source "store-check:<store>"); a store
 * the check couldn't read keeps its old readings, so its date shows it.
 */
async function checkStoreCheck(ctx: CoreContext) {
  const rows = await ctx.db
    .select({ source: schema.productPrices.source, last: sql<Date | string>`max(${schema.productPrices.asOf})` })
    .from(schema.productPrices)
    .where(sql`${schema.productPrices.source} LIKE 'store-check:%'`)
    .groupBy(schema.productPrices.source);
  const stale = rows
    .map((r) => ({ store: r.source.slice('store-check:'.length), last: new Date(r.last) }))
    .filter((r) => ctx.now().getTime() - r.last.getTime() >= STORE_CHECK_STALE_MS)
    .sort((a, b) => a.store.localeCompare(b.store));
  if (!stale.length) return;
  const all = stale.length === rows.length;
  await ctx.alerts.send({
    severity: 'warning',
    code: 'store_check_stale',
    message: `${all ? "The store check hasn't run" : "The store check can't read " + stale.map((s) => s.store).join(', ')} for two evenings or more (last read: ${stale.map((s) => `${s.store} ${s.last.toISOString().slice(0, 10)}`).join(', ')}). Their sold-out items stay in packs and prices don't move until it does. ${all ? 'Run it on the Mac' : 'Look at the run log on the Mac'}: docs/stock-check.md.`,
  });
}

const pct = (bps: number | null) => (bps === null ? '—' : `${(bps / 100).toFixed(2)}%`);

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
    const moved = p.pricesChanged + p.pulled.length + p.restored.length + p.weightsChanged > 0 || p.statusAfter !== p.statusBefore;
    changed ||= moved || p.outcome === 'error';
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
  if (report.otherItemsRepriced) lines.push(`Also repriced ${report.otherItemsRepriced} bottles outside packs (collections).`);
  return { changed, text: lines.join('\n') };
}

/**
 * Once a day, after `hourUtc`: recompute the ledger's invariants from every entry (balances equal
 * their entries, every transaction balances, nobody overdrawn). A failure means money moved wrongly
 * somewhere: ops must look before anything else.
 */
export async function runDbVerifyTick(ctx: CoreContext, verify: () => Promise<{ ok: boolean; problems: string[]; ms: number }>, hourUtc = 9): Promise<{ ran: boolean; ok?: boolean }> {
  const now = ctx.now();
  if (now.getUTCHours() < hourUtc) return { ran: false };
  const lease = await takeLease(ctx, 'db_verify', now.toISOString().slice(0, 10));
  if (!lease) return { ran: false };
  try {
    const r = await verify();
    await finishLease(ctx, lease, 'succeeded', r as unknown as RebalanceReport, r.ok ? null : r.problems.join('; ').slice(0, 1000));
    if (!r.ok) {
      await ctx.alerts.send({ severity: 'critical', code: 'LEDGER_DRIFT', message: `The ledger check failed: ${r.problems.join('; ')}. Look before anything else.`, data: { problems: r.problems } });
    }
    return { ran: true, ok: r.ok };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishLease(ctx, lease, 'failed', null, message);
    // A check that can't run is not a check that passed (it used to fail without a word).
    await ctx.alerts.send({ severity: 'warning', code: 'LEDGER_CHECK_FAILED', message: `The daily ledger check could not run: ${message.slice(0, 300)}. It tries again on a later tick; ops db:verify runs it by hand.`, data: { error: message.slice(0, 1000) } });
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
    await finishLease(ctx, lease, 'succeeded', { compacted, pruned } as unknown as RebalanceReport, null);
    return { ran: true, compacted, pruned };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishLease(ctx, lease, 'failed', null, message);
    await ctx.alerts.send({ severity: 'warning', code: 'maintenance_failed', message: `The nightly housekeeping failed; the next tick retries: ${message}` });
    return { ran: true };
  }
}
