/** The main database (Postgres on Neon), read-only. Runs in the data Worker and in Node. */
import postgres from 'postgres';
import type { SourceDb } from './source';

/**
 * Runs `read` against one moment of the main database: every query inside it sees the same state,
 * so a pack opened halfway through can't make the totals disagree. The transaction is READ ONLY.
 */
export async function atOneMoment<R>(url: string, read: (db: SourceDb) => Promise<R>): Promise<R> {
  const sql = postgres(url, {
    max: 1,
    // Behind Neon's pooler: no named prepared statements, no startup options.
    prepare: false,
    fetch_types: false,
    idle_timeout: 5,
    connect_timeout: 15,
    onnotice: () => {},
    // 64-bit integers (cents, ledger ids) as numbers: all far below 2^53.
    types: { bigint: { to: 20, from: [20], serialize: (v: number) => String(v), parse: (v: string) => Number(v) } },
  });
  try {
    return (await sql.begin('isolation level repeatable read read only', (tx) =>
      read({ all: async (text, params = []) => (await tx.unsafe(text, params)).map((r) => ({ ...r })) }),
    )) as R;
  } finally {
    await sql.end({ timeout: 5 });
  }
}
