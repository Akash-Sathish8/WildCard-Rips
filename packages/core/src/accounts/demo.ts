/**
 * Demo accounts (apps/api/src/demo.ts): play money from `system:demo_funding`, nothing can leave.
 * Core only needs to recognise one: they may open every category (closed and flag-hidden ones
 * too), and their ledger entries carry `demo: true` so a report on the books can leave them out.
 */
import { and, eq } from 'drizzle-orm';
import { schema, type DbOrTx } from '@rip/db';

/** The per-user flag (feature_flag_users) that makes an account a demo account. */
export const DEMO_ACCOUNT_FLAG = 'demo_account';

export async function isDemoAccount(db: DbOrTx, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ enabled: schema.featureFlagUsers.enabled })
    .from(schema.featureFlagUsers)
    .where(and(eq(schema.featureFlagUsers.flag, DEMO_ACCOUNT_FLAG), eq(schema.featureFlagUsers.userId, userId)));
  return row?.enabled === true;
}

/** Metadata to spread into a ledger transaction: `{ demo: true }` for a demo account, else nothing. */
export const demoTag = (demo: boolean | undefined): { demo?: true } => (demo ? { demo: true } : {});
