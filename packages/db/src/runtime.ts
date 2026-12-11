/**
 * The API's database: a local SQLite file, one writer at a time, every commit shipped to D1.
 *
 * - Statements inside `inTransaction` run on the writer connection (AsyncLocalStorage tells which
 *   transaction a statement belongs to). Reads outside a transaction use a read-only connection
 *   that only ever sees committed data. A write outside a transaction is its own transaction.
 * - One transaction at a time (a FIFO mutex): the row locks and advisory lock Postgres needed are
 *   gone; nothing else can interleave.
 * - Commit: the ledger guard (every ledger transaction written balances, with ≥2 entries), then the
 *   captured row images go to D1 (see replication.ts), then the local COMMIT. If D1 didn't take
 *   them, the local transaction rolls back.
 * - Postgres semantics kept: after any error inside a transaction, every later statement fails and
 *   the transaction rolls back; transactions don't nest.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import Database from 'better-sqlite3';
import type { SQL } from 'drizzle-orm';
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import { LEDGER_UNBALANCED } from './ddl';
import { NotApplied, ReplicationFatal, type Replicator } from './replication';
import * as schema from './schema';

export type Db = SqliteRemoteDatabase<typeof schema>;

/** Waiting longer than this for the writer means the API is overloaded: fail fast (503). */
export class DbBusy extends Error {
  readonly code = 'DB_BUSY';
}

export class LedgerUnbalanced extends Error {
  readonly code = 'LEDGER_UNBALANCED';
}

interface TxState {
  open: boolean;
  failed: unknown;
  id: number;
}

type Param = string | number | bigint | null | Buffer;

function param(v: unknown): Param {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint' || Buffer.isBuffer(v)) return v;
  return JSON.stringify(v);
}

/** One holder at a time, first come first served; waiting too long fails with DbBusy. */
class Mutex {
  private held = false;
  private readonly waiting: Array<{ grant: () => void; timer: ReturnType<typeof setTimeout> }> = [];

  /** How many are queued behind the current holder. */
  get queued(): number {
    return this.waiting.length;
  }

  acquire(timeoutMs: number): Promise<() => void> {
    if (!this.held) {
      this.held = true;
      return Promise.resolve(this.releaser());
    }
    return new Promise((resolve, reject) => {
      const w = {
        grant: () => resolve(this.releaser()),
        timer: setTimeout(() => {
          const i = this.waiting.indexOf(w);
          if (i >= 0) this.waiting.splice(i, 1);
          reject(new DbBusy(`the database is busy (waited ${timeoutMs} ms)`));
        }, timeoutMs),
      };
      this.waiting.push(w);
    });
  }

  private releaser(): () => void {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const next = this.waiting.shift();
      if (next) {
        clearTimeout(next.timer);
        next.grant();
      } else {
        this.held = false;
      }
    };
  }
}

export interface RuntimeOptions {
  file: string;
  replicator: Replicator | null;
  /** How long a transaction waits for the writer before DbBusy. */
  busyTimeoutMs?: number;
  /** The local copy can't be trusted any more (D1 refused a commit, fenced, unreachable). */
  onFatal?: (err: Error) => void;
}

/** Writer counters since the last `takeStats()` (the API logs them once a minute). */
export interface WriterStats {
  /** Transactions that held the writer. */
  transactions: number;
  /** Total and longest time a transaction held the writer (ms), D1 round trip included. */
  holdMsTotal: number;
  holdMsMax: number;
  /** Refused with DB_BUSY: waited too long, or the queue was already too long to wait. */
  busy: number;
  /** Longest queue seen. */
  queuedMax: number;
}

const emptyStats = (): WriterStats => ({ transactions: 0, holdMsTotal: 0, holdMsMax: 0, busy: 0, queuedMax: 0 });

export class Runtime {
  readonly writer: Database.Database;
  readonly reader: Database.Database;
  readonly db: Db;
  readonly als = new AsyncLocalStorage<TxState>();
  private readonly mutex = new Mutex();
  private readonly readonlyCache = new Map<string, boolean>();
  private readonly stmtCache = new WeakMap<Database.Database, Map<string, Database.Statement>>();
  private txCounter = 0;
  private fatal: Error | null = null;
  /** Mutable so tests can shorten it. */
  busyTimeoutMs: number;
  private stats = emptyStats();
  /** Recent average time a transaction holds the writer (ms), for the queue-length check. */
  private holdMsAvg = 0;

  /** The counters since the last call, then reset. */
  takeStats(): WriterStats & { queued: number; holdMsAvg: number } {
    const out = { ...this.stats, queued: this.mutex.queued, holdMsAvg: Math.round(this.holdMsAvg) };
    this.stats = emptyStats();
    return out;
  }

  /**
   * Fail now rather than after busyTimeoutMs when the queue ahead can't clear in time anyway: a
   * caller that would only time out shouldn't hold a request (and a socket) for 5 s first.
   */
  private async acquireWriter(timeoutMs: number): Promise<() => void> {
    const queued = this.mutex.queued;
    if (queued > this.stats.queuedMax) this.stats.queuedMax = queued;
    if (queued > 0 && this.holdMsAvg > 0 && queued * this.holdMsAvg > timeoutMs) {
      this.stats.busy++;
      throw new DbBusy(`the database is busy (${queued} writes queued)`);
    }
    try {
      return await this.mutex.acquire(timeoutMs);
    } catch (err) {
      if (err instanceof DbBusy) this.stats.busy++;
      throw err;
    }
  }

  private recordHold(ms: number) {
    this.stats.transactions++;
    this.stats.holdMsTotal += ms;
    if (ms > this.stats.holdMsMax) this.stats.holdMsMax = ms;
    this.holdMsAvg = this.holdMsAvg === 0 ? ms : this.holdMsAvg * 0.9 + ms * 0.1;
  }

  constructor(readonly opts: RuntimeOptions) {
    this.writer = new Database(opts.file);
    this.writer.pragma('journal_mode = WAL');
    // The local file is a disposable copy (rebuilt from D1 at every boot): no fsync needed.
    this.writer.pragma('synchronous = OFF');
    this.writer.pragma('foreign_keys = ON');
    this.writer.pragma('recursive_triggers = OFF');
    this.reader = new Database(opts.file, { readonly: true });
    this.reader.pragma('foreign_keys = ON');
    this.busyTimeoutMs = opts.busyTimeoutMs ?? 5_000;
    this.db = drizzle(async (sql, params, method) => (await this.route(sql, params, method)) as { rows: any[] }, { schema }); // eslint-disable-line @typescript-eslint/no-explicit-any
    runtimes.set(this.db, this);
  }

  private stmt(conn: Database.Database, sql: string): Database.Statement {
    let m = this.stmtCache.get(conn);
    if (!m) this.stmtCache.set(conn, (m = new Map()));
    let s = m.get(sql);
    if (!s) {
      s = conn.prepare(sql);
      if (m.size > 2000) m.clear();
      m.set(sql, s);
    }
    return s;
  }

  private isReadonly(sql: string): boolean {
    let r = this.readonlyCache.get(sql);
    if (r === undefined) {
      r = this.writer.prepare(sql).readonly;
      this.readonlyCache.set(sql, r);
    }
    return r;
  }

  /** Run one statement. `mode` arrays = Drizzle's positional rows; objects = raw helpers. */
  exec(conn: Database.Database, sql: string, params: unknown[], method: 'run' | 'all' | 'get' | 'values', objects = false): { rows: unknown } & Record<string, unknown> {
    const p = params.map(param);
    const s = this.stmt(conn, sql);
    if (method === 'run' || !s.reader) {
      const info = s.run(...p);
      return { rows: [], changes: info.changes, lastInsertRowid: info.lastInsertRowid };
    }
    s.raw(!objects);
    if (method === 'get') return { rows: s.get(...p) };
    return { rows: s.all(...p) };
  }

  private checkHealthy() {
    if (this.fatal) throw new ReplicationFatal(`database unavailable: ${this.fatal.message}`);
  }

  async route(sql: string, params: unknown[], method: 'run' | 'all' | 'get' | 'values', objects = false) {
    this.checkHealthy();
    const st = this.als.getStore();
    if (st?.open) {
      if (st.failed) throw new Error(`current transaction is aborted after an earlier error: ${(st.failed as Error).message ?? st.failed}`);
      try {
        return this.exec(this.writer, sql, params, method, objects);
      } catch (err) {
        st.failed = err;
        throw err;
      }
    }
    if (this.isReadonly(sql)) return this.exec(this.reader, sql, params, method, objects);
    return this.transaction(async () => this.exec(this.writer, sql, params, method, objects));
  }

  inTransaction(): boolean {
    return this.als.getStore()?.open === true;
  }

  /** Run `fn` as one transaction: all of it lands in D1 and locally, or none of it does. */
  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    this.checkHealthy();
    if (this.als.getStore()?.open) throw new Error('transactions do not nest: this code is already inside one');
    const release = await this.acquireWriter(this.busyTimeoutMs);
    const st: TxState = { open: true, failed: null, id: ++this.txCounter };
    const heldFrom = performance.now();
    try {
      this.checkHealthy();
      this.writer.exec('BEGIN IMMEDIATE');
      let result: T;
      try {
        result = await this.als.run(st, fn);
        if (st.failed) throw st.failed;
      } catch (err) {
        st.open = false;
        this.rollback();
        throw err;
      }
      st.open = false;
      await this.commit();
      return result;
    } finally {
      st.open = false;
      this.recordHold(performance.now() - heldFrom);
      release();
    }
  }

  /** Run `fn` holding the writer (no transaction): nothing commits meanwhile. */
  async exclusive<T>(fn: () => Promise<T>, timeoutMs = 60_000): Promise<T> {
    if (this.als.getStore()?.open) throw new Error('exclusive() inside a transaction');
    const release = await this.mutex.acquire(timeoutMs);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private rollback() {
    if (this.writer.inTransaction) this.writer.exec('ROLLBACK');
  }

  private async commit(): Promise<void> {
    const unbalanced = this.writer.prepare(LEDGER_UNBALANCED).all() as Array<{ tx_id: string }>;
    if (unbalanced.length > 0) {
      this.rollback();
      throw new LedgerUnbalanced(`ledger transaction ${unbalanced[0]!.tx_id} doesn't balance to zero with at least two entries`);
    }
    const chunks = this.takeChanges();
    if (chunks.length > 0 && this.opts.replicator) {
      try {
        await this.opts.replicator.ship(chunks);
      } catch (err) {
        this.rollback();
        if (err instanceof NotApplied) throw err;
        this.die(err as Error);
        throw err;
      }
    }
    try {
      this.writer.exec('COMMIT');
    } catch (err) {
      // D1 has the commit and the local copy doesn't: only a reload from D1 fixes that.
      this.rollback();
      this.die(new ReplicationFatal(`local commit failed after D1 accepted it: ${(err as Error).message}`));
      throw err;
    }
  }

  /** The commit's row images as JSON array chunks (built and joined as text: exact integers). */
  private takeChanges(): string[] {
    const rows = this.writer
      .prepare(`SELECT json_object('s', seq, 't', tbl, 'o', op, 'k', json(pk), 'b', json(old), 'a', json(new)) AS j FROM _changelog ORDER BY seq`)
      .pluck()
      .all() as string[];
    this.writer.exec(`DELETE FROM _changelog; DELETE FROM _pending_ledger_tx;`);
    const chunks: string[] = [];
    let cur: string[] = [];
    let size = 0;
    const LIMIT = 1_500_000;
    for (const r of rows) {
      if (r.length > LIMIT) throw new Error(`a single row image is ${r.length} bytes: too large to replicate`);
      if (size + r.length + 1 > LIMIT && cur.length > 0) {
        chunks.push(`[${cur.join(',')}]`);
        cur = [];
        size = 0;
      }
      cur.push(r);
      size += r.length + 1;
    }
    if (cur.length > 0) chunks.push(`[${cur.join(',')}]`);
    return chunks;
  }

  private die(err: Error) {
    if (this.fatal) return;
    this.fatal = err;
    (this.opts.onFatal ?? ((e) => console.error(`[db] FATAL: ${e.message}`)))(err);
  }

  close() {
    runtimes.delete(this.db);
    this.reader.close();
    this.writer.close();
  }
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
  return (db as unknown as { dialect: { sqlToQuery(q: SQL): { sql: string; params: unknown[] } } }).dialect.sqlToQuery(query);
}

/** Raw SQL returning rows as objects (column name → value). */
export async function rawAll<T = Record<string, unknown>>(db: Db, query: SQL): Promise<T[]> {
  const q = toQuery(db, query);
  const r = await runtimeOf(db).route(q.sql, q.params, 'all', true);
  return r.rows as T[];
}

/** Raw SQL for its effect; returns the number of rows changed. */
export async function rawRun(db: Db, query: SQL): Promise<{ changes: number }> {
  const q = toQuery(db, query);
  const r = await runtimeOf(db).route(q.sql, q.params, 'run', true);
  return { changes: Number(r.changes ?? 0) };
}
