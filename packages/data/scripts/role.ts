/**
 * Gives the dashboard's Postgres role exactly the columns it reads, and nothing else. Safe to run
 * again; tools/deploy/data.sh does, before every deploy. PG_URL is the owner's connection.
 */
import postgres from 'postgres';
import { postgresGrants } from '../src/source';

const url = process.env.PG_URL;
if (!url) throw new Error('PG_URL is not set');
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  await sql.begin(async (tx) => {
    for (const statement of [postgresGrants('wildcard_data')].flat()) await tx.unsafe(statement);
  });
  process.stdout.write('wildcard_data can read its columns and nothing else\n');
} finally {
  await sql.end();
}
