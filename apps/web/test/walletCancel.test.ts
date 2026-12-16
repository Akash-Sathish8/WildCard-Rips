import { describe, expect, it } from 'vitest';
import { isWalletCancel } from '../src/lib/walletCancel';

describe('a closed Apple Pay / Google Pay sheet', () => {
  it('is known by Whop’s code, not by words in a message', () => {
    expect(isWalletCancel(Object.assign(new Error('The buyer closed the sheet'), { code: 'payment_request_cancelled' }))).toBe(true);
    expect(isWalletCancel(new DOMException('aborted', 'AbortError'))).toBe(true);
    // A refusal that happens to say "cancel" is a failure: shown and reported.
    expect(isWalletCancel(new Error('Your card was canceled by the issuer'))).toBe(false);
    expect(isWalletCancel(Object.assign(new Error('x'), { code: 'card_canceled' }))).toBe(false);
    expect(isWalletCancel(null)).toBe(false);
  });
});
