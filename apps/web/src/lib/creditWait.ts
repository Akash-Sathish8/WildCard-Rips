/**
 * After a payment that needs nothing more from the player (Apple Pay / Google Pay authorized, or
 * an earlier try already paid): wait for the deposit's credit. No imports: tested on its own.
 *
 * 'left' and 'slow' both mean the money may still land: the caller hands the deposit to the app's
 * own watch (it outlives the sheet), so the balance updates without a reload. A sheet closed
 * mid-wait used to drop the deposit: the pack still said "Balance too low", inviting a second
 * payment.
 */
export type CreditOutcome = { kind: 'succeeded'; balanceCents: string } | { kind: 'failed' } | { kind: 'left' } | { kind: 'slow' };

export async function waitForCredit(opts: {
  /** Still on screen (the sheet is open). */
  here: () => boolean;
  /** The deposit's status, or null when it couldn't be read just now. */
  status: () => Promise<{ status: string; balanceCents: string } | null>;
  sleep: (ms: number) => Promise<void>;
  attempts?: number;
}): Promise<CreditOutcome> {
  const attempts = opts.attempts ?? 20;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (!opts.here()) return { kind: 'left' };
    if (attempt > 0) await opts.sleep(1000);
    if (!opts.here()) return { kind: 'left' };
    const res = await opts.status();
    if (!res) continue;
    if (res.status === 'succeeded') return { kind: 'succeeded', balanceCents: res.balanceCents };
    if (res.status === 'failed') return { kind: 'failed' };
  }
  return { kind: 'slow' };
}
