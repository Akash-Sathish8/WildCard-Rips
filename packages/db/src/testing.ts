/**
 * Test databases: each is a fresh local SQLite file (no D1). `truncateAll` empties every database
 * this process created, as TRUNCATE did on Postgres (append-only guards included).
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocal, type DbHandle } from './index';
import type { Replicator } from './replication';
import type { Runtime } from './runtime';

const live = new Set<Runtime>();

export function testDbFile(): string {
  return join(mkdtempSync(join(tmpdir(), 'rip-test-')), 'db.sqlite');
}

export function createTestDb(opts: { replicator?: Replicator | null; busyTimeoutMs?: number } = {}): DbHandle {
  const h = openLocal({ file: testDbFile(), replicator: opts.replicator ?? null, busyTimeoutMs: opts.busyTimeoutMs ?? 30_000 });
  live.add(h.runtime);
  return {
    ...h,
    close: async () => {
      live.delete(h.runtime);
      await h.close();
    },
  };
}

/** Empty every table of every open test database (system accounts included, as before). */
export async function truncateAll(): Promise<void> {
  for (const rt of live) emptyAll(rt);
}

export function emptyAll(rt: Runtime): void {
  const w = rt.writer;
  const triggers = w.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger'`).all() as Array<{ name: string; sql: string }>;
  const tables = w.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`).pluck().all() as string[];
  w.pragma('foreign_keys = OFF');
  w.transaction(() => {
    for (const t of triggers) w.exec(`DROP TRIGGER "${t.name}"`);
    for (const t of tables) w.exec(`DELETE FROM "${t}"`);
    if (w.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'`).get()) w.exec(`DELETE FROM sqlite_sequence`);
    for (const t of triggers) w.exec(t.sql);
  })();
  w.pragma('foreign_keys = ON');
}
