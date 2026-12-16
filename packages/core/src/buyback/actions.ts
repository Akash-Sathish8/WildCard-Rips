import { and, eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { isDemoAccount } from '../accounts/demo';
import type { BuybackPolicy } from '../categories/plugin';
import { assertRegionAllows, type GeoContext } from '../compliance/regions';
import { inTransaction, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { withIdempotency } from '../idempotency';
import { lockUserCash } from '../ledger/ledger';
import { postBuyback } from '../ledger/operations';
import type { Cents } from '../money';
import { buybackOfferAt } from './policy';

export interface SellBackInput {
  userId: string;
  pullId: string;
  idempotencyKey: string;
  geo: GeoContext;
  /** The offer the user accepted. If the live offer is lower (window rolled over), refuse. */
  expectedOfferCents?: Cents;
}

/**
 * Sell a pulled item back to the platform at the current decayed offer.
 * Lock order: user cash row -> pull row -> item row -> system ledger rows.
 * The item re-enters inventory with the buyback price as its new cost basis,
 * matching the inventory debit on the ledger.
 */
/** How long after an offer changes a sale at the offer the player saw is still honoured. */
export const SELL_GRACE_MS = 15_000;

export async function sellBack(ctx: CoreContext, input: SellBackInput): Promise<{ pullId: string; soldForCents: string; replayed: boolean }> {
  const [meta] = await ctx.db
    .select({ categoryId: schema.items.categoryId })
    .from(schema.pulls)
    .innerJoin(schema.items, eq(schema.items.id, schema.pulls.itemId))
    .where(and(eq(schema.pulls.id, input.pullId), eq(schema.pulls.userId, input.userId)));
  if (!meta) throw new DomainError('NOT_FOUND', 'Pull not found');
  await assertRegionAllows(ctx, input.geo, { feature: 'buyback', categoryId: meta.categoryId, userId: input.userId });

  const { result, replayed } = await inTransaction(ctx.db, (tx) =>
    withIdempotency(
      tx,
      {
        principal: `user:${input.userId}`,
        scope: 'pulls.sell',
        key: input.idempotencyKey,
        request: { pullId: input.pullId, expectedOfferCents: input.expectedOfferCents },
      },
      async () => {
        const now = ctx.now();
        await lockUserCash(tx, input.userId);
        const [pull] = await tx
          .select()
          .from(schema.pulls)
          .where(and(eq(schema.pulls.id, input.pullId), eq(schema.pulls.userId, input.userId)))
          .for('update');
        if (!pull) throw new DomainError('NOT_FOUND', 'Pull not found');
        if (pull.status !== 'revealed' && pull.status !== 'vaulted') {
          throw new DomainError('INVALID_STATE', `This item can't be sold back (it is ${pull.status})`, { status: pull.status });
        }
        let offer = buybackOfferAt(pull.buybackPolicy as BuybackPolicy, pull.fmvAtRevealCents, pull.createdAt, now);
        // The player accepted an offer they saw. Waiting for a connection, the app's busy-retries,
        // a cold start or a deploy all happen after the tap: an offer that was live up to
        // SELL_GRACE_MS ago is still honoured, so a tap at 1:55 isn't refused at 2:03.
        if (input.expectedOfferCents !== undefined && offer.cents < input.expectedOfferCents) {
          const atTap = buybackOfferAt(pull.buybackPolicy as BuybackPolicy, pull.fmvAtRevealCents, pull.createdAt, new Date(now.getTime() - SELL_GRACE_MS));
          if (atTap.cents >= input.expectedOfferCents) offer = atTap;
        }
        if (input.expectedOfferCents !== undefined && offer.cents < input.expectedOfferCents) {
          throw new DomainError('PRICE_CHANGED', 'The sell-back offer changed', {
            offerCents: offer.cents.toString(),
            bps: offer.bps,
          });
        }
        if (offer.cents <= 0n) throw new DomainError('INVALID_STATE', 'There is no sell-back value for this item');

        const [item] = await tx.select().from(schema.items).where(eq(schema.items.id, pull.itemId)).for('update');
        if (!item || item.status !== 'owned' || item.ownerUserId !== input.userId) {
          throw new Error(`integrity: item ${pull.itemId} is not owned by the seller`);
        }

        await postBuyback(tx, { pullId: pull.id, userId: input.userId, itemId: item.id, amount: offer.cents, demo: await isDemoAccount(tx, input.userId) });
        await tx
          .update(schema.items)
          .set({ status: 'available', ownerUserId: null, costBasisCents: offer.cents, updatedAt: now })
          .where(eq(schema.items.id, item.id));
        await tx
          .update(schema.pulls)
          .set({ status: 'sold', soldForCents: offer.cents, soldAt: now, decidedAt: pull.decidedAt ?? now })
          .where(eq(schema.pulls.id, pull.id));
        return { pullId: pull.id, soldForCents: offer.cents.toString() };
      },
    ),
  );
  return { ...result, replayed };
}

/** Keep a revealed item in the vault. Idempotent: vaulting a vaulted pull is a no-op. */
export async function vaultPull(ctx: CoreContext, userId: string, pullId: string): Promise<void> {
  await inTransaction(ctx.db, async (tx) => {
    const [pull] = await tx
      .select()
      .from(schema.pulls)
      .where(and(eq(schema.pulls.id, pullId), eq(schema.pulls.userId, userId)))
      .for('update');
    if (!pull) throw new DomainError('NOT_FOUND', 'Pull not found');
    if (pull.status === 'vaulted') return;
    if (pull.status !== 'revealed') {
      throw new DomainError('INVALID_STATE', `This item can't be vaulted (it is ${pull.status})`, { status: pull.status });
    }
    await tx.update(schema.pulls).set({ status: 'vaulted', decidedAt: ctx.now() }).where(eq(schema.pulls.id, pullId));
  });
}
