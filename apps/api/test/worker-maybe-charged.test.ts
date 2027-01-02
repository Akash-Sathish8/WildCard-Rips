import { expect, it } from 'vitest';
import { mayHaveCharged, UNCONFIRMED } from '../deploy/src/maybe-charged';
import { chargeMayHaveGoneThrough } from '../../web/src/lib/walletPayStatus';

it('a wallet charge whose connection was lost is "couldn\'t confirm", and the app then offers no second payment', () => {
  expect(mayHaveCharged('POST', '/wallet/deposits/0b6f/apple-pay')).toBe(true);
  expect(chargeMayHaveGoneThrough(502, UNCONFIRMED.code)).toBe(true);
  // What it answered before read as "nothing was charged".
  expect(chargeMayHaveGoneThrough(503, 'BUSY')).toBe(false);
});

it('everything else that charges nothing stays BUSY', () => {
  for (const [method, path] of [['GET', '/wallet/deposits/0b6f'], ['POST', '/wallet/deposits/0b6f/apple-pay/quote'], ['POST', '/wallet/deposit'], ['GET', '/wallet/deposits/0b6f/apple-pay'], ['POST', '/wallet/withdrawals']] as const)
    expect(mayHaveCharged(method, path), `${method} ${path}`).toBe(false);
});
