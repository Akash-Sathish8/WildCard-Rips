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
import { rawAll, schema } from '@rip/db';
import { randomUUID } from 'node:crypto';
import {
  compactAllPullSnapshots,
  csvFeed,
  pruneExpired,
  formatUsd,
  repriceAndRebalance,
  type Actor,
  type CoreContext,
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
}

/**
 * PRICE_FEED as a feed, or null when none is configured. A comma-separated list of sources, each
 * `csv:<url>` (prices every category) or `<category>[+<category>]=csv:<url>` (only those
 * categories' packs; e.g. `fragrances=csv:https://a.example/feed.csv,makeup+bags=csv:https://b.example/x.csv`).
 * Categories no source covers are re-solved on their current prices.
 */
export function feedFromConfig(spec: string | undefined, fetchImpl: typeof fetch = fetch): PriceFeed | null {
  const sources = (spec ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const m = /^(?:([a-z0-9+_-]+)=)?(?:csv:)?(https?:\/\/.+)$/.exec(entry);
      if (!m) throw new Error(`PRICE_FEED entry "${entry}" must be csv:<url> or <category>=csv:<url>`);
      const url = m[2]!;
      return { categories: m[1] ? m[1].split('+') : undefined, feed: csvFeed(new URL(url).hostname, async () => {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
        if (!res.ok) throw new Error(`Price feed ${url} answered ${res.status}`);
        return res.text();
      }) };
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
  const staleBefore = now.getTime() - STALE_RUN_MS;
  const rows = await rawAll<{ id: string }>(ctx.db, sql`
    INSERT INTO job_runs (id, job, run_date, status, started_at)
    VALUES (${randomUUID()}, ${job}, ${runDate}, 'running', ${now.getTime()})
    ON CONFLICT (job, run_date) DO UPDATE
      SET status = 'running', attempts = job_runs.attempts + 1, started_at = excluded.started_at, finished_at = NULL, error = NULL
      WHERE (job_runs.status = 'failed' AND job_runs.attempts < ${MAX_ATTEMPTS})
         OR (job_runs.status = 'running' AND job_runs.started_at < ${staleBefore})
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
  const resumed = await repriceAndRebalance(ctx, ACTOR, { feed: null, onlyAutoPaused: true });

  // 2. The daily reprice.
  const now = ctx.now();
  if (now.getUTCHours() < config.repriceHourUtc) return { resumed, daily: { ran: false } };
  const lease = await takeLease(ctx, 'reprice', now.toISOString().slice(0, 10));
  if (!lease) return { resumed, daily: { ran: false } };
  try {
    const rows = feed ? await feed.load() : null;
    const report = await repriceAndRebalance(ctx, ACTOR, { feed: feed && rows ? { name: feed.name, rows, categories: feed.categories } : null });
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
 * Once a day (after `hourUtc`): check D1 holds exactly what the API's copy holds (see @rip/db
 * verify.ts). A difference means a write went missing somewhere: ops must look before anything else.
 */
export async function runDbVerifyTick(ctx: CoreContext, verify: () => Promise<{ ok: boolean; mismatches: unknown[]; rows: number; ms: number }>, hourUtc = 9): Promise<{ ran: boolean; ok?: boolean }> {
  const now = ctx.now();
  if (now.getUTCHours() < hourUtc) return { ran: false };
  const lease = await takeLease(ctx, 'db_verify', now.toISOString().slice(0, 10));
  if (!lease) return { ran: false };
  try {
    const r = await verify();
    await finishLease(ctx, lease, 'succeeded', r as unknown as RebalanceReport, r.ok ? null : JSON.stringify(r.mismatches).slice(0, 1000));
    if (!r.ok) {
      await ctx.alerts.send({ severity: 'critical', code: 'DB_DRIFT', message: `D1 and the API's working copy differ: ${JSON.stringify(r.mismatches)}. Writes may be refused; check before restarting.`, data: { mismatches: r.mismatches } });
    }
    return { ran: true, ok: r.ok };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishLease(ctx, lease, 'failed', null, message);
    return { ran: true, ok: false };
  }
}

/**
 * Once a day, after `hourUtc` (the quiet hour): move old pulls' inline pools to pool_snapshots and
 * delete expired sessions, sign-in codes and old idempotency keys (see @rip/core maintenance.ts).
 */
export async function runMaintenanceTick(
  ctx: CoreContext,
  hourUtc: number,
  backup?: () => Promise<unknown>,
): Promise<{ ran: boolean; compacted?: number; pruned?: Awaited<ReturnType<typeof pruneExpired>>; backup?: unknown }> {
  const now = ctx.now();
  if (now.getUTCHours() < hourUtc) return { ran: false };
  const lease = await takeLease(ctx, 'maintenance', now.toISOString().slice(0, 10));
  if (!lease) return { ran: false };
  try {
    const compacted = await compactAllPullSnapshots(ctx);
    const pruned = await pruneExpired(ctx);
    const copy = backup ? await backup() : undefined;
    await finishLease(ctx, lease, 'succeeded', { compacted, pruned, backup: copy } as unknown as RebalanceReport, null);
    return { ran: true, compacted, pruned, backup: copy };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishLease(ctx, lease, 'failed', null, message);
    await ctx.alerts.send({ severity: 'warning', code: 'maintenance_failed', message: `The nightly maintenance (housekeeping and database backup) failed; the next tick retries: ${message}` });
    return { ran: true };
  }
}
