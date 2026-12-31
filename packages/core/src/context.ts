import { inTransaction as dbInTransaction, runtimeOf, type Db, type DbOrTx, type Tx } from '@rip/db';
import type { CategoryRegistry } from './categories/registry';
import { maskAlert } from './private-text';

export interface Alert {
  severity: 'info' | 'warning' | 'critical';
  code: string;
  message: string;
  data?: Record<string, unknown>;
  /** The email body, when it should read as a note rather than the message and its data. */
  text?: string;
}

/** Where operational alerts go (Slack, PagerDuty, email). Never blocks a money path. */
export interface AlertSink {
  send(alert: Alert): void | Promise<void>;
  /** Send it, and say whether it was taken for sending. */
  sendDelivered?(alert: Alert): Promise<boolean>;
}

/**
 * Send without waiting: for a player's request (a rip), which must not wait on the email service
 * (queued behind sign-in codes, a 10 s timeout and a retry). Started now, so it is still sent.
 */
export function alertInBackground(alerts: AlertSink, alert: Alert): void {
  try {
    void Promise.resolve(alerts.send(alert)).catch(() => undefined);
  } catch {
    // A sink that throws at once: it has logged what it could.
  }
}

/** An alert in the log, as given: `maskAlert` it first. */
export const logAlert = (alert: Alert): void => console.warn(`[alert:${alert.severity}] ${alert.code}: ${alert.message}`, alert.data ?? '');

export const consoleAlerts: AlertSink = { send: (alert) => logAlert(maskAlert(alert)) };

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
  /** Where ops buy a won item, for the ship email. Null when unknown. */
  buyFrom?: (item: ShippableItem) => Promise<BuyFrom | null>;
}

/** What says where an item is bought. */
export interface ShippableItem {
  categoryId: string;
  title: string;
  productKey: string | null;
  attributes: Record<string, unknown>;
}

/** The store that sells an item, for ops to buy it from. */
export interface BuyFrom {
  store: string;
  /** The store's own number for exactly this item. */
  itemNumber: string | null;
  url: string | null;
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

/**
 * The first database error code in the chain: ours (`DB_BUSY`, `LEDGER_UNBALANCED`) or Postgres's
 * SQLSTATE (`23505` unique violation, …).
 */
export function dbErrorCode(err: unknown): string | undefined {
  for (const e of errorChain(err)) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && (/^(DB_|LEDGER_)/.test(code) || /^[0-9A-Z]{5}$/.test(code))) return code;
  }
  return undefined;
}

/** A UNIQUE or PRIMARY KEY violation; with `constraint`, only of that constraint or index. */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  if (dbErrorCode(err) !== '23505') return false;
  return !constraint || errorChain(err).some((e) => (e as { constraint_name?: unknown }).constraint_name === constraint);
}

/**
 * Run `fn` as one transaction (see @rip/db runtime). `tx` is the same handle as `db`. A deadlock or
 * serialization failure re-runs `fn`; take row locks (SELECT … FOR UPDATE) before read-then-write.
 */
export function inTransaction<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return dbInTransaction(db, fn);
}

/** `inTransaction`, or part of the caller's when it is already in one: then all of it is saved, or none. */
export function joinTransaction<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return runtimeOf(db).inTransaction() ? fn(db) : inTransaction(db, fn);
}

/**
 * `inTransaction`, or with `dryRun` the same work undone at the end: every check and lock runs, so the
 * answer is what a real run would do now, and nothing is saved.
 */
export async function inTransactionOrDryRun<T>(db: Db, dryRun: boolean, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!dryRun) return inTransaction(db, fn);
  const undo = new Error('dry run: rolled back');
  let result: { value: T } | undefined;
  try {
    await inTransaction(db, async (tx) => {
      result = { value: await fn(tx) };
      throw undo;
    });
  } catch (err) {
    if (err !== undo) throw err;
  }
  return result!.value;
}
