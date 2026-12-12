/**
 * One line a minute on how the API is doing, for the logs (Workers Logs keeps the container's
 * stdout): requests, errors, latency percentiles, and the single writer's queue and hold times.
 * Under load, read these first: DB_BUSY and a long writer queue mean writes are the limit.
 */
import type { WriterStats } from '@rip/db';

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

type Writer = WriterStats & { queued: number; holdMsAvg: number; shipMsAvg: number };

export function startMetricsLog(metrics: RequestMetrics, writer: (() => Writer) | null, everyMs = 60_000): () => void {
  const timer = setInterval(() => {
    const req = metrics.take();
    const w = writer?.() ?? null;
    if (req.requests === 0 && (!w || w.transactions === 0)) return;
    console.log(`[metrics] ${JSON.stringify({ ...req, ...(w ? { writes: w.transactions, writeHoldAvgMs: w.holdMsAvg, writeHoldMaxMs: Math.round(w.holdMsMax), dbBusy: w.busy, writeQueueMax: w.queuedMax, writeQueueNow: w.queued, d1Batches: w.groups, d1MsAvg: w.groups ? Math.round(w.shipMsTotal / w.groups) : 0, d1MsMax: Math.round(w.shipMsMax) } : {}), rssMb: Math.round(process.memoryUsage().rss / 1e6) })}`);
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
