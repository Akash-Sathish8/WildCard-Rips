/**
 * Shipping commits to D1 under a single-writer fence.
 *
 * D1 can't hold a transaction open, so the API keeps its own SQLite copy, runs each transaction
 * there, and ships the rows it wrote ("row images", captured by triggers) to D1 as ONE atomic batch
 * before committing locally. The batch starts with a compare-and-set on `_writer`: only the process
 * that most recently claimed D1 (a new epoch at each boot) and expects exactly this sequence
 * number can write. When a batch's outcome is unknown (a timeout), a "tombstone" CAS on the same
 * sequence number settles it: if the tombstone lands, the batch never will; if it doesn't, the
 * fence shows whether the batch did.
 */
import { randomUUID } from 'node:crypto';
import { APPLY_TABLE, D1_BOOTSTRAP, LEDGER_DELTA_MISMATCH, LEDGER_UNBALANCED, LIST_GENERATED_TRIGGERS, applyTriggers, dropTrigger, guardTriggers } from './ddl';

export interface Statement {
  sql: string;
  params?: Array<string | number | null>;
}

/** D1 executed the batch and refused it (a constraint, a guard): nothing in it was applied. */
export class D1Rejected extends Error {
  readonly code = 'D1_REJECTED';
}

/** Talks to D1. `batch` is atomic. An error other than D1Rejected means "outcome unknown". */
export interface D1Transport {
  batch(statements: Statement[]): Promise<void>;
  query<T = Record<string, unknown>>(sql: string, params?: Array<string | number | null>): Promise<T[]>;
}

/** The commit was not applied anywhere: safe to report a temporary failure and carry on. */
export class NotApplied extends Error {
  readonly code = 'DB_BUSY';
  /** D1 had said it was overloaded: the writer should pace its next batches. */
  overloaded = false;
}

/** The local copy can no longer be trusted (fenced, drifted, D1 unreachable): the process must restart. */
export class ReplicationFatal extends Error {
  readonly code = 'DB_FATAL';
}

export interface Replicator {
  /** Apply one commit's row images (JSON array chunks) in D1. Throws NotApplied or ReplicationFatal. */
  ship(chunks: string[]): Promise<void>;
}

const APPLY_INSERT = `INSERT INTO _apply (seq, tbl, op, pk, old, new)
  SELECT value ->> 's', value ->> 't', value ->> 'o', json(value -> 'k'),
         CASE WHEN value -> 'b' IS NULL OR value ->> 'b' IS NULL THEN NULL ELSE json(value -> 'b') END,
         CASE WHEN value -> 'a' IS NULL OR value ->> 'a' IS NULL THEN NULL ELSE json(value -> 'a') END
  FROM json_each(?) ORDER BY CAST(value ->> 's' AS integer)`;

export interface D1ReplicatorOptions {
  /** How long to keep trying to settle an unknown outcome before giving up (then: restart). */
  resolveForMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

export interface WriterState {
  epoch: string;
  seq: number;
  last_batch: string | null;
  version_ts: number;
}

export class D1Replicator implements Replicator {
  epoch = '';
  seq = 0;
  /** Batches whose outcome was unknown (then settled), and the last reason, for ops db:stats. */
  unknownOutcomes = 0;
  lastUnknown = '';
  private readonly resolveForMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly log: (msg: string) => void;

  constructor(
    readonly transport: D1Transport,
    opts: D1ReplicatorOptions = {},
  ) {
    this.resolveForMs = opts.resolveForMs ?? 120_000;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.log = opts.log ?? ((m) => console.error(`[d1] ${m}`));
  }

  /**
   * Become D1's only writer. `versionTs` (the deploy's timestamp) must be at least the last
   * claimer's, so a stale process can't take D1 back from a newer deploy.
   */
  async claim(versionTs: number, now = Date.now()): Promise<void> {
    await this.transport.batch(D1_BOOTSTRAP.map((sql) => ({ sql })));
    const epoch = randomUUID();
    await this.transport.batch([
      { sql: `UPDATE _writer SET epoch = ?, seq = seq + 1, last_batch = NULL, version_ts = ?, claimed_at = ? WHERE id = 1 AND version_ts <= ?`, params: [epoch, versionTs, now, versionTs] },
    ]);
    const w = await this.writer();
    if (w.epoch !== epoch) throw new ReplicationFatal(`could not claim D1: a newer deploy (version ${w.version_ts}) owns it`);
    this.epoch = epoch;
    this.seq = w.seq;
    this.log(`claimed D1 as writer ${epoch} at seq ${w.seq}`);
  }

  async writer(): Promise<WriterState> {
    const [w] = await this.transport.query<WriterState>(`SELECT epoch, seq, last_batch, version_ts FROM _writer WHERE id = 1`);
    if (!w) throw new ReplicationFatal('D1 has no _writer row');
    return { ...w, seq: Number(w.seq), version_ts: Number(w.version_ts) };
  }

  /** The two statements that open every batch: advance the fence, or abort the whole batch. */
  private fence(batchId: string): Statement[] {
    return [
      { sql: `UPDATE _writer SET seq = seq + 1, last_batch = ? WHERE id = 1 AND epoch = ? AND seq = ?`, params: [batchId, this.epoch, this.seq] },
      {
        sql: `INSERT INTO _guard (ok, why) SELECT 0, 'fence' WHERE NOT EXISTS (SELECT 1 FROM _writer WHERE id = 1 AND epoch = ? AND seq = ? AND last_batch = ?)`,
        params: [this.epoch, this.seq + 1, batchId],
      },
    ];
  }

  /** A fenced batch of arbitrary statements (migrations, trigger updates). */
  async fenced(statements: Statement[]): Promise<void> {
    await this.run([...statements]);
  }

  async ship(chunks: string[]): Promise<void> {
    const body: Statement[] = [
      ...chunks.map((c) => ({ sql: APPLY_INSERT, params: [c] })),
      // Checked on this commit's rows only (a full re-sum would grow with every sale): see ddl.ts.
      { sql: `INSERT INTO _guard (ok, why) SELECT 0, 'ledger balance drift' FROM (${LEDGER_DELTA_MISMATCH}) LIMIT 1` },
      { sql: `DELETE FROM _apply` },
      { sql: `INSERT INTO _guard (ok, why) SELECT 0, 'unbalanced ledger transaction' FROM (${LEDGER_UNBALANCED}) LIMIT 1` },
      { sql: `DELETE FROM _pending_ledger_tx` },
    ];
    await this.run(body);
  }

  private async run(body: Statement[]): Promise<void> {
    if (!this.epoch) throw new ReplicationFatal('D1 has not been claimed');
    const id = randomUUID();
    try {
      await this.transport.batch([...this.fence(id), ...body]);
      this.seq++;
      return;
    } catch (err) {
      if (err instanceof D1Rejected) {
        // Fenced (another writer), or D1 refused rows the local copy accepted: either way the
        // local copy no longer matches D1.
        throw new ReplicationFatal(`D1 refused a commit: ${err.message}`);
      }
      this.unknownOutcomes++;
      this.lastUnknown = (err as Error).message.slice(0, 300);
      this.log(`batch ${id} outcome unknown (${(err as Error).message}); settling it`);
      const overloaded = /overloaded/i.test((err as Error).message);
      try {
        await this.settle(id, overloaded);
      } catch (e) {
        if (e instanceof NotApplied) e.overloaded = overloaded;
        throw e;
      }
      return;
    }
  }

  /** Decide whether batch `id` (sent at this.seq) was applied. Returns if it was; else throws. */
  private async settle(id: string, overloaded = false): Promise<void> {
    const deadline = Date.now() + this.resolveForMs;
    let wait = 250;
    // D1 said it is overloaded: asking again at once only adds to that.
    if (overloaded) await this.sleep(500);
    while (Date.now() < deadline) {
      const tomb = `tombstone:${randomUUID()}`;
      try {
        await this.transport.batch(this.fence(tomb));
        // The tombstone took this sequence number: the batch can never apply.
        this.seq++;
        throw new NotApplied(`commit not applied (D1 timed out); nothing was written`);
      } catch (err) {
        if (err instanceof NotApplied) throw err;
        if (err instanceof D1Rejected) {
          // The fence moved: either our batch landed, or we've been fenced out.
          const w = await this.writerOrNull();
          if (!w) continue;
          if (w.epoch !== this.epoch) throw new ReplicationFatal(`fenced out of D1 by writer ${w.epoch}`);
          if (w.seq === this.seq + 1 && w.last_batch === id) {
            this.seq++;
            return;
          }
          if (w.seq === this.seq + 1 && w.last_batch === tomb) {
            this.seq++;
            throw new NotApplied(`commit not applied (D1 timed out); nothing was written`);
          }
          throw new ReplicationFatal(`D1 writer state is unexpected (seq ${w.seq}, last ${w.last_batch}; expected ${this.seq + 1}, ${id})`);
        }
        // Still unreachable: try again.
      }
      await this.sleep(wait);
      wait = Math.min(wait * 2, 5_000);
    }
    throw new ReplicationFatal(`D1 unreachable for ${this.resolveForMs} ms while a commit's outcome was unknown`);
  }

  private async writerOrNull(): Promise<WriterState | null> {
    try {
      return await this.writer();
    } catch (err) {
      if (err instanceof ReplicationFatal) throw err;
      return null;
    }
  }

  /** Bring D1's schema to this code's: pending migrations, then the generated triggers. */
  async migrate(migrations: Array<{ name: string; statements: string[] }>, now = Date.now()): Promise<string[]> {
    const applied = new Set((await this.transport.query<{ name: string }>(`SELECT name FROM _migrations`)).map((r) => r.name));
    const ran: string[] = [];
    for (const m of migrations) {
      if (applied.has(m.name)) continue;
      await this.fenced([...m.statements.map((sql) => ({ sql })), { sql: `INSERT INTO _migrations (name, applied_at) VALUES (?, ?)`, params: [m.name, now] }]);
      ran.push(m.name);
    }
    const want = [APPLY_TABLE, ...guardTriggers(), ...applyTriggers()];
    const have = await this.transport.query<{ name: string; sql: string }>(LIST_GENERATED_TRIGGERS);
    const haveSql = new Set(have.map((t) => t.sql));
    const wantTriggers = want.filter((s) => s.startsWith('CREATE TRIGGER'));
    const stale = have.length !== wantTriggers.length || wantTriggers.some((s) => !haveSql.has(s));
    if (stale) {
      await this.fenced([{ sql: APPLY_TABLE }, ...have.map((t) => ({ sql: dropTrigger(t.name) })), ...wantTriggers.map((sql) => ({ sql }))]);
      ran.push('generated triggers');
    }
    return ran;
  }
}
