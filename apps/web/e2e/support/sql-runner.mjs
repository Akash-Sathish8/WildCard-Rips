// node sql-runner.mjs <database url> <statement>: rows as `a|b` lines (psql -At style), for the e2e tests.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
// The `postgres` package is @rip/db's dependency: resolve it from there (ESM entry).
const require = createRequire(new URL('../../../../packages/db/package.json', import.meta.url));
const { default: postgres } = await import(pathToFileURL(require.resolve('postgres')).href);
const [url, statement] = process.argv.slice(2);
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const rows = await sql.unsafe(statement).values();
  for (const row of rows) console.log(row.map((v) => (v === null ? '' : v instanceof Date ? v.toISOString() : String(v))).join('|'));
} finally {
  await sql.end({ timeout: 5 });
}
