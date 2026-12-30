import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Runtime, type Db, type RuntimeOptions } from './runtime';

export * as schema from './schema';
export type Schema = typeof import('./schema');
export type { Db };
/** A transaction handle: the same object as the database (statements are routed by context). */
export type Tx = Db;
/** Anything that can run queries. */
export type DbOrTx = Db;
export { DbBusy, DbUnavailable, LedgerUnbalanced, inTransaction, pgCode, rawAll, rawRun, runtimeOf, Runtime, sessionOptions, type RuntimeOptions, type WriterStats } from './runtime';
export { DbError } from './db-error';
export { NOW_MS, UUID_SQL } from './schema';

export interface DbHandle {
  db: Db;
  runtime: Runtime;
  close: () => Promise<void>;
}

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/** The migrations in order, split into statements. */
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

/** Open the database (a pool; nothing is checked or migrated). */
export function openDb(opts: RuntimeOptions): DbHandle {
  const rt = new Runtime(opts);
  return { db: rt.db, runtime: rt, close: () => rt.close() };
}

/**
 * Apply pending migrations, each in its own transaction, holding an advisory lock so two processes
 * starting at once (a rolling deploy) can't both run them. Returns the names applied.
 */
export async function migrate(rt: Runtime, list = migrations()): Promise<string[]> {
  const ran: string[] = [];
  await rt.begin('', async (sql) => {
    await sql`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK})`;
    await sql.unsafe(`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const done = new Set((await sql<Array<{ name: string }>>`SELECT name FROM _migrations`).map((r) => r.name));
    for (const m of list) {
      if (done.has(m.name)) continue;
      await sql.savepoint(async (sp) => {
        for (const s of m.statements) await sp.unsafe(s);
        await sp`INSERT INTO _migrations (name) VALUES (${m.name})`;
      });
      ran.push(m.name);
    }
  });
  return ran;
}

const MIGRATION_LOCK = 72_011_955;

/** Open and bring up to date. */
export async function openMigrated(opts: RuntimeOptions): Promise<DbHandle & { migrated: string[] }> {
  const h = openDb(opts);
  try {
    const migrated = await migrate(h.runtime);
    return { ...h, migrated };
  } catch (err) {
    await h.close();
    throw err;
  }
}
