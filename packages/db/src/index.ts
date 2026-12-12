import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHANGELOG_TABLE, LEDGER_UNBALANCED, LIST_GENERATED_TRIGGERS, LOCAL_LEDGER, captureTriggers, dropTrigger, guardTriggers, pageSizeFor, quoteIdent, rowJsonSql, tables } from './ddl';
import { D1Replicator, ReplicationFatal, type D1ReplicatorOptions, type D1Transport, type Replicator } from './replication';
import { Runtime, type Db } from './runtime';

export * as schema from './schema';
export type Schema = typeof import('./schema');
export type { Db };
/** A transaction handle: the same object as the database (statements are routed by context). */
export type Tx = Db;
/** Anything that can run queries. */
export type DbOrTx = Db;
export { DbBusy, LedgerUnbalanced, inTransaction, rawAll, rawRun, runtimeOf, Runtime, type WriterStats } from './runtime';
export { D1Rejected, D1Replicator, NotApplied, ReplicationFatal, type D1Transport, type Replicator, type Statement } from './replication';
export { NOW_MS, UUID_SQL } from './schema';
export { d1Timings, gatewayTransport } from './gateway-client';
export { verifyAgainstD1, type VerifyReport } from './verify';

export interface DbHandle {
  db: Db;
  runtime: Runtime;
  close: () => Promise<void>;
}

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/** The SQLite migrations in order, split into statements. */
export function migrations(dir = MIGRATIONS_DIR): Array<{ name: string; statements: string[] }> {
  const journal = JSON.parse(readFileSync(join(dir, 'meta', '_journal.json'), 'utf8')) as { entries: Array<{ tag: string }> };
  return journal.entries.map((e) => ({
    name: e.tag,
    statements: readFileSync(join(dir, `${e.tag}.sql`), 'utf8')
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.replace(/--[^\n]*\n?/g, '').trim().length > 0),
  }));
}

function fresh(file: string) {
  if (file === ':memory:') throw new Error('the database needs a file (a reader and a writer share it)');
  for (const f of [file, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) rmSync(f);
}

function addLocalTriggers(rt: Runtime) {
  rt.writer.exec([...LOCAL_LEDGER, CHANGELOG_TABLE, ...captureTriggers()].join(';\n') + ';');
}

/**
 * A standalone database built from the migrations (tests, local development): no D1. Pass a
 * replicator to ship commits somewhere anyway (tests of replication). With `persist`, an existing
 * file is kept and brought up to date (pending migrations, current generated triggers).
 */
export function openLocal(opts: { file: string; persist?: boolean; replicator?: Replicator | null; busyTimeoutMs?: number; onFatal?: (e: Error) => void }): DbHandle {
  const keep = opts.persist && existsSync(opts.file);
  if (!keep) fresh(opts.file);
  const rt = new Runtime({ file: opts.file, replicator: opts.replicator ?? null, busyTimeoutMs: opts.busyTimeoutMs, onFatal: opts.onFatal });
  const w = rt.writer;
  w.transaction(() => {
    w.exec(`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at integer NOT NULL)`);
    const done = new Set(w.prepare(`SELECT name FROM _migrations`).pluck().all() as string[]);
    for (const m of migrations()) {
      if (done.has(m.name)) continue;
      for (const s of m.statements) w.exec(s);
      w.prepare(`INSERT INTO _migrations (name, applied_at) VALUES (?, ?)`).run(m.name, Date.now());
    }
    for (const name of w.prepare(LIST_GENERATED_TRIGGERS).all() as Array<{ name: string }>) w.exec(dropTrigger(name.name));
    for (const s of guardTriggers()) w.exec(s);
  })();
  addLocalTriggers(rt);
  return { db: rt.db, runtime: rt, close: async () => rt.close() };
}

const D1_ONLY_TABLES = new Set(['_writer', '_migrations', '_apply']);

/**
 * Production: claim D1 as its only writer, bring its schema up to date, copy every row into a
 * fresh local file, check it, and ship every later commit back to D1.
 */
export async function openReplicated(opts: {
  file: string;
  transport: D1Transport;
  /** The deploy's timestamp: an older deploy can never take D1 back. */
  versionTs: number;
  busyTimeoutMs?: number;
  onFatal?: (e: Error) => void;
  replicatorOptions?: D1ReplicatorOptions;
  log?: (msg: string) => void;
}): Promise<DbHandle & { replicator: D1Replicator }> {
  const log = opts.log ?? ((m: string) => console.error(`[db] ${m}`));
  const replicator = new D1Replicator(opts.transport, { log, ...opts.replicatorOptions });
  await replicator.claim(opts.versionTs);
  const ran = await replicator.migrate(migrations());
  if (ran.length > 0) log(`D1 migrated: ${ran.join(', ')}`);

  fresh(opts.file);
  const rt = new Runtime({ file: opts.file, replicator, busyTimeoutMs: opts.busyTimeoutMs, onFatal: opts.onFatal });
  const w = rt.writer;
  const objects = await opts.transport.query<{ type: string; name: string; tbl_name: string; sql: string }>(
    `SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid`,
  );
  const keep = objects.filter(
    (o) => !o.name.startsWith('sqlite_') && !o.name.startsWith('_cf_') && !D1_ONLY_TABLES.has(o.name) && !D1_ONLY_TABLES.has(o.tbl_name) && !o.name.startsWith('_g_apply_'),
  );
  w.exec('PRAGMA foreign_keys = OFF');
  for (const o of keep.filter((o) => o.type === 'table')) w.exec(o.sql);

  const started = Date.now();
  let rows = 0;
  const insert = w.transaction((table: string, columns: string[], chunk: string) => {
    w.prepare(`INSERT INTO ${quoteIdent(table)} (${columns.map(quoteIdent).join(', ')}) SELECT ${columns.map((c) => `json_extract(value, '$.${JSON.stringify(c).replace(/'/g, "''")}')`).join(', ')} FROM json_each(?)`).run(chunk);
  });
  const query = opts.transport.query.bind(opts.transport);
  for (const t of tables()) {
    const pageSize = await pageSizeFor(query, t);
    let after = 0;
    for (;;) {
      const page = await opts.transport.query<{ r: number; j: string }>(
        `SELECT rowid AS r, ${rowJsonSql(t)} AS j FROM ${quoteIdent(t.name)} WHERE rowid > ? ORDER BY rowid LIMIT ${pageSize}`,
        [after],
      );
      if (page.length === 0) break;
      insert(t.name, t.columns, `[${page.map((p) => p.j).join(',')}]`);
      rows += page.length;
      after = Number(page[page.length - 1]!.r);
      if (page.length < pageSize) break;
    }
  }
  for (const o of keep.filter((o) => o.type === 'index')) w.exec(o.sql);
  for (const o of keep.filter((o) => o.type === 'trigger')) w.exec(o.sql);
  w.exec('PRAGMA foreign_keys = ON');
  addLocalTriggers(rt);
  verifyLocalCopy(rt);
  log(`local copy loaded: ${rows} rows in ${Date.now() - started} ms`);
  return { db: rt.db, runtime: rt, replicator, close: async () => rt.close() };
}

/** Refuse to serve from a copy that isn't internally consistent. */
export function verifyLocalCopy(rt: Runtime): void {
  const w = rt.writer;
  const fk = w.prepare('PRAGMA foreign_key_check').all();
  if (fk.length > 0) throw new ReplicationFatal(`foreign key check failed: ${JSON.stringify(fk.slice(0, 3))}`);
  const ok = w.prepare('PRAGMA quick_check').pluck().get();
  if (ok !== 'ok') throw new ReplicationFatal(`integrity check failed: ${ok}`);
  const drift = w
    .prepare(`SELECT a.id FROM ledger_accounts a WHERE a.balance <> (SELECT coalesce(sum(e.amount), 0) FROM ledger_entries e WHERE e.account_id = a.id) LIMIT 1`)
    .all();
  if (drift.length > 0) throw new ReplicationFatal(`ledger account ${JSON.stringify(drift[0])} balance isn't the sum of its entries`);
  const unbalanced = w
    .prepare(
      `SELECT t.id FROM ledger_transactions t WHERE (SELECT count(*) FROM ledger_entries e WHERE e.transaction_id = t.id) < 2 OR (SELECT coalesce(sum(e.amount), 0) FROM ledger_entries e WHERE e.transaction_id = t.id) <> 0 LIMIT 1`,
    )
    .all();
  if (unbalanced.length > 0) throw new ReplicationFatal(`ledger transaction ${JSON.stringify(unbalanced[0])} is unbalanced`);
  void LEDGER_UNBALANCED;
}
