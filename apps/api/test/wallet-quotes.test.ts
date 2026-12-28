/** The shared Apple Pay / Google Pay quotes on their own (M14): who shares, for how long, and what a refusal does. */
import { describe, expect, it } from 'vitest';
import type { Payer } from '@rip/core';
import { WALLET_QUOTE_BACKOFF_MS, WALLET_QUOTE_SHARE_MS, walletQuotes, type WalletQuote } from '../src/wallet-quotes';
import { WhopError } from '../src/whop';

const payer: Payer = { email: 'a@test.local', firstName: 'Test', lastName: 'User', address: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' } } as Payer;
const sheet = { accountId: 'biz_ours', environment: 'sandbox' as const };

function setup() {
  let t = 1_000_000;
  let n = 0;
  const quotes = walletQuotes(() => t);
  const ask = async (): Promise<WalletQuote> => ({ quoteId: `pq_${++n}`, totalCents: 2681n as WalletQuote['totalCents'], sheet });
  return { quotes, ask, asked: () => n, tick: (ms: number) => void (t += ms) };
}
const who = { userId: 'u1', amount: 2500n, payer };

describe('shared wallet quotes', () => {
  it('askers at once, and within the share window, get one quote from one ask', async () => {
    const { quotes, ask, asked, tick } = setup();
    const got = await Promise.all([quotes.quote(who, ask), quotes.quote(who, ask), quotes.quote(who, ask)]);
    expect(got.map((q) => q.quoteId)).toEqual(['pq_1', 'pq_1', 'pq_1']);
    tick(WALLET_QUOTE_SHARE_MS - 1);
    expect((await quotes.quote(who, ask)).quoteId).toBe('pq_1');
    tick(1);
    expect((await quotes.quote(who, ask)).quoteId).toBe('pq_2');
    expect(asked()).toBe(2);
  });

  it('another player, amount or address never shares', async () => {
    const { quotes, ask } = setup();
    const ids = await Promise.all([
      quotes.quote(who, ask),
      quotes.quote({ ...who, userId: 'u2' }, ask),
      quotes.quote({ ...who, amount: 2501n }, ask),
      quotes.quote({ ...who, payer: { ...payer, address: { ...payer.address!, postalCode: '27516' } } }, ask),
    ]);
    expect(new Set(ids.map((q) => q.quoteId)).size).toBe(4);
  });

  it('a spent quote is not handed out again', async () => {
    const { quotes, ask } = setup();
    expect((await quotes.quote(who, ask)).quoteId).toBe('pq_1');
    quotes.spent('pq_1');
    expect((await quotes.quote(who, ask)).quoteId).toBe('pq_2');
  });

  it('an ask after the share window, before the first quote is spent, gets its own quote', async () => {
    const { quotes, ask, tick } = setup();
    expect((await quotes.quote(who, ask)).quoteId).toBe('pq_1');
    tick(WALLET_QUOTE_SHARE_MS + 350);
    expect((await quotes.quote(who, ask)).quoteId).toBe('pq_2');
    quotes.spent('pq_1');
    expect((await quotes.quote(who, ask)).quoteId).toBe('pq_2');
  });

  it('a failed ask reaches everyone waiting on it and is not kept', async () => {
    const { quotes, ask } = setup();
    const down = () => Promise.reject(new WhopError(500, { error: { message: 'Something went wrong' } }));
    const both = await Promise.allSettled([quotes.quote(who, down), quotes.quote(who, down)]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect((await quotes.quote(who, ask)).quoteId).toBe('pq_1');
  });

  it("Whop's 429 stops every ask for the pause, with the same refusal, then asking starts again", async () => {
    const { quotes, ask, asked, tick } = setup();
    const limited = new WhopError(429, { error: { type: 'rate_limit', message: 'Too many requests' } });
    await expect(quotes.quote(who, () => Promise.reject(limited))).rejects.toBe(limited);
    tick(WALLET_QUOTE_BACKOFF_MS - 1);
    await expect(quotes.quote({ ...who, userId: 'u2', amount: 9900n }, ask)).rejects.toBe(limited);
    expect(asked()).toBe(0);
    tick(1);
    expect((await quotes.quote(who, ask)).quoteId).toBe('pq_1');
  });
});
