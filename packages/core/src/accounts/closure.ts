import { and, eq, inArray } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { lockUserCash } from '../ledger/ledger';
import { postBalanceForfeited } from '../ledger/operations';
import type { Cents } from '../money';

export interface ForfeitedHoldings {
  cents: Cents;
  items: number;
}

/**
 * Account deletion: the user gives up what they hold with us. Their cash balance
 * becomes platform revenue, and bottles still in the vault go back to inventory.
 * Lock order matches sell-back: user cash row -> pull rows -> item rows -> system rows.
 *
 * A forfeited bottle is a buyback at zero: the pull is closed as `sold` for 0 and the
 * item re-enters inventory with a zero cost basis, which posts nothing to the ledger.
 * Bottles already on their way to the user (`ship_requested`, `shipped`) are untouched.
 */
export async function forfeitHoldings(tx: Tx, userId: string, now: Date): Promise<ForfeitedHoldings> {
  const { available } = await lockUserCash(tx, userId);
  if (available > 0n) await postBalanceForfeited(tx, { userId, amount: available });

  const pulls = await tx
    .select({ id: schema.pulls.id, itemId: schema.pulls.itemId, decidedAt: schema.pulls.decidedAt })
    .from(schema.pulls)
    .where(and(eq(schema.pulls.userId, userId), inArray(schema.pulls.status, ['revealed', 'vaulted'])))
    .orderBy(schema.pulls.id)
    .for('update');
  if (pulls.length > 0) {
    const itemIds = pulls.map((p) => p.itemId);
    await tx.select({ id: schema.items.id }).from(schema.items).where(inArray(schema.items.id, itemIds)).orderBy(schema.items.id).for('update');
    await tx
      .update(schema.items)
      .set({ status: 'available', ownerUserId: null, costBasisCents: 0n, updatedAt: now })
      .where(and(inArray(schema.items.id, itemIds), eq(schema.items.ownerUserId, userId), eq(schema.items.status, 'owned')));
    for (const pull of pulls) {
      await tx
        .update(schema.pulls)
        .set({ status: 'sold', soldForCents: 0n, soldAt: now, decidedAt: pull.decidedAt ?? now })
        .where(eq(schema.pulls.id, pull.id));
    }
  }
  return { cents: available, items: pulls.length };
}
