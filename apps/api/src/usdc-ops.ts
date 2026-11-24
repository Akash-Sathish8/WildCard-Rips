/**
 * What ops do by hand with USDC transfers the watcher couldn't credit (ops usdc:* commands).
 * Each one changes a transfer only from `unmatched`, so two people (or a retry) can't act twice.
 */
import { and, eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { DomainError, microToCents, settleDeposit, writeAudit, type Actor, type CoreContext, type DepositRow } from '@rip/core';
import { parseTransfer } from './usdc-chain';
import type { SolanaRpc } from './solana-rpc';
import type { UsdcConfig } from './usdc';

type TransferRow = typeof schema.chainTransfers.$inferSelect;

async function unmatchedTransfer(ctx: CoreContext, signature: string): Promise<TransferRow> {
  const [t] = await ctx.db.select().from(schema.chainTransfers).where(eq(schema.chainTransfers.signature, signature));
  if (!t) throw new DomainError('NOT_FOUND', `No recorded transfer ${signature} (the watcher records every transfer; wait for it, or check the signature)`);
  if (t.direction !== 'in') throw new DomainError('INVALID_STATE', `Transfer ${signature} is ${t.direction}, not money in`);
  if (t.status !== 'unmatched') throw new DomainError('INVALID_STATE', `Transfer ${signature} is ${t.status}, not unmatched`);
  return t;
}

/**
 * Credit an unmatched transfer to a player: a USDC deposit for exactly the amount received, settled
 * like any other (it counts as unplayed, and the ledger key is the deposit's).
 */
export async function creditUnmatched(ctx: CoreContext, actor: Actor, signature: string, userId: string, provider = 'usdc'): Promise<DepositRow> {
  const t = await unmatchedTransfer(ctx, signature);
  const cents = microToCents(t.amountMicro);
  if (cents === null || cents <= 0n) throw new DomainError('INVALID_STATE', `${t.amountMicro} base units isn't a whole number of cents; credit it with an adjustment instead`);
  const [user] = await ctx.db.select({ id: schema.users.id, deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, userId));
  if (!user || user.deletedAt) throw new DomainError('NOT_FOUND', 'No such (open) account');
  // The deposit's provider_ref (unique) is the claim: one deposit per transaction, ever. A rerun after
  // a crash finds the deposit it made and finishes it.
  let [dep] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.providerRef, signature));
  if (dep && dep.userId !== userId) throw new DomainError('INVALID_STATE', `Transfer ${signature} is already being credited to another account (deposit ${dep.id})`);
  if (!dep) {
    [dep] = await ctx.db
      .insert(schema.deposits)
      .values({ userId, provider, amountCents: cents, providerRef: signature, idempotencyKey: `manual-usdc:${signature}`, createdAt: ctx.now(), updatedAt: ctx.now() })
      .returning();
  }
  const settled = await settleDeposit(ctx, dep!.id);
  if (settled.status !== 'succeeded') throw new DomainError('INVALID_STATE', `Deposit ${dep!.id} is ${settled.status}: ${settled.failureReason ?? ''}`);
  const marked = await ctx.db
    .update(schema.chainTransfers)
    .set({ status: 'manual_credit', depositId: dep!.id, note: `credited by hand to ${userId}`, updatedAt: ctx.now() })
    .where(and(eq(schema.chainTransfers.signature, signature), eq(schema.chainTransfers.status, 'unmatched')))
    .returning({ id: schema.chainTransfers.id });
  if (marked.length !== 1) throw new DomainError('INVALID_STATE', 'Someone else just handled this transfer (the deposit was credited once; check `ops usdc:list all`)');
  await writeAudit(ctx.db, {
    actor,
    action: 'usdc.manual_credit',
    entityType: 'deposit',
    entityId: dep!.id,
    after: { signature, userId, amountCents: cents },
  });
  return settled;
}

/** Not a player's money (ours, a test, a provider settlement): never credited. */
export async function ignoreUnmatched(ctx: CoreContext, actor: Actor, signature: string, reason: string): Promise<void> {
  await unmatchedTransfer(ctx, signature);
  const rows = await ctx.db
    .update(schema.chainTransfers)
    .set({ status: 'ignored', note: reason.slice(0, 2000), updatedAt: ctx.now() })
    .where(and(eq(schema.chainTransfers.signature, signature), eq(schema.chainTransfers.status, 'unmatched')))
    .returning({ id: schema.chainTransfers.id });
  if (rows.length !== 1) throw new DomainError('INVALID_STATE', 'Someone else just handled this transfer');
  await writeAudit(ctx.db, { actor, action: 'usdc.ignored', entityType: 'chain_transfer', entityId: rows[0]!.id, reason });
}

/**
 * An unmatched transfer was sent back from Altitude: checked on-chain (finalized, out of our account,
 * the same amount) before the transfer is closed as refunded. Returns who received the refund.
 */
export async function markRefunded(
  ctx: CoreContext,
  rpc: SolanaRpc,
  cfg: Pick<UsdcConfig, 'owner' | 'account' | 'mint'>,
  actor: Actor,
  signature: string,
  refundSignature: string,
  opts: { toOtherAddress?: boolean } = {},
): Promise<{ to: string | null }> {
  const t = await unmatchedTransfer(ctx, signature);
  if (t.depositId) throw new DomainError('INVALID_STATE', `Transfer ${signature} belongs to deposit ${t.depositId}; it can't be refunded here`);
  if (refundSignature === signature) throw new DomainError('VALIDATION', 'The refund is a different transaction');
  // One refund transaction closes one transfer, and a withdrawal payout is never a refund.
  const [used] = await ctx.db.select().from(schema.chainTransfers).where(sql`${schema.chainTransfers.note} LIKE ${`refunded in ${refundSignature}%`}`);
  if (used) throw new DomainError('INVALID_STATE', `That refund transaction already closed transfer ${used.signature}`);
  const [asTransfer] = await ctx.db.select().from(schema.chainTransfers).where(eq(schema.chainTransfers.signature, refundSignature));
  if (asTransfer && (asTransfer.status === 'payout' || asTransfer.withdrawalId)) throw new DomainError('INVALID_STATE', 'That transaction paid a withdrawal; it is not a refund');
  const tx = await rpc.transaction(refundSignature);
  if (!tx) throw new DomainError('INVALID_STATE', 'Refund transaction not found at finalized commitment (wrong signature, or not finalized yet)');
  const r = parseTransfer(refundSignature, tx, { account: cfg.account, owner: cfg.owner, mint: cfg.mint });
  if (r.failed) throw new DomainError('INVALID_STATE', 'The refund transaction failed on-chain');
  if (r.direction !== 'out') throw new DomainError('INVALID_STATE', "The refund didn't send USDC out of Wildcard's account");
  if (r.amountMicro !== t.amountMicro) throw new DomainError('INVALID_STATE', `The refund sent ${r.amountMicro} base units; the transfer was ${t.amountMicro}`);
  if (r.counterparty !== t.counterparty && !opts.toOtherAddress) {
    throw new DomainError('INVALID_STATE', `The refund went to ${r.counterparty}, not the sender ${t.counterparty}. If the player gave you that address (Cash App sends from its own wallet), add --to-other-address.`);
  }
  const rows = await ctx.db
    .update(schema.chainTransfers)
    .set({ status: 'refunded', note: `refunded in ${refundSignature} to ${r.counterparty ?? 'unknown'}`, updatedAt: ctx.now() })
    .where(and(eq(schema.chainTransfers.signature, signature), eq(schema.chainTransfers.status, 'unmatched')))
    .returning({ id: schema.chainTransfers.id });
  if (rows.length !== 1) throw new DomainError('INVALID_STATE', 'Someone else just handled this transfer');
  await ctx.db
    .update(schema.chainTransfers)
    .set({ note: `refund of ${signature}`, updatedAt: ctx.now() })
    .where(eq(schema.chainTransfers.signature, refundSignature));
  await writeAudit(ctx.db, { actor, action: 'usdc.refunded', entityType: 'chain_transfer', entityId: rows[0]!.id, after: { refundSignature, to: r.counterparty } });
  return { to: r.counterparty };
}
