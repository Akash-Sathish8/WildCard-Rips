/**
 * Withdrawals paid in USDC. A person sends them from Altitude; the code only checks.
 * - checkPayoutAddress: the address a player saves must be a wallet that can receive USDC.
 * - payWithdrawalBySignature: `ops wd:pay <id> <signature>` marks a USDC withdrawal paid only after
 *   the transaction is finalized and sent exactly the amount to exactly the saved address.
 */
import { eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  DomainError,
  TOKEN_PROGRAM_ID,
  centsToMicro,
  decodeAddress,
  markWithdrawalPaid,
  type Actor,
  type CoreContext,
  type WithdrawalRow,
} from '@rip/core';
import { checkPayout } from './usdc-chain';
import type { SolanaRpc } from './solana-rpc';
import type { UsdcConfig } from './usdc';

const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCSTCSUDNBp';
const SYSTEM_PROGRAM = '11111111111111111111111111111111';

/**
 * Refuses addresses that would lose the money: not an address, ours, the USDC mint or a program,
 * or a token account (USDC sent "to" a token account's address goes to a new account nobody
 * controls). A wallet that doesn't exist on-chain yet is fine: sending creates its USDC account.
 */
export async function checkPayoutAddress(rpc: SolanaRpc, cfg: Pick<UsdcConfig, 'owner' | 'account' | 'mint'>, address: string): Promise<void> {
  const bad = (message: string) => new DomainError('VALIDATION', message, { field: 'address' });
  if (!decodeAddress(address)) throw bad("That isn't a Solana address. Copy it again from your wallet.");
  if ([cfg.owner, cfg.account].includes(address)) throw bad("That's Wildcard's address. Paste your own wallet's address.");
  if ([cfg.mint, TOKEN_PROGRAM_ID, TOKEN_2022, ASSOCIATED_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM].includes(address)) throw bad("That isn't a wallet address. Paste your own wallet's address.");
  let info: { owner: string; executable: boolean } | null;
  try {
    info = await rpc.accountOwner(address);
  } catch {
    throw new DomainError('INTERNAL', "We couldn't check that address right now. Try again in a minute.");
  }
  if (!info) return;
  if (info.executable) throw bad("That's a program, not a wallet. Paste your own wallet's address.");
  if (info.owner === TOKEN_PROGRAM_ID || info.owner === TOKEN_2022) {
    throw bad("That's a token account address. Paste your wallet's main address (the one your wallet shows for receiving).");
  }
}

/** Ops: a USDC withdrawal was sent; record it if the chain agrees. Returns the paid withdrawal. */
export async function payWithdrawalBySignature(
  ctx: CoreContext,
  rpc: SolanaRpc,
  cfg: Pick<UsdcConfig, 'owner' | 'account' | 'mint'>,
  actor: Actor,
  withdrawalId: string,
  signature: string,
): Promise<WithdrawalRow> {
  const [w] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, withdrawalId));
  if (!w) throw new DomainError('NOT_FOUND', 'Withdrawal not found');
  if (w.payoutMethod !== 'usdc_solana' || !w.payoutAddress) throw new DomainError('INVALID_STATE', 'This withdrawal is a bank transfer: record its bank reference instead.');
  if (w.status !== 'requested') throw new DomainError('INVALID_STATE', `Withdrawal is ${w.status}`);
  const [linked] = await ctx.db.select().from(schema.chainTransfers).where(eq(schema.chainTransfers.signature, signature));
  if (linked?.withdrawalId && linked.withdrawalId !== w.id) throw new DomainError('INVALID_STATE', `That transaction already paid withdrawal ${linked.withdrawalId}`);
  const [used] = await ctx.db.select({ id: schema.withdrawals.id }).from(schema.withdrawals).where(eq(schema.withdrawals.reference, signature));
  if (used && used.id !== w.id) throw new DomainError('INVALID_STATE', `That transaction already paid withdrawal ${used.id}`);

  const tx = await rpc.transaction(signature);
  const check = checkPayout(signature, tx, { account: cfg.account, owner: cfg.owner, mint: cfg.mint }, { to: w.payoutAddress, amountMicro: centsToMicro(w.amountCents) });
  if (!check.ok) throw new DomainError('INVALID_STATE', `Not marked paid: ${check.reason}`);

  const paid = await markWithdrawalPaid(ctx, actor, w.id, signature);
  // Link the transfer for reconciliation (the watcher may or may not have recorded it yet).
  const t = check.transfer;
  await ctx.db
    .insert(schema.chainTransfers)
    .values({
      signature,
      account: cfg.account,
      slot: t.slot,
      blockTime: t.blockTime,
      direction: t.direction,
      amountMicro: t.amountMicro,
      counterparty: t.counterparty,
      counterpartyTokenAccount: t.counterpartyTokenAccount,
      status: 'payout',
      withdrawalId: w.id,
      note: null,
      raw: tx as unknown as Record<string, unknown>,
      createdAt: ctx.now(),
      updatedAt: ctx.now(),
    })
    .onConflictDoUpdate({
      target: schema.chainTransfers.signature,
      set: { status: 'payout', withdrawalId: w.id, updatedAt: ctx.now() },
      // Only an outgoing transfer of ours (or one still being read) can become this payout.
      setWhere: sql`${schema.chainTransfers.status} IN ('received', 'outgoing') AND ${schema.chainTransfers.withdrawalId} IS NULL`,
    });
  return paid;
}
