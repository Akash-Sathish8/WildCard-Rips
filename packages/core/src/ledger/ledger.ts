import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { runtimeOf, schema, type DbOrTx, type Tx } from '@rip/db';
import { DomainError } from '../errors';
import type { Cents } from '../money';

export type SystemAccountKind =
  | 'processor_clearing' // asset: money in flight from the card processor
  | 'inventory' // asset: book value (cost basis) of platform-owned items
  | 'pending_withdrawals' // liability: cash owed to users, payout in progress
  | 'platform_capital' // equity: funding for inventory purchases
  | 'platform_revenue' // revenue: pack sales
  | 'cost_of_pulls' // expense: book value of items handed to users
  | 'demo_funding'; // equity: play money given to demo accounts (never real cash)

export const SYSTEM_ACCOUNT_TYPES: Record<SystemAccountKind, 'asset' | 'liability' | 'equity' | 'revenue' | 'expense'> = {
  processor_clearing: 'asset',
  inventory: 'asset',
  pending_withdrawals: 'liability',
  platform_capital: 'equity',
  platform_revenue: 'revenue',
  cost_of_pulls: 'expense',
  demo_funding: 'equity',
};

export const systemAccountCode = (kind: SystemAccountKind) => `system:${kind}`;
export const userCashAccountCode = (userId: string) => `user:${userId}:cash`;
/** What a user owes us: the part of a reversed deposit their balance couldn't cover (asset, >= 0). */
export const userReceivableAccountCode = (userId: string) => `user:${userId}:receivable`;

/** One side of a posting. Amounts are always positive; direction is explicit. */
export type PostingLine =
  | { accountCode: string; debit: Cents; credit?: never }
  | { accountCode: string; credit: Cents; debit?: never };

export const debit = (accountCode: string, amount: Cents): PostingLine => ({ accountCode, debit: amount });
export const credit = (accountCode: string, amount: Cents): PostingLine => ({ accountCode, credit: amount });

export interface PostTransactionInput {
  kind: string;
  /** Globally unique. Posting the same key twice returns the original transaction. */
  idempotencyKey: string;
  description?: string;
  metadata?: Record<string, unknown>;
  lines: PostingLine[];
}

export interface PostedTransaction {
  transactionId: string;
  replayed: boolean;
}

/** Signed amount for a line: debits positive, credits negative. */
function signed(line: PostingLine): Cents {
  return line.debit !== undefined ? line.debit : -line.credit;
}

/** Validate balance in application code before touching the database. */
export function assertBalanced(lines: PostingLine[]): void {
  if (lines.length < 2) throw new DomainError('LEDGER_UNBALANCED', 'A transaction needs at least two lines');
  let sum = 0n;
  for (const line of lines) {
    const amount = line.debit ?? line.credit;
    if (typeof amount !== 'bigint' || amount <= 0n) {
      throw new DomainError('LEDGER_UNBALANCED', `Line amounts must be positive bigint cents (${line.accountCode})`);
    }
    sum += signed(line);
  }
  if (sum !== 0n) throw new DomainError('LEDGER_UNBALANCED', `Debits and credits differ by ${sum} cents`);
}

/** Make sure the singleton system accounts exist (migrations create them; tests may truncate). */
export async function ensureSystemAccounts(db: DbOrTx): Promise<void> {
  await db
    .insert(schema.ledgerAccounts)
    .values(
      (Object.keys(SYSTEM_ACCOUNT_TYPES) as SystemAccountKind[]).map((kind) => ({
        code: systemAccountCode(kind),
        kind,
        type: SYSTEM_ACCOUNT_TYPES[kind],
      })),
    )
    .onConflictDoNothing({ target: schema.ledgerAccounts.code });
}

export async function ensureUserCashAccount(db: DbOrTx, userId: string): Promise<string> {
  const code = userCashAccountCode(userId);
  await db
    .insert(schema.ledgerAccounts)
    .values({ code, kind: 'user_cash', type: 'liability', userId })
    // No target: two first movements racing can meet on the code or on (user, kind), and either is "already there".
    .onConflictDoNothing();
  return code;
}

export async function ensureUserReceivableAccount(db: DbOrTx, userId: string): Promise<string> {
  const code = userReceivableAccountCode(userId);
  await db
    .insert(schema.ledgerAccounts)
    .values({ code, kind: 'user_receivable', type: 'asset', userId })
    .onConflictDoNothing({ target: schema.ledgerAccounts.code });
  return code;
}

/** What a user owes us (0 if nothing). */
export async function getUserReceivable(db: DbOrTx, userId: string): Promise<Cents> {
  const [row] = await db
    .select({ balance: schema.ledgerAccounts.balance })
    .from(schema.ledgerAccounts)
    .where(eq(schema.ledgerAccounts.code, userReceivableAccountCode(userId)));
  return row ? row.balance : 0n;
}

/**
 * Lock a user's cash account for the rest of the transaction and return the
 * spendable balance. Every operation that moves a user's money calls this
 * first, so per-user money movements are serialized and lock order is fixed
 * (user cash row, then system rows in code order).
 */
export async function lockUserCash(tx: Tx, userId: string): Promise<{ accountCode: string; available: Cents }> {
  const code = await ensureUserCashAccount(tx, userId);
  const rows = await tx.execute<{ balance: string }>(
    sql`SELECT balance::text AS balance FROM ledger_accounts WHERE code = ${code} FOR UPDATE`,
  );
  const row = rows[0];
  if (!row) throw new Error(`cash account missing for ${userId}`);
  // Liability account: signed balance is <= 0; the user's money is its negation.
  return { accountCode: code, available: -BigInt(row.balance) };
}

/**
 * Post a balanced transaction. Lines are written in account-code order so
 * concurrent transactions always lock system account rows in the same order.
 */
export async function postTransaction(tx: Tx, input: PostTransactionInput): Promise<PostedTransaction> {
  assertBalanced(input.lines);

  const inserted = await tx
    .insert(schema.ledgerTransactions)
    .values({
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      description: input.description ?? null,
      metadata: input.metadata ?? {},
    })
    .onConflictDoNothing({ target: schema.ledgerTransactions.idempotencyKey })
    .returning({ id: schema.ledgerTransactions.id });

  if (inserted.length === 0) {
    const [existing] = await tx
      .select({ id: schema.ledgerTransactions.id, kind: schema.ledgerTransactions.kind })
      .from(schema.ledgerTransactions)
      .where(eq(schema.ledgerTransactions.idempotencyKey, input.idempotencyKey));
    if (!existing) throw new Error('ledger transaction vanished after conflict');
    if (existing.kind !== input.kind) {
      throw new DomainError('IDEMPOTENCY_CONFLICT', `Ledger key ${input.idempotencyKey} already used for ${existing.kind}`);
    }
    return { transactionId: existing.id, replayed: true };
  }
  const transactionId = inserted[0]!.id;

  const codes = [...new Set(input.lines.map((l) => l.accountCode))];
  const accounts = await tx
    .select({ id: schema.ledgerAccounts.id, code: schema.ledgerAccounts.code })
    .from(schema.ledgerAccounts)
    .where(inArray(schema.ledgerAccounts.code, codes));
  const idByCode = new Map(accounts.map((a) => [a.code, a.id]));
  for (const code of codes) {
    if (!idByCode.has(code)) throw new Error(`Unknown ledger account ${code}`);
  }

  const ordered = [...input.lines].sort((a, b) => (a.accountCode < b.accountCode ? -1 : a.accountCode > b.accountCode ? 1 : 0));
  await tx.insert(schema.ledgerEntries).values(
    ordered.map((line) => ({
      transactionId,
      accountId: idByCode.get(line.accountCode)!,
      amount: signed(line),
    })),
  );
  return { transactionId, replayed: false };
}

/** Spendable cash for a user (0 if they have no account yet). */
export async function getUserCashBalance(db: DbOrTx, userId: string): Promise<Cents> {
  const [row] = await db
    .select({ balance: schema.ledgerAccounts.balance })
    .from(schema.ledgerAccounts)
    .where(eq(schema.ledgerAccounts.code, userCashAccountCode(userId)));
  return row ? -row.balance : 0n;
}

export interface LedgerHistoryRow {
  transactionId: string;
  kind: string;
  description: string | null;
  metadata: Record<string, unknown>;
  /** Signed from the user's point of view: positive = money in. */
  amount: Cents;
  createdAt: Date;
}

/** Newest first. `before` (a transaction id from an earlier row) continues with the rows older than it. */
export async function getUserCashHistory(db: DbOrTx, userId: string, limit = 50, before?: string): Promise<LedgerHistoryRow[]> {
  let olderThan: bigint | undefined;
  if (before !== undefined) {
    const [row] = await db
      .select({ id: schema.ledgerEntries.id })
      .from(schema.ledgerEntries)
      .innerJoin(schema.ledgerAccounts, eq(schema.ledgerAccounts.id, schema.ledgerEntries.accountId))
      .where(and(eq(schema.ledgerEntries.transactionId, before), eq(schema.ledgerAccounts.code, userCashAccountCode(userId))));
    if (!row) throw new DomainError('VALIDATION', 'Unknown cursor');
    olderThan = row.id;
  }
  const rows = await db
    .select({
      transactionId: schema.ledgerTransactions.id,
      kind: schema.ledgerTransactions.kind,
      description: schema.ledgerTransactions.description,
      metadata: schema.ledgerTransactions.metadata,
      amount: schema.ledgerEntries.amount,
      createdAt: schema.ledgerEntries.createdAt,
    })
    .from(schema.ledgerEntries)
    .innerJoin(schema.ledgerAccounts, eq(schema.ledgerAccounts.id, schema.ledgerEntries.accountId))
    .innerJoin(schema.ledgerTransactions, eq(schema.ledgerTransactions.id, schema.ledgerEntries.transactionId))
    .where(and(eq(schema.ledgerAccounts.code, userCashAccountCode(userId)), olderThan === undefined ? undefined : lt(schema.ledgerEntries.id, olderThan)))
    .orderBy(sql`${schema.ledgerEntries.id} DESC`)
    .limit(limit);
  return rows.map((r) => ({ ...r, amount: -r.amount }));
}

export interface LedgerInvariantReport {
  totalSum: bigint;
  unbalancedTransactions: string[];
  cacheMismatches: Array<{ code: string; cached: bigint; actual: bigint }>;
  overdrawnUsers: string[];
}

export interface LedgerAuditOptions {
  /** Ledger entries read per statement. */
  entryChunk?: number;
  /** Accounts reconciled per pass over the entries (what the audit holds in memory at once). */
  accountChunk?: number;
}

const AUDIT_ENTRY_CHUNK = 200_000;
const AUDIT_ACCOUNT_CHUNK = 100_000;

/**
 * Recompute every invariant from raw entries. Used by tests and an ops health check. Only players'
 * accounts keep a stored balance; a house account's is the sum of its entries (view ledger_balances).
 *
 * Every entry and every player's account is read, in bounded statements: the ledger only grows, and
 * one statement over all of it outgrows the statement timeout (which is per statement). All of them
 * read one snapshot (a REPEATABLE READ, READ ONLY transaction), so postings that commit while the
 * audit runs neither hide a difference nor invent one; it takes no row locks and blocks no writer.
 * Called inside a transaction it runs on that one, under the caller's isolation level (READ COMMITTED
 * there lets a posting committed between two statements show up as a difference).
 * A statement that fails or times out throws: there is no partial report.
 */
export async function checkLedgerInvariants(db: DbOrTx, opts: LedgerAuditOptions = {}): Promise<LedgerInvariantReport> {
  const rt = runtimeOf(db);
  if (rt.inTransaction()) return auditLedger(db, opts);
  return (await rt.sql.begin('ISOLATION LEVEL REPEATABLE READ READ ONLY', async (tx) => {
    // Behind the pooler the timeouts are per transaction (as Runtime sets them for its own).
    const { lockTimeoutMs, statementTimeoutMs } = rt.opts;
    if (lockTimeoutMs || statementTimeoutMs) {
      await tx.unsafe(`SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)`, [`${lockTimeoutMs ?? 0}ms`, `${statementTimeoutMs ?? 0}ms`]);
    }
    const state = { sql: tx, open: true };
    try {
      return await rt.als.run(state, () => auditLedger(db, opts));
    } finally {
      state.open = false;
    }
  })) as LedgerInvariantReport;
}

function chunkSize(given: number | undefined, fallback: number): number {
  const n = given ?? fallback;
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(`ledger audit chunk must be a positive integer, got ${n}`);
  return n;
}

async function auditLedger(db: DbOrTx, opts: LedgerAuditOptions): Promise<LedgerInvariantReport> {
  const entryChunk = chunkSize(opts.entryChunk, AUDIT_ENTRY_CHUNK);
  const accountChunk = chunkSize(opts.accountChunk, AUDIT_ACCOUNT_CHUNK);
  let totalSum = 0n;
  const unbalanced = new Set<string>();
  const cacheMismatches: LedgerInvariantReport['cacheMismatches'] = [];
  const overdrawnUsers: string[] = [];

  // Accounts in id order, `accountChunk` at a time; for each batch, one pass over every entry in id
  // order (the order they sit on disk), `entryChunk` per statement, adding up what each account in
  // the batch received. The first pass also totals the entries and checks each transaction.
  for (let afterAccount: string | null = null, first = true; ; first = false) {
    const accounts: Array<{ id: string; code: string; kind: string; cached: string; stored: boolean }> = await db.execute(sql`
      SELECT id, code, kind, balance::text AS cached, user_id IS NOT NULL AS stored FROM ledger_accounts
      WHERE (user_id IS NOT NULL OR kind = 'user_cash') ${afterAccount === null ? sql`` : sql`AND id > ${afterAccount}::uuid`}
      ORDER BY id LIMIT ${accountChunk}`);
    const lastAccount = accounts.length === accountChunk ? accounts[accounts.length - 1]!.id : null;
    const actual = new Map<string, bigint>();
    for (const a of accounts) if (a.stored) actual.set(a.id, 0n);

    if (first || actual.size > 0) {
      for (let afterEntry: bigint | null = null; ; ) {
        // A transaction that looks wrong within a chunk (its entries may straddle two) is recomputed
        // from all of its entries before it is reported; one whose every part sums to zero with two
        // or more entries is balanced as a whole.
        const rows: Array<{ k: 'total' | 'unbalanced' | 'account'; a: string | null; b: string | null; c: string | null }> = await db.execute(sql`
          WITH chunk AS MATERIALIZED (
            SELECT id, transaction_id, account_id, amount FROM ledger_entries ${afterEntry === null ? sql`` : sql`WHERE id > ${afterEntry}::bigint`} ORDER BY id LIMIT ${entryChunk}
          ), suspect AS (
            SELECT transaction_id FROM chunk WHERE ${first} GROUP BY transaction_id HAVING SUM(amount) <> 0 OR COUNT(*) < 2
          )
          SELECT 'total' AS k, MAX(id)::text AS a, COUNT(*)::text AS b, COALESCE(SUM(amount), 0)::text AS c FROM chunk
          UNION ALL
          SELECT 'unbalanced', s.transaction_id::text, NULL, NULL FROM suspect s
          WHERE (SELECT COALESCE(SUM(e.amount), 0) <> 0 OR COUNT(*) < 2 FROM ledger_entries e WHERE e.transaction_id = s.transaction_id)
          UNION ALL
          SELECT 'account', account_id::text, SUM(amount)::text, NULL FROM chunk
          WHERE true ${afterAccount === null ? sql`` : sql`AND account_id > ${afterAccount}::uuid`} ${lastAccount === null ? sql`` : sql`AND account_id <= ${lastAccount}::uuid`}
          GROUP BY account_id`);
        const total = rows.find((r) => r.k === 'total');
        if (!total || total.b === null || total.c === null) throw new Error('ledger audit: a chunk of entries returned no totals');
        for (const r of rows) {
          if (r.k === 'unbalanced' && r.a !== null) unbalanced.add(r.a);
          if (r.k === 'account' && r.a !== null && r.b !== null) {
            const sum = actual.get(r.a);
            if (sum !== undefined) actual.set(r.a, sum + BigInt(r.b));
          }
        }
        if (first) totalSum += BigInt(total.c);
        if (total.a === null || Number(total.b) < entryChunk) break;
        afterEntry = BigInt(total.a);
      }
    }

    for (const a of accounts) {
      const cached = BigInt(a.cached);
      const sum = actual.get(a.id);
      if (sum !== undefined && sum !== cached) cacheMismatches.push({ code: a.code, cached, actual: sum });
      if (a.kind === 'user_cash' && cached > 0n) overdrawnUsers.push(a.code);
    }
    if (lastAccount === null) break;
    afterAccount = lastAccount;
  }

  return { totalSum, unbalancedTransactions: [...unbalanced], cacheMismatches, overdrawnUsers };
}
