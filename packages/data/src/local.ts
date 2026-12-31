/** The dashboard's database as a local SQLite file: development and tests. Node only. */
import Database from 'better-sqlite3';
import type { ServingDb } from './serving';

export function openServing(file: string): ServingDb & { close(): void } {
  const db = new Database(file);
  return {
    all: async <T>(sql: string, params: (string | number | null)[] = []) => db.prepare(sql).all(...params) as T[],
    batch: async (statements) => {
      db.transaction(() => {
        for (const s of statements) db.prepare(s.sql).run(...(s.params ?? []));
      })();
    },
    close: () => db.close(),
  };
}
