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
 * - Group commit: while one D1 round trip is in flight, the writes that arrive queue up; then each
 *   runs as a SAVEPOINT inside one local transaction (each sees the ones before it), and all of them
 *   ship to D1 in ONE batch and commit locally together. Nobody's call returns before its group is
 *   in D1 and committed; readers only ever see committed data. If the group's batch doesn't land,
 *   every member fails as before (NotApplied: a 503 the apps retry with the same key). Under light
 *   load a group is a single transaction, as before; under load the writer pays one D1 round trip
 *   per group instead of per write.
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

/** Transactions that commit together: one local transaction, one D1 batch. */
interface Group {
  members: number;
  openedAt: number;
  done: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
}

/** A group ships when nobody is waiting to join it, or when it reaches either bound. */
const GROUP_MAX_MEMBERS = 64;
const GROUP_MAX_MS = 50;
/**
 * When D1 pushes back (it answers "overloaded" past a per-database budget), commits are paced: at
 * most one batch every PACE_GAP_MS for PACE_FOR_MS, so the same writes reach D1 as fewer, larger
 * batches instead of more retries.
 */
const PACE_GAP_MS = 250;
const PACE_FOR_MS = 15_000;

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
  /** D1 batches sent for commits (one per group), and their total and longest round trip (ms). */
  groups: number;
  shipMsTotal: number;
  shipMsMax: number;
}

const emptyStats = (): WriterStats => ({ transactions: 0, holdMsTotal: 0, holdMsMax: 0, busy: 0, queuedMax: 0, groups: 0, shipMsTotal: 0, shipMsMax: 0 });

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
  /** The group open on the writer connection (held open between members, or until a paced flush). */
  private group: Group | null = null;
  private lastShipAt = 0;
  private paceUntil = 0;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  /** Recent average time a transaction holds the writer (ms), D1 round trip included when it shipped its group. */
  private holdMsAvg = 0;
  /** Recent averages for the queue-length check: local work per transaction, and one D1 round trip. */
  private localMsAvg = 0;
  private shipMsAvg = 0;

  /** The counters since the last call, then reset. */
  takeStats(): WriterStats & { queued: number; holdMsAvg: number; localMsAvg: number; shipMsAvg: number } {
    const out = this.peekStats();
    this.stats = emptyStats();
    return out;
  }

  /** The same counters, without resetting them. */
  peekStats(): WriterStats & { queued: number; holdMsAvg: number; localMsAvg: number; shipMsAvg: number } {
    return { ...this.stats, queued: this.mutex.queued, holdMsAvg: Math.round(this.holdMsAvg), localMsAvg: Math.round(this.localMsAvg * 10) / 10, shipMsAvg: Math.round(this.shipMsAvg) };
  }

  /**
   * Fail now rather than after busyTimeoutMs when the queue ahead can't clear in time anyway: a
   * caller that would only time out shouldn't hold a request (and a socket) for 5 s first.
   */
  private async acquireWriter(timeoutMs: number): Promise<() => void> {
    const queued = this.mutex.queued;
    if (queued > this.stats.queuedMax) this.stats.queuedMax = queued;
    if (queued > 0 && this.holdMsAvg > 0 && this.drainMs(queued) > timeoutMs) {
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

  /**
   * How long `queued` waiting transactions take to get through: each one's local work, plus one D1
   * round trip per group (a group closes at GROUP_MAX_MEMBERS or after GROUP_MAX_MS).
   */
  private drainMs(queued: number): number {
    const local = Math.max(this.localMsAvg, 0.5);
    const perGroup = Math.max(1, Math.min(GROUP_MAX_MEMBERS, Math.floor(GROUP_MAX_MS / local)));
    return queued * local + Math.ceil(queued / perGroup) * this.shipMsAvg;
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
    const heldFrom = performance.now();
    const st: TxState = { open: false, failed: null, id: ++this.txCounter };
    let joined: Group | null = null;
    let result!: T;
    try {
      this.checkHealthy();
      const g = (this.group ??= this.openGroup());
      this.writer.exec('SAVEPOINT tx');
      st.open = true;
      try {
        result = await this.als.run(st, fn);
        if (st.failed) throw st.failed;
        st.open = false;
        this.checkLedger();
        this.writer.exec('RELEASE tx');
      } catch (err) {
        st.open = false;
        this.undoMember(g);
        throw err;
      }
      g.members++;
      joined = g;
    } finally {
      st.open = false;
      const g = this.group;
      const localMs = performance.now() - heldFrom;
      this.localMsAvg = this.localMsAvg === 0 ? localMs : this.localMsAvg * 0.9 + localMs * 0.1;
      if (g) {
        const now = Date.now();
        const wait = now < this.paceUntil ? this.lastShipAt + PACE_GAP_MS - now : 0;
        if (g.members >= GROUP_MAX_MEMBERS) await this.flushGroup();
        else if (wait > 0) this.flushAfter(wait); // more may join meanwhile
        else if (this.mutex.queued === 0 || now - g.openedAt >= GROUP_MAX_MS) await this.flushGroup();
      }
      this.recordHold(performance.now() - heldFrom);
      release();
    }
    await joined.done;
    return result;
  }

  private openGroup(): Group {
    this.writer.exec('BEGIN IMMEDIATE');
    let resolve!: () => void;
    let reject!: (err: unknown) => void;
    const done = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    done.catch(() => {}); // a group whose members all failed has nobody awaiting it
    return { members: 0, openedAt: Date.now(), done, resolve, reject };
  }

  /** Undo one member's writes; the group's earlier members keep theirs. */
  private undoMember(g: Group) {
    try {
      if (this.writer.inTransaction) {
        this.writer.exec('ROLLBACK TO tx');
        this.writer.exec('RELEASE tx');
        return;
      }
    } catch {
      // fall through: the local transaction is gone
    }
    // SQLite abandoned the whole local transaction: the members before this one are lost too.
    this.rollback();
    if (this.group === g) this.group = null;
    g.reject(new NotApplied('commit not applied (the local transaction was abandoned); nothing was written'));
  }

  /** Flush the open group once `ms` have passed (taking the writer like anyone else). */
  private flushAfter(ms: number) {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.mutex.acquire(60_000).then(
        async (release) => {
          try {
            await this.flushGroup();
          } finally {
            release();
          }
        },
        () => {},
      );
    }, ms);
  }

  /** Ship the open group to D1 and commit it locally; settles every member. Never throws. */
  private async flushGroup(): Promise<void> {
    const g = this.group;
    if (!g) return;
    this.group = null;
    this.lastShipAt = Date.now();
    let chunks: string[];
    try {
      chunks = this.takeChanges();
    } catch (err) {
      this.rollback();
      g.reject(err);
      return;
    }
    if (chunks.length > 0 && this.opts.replicator) {
      const shipFrom = performance.now();
      try {
        await this.opts.replicator.ship(chunks);
      } catch (err) {
        this.rollback();
        if (!(err instanceof NotApplied)) this.die(err as Error);
        else if (err.overloaded) this.paceUntil = Date.now() + PACE_FOR_MS;
        g.reject(err);
        return;
      } finally {
        const ms = performance.now() - shipFrom;
        this.shipMsAvg = this.shipMsAvg === 0 ? ms : this.shipMsAvg * 0.9 + ms * 0.1;
        this.stats.groups++;
        this.stats.shipMsTotal += ms;
        if (ms > this.stats.shipMsMax) this.stats.shipMsMax = ms;
      }
    }
    try {
      this.writer.exec('COMMIT');
    } catch (err) {
      // D1 has the commit and the local copy doesn't: only a reload from D1 fixes that.
      this.rollback();
      const fatal = new ReplicationFatal(`local commit failed after D1 accepted it: ${(err as Error).message}`);
      this.die(fatal);
      g.reject(fatal);
      return;
    }
    g.resolve();
  }

  /** Run `fn` holding the writer (no transaction): nothing commits meanwhile. */
  async exclusive<T>(fn: () => Promise<T>, timeoutMs = 60_000): Promise<T> {
    if (this.als.getStore()?.open) throw new Error('exclusive() inside a transaction');
    const release = await this.mutex.acquire(timeoutMs);
    try {
      await this.flushGroup();
      return await fn();
    } finally {
      release();
    }
  }

  private rollback() {
    if (this.writer.inTransaction) this.writer.exec('ROLLBACK');
  }

  /** Every ledger transaction written so far balances (the earlier members' already did). */
  private checkLedger() {
    const unbalanced = this.writer.prepare(LEDGER_UNBALANCED).all() as Array<{ tx_id: string }>;
    if (unbalanced.length > 0) throw new LedgerUnbalanced(`ledger transaction ${unbalanced[0]!.tx_id} doesn't balance to zero with at least two entries`);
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
