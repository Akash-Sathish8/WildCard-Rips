import { randomInt } from 'node:crypto';
import type { Db, DbOrTx, Tx } from '@rip/db';
import type { CategoryRegistry } from './categories/registry';

export interface Alert {
  severity: 'info' | 'warning' | 'critical';
  code: string;
  message: string;
  data?: Record<string, unknown>;
}

/** Where operational alerts go (Slack, PagerDuty, email). Never blocks a money path. */
export interface AlertSink {
  send(alert: Alert): void | Promise<void>;
}

export const consoleAlerts: AlertSink = {
  send(alert) {
    console.warn(`[alert:${alert.severity}] ${alert.code}: ${alert.message}`, alert.data ?? '');
  },
};

export interface CoreContext {
  db: Db;
  registry: CategoryRegistry;
  /** 32-byte AES-256-GCM key for server seeds at rest. */
  seedKey: Buffer;
  alerts: AlertSink;
  /** Injected clock so time-based rules (buyback decay, limits) are testable. */
  now: () => Date;
}

export type { Db, DbOrTx, Tx };

/** Who performed an action, for the audit log. */
export type Actor =
  | { type: 'admin'; userId: string }
  | { type: 'user'; userId: string }
  | { type: 'system'; name: string };

const RETRYABLE = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected

function pgCode(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 4 && e && typeof e === 'object'; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  if (pgCode(err) !== '23505') return false;
  if (!constraint) return true;
  let e: unknown = err;
  for (let i = 0; i < 4 && e && typeof e === 'object'; i++) {
    if ((e as { constraint_name?: unknown }).constraint_name === constraint) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/** Run `fn` in a transaction, retrying on deadlock/serialization failures. */
export async function inTransaction<T>(db: Db, fn: (tx: Tx) => Promise<T>, retries = 3): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(fn);
    } catch (err) {
      const code = pgCode(err);
      if (attempt < retries && code && RETRYABLE.has(code)) {
        await new Promise((r) => setTimeout(r, (5 + randomInt(20)) * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
}
