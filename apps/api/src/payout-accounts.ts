import { eq } from 'drizzle-orm';
import { schema, type Db } from '@rip/db';
import type { PayoutAccountStore } from './whop';

/** A user's account at the payouts provider, kept on users.payout_provider_account_id. */
export function dbPayoutAccountStore(db: Db): PayoutAccountStore {
  return {
    async get(userId) {
      const [row] = await db.select({ id: schema.users.payoutProviderAccountId }).from(schema.users).where(eq(schema.users.id, userId));
      return row?.id ?? null;
    },
    async set(userId, accountId) {
      await db.update(schema.users).set({ payoutProviderAccountId: accountId }).where(eq(schema.users.id, userId));
    },
  };
}
