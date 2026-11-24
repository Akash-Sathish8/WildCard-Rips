/**
 * The old Postgres database's CSV backup → a SQLite file at today's schema (then d1-dump.ts → D1).
 *
 *   pnpm --filter @rip/api exec tsx src/scripts/import-pg-backup.ts <backup dir> <out.sqlite>
 *
 * Needs a local Postgres (psql on PATH, a superuser). Steps:
 *   1. a scratch database at the backup's migration (its __drizzle_migrations rows),
 *   2. the CSVs copied in with triggers off (balances are already in the rows),
 *   3. the remaining Postgres migrations run, as production would have (data backfills included),
 *   4. every row converted to SQLite (ms timestamps, 0/1, JSON text, exact integers) into a fresh
 *      file built from the SQLite migrations, triggers off while loading, then checked: foreign
 *      keys, every ledger transaction balanced, every balance the sum of its entries, and per-table
 *      row counts and money totals equal to Postgres's.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTableConfig, type SQLiteColumn, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import { is, Table } from 'drizzle-orm';
import { openLocal, schema, verifyLocalCopy } from '@rip/db';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) throw new Error('usage: import-pg-backup.ts <backup dir> <out.sqlite>');
const PG = process.env.IMPORT_PG_URL ?? 'postgres://localhost:5432';
const DB = 'rip_import_scratch';
const archive = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/db/pg-archive/migrations');

const psql = (db: string, sql: string, extra: string[] = []) =>
  execFileSync('psql', [`${PG}/${db}`, '-v', 'ON_ERROR_STOP=1', '-q', ...extra, '-c', sql], { encoding: 'utf8', maxBuffer: 1 << 30 });

// 1. Scratch database at the backup's migration.
psql('postgres', `DROP DATABASE IF EXISTS ${DB}`);
psql('postgres', `CREATE DATABASE ${DB}`);
const journal = JSON.parse(readFileSync(join(archive, 'meta/_journal.json'), 'utf8')) as { entries: Array<{ tag: string }> };
const applied = readFileSync(join(dir, 'prod-__drizzle_migrations.csv'), 'utf8').trim().split('\n').length - 1;
const runMigration = (tag: string) => {
  const parts = readFileSync(join(archive, `${tag}.sql`), 'utf8').split('--> statement-breakpoint');
  for (const p of parts) if (p.trim()) psql(DB, p);
};
for (const e of journal.entries.slice(0, applied)) runMigration(e.tag);
console.log(`scratch database at ${journal.entries[applied - 1]!.tag} (${applied} migrations)`);

// 2. The CSVs, triggers and foreign keys off (session_replication_role), into emptied tables.
const csvs = readdirSync(dir).filter((f) => f.startsWith('prod-') && f.endsWith('.csv') && f !== 'prod-__drizzle_migrations.csv');
const tablesIn = csvs.map((f) => f.slice(5, -4));
const copy = [`SET session_replication_role = replica;`, `TRUNCATE ${tablesIn.map((t) => `"${t}"`).join(', ')} CASCADE;`];
for (const t of tablesIn) {
  const header = readFileSync(join(dir, `prod-${t}.csv`), 'utf8').split('\n', 1)[0]!.split(',');
  // Through a plain copy of the table: generated columns (items.fmv_cents) can't be loaded directly.
  const generated = new Set(psql(DB, `SELECT attname FROM pg_attribute WHERE attrelid = '"${t}"'::regclass AND attgenerated <> ''`, ['-At']).split('\n').filter(Boolean));
  const cols = header.filter((c) => !generated.has(c)).map((c) => `"${c}"`).join(', ');
  copy.push(`CREATE TEMP TABLE "stage_${t}" (LIKE "${t}");`);
  copy.push(`\\copy "stage_${t}" (${header.map((c) => `"${c}"`).join(', ')}) FROM '${join(dir, `prod-${t}.csv`)}' WITH (FORMAT csv, HEADER true)`);
  copy.push(`INSERT INTO "${t}" (${cols}) SELECT ${cols} FROM "stage_${t}";`);
}
execFileSync('psql', [`${PG}/${DB}`, '-v', 'ON_ERROR_STOP=1', '-q'], { input: copy.join('\n') + '\n', encoding: 'utf8' });
const pgCount = (t: string) => Number(psql(DB, `SELECT count(*) FROM "${t}"`, ['-At']).trim());
console.log(`copied ${tablesIn.map((t) => `${t} ${pgCount(t)}`).join(', ')}`);

// 3. The rest of the Postgres migrations.
for (const e of journal.entries.slice(applied)) runMigration(e.tag);
console.log(`migrated to ${journal.entries.at(-1)!.tag}`);

// 4. Into SQLite.
const h = openLocal({ file: out });
const w = h.runtime.writer;
const triggers = w.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger'`).all() as Array<{ name: string; sql: string }>;
w.pragma('foreign_keys = OFF');
for (const t of triggers) w.exec(`DROP TRIGGER "${t.name}"`);
const sqliteTables = Object.values(schema).filter((v) => is(v, Table)).map((v) => getTableConfig(v as SQLiteTable));
const report: Array<{ table: string; pg: number; sqlite: number }> = [];
w.transaction(() => {
  for (const cfg of sqliteTables) {
    w.exec(`DELETE FROM "${cfg.name}"`);
    const exists = psql(DB, `SELECT to_regclass('public."${cfg.name}"') IS NOT NULL`, ['-At']).trim() === 't';
    if (!exists) continue;
    const cols = (cfg.columns as SQLiteColumn[]).filter((c) => !c.generated);
    const json = psql(DB, `SELECT coalesce(json_agg(t), '[]') FROM "${cfg.name}" t`, ['-At']);
    const rows = JSON.parse(json) as Array<Record<string, unknown>>;
    const insert = w.prepare(`INSERT INTO "${cfg.name}" (${cols.map((c) => `"${c.name}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
    for (const r of rows) {
      insert.run(
        ...cols.map((c) => {
          const v = r[c.name];
          if (v === null || v === undefined) return null;
          switch (c.columnType) {
            case 'SQLiteTimestamp': {
              const ms = Date.parse(String(v));
              if (Number.isNaN(ms)) throw new Error(`${cfg.name}.${c.name}: bad timestamp ${String(v)}`);
              return ms;
            }
            case 'SQLiteBoolean':
              return v === true ? 1 : 0;
            case 'SQLiteTextJson':
              return JSON.stringify(v);
            case 'SQLiteCustomColumn':
            case 'SQLiteInteger': {
              const n = Number(v);
              if (!Number.isSafeInteger(n)) throw new Error(`${cfg.name}.${c.name}: ${String(v)} is not an exact integer`);
              return n;
            }
            default:
              return typeof v === 'object' ? JSON.stringify(v) : String(v);
          }
        }),
      );
    }
    report.push({ table: cfg.name, pg: rows.length, sqlite: rows.length });
  }
})();
for (const t of triggers) w.exec(t.sql);
w.pragma('foreign_keys = ON');
verifyLocalCopy(h.runtime);

// Totals must match Postgres exactly.
const money: Array<[string, string]> = [
  ['ledger_entries', 'amount'],
  ['ledger_accounts', 'balance'],
  ['items', 'cost_basis_cents'],
  ['deposits', 'amount_cents'],
  ['withdrawals', 'amount_cents'],
  ['pulls', 'price_cents'],
  ['users', 'unplayed_deposit_cents'],
];
for (const r of report) {
  const n = Number(w.prepare(`SELECT count(*) FROM "${r.table}"`).pluck().get());
  if (n !== r.pg) throw new Error(`${r.table}: ${r.pg} rows in Postgres, ${n} in SQLite`);
}
for (const [t, c] of money) {
  const pg = psql(DB, `SELECT coalesce(sum("${c}"), 0)::text FROM "${t}"`, ['-At']).trim();
  const lite = String(w.prepare(`SELECT CAST(coalesce(sum("${c}"), 0) AS TEXT) FROM "${t}"`).pluck().get());
  if (pg !== lite) throw new Error(`${t}.${c}: Postgres sums ${pg}, SQLite ${lite}`);
}
await h.close();
console.log(report.filter((r) => r.pg > 0).map((r) => `${r.table} ${r.sqlite}`).join(', '));
console.log(`${out}: checked (row counts, money totals, foreign keys, ledger balanced)`);
