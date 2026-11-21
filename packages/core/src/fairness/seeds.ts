import { and, eq, sql } from 'drizzle-orm';
import { schema, type DbOrTx, type Tx } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { decryptSecret, encryptSecret } from './crypto';
import { generateClientSeed, generateServerSeed, hashServerSeed, isValidClientSeed } from './fairness';

type SeedRow = typeof schema.fairnessSeeds.$inferSelect;

export interface PublicSeedState {
  seedId: string;
  serverSeedHash: string;
  clientSeed: string;
  nextNonce: number;
}

function toPublic(row: SeedRow): PublicSeedState {
  return { seedId: row.id, serverSeedHash: row.serverSeedHash, clientSeed: row.clientSeed, nextNonce: row.nextNonce };
}

async function insertSeed(db: DbOrTx, key: Buffer, userId: string, clientSeed: string): Promise<SeedRow> {
  const serverSeed = generateServerSeed();
  const inserted = await db
    .insert(schema.fairnessSeeds)
    .values({
      userId,
      serverSeedEnc: encryptSecret(serverSeed, key),
      serverSeedHash: hashServerSeed(serverSeed),
      clientSeed,
    })
    .onConflictDoNothing()
    .returning();
  if (inserted[0]) return inserted[0];
  // A concurrent request created the active seed first.
  const [row] = await db
    .select()
    .from(schema.fairnessSeeds)
    .where(and(eq(schema.fairnessSeeds.userId, userId), eq(schema.fairnessSeeds.status, 'active')));
  if (!row) throw new Error('active seed missing after conflict');
  return row;
}

/** The user's active seed pair, created on first use. */
export async function getActiveSeed(ctx: CoreContext, userId: string): Promise<PublicSeedState> {
  const [row] = await ctx.db
    .select()
    .from(schema.fairnessSeeds)
    .where(and(eq(schema.fairnessSeeds.userId, userId), eq(schema.fairnessSeeds.status, 'active')));
  return toPublic(row ?? (await insertSeed(ctx.db, ctx.seedKey, userId, generateClientSeed())));
}

/**
 * Lock the active seed and consume one nonce. Returns the decrypted server seed
 * for the draw. Must be called inside the purchase transaction.
 */
export async function claimNonce(
  tx: Tx,
  key: Buffer,
  userId: string,
): Promise<{ seed: SeedRow; serverSeed: string; nonce: number }> {
  let rows = await tx.execute<{ id: string }>(
    sql`SELECT id FROM fairness_seeds WHERE user_id = ${userId} AND status = 'active' FOR UPDATE`,
  );
  if (rows.length === 0) {
    await insertSeed(tx, key, userId, generateClientSeed());
    rows = await tx.execute<{ id: string }>(
      sql`SELECT id FROM fairness_seeds WHERE user_id = ${userId} AND status = 'active' FOR UPDATE`,
    );
  }
  const id = rows[0]!.id;
  const [seed] = await tx
    .update(schema.fairnessSeeds)
    .set({ nextNonce: sql`${schema.fairnessSeeds.nextNonce} + 1` })
    .where(eq(schema.fairnessSeeds.id, id))
    .returning();
  if (!seed) throw new Error('seed vanished');
  return { seed, serverSeed: decryptSecret(seed.serverSeedEnc, key), nonce: seed.nextNonce - 1 };
}

/**
 * Lock the user's active seed row. Under READ COMMITTED, a statement that waited on the lock while
 * another rotate committed skips the now-revealed row and can't see the new active one (it was
 * inserted after the statement's snapshot), so look once more in a fresh statement.
 * `undefined` means the active seed changed under us: `rotated` is true then.
 */
async function lockActiveSeed(tx: Tx, userId: string): Promise<{ row: SeedRow; rotated: boolean } | undefined> {
  const select = () =>
    tx
      .select()
      .from(schema.fairnessSeeds)
      .where(and(eq(schema.fairnessSeeds.userId, userId), eq(schema.fairnessSeeds.status, 'active')))
      .for('update');
  const [row] = await select();
  if (row) return { row, rotated: false };
  const [again] = await select();
  return again ? { row: again, rotated: true } : undefined;
}

/** Change the client seed on the active pair. Future pulls use it; nonces keep counting. */
export async function setClientSeed(ctx: CoreContext, userId: string, clientSeed: string): Promise<PublicSeedState> {
  if (!isValidClientSeed(clientSeed)) {
    throw new DomainError('VALIDATION', 'Client seed must be 1-64 characters of A-Z, a-z, 0-9, _ or -');
  }
  await getActiveSeed(ctx, userId);
  return inTransaction(ctx.db, async (tx) => {
    // A rotate that committed while we waited: set the seed on the pair that replaced it.
    const before = (await lockActiveSeed(tx, userId))?.row;
    if (!before) throw new DomainError('INVALID_STATE', 'Your seed just changed. Refresh and try again.');
    const [after] = await tx
      .update(schema.fairnessSeeds)
      .set({ clientSeed })
      .where(eq(schema.fairnessSeeds.id, before.id))
      .returning();
    await writeAudit(tx, {
      actor: { type: 'user', userId },
      action: 'fairness.client_seed_changed',
      entityType: 'fairness_seed',
      entityId: before.id,
      before: { clientSeed: before.clientSeed },
      after: { clientSeed },
    });
    return toPublic(after!);
  });
}

export interface RotationResult {
  revealed: {
    seedId: string;
    serverSeed: string;
    serverSeedHash: string;
    clientSeed: string;
    noncesUsed: number;
  };
  next: PublicSeedState;
}

/**
 * Reveal the active server seed and start a new pair with a fresh random client seed. Carrying the
 * old client seed over would let anyone who knows the next server seed work out the next pull in
 * advance; the player can still set their own seed on the new pair.
 */
export async function rotateSeed(ctx: CoreContext, userId: string): Promise<RotationResult> {
  await getActiveSeed(ctx, userId);
  return inTransaction(ctx.db, async (tx) => {
    // Two rotates at once (two tabs or devices): the first reveals the seed, the second is told so
    // instead of revealing the brand-new one or failing with a 500.
    const locked = await lockActiveSeed(tx, userId);
    if (!locked || locked.rotated) throw new DomainError('INVALID_STATE', 'Your seed was just rotated somewhere else. Refresh to see it.');
    const old = locked.row;
    const serverSeed = decryptSecret(old.serverSeedEnc, ctx.seedKey);
    await tx
      .update(schema.fairnessSeeds)
      .set({ status: 'revealed', serverSeedRevealed: serverSeed, revealedAt: ctx.now() })
      .where(eq(schema.fairnessSeeds.id, old.id));
    const next = await insertSeed(tx, ctx.seedKey, userId, generateClientSeed());
    await writeAudit(tx, {
      actor: { type: 'user', userId },
      action: 'fairness.seed_rotated',
      entityType: 'fairness_seed',
      entityId: old.id,
      after: { revealedHash: old.serverSeedHash, nextHash: next.serverSeedHash, noncesUsed: old.nextNonce },
    });
    return {
      revealed: {
        seedId: old.id,
        serverSeed,
        serverSeedHash: old.serverSeedHash,
        clientSeed: old.clientSeed,
        noncesUsed: old.nextNonce,
      },
      next: toPublic(next),
    };
  });
}

/** Revealed seed for a pull's seed id, or null while the seed is still active. */
export async function getRevealedSeed(db: DbOrTx, seedId: string): Promise<string | null> {
  const [row] = await db
    .select({ s: schema.fairnessSeeds.serverSeedRevealed })
    .from(schema.fairnessSeeds)
    .where(eq(schema.fairnessSeeds.id, seedId));
  return row?.s ?? null;
}
