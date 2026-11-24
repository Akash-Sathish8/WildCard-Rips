/**
 * Turn a local database file into SQL that loads an EMPTY Cloudflare D1 database:
 *
 *   pnpm --filter @rip/api exec tsx src/scripts/d1-dump.ts <db.sqlite> <out.sql>
 *   npx -y wrangler@4.156.0 d1 execute <database> --remote --file <out.sql>   (from apps/api/deploy)
 *
 * Schema, every row (integers exact, written as literals) and the shared triggers, in that order
 * (so no trigger fires while loading), plus `_migrations` so the API won't re-run them. Left out:
 * the local copy's own machinery (change capture, the derived-balance triggers): D1 never runs those.
 * The API, when it next boots against this D1, claims it, adds its D1-only tables and triggers, and
 * loads its working copy from it (refusing to start if the ledger doesn't add up).
 */
import { writeFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { verifyLocalCopy, type Runtime } from '@rip/db';

const [file, out] = process.argv.slice(2);
if (!file || !out) throw new Error('usage: d1-dump.ts <db.sqlite> <out.sql>');

const db = new Database(file, { readonly: true });
db.defaultSafeIntegers(true);
verifyLocalCopy({ writer: db } as unknown as Runtime);

const LOCAL_ONLY_TABLES = new Set(['_changelog', '_apply_tok', 'sqlite_sequence']);
const isLocalOnlyTrigger = (name: string) => name.startsWith('_g_cap_') || name === '_g_ledger_entries_apply' || name === '_g_ledger_accounts_guard_balance';

const objects = db.prepare(`SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid`).all() as Array<{ type: string; name: string; tbl_name: string; sql: string }>;
const lit = (v: unknown): string => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`non-finite number ${v}`);
    return String(v);
  }
  if (typeof v === 'string') return `'${v.replace(/'/g, "''")}'`;
  if (Buffer.isBuffer(v)) return `X'${v.toString('hex')}'`;
  throw new Error(`unexpected value ${String(v)}`);
};
const q = (n: string) => `"${n.replace(/"/g, '""')}"`;

const lines: string[] = ['PRAGMA defer_foreign_keys = true;'];
let rows = 0;
const tables = objects.filter((o) => o.type === 'table' && !LOCAL_ONLY_TABLES.has(o.name) && !o.name.startsWith('sqlite_'));
for (const t of tables) lines.push(`${t.sql};`);
// Parents before children: D1 checks foreign keys row by row while loading.
const deps = new Map(tables.map((t) => [t.name, (db.prepare(`SELECT DISTINCT "table" AS ref FROM pragma_foreign_key_list(?)`).all(t.name) as Array<{ ref: string }>).map((r) => r.ref).filter((r) => r !== t.name)]));
const ordered: typeof tables = [];
const placed = new Set<string>();
while (ordered.length < tables.length) {
  const next = tables.filter((t) => !placed.has(t.name) && deps.get(t.name)!.every((d) => placed.has(d)));
  if (next.length === 0) throw new Error('foreign keys form a cycle');
  for (const t of next) {
    ordered.push(t);
    placed.add(t.name);
  }
}
for (const t of ordered) {
  // Stored columns only (a generated column can't be inserted).
  const cols = (db.prepare(`SELECT name, hidden FROM pragma_table_xinfo(?)`).all(t.name) as Array<{ name: string; hidden: bigint }>).filter((c) => Number(c.hidden) === 0).map((c) => c.name);
  for (const r of db.prepare(`SELECT ${cols.map(q).join(', ')} FROM ${q(t.name)} ORDER BY rowid`).raw(true).iterate() as Iterable<unknown[]>) {
    lines.push(`INSERT INTO ${q(t.name)} (${cols.map(q).join(', ')}) VALUES (${r.map(lit).join(', ')});`);
    rows++;
  }
}
for (const o of objects.filter((o) => o.type === 'index')) lines.push(`${o.sql};`);
for (const o of objects.filter((o) => o.type === 'trigger' && !isLocalOnlyTrigger(o.name) && !LOCAL_ONLY_TABLES.has(o.tbl_name))) lines.push(`${o.sql};`);
writeFileSync(out, lines.join('\n') + '\n');
console.log(`${out}: ${tables.length} tables, ${rows} rows`);
