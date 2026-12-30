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

/**
 * How a deposit stands for whoever sent this charge: also 'declined', once the server says that very
 * charge was. The latest charge may still be an earlier one (this one's request on its way), and that
 * says nothing about this.
 */
export function depositStands(
  res: { deposit: { status: string }; charge?: { id: string; status: string } | null; balanceCents: string },
  chargeId: string | undefined,
): { status: string; balanceCents: string } {
  const declined = res.deposit.status === 'pending' && chargeId !== undefined && res.charge?.id === chargeId && res.charge.status === 'declined';
  return { status: declined ? 'declined' : res.deposit.status, balanceCents: res.balanceCents };
}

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
    if (res.status === 'failed' || res.status === 'declined') return { kind: 'failed' };
  }
  return { kind: 'slow' };
}

/**
 * The app's own watch on a paid deposit, after the sheet stopped waiting: every 3 s for two
 * minutes, then every 20 s up to 12 minutes. A lost webhook is credited by the server's check
 * within 10 minutes (apps/api deposit-watch); the watch used to stop at two, so a player who came
 * back saw $0.00 and "Balance too low", and paid again.
 */
export const WATCH_DELAYS_MS: readonly number[] = [...Array<number>(40).fill(3_000), ...Array<number>(30).fill(20_000)];

/** How the watch ended: credited, failed, declined (pay again), stopped (another took over, or signed out), or still pending when it ran out. */
export type WatchOutcome = 'credited' | 'failed' | 'declined' | 'stopped' | 'slow';

export async function watchCredit(opts: {
  stopped: () => boolean;
  status: () => Promise<{ status: string; balanceCents: string } | null>;
  sleep: (ms: number) => Promise<void>;
  onCredited: (balanceCents: string) => void;
  /** Default WATCH_DELAYS_MS. Resuming after a reload asks at once first. */
  delays?: readonly number[];
}): Promise<WatchOutcome> {
  for (const ms of opts.delays ?? WATCH_DELAYS_MS) {
    await opts.sleep(ms);
    if (opts.stopped()) return 'stopped';
    const res = await opts.status();
    if (opts.stopped()) return 'stopped';
    if (!res) continue;
    if (res.status === 'succeeded') {
      opts.onCredited(res.balanceCents);
      return 'credited';
    }
    if (res.status === 'failed' || res.status === 'declined') return res.status;
  }
  return 'slow';
}
