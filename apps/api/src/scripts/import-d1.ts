/**
 * Copy the D1 (SQLite) database into a freshly migrated Postgres, then prove the copy.
 *
 *   npx -y wrangler@4.156.0 d1 export wildcard --remote --output d1.sql    (apps/api/deploy)
 *   sqlite3 d1.sqlite < d1.sql
 *   DATABASE_URL=postgres://... pnpm exec tsx src/scripts/import-d1.ts d1.sqlite [--replace]
 *
 * - Every table Postgres has is copied from the SQLite table of the same name, in foreign-key
 *   order, in ONE transaction: either all of it lands or none does. D1's replication tables
 *   (_apply, _claim...) have no Postgres twin and are left behind.
 * - Types: epoch-ms integers become timestamptz, 0/1 become booleans, JSON text becomes jsonb,
 *   money stays exact (bigint, never a float). Generated columns (items.fmv_cents) are recomputed.
 * - Ledger accounts go in at a zero balance and the entries are replayed through the database's
 *   own triggers, which rebuild every balance and refuse an unbalanced transaction. The rebuilt
 *   balances must then equal the ones D1 stored: that is the money check.
 * - Afterwards: row counts per table, a checksum of every money column, and the ledger invariants.
 *   Any difference throws, and the transaction rolls back.
 *
 * Refuses a target that already has players unless --replace (which empties it first).
 */
import { DatabaseSync } from 'node:sqlite';
import { checkLedgerInvariants } from '@rip/core';
import { inTransaction, openMigrated, rawAll, rawRun } from '@rip/db';
import { sql } from 'drizzle-orm';

const [file, ...flags] = process.argv.slice(2);
if (!file) throw new Error('usage: import-d1.ts <d1.sqlite> [--replace]');
const replace = flags.includes('--replace');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');

const lite = new DatabaseSync(file, { readOnly: true });
const liteTables = new Set((lite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{ name: string }>).map((r) => r.name));
const liteColumns = (t: string) => new Set((lite.prepare(`SELECT name FROM pragma_table_info(?)`).all(t) as Array<{ name: string }>).map((r) => r.name));

const { db, runtime, close } = await openMigrated({ url, max: 2, statementTimeoutMs: 0, lockTimeoutMs: 30_000 });
const pg = runtime.sql;

interface Col { name: string; udt: string; generated: boolean }
const columns = new Map<string, Col[]>();
for (const r of await pg<Array<{ table_name: string; column_name: string; udt_name: string; is_generated: string }>>`
  SELECT table_name, column_name, udt_name, is_generated FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name <> '_migrations'
    AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE')
  ORDER BY table_name, ordinal_position`) {
  const list = columns.get(r.table_name) ?? [];
  list.push({ name: r.column_name, udt: r.udt_name, generated: r.is_generated === 'ALWAYS' });
  columns.set(r.table_name, list);
}

// Parents before children.
const edges = await pg<Array<{ child: string; parent: string }>>`
  SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent FROM pg_constraint WHERE contype = 'f'`;
const order: string[] = [];
const seen = new Set<string>();
const visit = (t: string, path: string[] = []) => {
  if (seen.has(t)) return;
  if (path.includes(t)) throw new Error(`foreign-key cycle: ${[...path, t].join(' -> ')}`);
  for (const e of edges) if (e.child === t && e.parent !== t) visit(e.parent, [...path, t]);
  seen.add(t);
  order.push(t);
};
for (const t of [...columns.keys()].sort()) visit(t);

// Tables newer than production's D1 (pool_snapshots: prod pulls still carry their pool inline,
// which the nightly maintenance moves later) start empty; any other missing table is a wrong file.
const NEWER_THAN_D1 = new Set(['pool_snapshots']);
const missing = order.filter((t) => !liteTables.has(t) && !NEWER_THAN_D1.has(t));
if (missing.length) throw new Error(`D1 has no table ${missing.join(', ')}: is this the right file?`);
const skipped = order.filter((t) => !liteTables.has(t));
if (skipped.length) console.warn(`  not in D1, left empty: ${skipped.join(', ')}`);
order.splice(0, order.length, ...order.filter((t) => liteTables.has(t)));

const toPg = (udt: string, v: unknown): unknown => {
  if (v === null || v === undefined) return null;
  switch (udt) {
    case 'timestamptz':
    case 'timestamp': {
      const n = typeof v === 'bigint' ? Number(v) : typeof v === 'number' ? v : /^\d+(\.\d+)?$/.test(String(v)) ? Number(v) : NaN;
      return Number.isFinite(n) ? new Date(Math.round(n)).toISOString() : String(v);
    }
    case 'bool':
      return typeof v === 'string' ? v === 'true' || v === '1' : Number(v) !== 0;
    case 'json':
    case 'jsonb':
      return typeof v === 'string' ? JSON.parse(v) : v;
    case 'int2':
    case 'int4':
    case 'int8':
    case 'numeric':
      return typeof v === 'bigint' ? v.toString() : typeof v === 'number' ? (Number.isInteger(v) ? v : Math.round(v)) : String(v);
    default:
      return typeof v === 'bigint' ? v.toString() : v;
  }
};

const moneyColumns = (t: string) => (columns.get(t) ?? []).filter((c) => c.udt === 'int8' && /cents$|^amount$|^balance$/.test(c.name) && !c.generated);
const started = Date.now();
const report: Array<{ table: string; rows: number }> = [];

await inTransaction(db, async () => {
  // Everything below goes through the transaction's connection (rawAll/rawRun), never the pool.
  const [{ n: players } = { n: 0 }] = await rawAll<{ n: number }>(db, sql`SELECT count(*)::int AS n FROM users`);
  if (players > 0 && !replace) throw new Error(`the target already has ${players} users: pass --replace to empty it first`);
  await rawRun(db, sql.raw(`TRUNCATE ${order.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`));

  for (const table of order) {
    const have = liteColumns(table);
    const cols = columns.get(table)!.filter((c) => !c.generated);
    const absent = cols.filter((c) => !have.has(c.name)).map((c) => c.name);
    const copy = cols.filter((c) => have.has(c.name));
    if (absent.length) console.warn(`  ${table}: D1 lacks ${absent.join(', ')} (Postgres defaults used)`);
    // Pages by rowid (every D1 table has one; ledger_entries/audit_log ids are the rowid), so no
    // statement stays open across the awaits below.
    const page = lite.prepare(`SELECT rowid AS __rowid, ${copy.map((c) => `"${c.name}"`).join(', ')} FROM "${table}" WHERE rowid > ? ORDER BY rowid LIMIT 1000`);
    page.setReadBigInts(true);
    const names = copy.map((c) => `"${c.name}"`).join(', ');
    let batch: Record<string, unknown>[] = [];
    let rows = 0;
    const flush = async () => {
      if (!batch.length) return;
      await rawRun(db, sql`INSERT INTO ${sql.raw(`"${table}" (${names})`)} SELECT ${sql.raw(names)} FROM json_populate_recordset(null::${sql.raw(`"${table}"`)}, ${JSON.stringify(batch)}::json)`);
      rows += batch.length;
      batch = [];
    };
    let after: bigint = -1n;
    for (;;) {
      const chunk = page.all(after) as Array<Record<string, unknown>>;
      if (!chunk.length) break;
      for (const raw of chunk) {
        const row: Record<string, unknown> = {};
        for (const c of copy) row[c.name] = toPg(c.udt, raw[c.name]);
        // The entries rebuild every balance (trigger ledger_entries_apply).
        if (table === 'ledger_accounts') row.balance = '0';
        batch.push(row);
      }
      after = chunk[chunk.length - 1]!.__rowid as bigint;
      await flush();
    }
    await flush();
    report.push({ table, rows });
    console.log(`  ${table}: ${rows}`);
  }

  for (const t of ['ledger_entries', 'audit_log']) {
    await rawAll(db, sql.raw(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT max(id) FROM "${t}"), 0) + 1, false)`));
  }

  // Proof. Counts first.
  const problems: string[] = [];
  for (const { table, rows } of report) {
    const { n: want } = lite.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as { n: number };
    if (Number(want) !== rows) problems.push(`${table}: D1 ${want} rows, Postgres ${rows}`);
  }
  // Every money column sums the same.
  for (const { table } of report) {
    for (const c of moneyColumns(table)) {
      if (table === 'ledger_accounts' && c.name === 'balance') continue;
      const want = (lite.prepare(`SELECT COALESCE(SUM("${c.name}"), 0) AS s FROM "${table}"`).get() as { s: number | bigint }).s;
      const [got] = await rawAll<{ s: string }>(db, sql.raw(`SELECT COALESCE(SUM("${c.name}"), 0)::text AS s FROM "${table}"`));
      if (BigInt(want) !== BigInt(got!.s)) problems.push(`${table}.${c.name}: D1 sums ${want}, Postgres ${got!.s}`);
    }
  }
  // The balances the entries rebuilt equal the ones D1 stored.
  const stored = new Map((lite.prepare(`SELECT id, balance FROM ledger_accounts`).all() as Array<{ id: string; balance: number | bigint }>).map((r) => [r.id, BigInt(r.balance)]));
  // (House accounts keep no stored balance in Postgres: theirs is the sum of their entries.)
  for (const r of await rawAll<{ id: string; code: string; balance: string }>(db, sql`SELECT id::text, code, balance::text FROM ledger_balances`)) {
    if (stored.get(r.id) !== BigInt(r.balance)) problems.push(`${r.code}: D1 stored ${stored.get(r.id)}, entries give ${r.balance}`);
  }
  const inv = await checkLedgerInvariants(db);
  if (inv.totalSum !== 0n) problems.push(`entries sum to ${inv.totalSum}`);
  if (inv.unbalancedTransactions.length) problems.push(`${inv.unbalancedTransactions.length} unbalanced transactions`);
  if (inv.cacheMismatches.length) problems.push(`${inv.cacheMismatches.length} balance mismatches`);
  if (inv.overdrawnUsers.length) problems.push(`${inv.overdrawnUsers.length} overdrawn players`);
  if (problems.length) throw new Error(`the copy differs, nothing was committed:\n  ${problems.slice(0, 40).join('\n  ')}`);
});

const total = report.reduce((a, r) => a + r.rows, 0);
console.log(`Copied ${total} rows in ${report.length} tables (${Math.round((Date.now() - started) / 1000)} s). Counts, money sums, rebuilt balances and the ledger invariants all match.`);
await close();
lite.close();
