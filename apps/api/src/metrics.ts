/**
 * One line a minute on how the API is doing, for the logs (Workers Logs keeps the container's
 * stdout): requests, errors, latency percentiles, and the database's transactions in flight and
 * their durations. Under load, read these first: DB_BUSY and a long queue mean writes are the limit.
 */
import type { WriterStats } from '@rip/db';
import type { AlertSink } from '@rip/core';

const MAX_SAMPLES = 20_000;

export class RequestMetrics {
  private count = 0;
  private s4xx = 0;
  private s429 = 0;
  private s5xx = 0;
  private slow = 0;
  private samples: number[] = [];

  record(status: number, ms: number) {
    this.count++;
    if (status >= 500) this.s5xx++;
    else if (status === 429) this.s429++;
    else if (status >= 400) this.s4xx++;
    if (ms > 1000) this.slow++;
    if (this.samples.length < MAX_SAMPLES) this.samples.push(ms);
    else this.samples[Math.floor(Math.random() * MAX_SAMPLES)] = ms;
  }

  /** The minute's numbers, then reset. */
  take() {
    const sorted = this.samples.sort((a, b) => a - b);
    const at = (q: number) => (sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!) : 0);
    const out = { requests: this.count, s4xx: this.s4xx, s429: this.s429, s5xx: this.s5xx, slow: this.slow, p50: at(0.5), p95: at(0.95), p99: at(0.99) };
    this.count = this.s4xx = this.s429 = this.s5xx = this.slow = 0;
    this.samples = [];
    return out;
  }
}

type Writer = WriterStats & { queued: number; holdMsAvg: number };
export type Minute = ReturnType<RequestMetrics['take']>;

/**
 * When the minute's numbers page ops. Before 2026-12-15 they were only logged: a crowd could
 * meet errors or a slow site and nobody would hear until a player said so.
 *
 * - API_ERRORS (critical, texted too): at least ERRORS_MIN server errors that are at least
 *   ERRORS_SHARE of the minute's requests, two minutes running. One bad request is not an outage.
 * - API_SLOW (warning): the slowest 5% took over SLOW_P95_MS, with at least SLOW_MIN_REQUESTS a
 *   minute (a few slow payouts in a quiet minute are not the site being slow), three minutes running.
 *
 * Each says so at most once every QUIET_MS while it lasts.
 */
export const ERRORS_MIN = 5;
export const ERRORS_SHARE = 0.05;
export const SLOW_P95_MS = 2500;
export const SLOW_MIN_REQUESTS = 30;
export const QUIET_MS = 30 * 60_000;

export function trafficAlerts(alerts: AlertSink, now: () => number = Date.now): (m: Minute) => Promise<void> {
  let erroring = 0;
  let slow = 0;
  const saidAt = new Map<string, number>();
  const say = async (code: string, severity: 'critical' | 'warning', message: string, m: Minute) => {
    const t = now();
    if (t - (saidAt.get(code) ?? Number.NEGATIVE_INFINITY) < QUIET_MS) return;
    saidAt.set(code, t);
    await alerts.send({
      severity,
      code,
      message,
      data: { requests: m.requests, s5xx: m.s5xx, s429: m.s429, slow: m.slow, p50: m.p50, p95: m.p95, p99: m.p99 },
      text: `${message}\n\nThis minute: ${m.requests} requests, ${m.s5xx} server errors, ${m.s429} rate-limited, p50 ${m.p50} ms, p95 ${m.p95} ms, p99 ${m.p99} ms.\n\nWorkers Logs for wildcard-api: the [metrics] lines, then the errors. A crowd: GET /packs should be answered from the edge cache (x-edge-cache: HIT).`,
    });
  };
  return async (m) => {
    erroring = m.s5xx >= ERRORS_MIN && m.s5xx >= m.requests * ERRORS_SHARE ? erroring + 1 : 0;
    slow = m.requests >= SLOW_MIN_REQUESTS && m.p95 > SLOW_P95_MS ? slow + 1 : 0;
    if (erroring >= 2) await say('API_ERRORS', 'critical', `The API is failing: ${m.s5xx} of ${m.requests} requests in the last minute were server errors`, m);
    if (slow >= 3) await say('API_SLOW', 'warning', `The API is slow: the slowest 5% of requests took over ${(m.p95 / 1000).toFixed(1)}s for ${slow} minutes`, m);
  };
}

export function startMetricsLog(metrics: RequestMetrics, writer: (() => Writer) | null, everyMs = 60_000, onMinute?: (m: Minute) => Promise<void>): () => void {
  const timer = setInterval(() => {
    const req = metrics.take();
    // Every minute, quiet ones too: a quiet minute ends a run of bad ones.
    onMinute?.(req).catch((err: unknown) => console.error('[metrics] alert failed', err));
    const w = writer?.() ?? null;
    if (req.requests === 0 && (!w || w.transactions === 0)) return;
    console.log(`[metrics] ${JSON.stringify({ ...req, ...(w ? { writes: w.transactions, writeHoldAvgMs: w.holdMsAvg, writeHoldMaxMs: Math.round(w.holdMsMax), dbBusy: w.busy, writeQueueMax: w.queuedMax, writeQueueNow: w.queued, txRetries: w.retries } : {}), rssMb: Math.round(process.memoryUsage().rss / 1e6) })}`);
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
