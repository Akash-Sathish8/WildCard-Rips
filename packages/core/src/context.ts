import { inTransaction as dbInTransaction, type Db, type DbOrTx, type Tx } from '@rip/db';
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
  /**
   * Serve the pack catalog (listPacks) from memory for this long, in ms. Off (0) by default; the
   * production server turns it on so a burst of shelf views costs one computation, not one each.
   * Purchases re-check status, price and odds inside their transaction, so a few seconds of
   * staleness can only mean PACK_UNAVAILABLE or ODDS_CHANGED, never a wrong charge.
   */
  catalogCacheMs?: number;
}

export type { Db, DbOrTx, Tx };

/** Who performed an action, for the audit log. */
export type Actor =
  | { type: 'admin'; userId: string }
  | { type: 'user'; userId: string }
  | { type: 'system'; name: string };

/** Walk an error and its causes (Drizzle wraps a failing statement's error as `cause`). */
export function errorChain(err: unknown): unknown[] {
  const out: unknown[] = [];
  for (let e: unknown = err, i = 0; e && typeof e === 'object' && i < 6; e = (e as { cause?: unknown }).cause, i++) out.push(e);
  return out;
}

/** The first database error code in the chain: SQLite's (`SQLITE_CONSTRAINT_UNIQUE`) or ours (`DB_BUSY`). */
export function dbErrorCode(err: unknown): string | undefined {
  for (const e of errorChain(err)) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && /^(SQLITE_|DB_|D1_|LEDGER_)/.test(code)) return code;
  }
  return undefined;
}

/**
 * A UNIQUE or PRIMARY KEY violation. `constraint` (an index name) is matched against the message
 * when SQLite names it; SQLite reports columns ("users.email"), so pass `table.column` for those.
 */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const code = dbErrorCode(err);
  if (code !== 'SQLITE_CONSTRAINT_UNIQUE' && code !== 'SQLITE_CONSTRAINT_PRIMARYKEY') return false;
  if (!constraint) return true;
  return errorChain(err).some((e) => String((e as Error).message ?? '').includes(constraint));
}

/**
 * Run `fn` as one transaction. Transactions run one at a time (see @rip/db runtime): no deadlocks or
 * serialization failures to retry, and no row locks needed. `tx` is the same handle as `db`.
 */
export function inTransaction<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return dbInTransaction(db, fn);
}
