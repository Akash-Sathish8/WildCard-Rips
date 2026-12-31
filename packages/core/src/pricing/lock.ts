import { AsyncLocalStorage } from 'node:async_hooks';
import { runtimeOf } from '@rip/db';
import type { CoreContext } from '../context';

/** How long a price command waits for the one before it. */
export const PRICE_LOCK = { waitMs: 20_000 };

export class PricesBusy extends Error {
  constructor() {
    super('Another price command is running. Nothing was changed: try again in a minute.');
  }
}

const holding = new AsyncLocalStorage<{ db: CoreContext['db']; open: boolean }>();

/**
 * One price command at a time, on every server: from its first read to its last write, no other changes
 * prices or re-solves packs, so what it previewed is what it applies. A command that calls another keeps
 * the lock it has. If the lock is lost (its connection dropped), the next write fails (LockLost).
 */
export async function withPriceLock<T>(ctx: CoreContext, fn: () => Promise<T>, waitMs = PRICE_LOCK.waitMs): Promise<T> {
  const mine = holding.getStore();
  if (mine?.open && mine.db === ctx.db) return fn();
  const got = await runtimeOf(ctx.db).withLock('prices', waitMs, async () => {
    const store = { db: ctx.db, open: true };
    try {
      return { value: await holding.run(store, fn) };
    } finally {
      store.open = false;
    }
  });
  if (!got) throw new PricesBusy();
  return got.value;
}
