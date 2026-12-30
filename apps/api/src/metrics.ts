/**
 * One line a minute on how the API is doing, for the logs (Workers Logs keeps the container's
 * stdout): requests, errors, latency percentiles, and the database's transactions in flight and
 * their durations. Under load, read these first: DB_BUSY and a long queue mean writes are the limit.
 */
import type { WriterStats } from '@rip/db';
import type { Alert, AlertSink } from '@rip/core';
import type { DeliverableAlertSink } from './providers';

const MAX_SAMPLES = 20_000;
const MAX_RECENT_ALERTS = 10;

interface MetricsBucket {
  count: number;
  s4xx: number;
  s429: number;
  s5xx: number;
  slow: number;
  samples: number[];
}

const emptyBucket = (): MetricsBucket => ({ count: 0, s4xx: 0, s429: 0, s5xx: 0, slow: 0, samples: [] });

function recordBucket(b: MetricsBucket, status: number, ms: number) {
  b.count++;
  if (status >= 500) b.s5xx++;
  else if (status === 429) b.s429++;
  else if (status >= 400) b.s4xx++;
  if (ms > 1000) b.slow++;
  if (b.samples.length < MAX_SAMPLES) {
    b.samples.push(ms);
  } else {
    // Algorithm R reservoir sampling: uniform sample over the full window in constant memory.
    const j = Math.floor(Math.random() * b.count);
    if (j < MAX_SAMPLES) b.samples[j] = ms;
  }
}

function summarizeBucket(b: MetricsBucket, mutate = false): Minute {
  const sorted = (mutate ? b.samples : [...b.samples]).sort((a, c) => a - c);
  const at = (q: number) => (sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!) : 0);
  return { requests: b.count, s4xx: b.s4xx, s429: b.s429, s5xx: b.s5xx, slow: b.slow, p50: at(0.5), p95: at(0.95), p99: at(0.99) };
}

const utcDayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface Minute {
  requests: number;
  s4xx: number;
  s429: number;
  s5xx: number;
  slow: number;
  p50: number;
  p95: number;
  p99: number;
}

export interface LaunchRequestMetrics {
  sinceUtcDay: string;
  today: Minute;
  lastMinute: Minute | null;
  currentMinute: Minute;
}

export class RequestMetrics {
  private minute = emptyBucket();
  private day = emptyBucket();
  private dayKey: string;
  private lastMinute: Minute | null = null;

  constructor(private readonly now: () => number = Date.now) {
    this.dayKey = utcDayKey(now());
  }

  private rollDay() {
    const key = utcDayKey(this.now());
    if (key !== this.dayKey) {
      this.dayKey = key;
      this.day = emptyBucket();
    }
  }

  record(status: number, ms: number) {
    this.rollDay();
    recordBucket(this.minute, status, ms);
    recordBucket(this.day, status, ms);
  }

  /** The minute's numbers, then reset. */
  take(): Minute {
    const out = summarizeBucket(this.minute, true);
    this.lastMinute = out;
    this.minute = emptyBucket();
    return out;
  }

  /** Non-destructive snapshot for ops launch: today (UTC), last completed minute, and current minute. */
  summary(): LaunchRequestMetrics {
    this.rollDay();
    return {
      sinceUtcDay: this.dayKey,
      today: summarizeBucket(this.day),
      lastMinute: this.lastMinute,
      currentMinute: summarizeBucket(this.minute),
    };
  }
}

export interface AlertRecord {
  at: string;
  severity: Alert['severity'];
  code: string;
}

export interface AlertSummary {
  sinceUtcDay: string;
  total: number;
  critical: number;
  warning: number;
  info: number;
  byCode: Record<string, number>;
  recent: AlertRecord[];
}

/**
 * In-process UTC-day alert counter for `ops launch`. Counts every alert emitted by this API
 * process since UTC midnight (or process boot) and keeps the latest critical/warning entries.
 */
export class AlertHistory {
  private dayKey: string;
  private total = 0;
  private critical = 0;
  private warning = 0;
  private info = 0;
  private byCode: Record<string, number> = {};
  private recent: AlertRecord[] = [];

  constructor(private readonly now: () => number = Date.now) {
    this.dayKey = utcDayKey(now());
  }

  private rollDay() {
    const key = utcDayKey(this.now());
    if (key !== this.dayKey) {
      this.dayKey = key;
      this.total = this.critical = this.warning = this.info = 0;
      this.byCode = {};
      this.recent = [];
    }
  }

  record(alert: Alert) {
    this.rollDay();
    this.total++;
    if (alert.severity === 'critical') this.critical++;
    else if (alert.severity === 'warning') this.warning++;
    else this.info++;
    this.byCode[alert.code] = (this.byCode[alert.code] ?? 0) + 1;
    if (alert.severity !== 'info') {
      this.recent.unshift({ at: new Date(this.now()).toISOString(), severity: alert.severity, code: alert.code });
      if (this.recent.length > MAX_RECENT_ALERTS) this.recent.length = MAX_RECENT_ALERTS;
    }
  }

  summary(): AlertSummary {
    this.rollDay();
    return {
      sinceUtcDay: this.dayKey,
      total: this.total,
      critical: this.critical,
      warning: this.warning,
      info: this.info,
      byCode: { ...this.byCode },
      recent: [...this.recent],
    };
  }
}

/** Wrap an AlertSink so every emitted alert is counted in AlertHistory without changing delivery semantics. */
export function trackAlerts(sink: AlertSink, history: AlertHistory): DeliverableAlertSink {
  const hasDelivered = 'sendDelivered' in sink && typeof (sink as DeliverableAlertSink).sendDelivered === 'function';
  return {
    async sendDelivered(alert: Alert, recorded = false): Promise<boolean> {
      if (!recorded) history.record(alert);
      if (hasDelivered) return (sink as DeliverableAlertSink).sendDelivered(alert, recorded);
      await sink.send(alert);
      return true;
    },
    async send(alert: Alert): Promise<void> {
      history.record(alert);
      await sink.send(alert);
    },
    record(alert: Alert): void {
      history.record(alert);
      (sink as Partial<DeliverableAlertSink>).record?.(alert);
    },
  };
}

type Writer = WriterStats & { queued: number; holdMsAvg: number };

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
