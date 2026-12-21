/**
 * The Worker's own refusals, counted: its per-IP rate limits (429) and its BUSY reason "edge" (503,
 * the API unreachable or a crowd on a page the API hasn't answered yet) never reach the API, so its
 * [metrics] lines never saw them. One `[edge]` line per isolate per minute with any, in Workers Logs:
 *
 *   [edge] {"minute":"2026-12-20T18:04Z","s429":{"email":0,"catalog":12,"general":3},"s503":4}
 *
 * Workers have no timers between requests, so a minute's line is written by the first request (or
 * cron) after it ends. Each isolate counts its own: add the lines up across isolates.
 */
import type { LimitKind } from './limits';

const MINUTE_MS = 60_000;

export class EdgeCounts {
  private minute = -1;
  private s429: Record<LimitKind, number> = { email: 0, catalog: 0, general: 0 };
  private s503 = 0;

  constructor(private readonly log: (line: string) => void = (line) => console.warn(line)) {}

  rateLimited(kind: LimitKind, now: number): void {
    this.roll(now);
    this.s429[kind]++;
  }

  busy(now: number): void {
    this.roll(now);
    this.s503++;
  }

  /** Writes the last minute's line once that minute is over (if it had any), and starts the next. */
  roll(now: number): void {
    const minute = Math.floor(now / MINUTE_MS);
    if (minute === this.minute) return;
    const { email, catalog, general } = this.s429;
    if (email + catalog + general + this.s503 > 0) {
      const at = `${new Date(this.minute * MINUTE_MS).toISOString().slice(0, 16)}Z`;
      this.log(`[edge] ${JSON.stringify({ minute: at, s429: this.s429, s503: this.s503 })}`);
    }
    this.minute = minute;
    this.s429 = { email: 0, catalog: 0, general: 0 };
    this.s503 = 0;
  }
}
