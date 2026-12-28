/**
 * Apple Pay and Google Pay quotes on the web, shared for a moment (M14).
 *
 * The deposit sheet and its wallet button each ask for a quote when the amount changes: two calls
 * to Whop for one price, and Whop allows 600 a minute per operation for the whole business. Here
 * the askers for one player, amount and tax address within SHARE_MS get the same quote, from one
 * call to Whop (the second waits for the first's answer rather than asking again).
 *
 * Only for a moment, shorter than a tap takes: the button prices again right after the wallet sheet
 * is authorised (350 ms on, before the charge is sent), because a quote is used once. That ask must
 * get a new quote, never the one about to be charged, so the share ends well before a person can
 * tap and authorise. The sheet and the button ask within the same few milliseconds, so they still
 * share. A quote sent to be charged is dropped at once, too.
 *
 * When Whop answers 429 nothing more is asked of it for BACKOFF_MS: every asker meanwhile gets that
 * same refusal (the API's "busy", which the web takes quietly: no wallet button, the card checkout
 * alone). whopClient has already told ops of the 429 itself.
 *
 * In this process only: another instance asks Whop itself, which costs a call and nothing else.
 */
import { createHash } from 'node:crypto';
import type { Payer, PaymentsProvider } from '@rip/core';
import { WhopError } from './whop';

export type WalletQuote = Awaited<ReturnType<NonNullable<PaymentsProvider['quoteWallet']>>>;

export const WALLET_QUOTE_SHARE_MS = 1_000;
export const WALLET_QUOTE_BACKOFF_MS = 5_000;
const MAX_SHARED = 2_000;

export function walletQuotes(now: () => number = Date.now) {
  const shared = new Map<string, { at: number; quote: Promise<WalletQuote>; quoteId: string | null }>();
  /** Whop's 429, and until when it stands for every asker. */
  let limited: { until: number; err: WhopError } | null = null;
  const sweep = () => {
    const t = now();
    for (const [key, s] of shared) if (t - s.at >= WALLET_QUOTE_SHARE_MS) shared.delete(key);
    for (const key of shared.keys()) {
      if (shared.size <= MAX_SHARED) break;
      shared.delete(key);
    }
  };
  return {
    /** The quote for this player, amount and tax address: the one just asked for, else a new one from `ask`. */
    quote(p: { userId: string; amount: bigint; payer: Payer }, ask: () => Promise<WalletQuote>): Promise<WalletQuote> {
      const a = p.payer.address;
      const priced = createHash('sha256')
        .update(JSON.stringify([p.payer.firstName, p.payer.lastName, a && [a.line1, a.city, a.region, a.postalCode, a.country]]))
        .digest('base64url');
      const key = `${p.userId}:${p.amount}:${priced}`;
      const t = now();
      const had = shared.get(key);
      if (had && t - had.at < WALLET_QUOTE_SHARE_MS) return had.quote;
      if (limited && t < limited.until) return Promise.reject(limited.err);
      if (shared.size >= MAX_SHARED) sweep();
      const entry: { at: number; quote: Promise<WalletQuote>; quoteId: string | null } = {
        at: t,
        quoteId: null,
        quote: (async () => ask())().then(
          (q) => {
            entry.quoteId = q.quoteId;
            return q;
          },
          (err: unknown) => {
            // A failed ask is never handed to the next asker.
            if (shared.get(key) === entry) shared.delete(key);
            if (err instanceof WhopError && err.status === 429) limited = { until: now() + WALLET_QUOTE_BACKOFF_MS, err };
            throw err;
          },
        ),
      };
      shared.set(key, entry);
      return entry.quote;
    },
    /** This quote was sent to be charged: nobody is handed it again. */
    spent(quoteId: string): void {
      for (const [key, s] of shared) if (s.quoteId === quoteId) shared.delete(key);
    },
  };
}
