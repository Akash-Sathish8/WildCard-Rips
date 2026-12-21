import { describe, expect, it } from 'vitest';
import { chargeMayHaveGoneThrough, isUnknownWalletStatus, mayNeedStep, walletPayState } from '../src/lib/walletPayStatus';

describe('Apple Pay / Google Pay: what Whop’s payment status means', () => {
  it('paid only when Whop says so', () => {
    expect(walletPayState('paid')).toBe('paid');
    expect(walletPayState('succeeded')).toBe('paid');
  });

  it('declined only on a final refusal', () => {
    for (const s of ['failed', 'canceled', 'void', 'uncollectible', 'requires_payment_method']) expect(walletPayState(s)).toBe('declined');
  });

  it('anything not final is in flight, never a decline that invites a second payment', () => {
    for (const s of ['pending', 'processing', 'requires_action', 'open', 'draft', 'unresolved', 'something_new', '', null, undefined]) {
      expect(walletPayState(s)).toBe('in_flight');
    }
  });

  it('flags statuses nobody listed, so ops hear of them', () => {
    expect(isUnknownWalletStatus('something_new')).toBe(true);
    expect(isUnknownWalletStatus('processing')).toBe(false);
    expect(isUnknownWalletStatus('paid')).toBe(false);
    expect(isUnknownWalletStatus('failed')).toBe(false);
  });

  it("hands a step to the bank only when there may be one (not while Whop's just deciding)", () => {
    expect(mayNeedStep('requires_action')).toBe(true);
    expect(mayNeedStep('something_new')).toBe(true);
    expect(mayNeedStep('pending')).toBe(false);
    expect(mayNeedStep('processing')).toBe(false);
    expect(mayNeedStep('paid')).toBe(false);
    expect(mayNeedStep('failed')).toBe(false);
  });
});

describe('the charge request failing', () => {
  it('a clear refusal charged nothing: the player may try again', () => {
    expect(chargeMayHaveGoneThrough(402, 'PAYMENT_DECLINED')).toBe(false);
    expect(chargeMayHaveGoneThrough(409, 'VALIDATION')).toBe(false);
    expect(chargeMayHaveGoneThrough(503, 'BUSY')).toBe(false);
    expect(chargeMayHaveGoneThrough(503, 'MAINTENANCE')).toBe(false);
  });

  it('no answer, our side failing, or an answer we couldn’t read: maybe charged', () => {
    expect(chargeMayHaveGoneThrough(0, 'NETWORK')).toBe(true);
    expect(chargeMayHaveGoneThrough(502, 'PAYMENT_UNCONFIRMED')).toBe(true);
    expect(chargeMayHaveGoneThrough(500, 'INTERNAL')).toBe(true);
    expect(chargeMayHaveGoneThrough(503, 'INTERNAL')).toBe(true);
    expect(chargeMayHaveGoneThrough(200, 'DECODING')).toBe(true);
    expect(chargeMayHaveGoneThrough(null)).toBe(true);
  });
});
