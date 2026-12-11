/**
 * SQL generated from the schema, beyond what drizzle-kit migrations create.
 *
 * - shared (D1 and every local copy): enum and money-range guard triggers.
 * - local only: the ledger's derived balance (apply trigger + guard) and the change capture that
 *   records every row written, so a commit can be shipped to D1 as row images.
 * - D1 only (also used by the test stand-in for D1): `_apply`, a staging table whose triggers
 *   apply row images in order, each UPDATE/DELETE checked against the row it expects to replace.
 */
import { getTableConfig, type SQLiteColumn, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import { is, Table } from 'drizzle-orm';
import * as schema from './schema';

export interface TableInfo {
  name: string;
  /** Stored columns (generated columns are left out: SQLite computes them). */
  columns: string[];
  pk: string[];
  enums: Array<{ column: string; values: readonly string[] }>;
  /** Integer columns that must stay within ±(2^53 - 1) (money, ids, slots). */
  exactIntegers: string[];
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const path = (column: string) => lit(`$.${JSON.stringify(column)}`);

export function tables(): TableInfo[] {
  const out: TableInfo[] = [];
  for (const value of Object.values(schema)) {
    if (!is(value, Table)) continue;
    const cfg = getTableConfig(value as SQLiteTable);
    const cols = cfg.columns as SQLiteColumn[];
    const stored = cols.filter((c) => !c.generated);
    const pk = cfg.primaryKeys.length > 0 ? cfg.primaryKeys[0]!.columns.map((c) => c.name) : cols.filter((c) => c.primary).map((c) => c.name);
    if (pk.length === 0) throw new Error(`table ${cfg.name} has no primary key`);
    out.push({
      name: cfg.name,
      columns: stored.map((c) => c.name),
      pk,
      enums: stored.filter((c) => c.enumValues && c.enumValues.length > 0).map((c) => ({ column: c.name, values: c.enumValues! })),
      exactIntegers: stored.filter((c) => c.columnType === 'SQLiteCustomColumn').map((c) => c.name),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Every generated trigger is named with this prefix, so a newer version can replace them all. */
export const GENERATED_PREFIX = '_g_';

/** Enum and money-range guards. Shared: D1 and local copies reject the same rows. */
export function guardTriggers(ts = tables()): string[] {
  const out: string[] = [];
  for (const t of ts) {
    for (const e of t.enums) {
      const values = e.values.map(lit).join(', ');
      for (const ev of ['INSERT', `UPDATE OF ${q(e.column)}`]) {
        const name = `${GENERATED_PREFIX}enum_${t.name}_${e.column}_${ev.startsWith('I') ? 'i' : 'u'}`;
        out.push(
          `CREATE TRIGGER ${q(name)} BEFORE ${ev} ON ${q(t.name)} WHEN NEW.${q(e.column)} IS NOT NULL AND NEW.${q(e.column)} NOT IN (${values}) ` +
            `BEGIN SELECT RAISE(ABORT, ${lit(`${t.name}.${e.column}: value not allowed`)}); END`,
        );
      }
    }
    if (t.exactIntegers.length > 0) {
      const bad = t.exactIntegers.map((c) => `(NEW.${q(c)} IS NOT NULL AND (typeof(NEW.${q(c)}) <> 'integer' OR abs(NEW.${q(c)}) > 9007199254740991))`).join(' OR ');
      for (const ev of ['INSERT', 'UPDATE']) {
        const name = `${GENERATED_PREFIX}exact_${t.name}_${ev[0]!.toLowerCase()}`;
        out.push(`CREATE TRIGGER ${q(name)} BEFORE ${ev} ON ${q(t.name)} WHEN ${bad} BEGIN SELECT RAISE(ABORT, ${lit(`${t.name}: integer out of range`)}); END`);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Local copy only
// ---------------------------------------------------------------------------------------------

/** The ledger's derived balance: applied from each entry; nothing else may change it. */
export const LOCAL_LEDGER = [
  `CREATE TABLE IF NOT EXISTS _apply_tok (account_id text NOT NULL, delta integer NOT NULL)`,
  `CREATE TRIGGER ${GENERATED_PREFIX}ledger_entries_apply AFTER INSERT ON ledger_entries BEGIN
     INSERT INTO _apply_tok (account_id, delta) VALUES (NEW.account_id, NEW.amount);
     UPDATE ledger_accounts SET balance = balance + NEW.amount WHERE id = NEW.account_id;
     DELETE FROM _apply_tok;
   END`,
  `CREATE TRIGGER ${GENERATED_PREFIX}ledger_accounts_guard_balance BEFORE UPDATE OF balance ON ledger_accounts
   WHEN NEW.balance IS NOT OLD.balance AND NOT EXISTS (SELECT 1 FROM _apply_tok WHERE account_id = NEW.id AND delta = NEW.balance - OLD.balance)
   BEGIN SELECT RAISE(ABORT, 'ledger_accounts.balance is derived from ledger_entries and cannot be set directly'); END`,
];

/** Every row written, in order, until the commit ships it. */
export const CHANGELOG_TABLE = `CREATE TABLE IF NOT EXISTS _changelog (seq integer PRIMARY KEY AUTOINCREMENT, tbl text NOT NULL, op text NOT NULL, pk text NOT NULL, old text, new text)`;

function rowJson(t: TableInfo, alias: 'NEW' | 'OLD'): string {
  return `json_object(${t.columns.map((c) => `${lit(c)}, ${alias}.${q(c)}`).join(', ')})`;
}
function pkJson(t: TableInfo, alias: 'NEW' | 'OLD'): string {
  return `json_object(${t.pk.map((c) => `${lit(c)}, ${alias}.${q(c)}`).join(', ')})`;
}

export function captureTriggers(ts = tables()): string[] {
  const out: string[] = [];
  for (const t of ts) {
    const n = (op: string) => q(`${GENERATED_PREFIX}cap_${t.name}_${op}`);
    out.push(`CREATE TRIGGER ${n('i')} AFTER INSERT ON ${q(t.name)} BEGIN INSERT INTO _changelog (tbl, op, pk, old, new) VALUES (${lit(t.name)}, 'I', ${pkJson(t, 'NEW')}, NULL, ${rowJson(t, 'NEW')}); END`);
    const changed = t.columns.map((c) => `NEW.${q(c)} IS NOT OLD.${q(c)}`).join(' OR ');
    out.push(`CREATE TRIGGER ${n('u')} AFTER UPDATE ON ${q(t.name)} WHEN ${changed} BEGIN INSERT INTO _changelog (tbl, op, pk, old, new) VALUES (${lit(t.name)}, 'U', ${pkJson(t, 'OLD')}, ${rowJson(t, 'OLD')}, ${rowJson(t, 'NEW')}); END`);
    out.push(`CREATE TRIGGER ${n('d')} AFTER DELETE ON ${q(t.name)} BEGIN INSERT INTO _changelog (tbl, op, pk, old, new) VALUES (${lit(t.name)}, 'D', ${pkJson(t, 'OLD')}, ${rowJson(t, 'OLD')}, NULL); END`);
  }
  return out;
}

/** Ledger transactions written in this commit that don't balance or have fewer than two entries. */
export const LEDGER_UNBALANCED = `SELECT p.tx_id AS tx_id FROM _pending_ledger_tx p
  WHERE (SELECT count(*) FROM ledger_entries e WHERE e.transaction_id = p.tx_id) < 2
     OR (SELECT coalesce(sum(e.amount), 0) FROM ledger_entries e WHERE e.transaction_id = p.tx_id) <> 0`;

/**
 * Accounts touched in this commit whose balance isn't the sum of their entries. Re-sums every entry
 * an account has ever had, so it grows with history: the daily check only (verify.ts), never per commit.
 */
export const LEDGER_BALANCE_DRIFT = `SELECT a.id AS account_id FROM ledger_accounts a
  WHERE a.id IN (SELECT e.account_id FROM ledger_entries e WHERE e.transaction_id IN (SELECT tx_id FROM _pending_ledger_tx))
    AND a.balance <> (SELECT coalesce(sum(e.amount), 0) FROM ledger_entries e WHERE e.account_id = a.id)`;

/** Every account whose balance isn't the sum of all its entries (boot and the daily check). */
export const LEDGER_FULL_DRIFT = `SELECT a.id AS id FROM ledger_accounts a
  WHERE a.balance <> (SELECT coalesce(sum(e.amount), 0) FROM ledger_entries e WHERE e.account_id = a.id) LIMIT 10`;

/**
 * The per-commit balance check in D1, read from the commit's own row images in `_apply` (before
 * they are cleared): for every account, the balance change the commit carries must equal the sum
 * of the entries it adds. Costs only the rows in the commit. With the apply triggers refusing any
 * row whose before-image doesn't match D1, a balance that was right stays right (the daily
 * LEDGER_BALANCE_DRIFT re-check covers the start).
 */
export const LEDGER_DELTA_MISMATCH = `SELECT acct FROM (
    SELECT json_extract(coalesce(new, old), '$.id') AS acct,
           coalesce(json_extract(new, '$.balance'), 0) - coalesce(json_extract(old, '$.balance'), 0) AS d
      FROM _apply WHERE tbl = 'ledger_accounts'
    UNION ALL
    SELECT json_extract(coalesce(new, old), '$.account_id'),
           coalesce(json_extract(old, '$.amount'), 0) - coalesce(json_extract(new, '$.amount'), 0)
      FROM _apply WHERE tbl = 'ledger_entries'
  ) GROUP BY acct HAVING sum(d) <> 0`;

// ---------------------------------------------------------------------------------------------
// D1 (and its test stand-in): applying row images
// ---------------------------------------------------------------------------------------------

export const APPLY_TABLE = `CREATE TABLE IF NOT EXISTS _apply (seq integer PRIMARY KEY, tbl text NOT NULL, op text NOT NULL, pk text NOT NULL, old text, new text)`;

/**
 * One trigger per table and operation on `_apply`: inserting a staged row performs it. UPDATE and
 * DELETE first check the row still holds exactly the values the writer saw (else the copies have
 * drifted and the whole batch aborts).
 */
export function applyTriggers(ts = tables()): string[] {
  const out: string[] = [];
  for (const t of ts) {
    const n = (op: string) => q(`${GENERATED_PREFIX}apply_${t.name}_${op}`);
    const when = (op: string) => `WHEN NEW.tbl = ${lit(t.name)} AND NEW.op = ${lit(op)}`;
    const pkMatch = t.pk.map((c) => `${q(c)} = json_extract(NEW.pk, ${path(c)})`).join(' AND ');
    const sameAsOld = t.columns.map((c) => `${q(c)} IS json_extract(NEW.old, ${path(c)})`).join(' AND ');
    const drift = `SELECT RAISE(ABORT, ${lit(`replication drift in ${t.name}`)}) WHERE NOT EXISTS (SELECT 1 FROM ${q(t.name)} WHERE ${pkMatch} AND ${sameAsOld});`;
    out.push(
      `CREATE TRIGGER ${n('i')} AFTER INSERT ON _apply ${when('I')} BEGIN INSERT INTO ${q(t.name)} (${t.columns.map(q).join(', ')}) VALUES (${t.columns.map((c) => `json_extract(NEW.new, ${path(c)})`).join(', ')}); END`,
    );
    out.push(
      `CREATE TRIGGER ${n('u')} AFTER INSERT ON _apply ${when('U')} BEGIN ${drift} UPDATE ${q(t.name)} SET ${t.columns.map((c) => `${q(c)} = json_extract(NEW.new, ${path(c)})`).join(', ')} WHERE ${pkMatch}; END`,
    );
    out.push(`CREATE TRIGGER ${n('d')} AFTER INSERT ON _apply ${when('D')} BEGIN ${drift} DELETE FROM ${q(t.name)} WHERE ${pkMatch}; END`);
  }
  return out;
}

/** A table's rows as JSON text (stored columns, every value exact). */
export function rowJsonSql(t: TableInfo): string {
  return `json_object(${t.columns.map((c) => `${lit(c)}, ${q(c)}`).join(', ')})`;
}

/**
 * Rows per page when reading a table out of D1: D1 refuses responses over 50 MB, and a row can be
 * large (a pull keeps its pool snapshot), so pages are sized from the table's largest row.
 */
export async function pageSizeFor(
  query: <T>(sql: string, params?: Array<string | number | null>) => Promise<T[]>,
  t: TableInfo,
  budgetBytes = 8_000_000,
): Promise<number> {
  const [r] = await query<{ m: number | null }>(`SELECT max(length(${rowJsonSql(t)})) AS m FROM ${q(t.name)}`);
  const largest = Number(r?.m ?? 0);
  return Math.max(1, Math.min(5_000, Math.floor(budgetBytes / Math.max(largest * 2, 64))));
}

/** D1 bookkeeping: the single-writer fence, and which migrations have run. */
export const D1_BOOTSTRAP = [
  `CREATE TABLE IF NOT EXISTS _writer (id integer PRIMARY KEY CHECK (id = 1), epoch text NOT NULL, seq integer NOT NULL, last_batch text, version_ts integer NOT NULL, claimed_at integer NOT NULL)`,
  `INSERT INTO _writer (id, epoch, seq, last_batch, version_ts, claimed_at) VALUES (1, 'none', 0, NULL, 0, 0) ON CONFLICT DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at integer NOT NULL)`,
  // Also in migration 0001 (local copies); here because every fenced batch uses it.
  'CREATE TABLE IF NOT EXISTS `_guard` (`ok` integer NOT NULL CHECK (`ok` = 1), `why` text)',
];

/** Drop every generated trigger (before re-creating the current version's). */
export const LIST_GENERATED_TRIGGERS = `SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND substr(name, 1, ${GENERATED_PREFIX.length}) = '${GENERATED_PREFIX}'`;
export const dropTrigger = (name: string) => `DROP TRIGGER IF EXISTS ${q(name)}`;
export const quoteIdent = q;
