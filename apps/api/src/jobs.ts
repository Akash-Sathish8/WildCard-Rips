/**
 * Scheduled jobs, run inside the API container. The API Worker's 5-minute cron calls
 * POST /internal/jobs/tick (X-Job-Secret); each tick:
 *
 *  1. Rebalances any pack the EV guard or the rebalance paused (a pull of a top bottle can push a
 *     pack out of its band; this puts it back on sale within minutes).
 *  2. Once a day, after REPRICE_HOUR_UTC, reprices every bottle from PRICE_FEED (rounded up to the
 *     dollar) and re-solves every pack's odds. A job_runs row is the lease: one run per day, never
 *     two at once, and a failed run is retried by the next tick.
 */
import { and, eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import type { Env } from './env';
import {
  csvFeed,
  formatUsd,
  repriceAndRebalance,
  type Actor,
  type CoreContext,
  type PriceFeed,
  type RebalanceReport,
  type MarginPolicy,
} from '@rip/core';

const ACTOR: Actor = { type: 'system', name: 'reprice' };
/** A run still "running" after this long is assumed dead and may be taken over. */
const STALE_RUN_MS = 30 * 60 * 1000;
/** A day's run is retried at most this many times after errors (a feed outage, say). */
const MAX_ATTEMPTS = 6;

export interface JobsConfig {
  priceFeed: string | undefined;
  repriceHourUtc: number;
  /** Feed quotes older than this count as missing (default 3 days). */
  maxFeedAgeDays?: number;
  /** Margin floor for every odds level (unset: reported, not enforced). */
  margin?: MarginPolicy;
}

/** JobsConfig from the API's environment. */
export function jobsConfigFromEnv(env: Pick<Env, 'PRICE_FEED' | 'REPRICE_HOUR_UTC' | 'PRICE_FEED_MAX_AGE_DAYS' | 'MARGIN_FLOOR_BPS' | 'SHIPPING_LABEL_CENTS' | 'PROCESSOR_FEE_BPS'>): JobsConfig {
  return {
    priceFeed: env.PRICE_FEED,
    repriceHourUtc: env.REPRICE_HOUR_UTC,
    maxFeedAgeDays: env.PRICE_FEED_MAX_AGE_DAYS,
    margin: { floorBps: env.MARGIN_FLOOR_BPS, labelCostCents: BigInt(env.SHIPPING_LABEL_CENTS), processorFeeBps: env.PROCESSOR_FEE_BPS },
  };
}

/** PRICE_FEED as a feed, or null when none is configured. */
export function feedFromConfig(spec: string | undefined, fetchImpl: typeof fetch = fetch): PriceFeed | null {
  if (!spec) return null;
  const url = spec.replace(/^csv:/, '');
  const name = new URL(url).hostname;
  return csvFeed(name, async () => {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Price feed ${url} answered ${res.status}`);
    return res.text();
  });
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
  daily: { ran: boolean; report?: RebalanceReport; error?: string };
}

export async function runTick(ctx: CoreContext, config: JobsConfig, feed: PriceFeed | null = feedFromConfig(config.priceFeed)): Promise<TickResult> {
  // 1. Packs the EV guard paused: re-solve on current prices and put them back on sale.
  const resumed = await repriceAndRebalance(ctx, ACTOR, { feed: null, onlyAutoPaused: true, margin: config.margin });

  // 2. The daily reprice.
  const now = ctx.now();
  if (now.getUTCHours() < config.repriceHourUtc) return { resumed, daily: { ran: false } };
  const lease = await takeLease(ctx, 'reprice', now.toISOString().slice(0, 10));
  if (!lease) return { resumed, daily: { ran: false } };
  try {
    const rows = feed ? await feed.load() : null;
    const report = await repriceAndRebalance(ctx, ACTOR, { feed: feed && rows ? { name: feed.name, rows } : null, maxFeedAgeDays: config.maxFeedAgeDays, margin: config.margin });
    // An abort is a data problem (the feed covers too little, bottles aren't linked): retrying won't help, and it already alerted.
    await finishLease(ctx, lease, report.aborted ? 'aborted' : 'succeeded', report, report.aborted);
    const summary = summarize(report);
    if (summary.changed) await ctx.alerts.send({ severity: 'warning', code: 'daily_reprice', message: summary.text });
    return { resumed, daily: { ran: true, report } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishLease(ctx, lease, 'failed', null, message);
    await ctx.alerts.send({ severity: 'critical', code: 'daily_reprice_failed', message: `The daily reprice failed (it retries every 5 minutes, up to ${MAX_ATTEMPTS} times a day): ${message}` });
    return { resumed, daily: { ran: true, error: message } };
  }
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
      `${p.name.padEnd(6)} ${p.slug.padEnd(18)} ${p.outcome.padEnd(10)} payout ${pct(p.ratioBpsBefore)} → ${pct(p.ratioBpsAfter)}  bottles ${p.poolSizeBefore} → ${p.poolSizeAfter}  ${status}${counts.length ? `  (${counts.join(', ')})` : ''}${p.note ? `  ${p.note}` : ''}${p.levelsBps && p.levelsBps.classic !== null ? `  steady/wild ${pct(p.levelsBps.steady)}/${pct(p.levelsBps.wild)}` : ''}${p.levelsMarginBps && p.levelsMarginBps.classic !== null ? `  margin ${pct(p.levelsMarginBps.steady)}/${pct(p.levelsMarginBps.classic)}/${pct(p.levelsMarginBps.wild)}` : ''}`,
    );
  }
  const pulled = report.packs.flatMap((p) => p.pulled.map((x) => `${x.productKey ?? x.itemId} (${x.reason})`));
  if (pulled.length) lines.push(`Pulled until priced: ${[...new Set(pulled)].join(', ')}`);
  if (report.held.length) {
    lines.push(`Held for review (moved over ±50%; rerun with --accept-moves to apply): ${report.held.map((h) => `${h.productKey} ${formatUsd(BigInt(h.fromCents))} → ${formatUsd(BigInt(h.toCents))}`).join(', ')}`);
    changed = true;
  }
  if (report.staleQuotes) {
    lines.push(`Ignored ${report.staleQuotes} stale feed quotes (older than the allowed age): those bottles count as unpriced.`);
    changed = true;
  }
  if (report.otherItemsRepriced) lines.push(`Also repriced ${report.otherItemsRepriced} bottles outside packs (collections).`);
  return { changed, text: lines.join('\n') };
}
