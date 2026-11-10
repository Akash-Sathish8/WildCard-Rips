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

export function createDb(url: string, opts: DbOptions = {}): DbHandle {
  const connection: Record<string, string> = {};
  if (opts.lockTimeoutMs) connection.lock_timeout = String(opts.lockTimeoutMs);
  if (opts.statementTimeoutMs) {
    connection.statement_timeout = String(opts.statementTimeoutMs);
    connection.idle_in_transaction_session_timeout = String(opts.statementTimeoutMs * 2);
  }
  const client = postgres(url, {
    max: opts.max ?? 10,
    connection,
    // int8 comes back as string by default; Drizzle bigint columns convert to BigInt.
    onnotice: () => {},
  });
  const db = drizzle(client, { schema });
  return { db, close: () => client.end({ timeout: 5 }) };
}
