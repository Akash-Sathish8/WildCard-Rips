import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Runtime, pgCode, type Db, type RuntimeOptions } from './runtime';

export * as schema from './schema';
export type { PayoutRefusal, PayoutSend } from './schema';
export type Schema = typeof import('./schema');
export type { Db };
/** A transaction handle: the same object as the database (statements are routed by context). */
export type Tx = Db;
/** Anything that can run queries. */
export type DbOrTx = Db;
export { DbBusy, DbUnavailable, LedgerUnbalanced, LockLost, inTransaction, pgCode, rawAll, rawRun, runtimeOf, Runtime, sessionOptions, type RuntimeOptions, type WriterStats } from './runtime';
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
 * Apply pending migrations in one transaction (all of them or none), holding an advisory lock so two processes
 * starting at once (a rolling deploy) can't both run them. Returns the names applied. The old
 * release is still selling meanwhile, and an ALTER waiting for its table holds up everyone behind
 * it: each lock is waited for MIGRATE_LOCK_MS at most, then the whole run steps back and retries.
 */
export async function migrate(rt: Runtime, list = migrations()): Promise<string[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await migrateOnce(rt, list);
    } catch (err) {
      // Given up on a lock (nothing was applied): let the queue behind it through, then try again.
      if (!GAVE_WAY.has(pgCode(err) ?? '') || attempt >= MIGRATE_ATTEMPTS) throw err;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

async function migrateOnce(rt: Runtime, list: ReturnType<typeof migrations>): Promise<string[]> {
  const ran: string[] = [];
  const run = (text: string, params: unknown[] = []) => rt.route(text, params, 'object');
  await rt.begin('', async () => {
    // Another process migrating is waited for longer than a table: nobody queues behind this one.
    await run(`SELECT set_config('lock_timeout', $1, true)`, [`${MIGRATE_TURN_MS}ms`]);
    await run('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await run(`SELECT set_config('lock_timeout', $1, true)`, [`${MIGRATE_LOCK_MS}ms`]);
    await run(`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const done = new Set(((await run('SELECT name FROM _migrations')) as Array<{ name: string }>).map((r) => r.name));
    for (const m of list) {
      if (done.has(m.name)) continue;
      try {
        for (const s of m.statements) await run(s);
        // What is checked at COMMIT is checked here, while it is known whose it is.
        await run('SET CONSTRAINTS ALL IMMEDIATE');
        await run('SET CONSTRAINTS ALL DEFERRED');
      } catch (err) {
        throw new Error(`migration ${m.name} failed: ${(err as Error).message}`, { cause: err });
      }
      await run('INSERT INTO _migrations (name) VALUES ($1)', [m.name]);
      ran.push(m.name);
    }
  });
  return ran;
}

const MIGRATION_LOCK = 72_011_955;
const MIGRATE_TURN_MS = 10_000;
const MIGRATE_LOCK_MS = 2_000;
const MIGRATE_ATTEMPTS = 6;
/** Postgres lock_not_available (lock_timeout ran out) and deadlock_detected. */
const GAVE_WAY = new Set(['55P03', '40P01']);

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
