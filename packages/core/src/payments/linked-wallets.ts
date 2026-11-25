/**
 * Linked wallets: a player proves they hold a Solana wallet by signing a message with it, once.
 * After that, USDC sent from that wallet to Wildcard's account is credited to them whatever the
 * amount: no "send exactly 50.37".
 *
 * Why a signature: the watcher sees who sent a transfer (the owner of the sending token account).
 * Cash App and exchanges send from shared wallets, so tying a sending address to a player is only
 * safe when the player proves they control its key. Those services can't sign, so their shared
 * addresses can never be linked; their users keep the exact-amount deposit.
 *
 * The flow works without the player's session on the signing page (a wallet app's in-app browser,
 * opened from the iOS app): the signed-in app asks for a single-use code (`startWalletLink`), the
 * page names the wallet and gets the exact message to sign (`walletLinkChallenge`), and returns the
 * signature (`completeWalletLink`). The code is only good for 15 minutes, once.
 */
import { createHash, randomBytes } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519.js';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { schema } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { decodeAddress, isOnCurve } from './solana';

export const WALLET_LINK_TTL_MS = 15 * 60_000;

export type LinkedWallet = typeof schema.linkedWallets.$inferSelect;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** The message a wallet signs. Plain text, so the wallet shows the player what they're agreeing to. */
export function walletLinkMessage(p: { site: string; address: string; nonce: string; issuedAt: Date }): string {
  return [
    'Link this wallet to Wildcard',
    '',
    'USDC you send from this wallet to Wildcard will be added to your Wildcard balance.',
    '',
    `Wallet: ${p.address}`,
    `Site: ${p.site}`,
    `Code: ${p.nonce}`,
    `Issued: ${p.issuedAt.toISOString()}`,
  ].join('\n');
}

/** Step 1 (signed in): a single-use code for linking a wallet to this player. */
export async function startWalletLink(ctx: CoreContext, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(ctx.now().getTime() + WALLET_LINK_TTL_MS);
  await ctx.db.insert(schema.walletLinkRequests).values({ userId, tokenHash: hashToken(token), expiresAt, createdAt: ctx.now() });
  return { token, expiresAt };
}

async function openRequest(ctx: CoreContext, token: string) {
  const [req] = await ctx.db
    .select()
    .from(schema.walletLinkRequests)
    .where(and(eq(schema.walletLinkRequests.tokenHash, hashToken(token)), isNull(schema.walletLinkRequests.usedAt), gt(schema.walletLinkRequests.expiresAt, ctx.now())));
  if (!req) throw new DomainError('INVALID_STATE', 'This link has expired. Start again from Add funds in Wildcard.');
  return req;
}

/**
 * Wallets that can never be linked: Wildcard's own account and senders the watcher ignores. Their
 * keys aren't a player's, whatever a signature says.
 */
export interface WalletLinkRules {
  site: string;
  refuse: Set<string>;
}

/** Step 2: the page names the wallet; returns the exact message the wallet must sign. */
export async function walletLinkChallenge(ctx: CoreContext, rules: WalletLinkRules, token: string, address: string): Promise<{ message: string }> {
  const req = await openRequest(ctx, token);
  const bytes = decodeAddress(address);
  if (!bytes) throw new DomainError('VALIDATION', "That isn't a Solana address");
  // A wallet someone holds is a key on the curve. Program-derived addresses (vaults, Squads) can't
  // sign a message, and their transfers need another check.
  if (!isOnCurve(bytes)) throw new DomainError('VALIDATION', "This wallet can't sign messages, so it can't be linked. Send the exact amount instead.");
  if (rules.refuse.has(address)) throw new DomainError('VALIDATION', "This wallet can't be linked");
  const [taken] = await ctx.db.select().from(schema.linkedWallets).where(eq(schema.linkedWallets.address, address));
  if (taken && taken.userId !== req.userId) throw new DomainError('INVALID_STATE', 'This wallet is linked to another Wildcard account');
  const message = walletLinkMessage({ site: rules.site, address, nonce: randomBytes(9).toString('base64url'), issuedAt: ctx.now() });
  await ctx.db.update(schema.walletLinkRequests).set({ address, message }).where(eq(schema.walletLinkRequests.id, req.id));
  return { message };
}

/** Step 3: the wallet's signature of that message. Links the wallet (once; again is a no-op). */
export async function completeWalletLink(ctx: CoreContext, rules: WalletLinkRules, token: string, signatureBase64: string): Promise<LinkedWallet> {
  const req = await openRequest(ctx, token);
  if (!req.address || !req.message) throw new DomainError('INVALID_STATE', 'Choose the wallet first');
  const pub = decodeAddress(req.address)!;
  let sig: Uint8Array;
  try {
    sig = Uint8Array.from(Buffer.from(signatureBase64, 'base64'));
  } catch {
    throw new DomainError('VALIDATION', 'Bad signature');
  }
  let ok = false;
  try {
    ok = sig.length === 64 && ed25519.verify(sig, new TextEncoder().encode(req.message), pub);
  } catch {
    ok = false;
  }
  if (!ok) throw new DomainError('VALIDATION', "The wallet's signature doesn't match. Try again.");
  if (rules.refuse.has(req.address)) throw new DomainError('VALIDATION', "This wallet can't be linked");

  return inTransaction(ctx.db, async (tx) => {
    const used = await tx
      .update(schema.walletLinkRequests)
      .set({ usedAt: ctx.now() })
      .where(and(eq(schema.walletLinkRequests.id, req.id), isNull(schema.walletLinkRequests.usedAt)))
      .returning({ id: schema.walletLinkRequests.id });
    if (used.length !== 1) throw new DomainError('INVALID_STATE', 'This link was already used. Start again from Add funds in Wildcard.');
    const [owner] = await tx.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, req.userId));
    if (!owner || owner.deletedAt) throw new DomainError('NOT_FOUND', 'No such account');
    const [existing] = await tx.select().from(schema.linkedWallets).where(eq(schema.linkedWallets.address, req.address!));
    if (existing) {
      if (existing.userId !== req.userId) throw new DomainError('INVALID_STATE', 'This wallet is linked to another Wildcard account');
      return existing;
    }
    const [row] = await tx
      .insert(schema.linkedWallets)
      .values({ userId: req.userId, address: req.address!, message: req.message!, signature: signatureBase64, createdAt: ctx.now() })
      .returning();
    await writeAudit(tx, { actor: { type: 'user', userId: req.userId }, action: 'wallet.linked', entityType: 'linked_wallet', entityId: row!.id, after: { address: row!.address } });
    return row!;
  });
}

export async function listLinkedWallets(ctx: CoreContext, userId: string): Promise<LinkedWallet[]> {
  return ctx.db.select().from(schema.linkedWallets).where(eq(schema.linkedWallets.userId, userId)).orderBy(schema.linkedWallets.createdAt);
}

export async function unlinkWallet(ctx: CoreContext, userId: string, address: string): Promise<void> {
  const rows = await ctx.db
    .delete(schema.linkedWallets)
    .where(and(eq(schema.linkedWallets.userId, userId), eq(schema.linkedWallets.address, address)))
    .returning({ id: schema.linkedWallets.id });
  if (rows.length !== 1) throw new DomainError('NOT_FOUND', "That wallet isn't linked to your account");
  await writeAudit(ctx.db, { actor: { type: 'user', userId }, action: 'wallet.unlinked', entityType: 'linked_wallet', entityId: rows[0]!.id, before: { address } });
}

/** Who a sending wallet is linked to, if anyone. */
export async function linkedWalletOwner(ctx: CoreContext, address: string): Promise<LinkedWallet | null> {
  const [row] = await ctx.db.select().from(schema.linkedWallets).where(eq(schema.linkedWallets.address, address));
  return row ?? null;
}
