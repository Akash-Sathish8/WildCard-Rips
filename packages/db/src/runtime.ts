/**
 * The API's database: Postgres through postgres.js, with Drizzle on top.
 *
 * - `inTransaction(db, fn)` runs `fn` in one Postgres transaction (READ COMMITTED; the code takes
 *   the row locks it needs with SELECT … FOR UPDATE). Inside it, every statement on `db` — the same
 *   handle, or `tx`, which is `db` — runs on that transaction's connection: AsyncLocalStorage tells
 *   which transaction a statement belongs to. Outside a transaction, statements use the pool.
 * - A deadlock or serialization failure re-runs `fn` (up to 3 times): transaction bodies only touch
 *   the database, so running one again is safe.
 * - After any error inside a transaction, every later statement fails and the transaction rolls
 *   back (Postgres does this itself); transactions don't nest.
 * - Too many transactions waiting for a connection means the API is overloaded: DbBusy (503)
 *   instead of an ever-longer queue.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomInt } from 'node:crypto';
import type { SQL } from 'drizzle-orm';
import { drizzle, type PgRemoteDatabase } from 'drizzle-orm/pg-proxy';
import postgres from 'postgres';
import { toDbError } from './db-error';
import * as schema from './schema';

export type Db = PgRemoteDatabase<typeof schema>;

/** The API is overloaded (too many transactions waiting): fail fast (503). Nothing was written. */
export class DbBusy extends Error {
  readonly code = 'DB_BUSY';
}

/** The connection to the database failed or dropped (a restart, a cold start, the network): try again. */
export class DbUnavailable extends Error {
  readonly code = 'DB_UNAVAILABLE';
}

/** How postgres.js and Node name a connection that failed or dropped (their error codes, not words). */
const CONNECTION_LOST = new Set(['CONNECT_TIMEOUT', 'CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);

/** A ledger transaction that doesn't balance to zero with at least two entries (checked at COMMIT). */
export class LedgerUnbalanced extends Error {
  readonly code = 'LEDGER_UNBALANCED';
}

/** The lock this run held is gone, or someone else's: it writes nothing more. */
export class LockLost extends Error {
  readonly code = 'DB_LOCK_LOST';
}

interface TxState {
  sql: postgres.TransactionSql;
  open: boolean;
  /** Set inside withLock: throws LockLost unless the lock is still ours. Runs in every transaction. */
  fence?: () => Promise<void>;
}

export interface RuntimeOptions {
  url: string;
  /** Connections in the pool. */
  max?: number;
  /** Transactions allowed to wait for a connection before new ones get DbBusy. */
  maxWaiting?: number;
  /** How long a transaction may wait for a connection before DbBusy. */
  busyTimeoutMs?: number;
  /** Give up waiting for a row lock after this long instead of holding a connection. */
  lockTimeoutMs?: number;
  /** Cancel any single statement that runs longer than this. */
  statementTimeoutMs?: number;
  /**
   * Behind a transaction-mode pooler (Neon's `-pooler` host; the default when the URL names one),
   * which refuses session settings at startup: the timeouts are set per transaction instead.
   */
  pooled?: boolean;
}

/** Counters since the last `takeStats()` (the API logs them once a minute). */
export interface WriterStats {
  /** Transactions committed or rolled back. */
  transactions: number;
  /** Total and longest time a transaction held its connection (ms). */
  holdMsTotal: number;
  holdMsMax: number;
  /** Refused with DB_BUSY. */
  busy: number;
  /** Most transactions in flight at once (running or waiting). */
  queuedMax: number;
  /** Transactions re-run after a deadlock or serialization failure. */
  retries: number;
}

const emptyStats = (): WriterStats => ({ transactions: 0, holdMsTotal: 0, holdMsMax: 0, busy: 0, queuedMax: 0, retries: 0 });
const RETRYABLE = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected

/**
 * Session settings as the startup `options` parameter (`-c name=value ...`), for direct
 * connections. Neon's pooler refuses them (Runtime sets them per transaction there instead).
 */
export function sessionOptions(opts: Pick<RuntimeOptions, 'lockTimeoutMs' | 'statementTimeoutMs'>): string | undefined {
  const settings: string[] = [];
  if (opts.lockTimeoutMs) settings.push(`lock_timeout=${opts.lockTimeoutMs}`);
  if (opts.statementTimeoutMs) {
    settings.push(`statement_timeout=${opts.statementTimeoutMs}`);
    settings.push(`idle_in_transaction_session_timeout=${opts.statementTimeoutMs * 2}`);
  }
  return settings.length ? settings.map((s) => `-c ${s}`).join(' ') : undefined;
}

/** The Postgres error code (SQLSTATE) in `err` or its causes. */
export function pgCode(err: unknown): string | undefined {
  for (let e: unknown = err, i = 0; e && typeof e === 'object' && i < 6; e = (e as { cause?: unknown }).cause, i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
  }
  return undefined;
}

export class Runtime {
  readonly sql: postgres.Sql;
  readonly db: Db;
  readonly als = new AsyncLocalStorage<TxState>();
  private readonly maxWaiting: number;
  private readonly max: number;
  private readonly pooled: boolean;
  private inFlight = 0;
  private stats = emptyStats();

  constructor(readonly opts: RuntimeOptions) {
    this.max = opts.max ?? 10;
    this.maxWaiting = opts.maxWaiting ?? 200;
    this.pooled = opts.pooled ?? /-pooler\./.test(opts.url);
    const options = this.pooled ? undefined : sessionOptions(opts);
    this.sql = postgres(opts.url, {
      max: this.max,
      onnotice: () => {},
      connection: options ? { options } : {},
      // Long-lived process behind Neon's pooler (PgBouncer, transaction mode): no named statements.
      prepare: false,
      idle_timeout: 60,
      connect_timeout: 15,
    });
    // As drizzle's postgres-js driver: dates and times reach Drizzle as text (it maps them), and
    // JSON is serialized by Drizzle.
    const transparent = (v: unknown) => v;
    for (const type of ['1184', '1082', '1083', '1114', '1182', '1185', '1115', '1231']) {
      this.sql.options.parsers[type as unknown as number] = transparent;
      this.sql.options.serializers[type as unknown as number] = transparent;
    }
    this.sql.options.serializers[114] = transparent;
    this.sql.options.serializers[3802] = transparent;
    this.db = drizzle(
      async (text, params, method) => {
        try {
          return { rows: await this.route(text, params, method === 'all' ? 'array' : 'object') };
        } catch (err) {
          // Thrown when Drizzle reads the rows: from here, it would wrap the error in one of its own
          // that quotes the statement and the parameters.
          return {
            get rows(): never {
              throw err;
            },
          };
        }
      },
      { schema },
    );
    runtimes.set(this.db, this);
  }

  /** Run one statement for its rows: in the current transaction if there is one, else on the pool. */
  async route(text: string, params: unknown[], mode: 'array' | 'object'): Promise<unknown[]> {
    return this.statement(text, params, async (q) => (mode === 'array' ? await q.values() : [...(await q)]));
  }

  /** Every statement goes through here, and leaves as rows or as an error without values (`mapError`). */
  async statement<T>(text: string, params: unknown[], read: (q: postgres.PendingQuery<(postgres.Row & Iterable<postgres.Row>)[]>) => Promise<T>): Promise<T> {
    const st = this.als.getStore();
    // Under a lock, a write of its own is a transaction too: it has to prove the lock first.
    if (st?.fence && !st.open && !/^\s*select\b/i.test(text)) return this.transaction(() => this.statement(text, params, read));
    // Behind the pooler a statement outside a transaction has no server-side timeout (the timeouts
    // are set per transaction), and postgres.js queues reads without one: a slow or cold database
    // would pile reads up on every connection. Bounded here instead, waiting included.
    const ms = this.opts.statementTimeoutMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const conn: postgres.Sql | postgres.TransactionSql = st?.open ? st.sql : this.sql;
      const q = conn.unsafe(text, params.map(toParam) as postgres.ParameterOrJSON<never>[]);
      if (st?.open || !this.pooled || !ms) return await read(q);
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          q.cancel();
          reject(Object.assign(new Error('no answer in time'), { code: '57014' }));
        }, ms);
      });
      return await Promise.race([read(q), deadline]);
    } catch (err) {
      throw mapError(err, text);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * `fn` in a transaction of its own; its statements join it. What `fn` throws comes out as it was
   * thrown; anything else is the driver's (the connection, the COMMIT) and goes through `mapError`.
   */
  async begin<T>(mode: string, fn: () => Promise<T>): Promise<T> {
    let failed: { with: unknown } | undefined;
    try {
      return (await this.sql.begin(mode, async (sql) => {
        const st: TxState = { sql, open: true };
        try {
          return await this.als.run(st, fn);
        } catch (err) {
          failed = { with: err };
          throw err;
        } finally {
          st.open = false;
        }
      })) as T;
    } catch (err) {
      throw failed && failed.with === err ? err : mapError(err);
    }
  }

  /** In a transaction: its timeouts, when the pooler refused them at startup. */
  async setTimeouts(): Promise<void> {
    const { lockTimeoutMs, statementTimeoutMs } = this.opts;
    if (!this.pooled || !(lockTimeoutMs || statementTimeoutMs)) return;
    await this.route(`SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)`, [`${lockTimeoutMs ?? 0}ms`, `${statementTimeoutMs ?? 0}ms`], 'array');
  }

  inTransaction(): boolean {
    return this.als.getStore()?.open === true;
  }

  /** The counters since the last call, then reset. */
  takeStats(): WriterStats & { queued: number; holdMsAvg: number } {
    const out = this.peekStats();
    this.stats = emptyStats();
    return out;
  }

  peekStats(): WriterStats & { queued: number; holdMsAvg: number } {
    return { ...this.stats, queued: Math.max(0, this.inFlight - this.max), holdMsAvg: this.stats.transactions ? Math.round(this.stats.holdMsTotal / this.stats.transactions) : 0 };
  }

  /** Run `fn` as one transaction: all of it commits, or none of it does. */
  async transaction<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
    if (this.als.getStore()?.open) throw new Error('transactions do not nest: this code is already inside one');
    const fence = this.als.getStore()?.fence;
    if (this.inFlight >= this.max + this.maxWaiting) {
      this.stats.busy++;
      throw new DbBusy(`the database is busy (${this.inFlight} transactions in flight)`);
    }
    this.inFlight++;
    if (this.inFlight > this.stats.queuedMax) this.stats.queuedMax = this.inFlight;
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          return await this.once(fn, fence);
        } catch (err) {
          const code = pgCode(err);
          if (attempt < retries && code && RETRYABLE.has(code)) {
            this.stats.retries++;
            await new Promise((r) => setTimeout(r, (5 + randomInt(20)) * (attempt + 1)));
            continue;
          }
          throw err;
        }
      }
    } finally {
      this.inFlight--;
    }
  }

  private async once<T>(fn: () => Promise<T>, fence?: () => Promise<void>): Promise<T> {
    let started = 0;
    const timeout = this.opts.busyTimeoutMs ?? 10_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const waited = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        if (started) return;
        timedOut = true;
        this.stats.busy++;
        reject(new DbBusy(`the database is busy (waited ${timeout} ms for a connection)`));
      }, timeout);
    });
    waited.catch(() => {});
    const run = this.begin('', async () => {
      if (timedOut) throw new DbBusy('the database is busy');
      started = performance.now();
      clearTimeout(timer);
      await this.setTimeouts();
      await fence?.();
      return fn();
    }).finally(() => {
      clearTimeout(timer);
      if (started) {
        const ms = performance.now() - started;
        this.stats.transactions++;
        this.stats.holdMsTotal += ms;
        if (ms > this.stats.holdMsMax) this.stats.holdMsMax = ms;
      }
    });
    return (await Promise.race([run, waited])) as T;
  }

  /**
   * `fn` while this process alone holds the named lock, or undefined if another kept it for `waitMs`. The lock
   * lives in a transaction of its own on one connection (behind the pooler a session can't hold one); what
   * `fn` does runs on the others.
   *
   * That connection can drop while `fn` still runs. So each holder takes the next number (`attempts` of
   * the lock's job_runs row), and every transaction and every write of `fn` first checks that the lock still
   * answers and the number is still its own, keeping the row from the next holder until it ends.
   *
   * So when that connection drops and no write was turned away for it, all of `fn` is saved: the caller gets
   * what `fn` came to, not an error for work that was done.
   */
  async withLock<T>(name: string, waitMs: number, fn: () => Promise<T>): Promise<T | undefined> {
    if (this.inTransaction()) throw new Error(`the ${name} lock is taken outside a transaction`);
    if (this.max < 2) throw new Error(`the ${name} lock needs a connection of its own: DB_POOL_MAX must be 2 or more`);
    const row = `lock:${name}`;
    const lost = (cause?: unknown) => new LockLost(`the ${name} lock was lost: stopped, and nothing more was written`, { cause });
    for (const from = performance.now(); ; ) {
      let work: Promise<T> | undefined;
      let refused = false;
      const got = await this.begin('', async () => {
        await this.setTimeouts();
        const [lock] = (await this.route(`SELECT set_config('idle_in_transaction_session_timeout', '0', true), pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS ok`, [name], 'object')) as Array<{ ok: boolean }>;
        if (!lock!.ok) return undefined;
        const { sql } = this.als.getStore()!;
        // Committed at once, on another connection. Waits for the last holder's open transaction, if it has one.
        const [mine] = (await this.als.run({ sql, open: false }, () =>
          this.route(
            `INSERT INTO job_runs (job, run_date, status, attempts) VALUES ($1, '1970-01-01', 'running', 1)
             ON CONFLICT (job, run_date) DO UPDATE SET attempts = job_runs.attempts + 1, started_at = now() RETURNING attempts`,
            [row],
            'object',
          ),
        )) as Array<{ attempts: number }>;
        const fence = async () => {
          await this.als.run({ sql, open: true }, () => this.route('SELECT 1', [], 'array')).catch((err) => {
            refused = true;
            throw lost(err);
          });
          const [now] = (await this.route('SELECT attempts FROM job_runs WHERE job = $1 FOR SHARE', [row], 'object')) as Array<{ attempts: number }>;
          if (now?.attempts !== mine!.attempts) {
            refused = true;
            throw lost();
          }
        };
        work = this.als.run({ sql, open: false, fence }, fn);
        return { value: await work };
      }).catch(async (err: unknown) => {
        if (!work) throw err;
        const value = await work; // what it threw, if it did
        if (refused) throw err;
        return { value };
      });
      if (got) return got.value;
      if (performance.now() - from >= waitMs) return undefined;
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  async close(): Promise<void> {
    runtimes.delete(this.db);
    await this.sql.end({ timeout: 5 });
  }
}

/** Values as postgres.js should send them (Drizzle already turned columns' values into driver values). */
function toParam(v: unknown): unknown {
  if (v === undefined) return null;
  if (typeof v === 'bigint') return v.toString();
  if (v instanceof Date) return v.toISOString();
  if (v !== null && typeof v === 'object' && !Buffer.isBuffer(v)) return JSON.stringify(v);
  return v;
}

/** The checks behind LedgerUnbalanced, as `ledger_assert_balanced()` names them. */
const LEDGER_CHECKS = new Set(['ledger_two_entries', 'ledger_balanced']);

/** An error from the database or its driver, as the rest of the code knows it: by class or code, and without values. */
function mapError(err: unknown, statement?: string): Error {
  const clean = toDbError(err, statement);
  if (clean.code && CONNECTION_LOST.has(clean.code)) return new DbUnavailable(`the database connection failed (${clean.code})`, { cause: clean });
  if (clean.code === '23514' && LEDGER_CHECKS.has(clean.constraint_name ?? '')) return new LedgerUnbalanced(clean.message, { cause: clean });
  return clean;
}

const runtimes = new WeakMap<object, Runtime>();

export function runtimeOf(db: Db): Runtime {
  const r = runtimes.get(db);
  if (!r) throw new Error('not a database created by @rip/db');
  return r;
}

/** Run `fn` in a transaction. `tx` is the same handle as `db` (statements are routed by context). */
export function inTransaction<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  return runtimeOf(db).transaction(() => fn(db));
}

function toQuery(db: Db, query: SQL): { sql: string; params: unknown[] } {
  try {
    return (db as unknown as { dialect: { sqlToQuery(q: SQL): { sql: string; params: unknown[] } } }).dialect.sqlToQuery(query);
  } catch (err) {
    throw mapError(err);
  }
}

/** Raw SQL returning rows as objects (column name → value). */
export async function rawAll<T = Record<string, unknown>>(db: Db, query: SQL): Promise<T[]> {
  const q = toQuery(db, query);
  return (await runtimeOf(db).route(q.sql, q.params, 'object')) as T[];
}

/** Raw SQL for its effect; returns the number of rows changed. */
export async function rawRun(db: Db, query: SQL): Promise<{ changes: number }> {
  const q = toQuery(db, query);
  return runtimeOf(db).statement(q.sql, q.params, async (r) => ({ changes: Number((await r).count ?? 0) }));
}
