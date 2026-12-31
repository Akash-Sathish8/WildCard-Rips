/**
 * One refresh: read the main database, work out the tables, check them, swap them in. The data
 * Worker runs it every ten minutes and when someone presses Refresh.
 */
import { addDays, easternDay, model } from './model';
import { FIXED_TABLES, replaceTables, setFact, type ServingDb } from './serving';
import type { Raw } from './source';

/** A refresh still going after this long has died: the next one may start. */
const LOCK_MS = 5 * 60_000;

/** Something wrong with the numbers themselves, in words fit for the dashboard. */
class Problem extends Error {}

export type Refreshed = 'updated' | 'unchanged' | 'busy';

/** Our own words are shown; a database's can carry its address, so they stay in the Worker's log. */
const said = (err: unknown): string => (err instanceof Problem ? err.message : 'The main database couldn’t be read');

async function fingerprint(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Throws when the numbers couldn't be refreshed. The last good ones stay up, and the dashboard says
 * they are old and why.
 */
export async function refresh(db: ServingDb, read: () => Promise<Raw>, opts: { now?: () => number; source?: 'live' | 'sample' } = {}): Promise<Refreshed> {
  const now = opts.now ?? Date.now;
  const started = now();
  // A visitor's code is kept for its day and the next, never longer.
  await db.batch([...FIXED_TABLES, { sql: `DELETE FROM visit_seen WHERE day < ?`, params: [addDays(easternDay(started), -1)] }]);
  const mine = `${String(started).padStart(15, '0')}.${crypto.randomUUID()}`;
  const free = String(started - LOCK_MS).padStart(15, '0');
  const got = await db.all(`INSERT INTO facts (key, value) VALUES ('lock', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE facts.value < ? RETURNING value`, [mine, free]);
  if (!got.length) return 'busy';
  try {
    const built = model(await read(), started);
    const failed = built.checks.filter((c) => c.must && !c.ok);
    if (failed.length) throw new Problem(`Checks failed: ${failed.map((c) => c.name).join(', ')}`);
    // An empty answer is a wrong address, not a business with no players.
    if (!built.tables.players.length) throw new Problem('The main database answered with no players');

    const hash = await fingerprint(built.tables);
    const before = await db.all<{ value: string }>(`SELECT value FROM facts WHERE key = 'hash'`);
    const facts = [
      setFact('as_of', easternDay(started)),
      setFact('checked_at', new Date(started).toISOString()),
      setFact('source', opts.source ?? 'live'),
      setFact('checks', JSON.stringify(built.checks)),
      setFact('jobs', JSON.stringify(built.jobs)),
      { sql: `DELETE FROM facts WHERE key = 'error'` },
    ];
    if (before[0]?.value === hash) {
      await db.batch(facts);
      return 'unchanged';
    }
    await replaceTables(db, built.tables, [...facts, setFact('hash', hash), setFact('changed_at', new Date(started).toISOString())]);
    return 'updated';
  } catch (err) {
    await db.batch([setFact('error', JSON.stringify({ at: new Date(started).toISOString(), message: said(err) }))]).catch(() => {});
    throw err;
  } finally {
    await db.batch([{ sql: `DELETE FROM facts WHERE key = 'lock' AND value = ?`, params: [mine] }]).catch(() => {});
  }
}
