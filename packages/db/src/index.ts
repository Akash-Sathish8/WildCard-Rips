import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export * as schema from './schema';
export type Schema = typeof schema;
export type Db = PostgresJsDatabase<Schema>;
/** A Drizzle transaction handle. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Anything that can run queries: the root db or an open transaction. */
export type DbOrTx = Db | Tx;

export interface DbHandle {
  db: Db;
  close: () => Promise<void>;
}

export interface DbOptions {
  max?: number;
  /** Give up waiting for a row lock after this long (a queue of buyers on one pack, say) instead of holding a connection. */
  lockTimeoutMs?: number;
  /** Cancel any single statement that runs longer than this. */
  statementTimeoutMs?: number;
}

/**
 * Session settings as the startup `options` parameter (`-c name=value ...`). Neon's proxy drops
 * other startup parameters (lock_timeout sent on its own reads back as 0 there), but passes
 * `options` through, and plain Postgres accepts it too.
 */
export function sessionOptions(opts: DbOptions): string | undefined {
  const settings: string[] = [];
  if (opts.lockTimeoutMs) settings.push(`lock_timeout=${opts.lockTimeoutMs}`);
  if (opts.statementTimeoutMs) {
    settings.push(`statement_timeout=${opts.statementTimeoutMs}`);
    settings.push(`idle_in_transaction_session_timeout=${opts.statementTimeoutMs * 2}`);
  }
  return settings.length ? settings.map((s) => `-c ${s}`).join(' ') : undefined;
}

export function createDb(url: string, opts: DbOptions = {}): DbHandle {
  const options = sessionOptions(opts);
  const client = postgres(url, {
    max: opts.max ?? 10,
    connection: options ? { options } : {},
    // int8 comes back as string by default; Drizzle bigint columns convert to BigInt.
    onnotice: () => {},
  });
  const db = drizzle(client, { schema });
  return { db, close: () => client.end({ timeout: 5 }) };
}
