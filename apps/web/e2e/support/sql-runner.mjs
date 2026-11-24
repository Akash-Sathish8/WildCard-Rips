// node sql-runner.mjs <db file> <statement>: rows as `a|b` lines (psql -At style), for the e2e tests.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../../packages/db/package.json', import.meta.url));
const Database = require('better-sqlite3');
const [file, statement] = process.argv.slice(2);
const db = new Database(file, { timeout: 15_000 });
db.pragma('foreign_keys = ON');
const s = db.prepare(statement);
if (s.reader) {
  for (const row of s.raw(true).all()) console.log(row.map((v) => (v === null ? '' : String(v))).join('|'));
} else {
  s.run();
}
db.close();
