/** A stand-in for D1: a separate SQLite file, atomic batches, and faults on demand. */
import Database from 'better-sqlite3';
import { testDbFile } from '../src/testing';
import { migrations } from '../src/index';
import { D1Rejected, type D1Transport, type Statement } from '../src/replication';

export type Fault = 'none' | 'lose-request' | 'lose-response' | 'down' | 'overloaded';

export class FakeD1 implements D1Transport {
  readonly db: Database.Database;
  fault: Fault = 'none';
  /** How many upcoming batches the fault applies to. */
  faultCount = 0;
  batches = 0;
  /** Simulated round trip for every batch (ms). */
  delayMs = 0;

  constructor() {
    this.db = new Database(testDbFile());
    this.db.pragma('foreign_keys = ON');
    // A fresh D1 database as the drizzle migrations left it (the runtime adds the rest).
    const tx = this.db.transaction(() => {
      this.db.exec(`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at integer NOT NULL)`);
    });
    tx();
    void migrations;
  }

  private faulty(): Fault {
    if (this.fault === 'none' || this.faultCount <= 0) return 'none';
    this.faultCount--;
    return this.fault;
  }

  async batch(statements: Statement[]): Promise<void> {
    this.batches++;
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
    const f = this.faulty();
    if (f === 'down' || f === 'lose-request') throw new Error('network connection lost');
    if (f === 'overloaded') throw new Error('D1 gateway: HTTP 503 D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.');
    try {
      this.db.transaction(() => {
        for (const s of statements) this.db.prepare(s.sql).run(...(s.params ?? []));
      })();
    } catch (err) {
      throw new D1Rejected((err as Error).message);
    }
    if (f === 'lose-response') throw new Error('network connection lost');
  }

  async query<T>(sql: string, params: Array<string | number | null> = []): Promise<T[]> {
    if (this.fault === 'down' && this.faultCount > 0) throw new Error('network connection lost');
    const s = this.db.prepare(sql);
    return (s.reader ? s.all(...params) : (s.run(...params), [])) as T[];
  }

  /** Every business row as JSON, for comparing with a local copy. */
  dump(tables: Array<{ name: string; columns: string[]; pk: string[] }>, db: Database.Database = this.db): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const t of tables) {
      out[t.name] = db
        .prepare(`SELECT json_object(${t.columns.map((c) => `'${c}', "${c}"`).join(', ')}) FROM "${t.name}" ORDER BY ${t.pk.map((c) => `"${c}"`).join(', ')}`)
        .pluck()
        .all() as string[];
    }
    return out;
  }
}
