import { eq, inArray, sql } from 'drizzle-orm';
import { schema, type DbOrTx, type Tx } from '@rip/db';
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

export async function getUserCashHistory(db: DbOrTx, userId: string, limit = 50): Promise<LedgerHistoryRow[]> {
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
    .where(eq(schema.ledgerAccounts.code, userCashAccountCode(userId)))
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

/**
 * Recompute every invariant from raw entries. Used by tests and an ops health check. Only players'
 * accounts keep a stored balance; a house account's is the sum of its entries (view ledger_balances).
 */
export async function checkLedgerInvariants(db: DbOrTx): Promise<LedgerInvariantReport> {
  const [total] = await db.execute<{ s: string }>(sql`SELECT COALESCE(SUM(amount), 0)::text AS s FROM ledger_entries`);
  const unbalanced = await db.execute<{ id: string }>(
    sql`SELECT transaction_id AS id FROM ledger_entries GROUP BY transaction_id HAVING SUM(amount) <> 0 OR COUNT(*) < 2`,
  );
  const mismatches = await db.execute<{ code: string; cached: string; actual: string }>(sql`
    SELECT a.code, a.balance::text AS cached, COALESCE(SUM(e.amount), 0)::text AS actual
    FROM ledger_accounts a LEFT JOIN ledger_entries e ON e.account_id = a.id
    WHERE a.user_id IS NOT NULL
    GROUP BY a.id HAVING a.balance <> COALESCE(SUM(e.amount), 0)`);
  const overdrawn = await db.execute<{ code: string }>(
    sql`SELECT code FROM ledger_accounts WHERE kind = 'user_cash' AND balance > 0`,
  );
  return {
    totalSum: BigInt(total?.s ?? '0'),
    unbalancedTransactions: unbalanced.map((r) => r.id),
    cacheMismatches: mismatches.map((r) => ({ code: r.code, cached: BigInt(r.cached), actual: BigInt(r.actual) })),
    overdrawnUsers: overdrawn.map((r) => r.code),
  };
}
