/**
 * The dashboard's own database: Cloudflare D1 `wildcard-data` in production, a SQLite file in
 * development and tests. Its tables are replaced whole: new rows go into `<name>__new`, then one
 * transaction swaps them in, so a reader never sees half a refresh.
 */
import { DATASETS, DATASET_NAMES, type Column, type DatasetName, type Kind, type Tables } from './dictionary';

type Param = string | number | null;
export interface Statement {
  sql: string;
  params?: Param[];
}
export interface ServingDb {
  all<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T[]>;
  /** Runs statements in order inside one transaction. */
  batch(statements: Statement[]): Promise<void>;
}

const SQL_TYPE: Record<Kind, string> = { text: 'TEXT', int: 'INTEGER', cents: 'INTEGER', real: 'REAL', bool: 'INTEGER', time: 'TEXT', day: 'TEXT' };
const INDEXES: Partial<Record<DatasetName, string>> = { rips: 'day', deposits: 'day', withdrawals: 'day' };

/** Tables that outlive a refresh: facts about it, who downloaded what, the costs people enter, and visits. */
export const FIXED_TABLES: Statement[] = [
  { sql: `CREATE TABLE IF NOT EXISTS facts (key TEXT PRIMARY KEY, value TEXT NOT NULL)` },
  { sql: `CREATE TABLE IF NOT EXISTS downloads (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, who TEXT NOT NULL, dataset TEXT NOT NULL, rows INTEGER NOT NULL)` },
  // Never deleted, only marked removed: it is the only record of these.
  { sql: `CREATE TABLE IF NOT EXISTS costs (id TEXT PRIMARY KEY, day TEXT NOT NULL, kind TEXT NOT NULL, cents INTEGER NOT NULL, shipment_id TEXT, note TEXT, who TEXT NOT NULL, at TEXT NOT NULL, removed_by TEXT, removed_at TEXT)` },
  { sql: `CREATE UNIQUE INDEX IF NOT EXISTS costs_parcel_idx ON costs (shipment_id, kind) WHERE removed_at IS NULL AND shipment_id IS NOT NULL` },
  { sql: `CREATE TABLE IF NOT EXISTS visits (day TEXT NOT NULL, origin TEXT NOT NULL, source TEXT NOT NULL, device TEXT NOT NULL, country TEXT NOT NULL, people INTEGER NOT NULL, PRIMARY KEY (day, origin, source, device, country))` },
  { sql: `CREATE TABLE IF NOT EXISTS visit_pages (day TEXT NOT NULL, path TEXT NOT NULL, views INTEGER NOT NULL, PRIMARY KEY (day, path))` },
  { sql: `CREATE TABLE IF NOT EXISTS visit_seen (day TEXT NOT NULL, code TEXT NOT NULL, views INTEGER NOT NULL, PRIMARY KEY (day, code))` },
];

export const setFact = (key: string, value: string): Statement => ({ sql: `INSERT INTO facts (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, params: [key, value] });

/** Rows travel as one JSON value per statement: D1 allows 100 bound values, and 2 MB for one. */
const CHUNK_CHARS = 500_000;

function inserts(name: DatasetName, rows: Record<string, unknown>[]): Statement[] {
  const columns = Object.keys(DATASETS[name].columns);
  const sql = `INSERT INTO ${name}__new (${columns.join(', ')}) SELECT ${columns.map((_, i) => `value ->> '$[${i}]'`).join(', ')} FROM json_each(?)`;
  const out: Statement[] = [];
  let chunk: string[] = [];
  let size = 0;
  for (const row of rows) {
    const line = JSON.stringify(columns.map((c) => row[c] ?? null));
    if (size + line.length > CHUNK_CHARS && chunk.length) {
      out.push({ sql, params: [`[${chunk.join(',')}]`] });
      chunk = [];
      size = 0;
    }
    chunk.push(line);
    size += line.length + 1;
  }
  if (chunk.length) out.push({ sql, params: [`[${chunk.join(',')}]`] });
  return out;
}

/** Replaces every table, and sets `facts` in the same transaction as the swap. */
export async function replaceTables(db: ServingDb, tables: Tables, facts: Statement[]): Promise<void> {
  await db.batch(DATASET_NAMES.flatMap((name) => [
    { sql: `DROP TABLE IF EXISTS ${name}__new` },
    { sql: `CREATE TABLE ${name}__new (${Object.entries(DATASETS[name].columns as Record<string, Column>).map(([column, [kind]]) => `${column} ${SQL_TYPE[kind]}`).join(', ')})` },
  ]));
  for (const name of DATASET_NAMES) {
    for (const statement of inserts(name, tables[name])) await db.batch([statement]);
    const [there] = await db.all<{ n: number }>(`SELECT count(*) AS n FROM ${name}__new`);
    if (there?.n !== tables[name].length) throw new Error(`${name}: ${there?.n} of ${tables[name].length} rows arrived`);
  }
  await db.batch([
    ...DATASET_NAMES.flatMap((name) => [
      { sql: `DROP TABLE IF EXISTS ${name}` },
      { sql: `ALTER TABLE ${name}__new RENAME TO ${name}` },
      ...(INDEXES[name] ? [{ sql: `CREATE INDEX ${name}_${INDEXES[name]}_idx ON ${name} (${INDEXES[name]})` }] : []),
    ]),
    ...facts,
  ]);
}
