import { describe, expect, it } from 'vitest';
import { deleteAccountMessage, deletionBlocker } from './copy';

const BOTTLE = { one: 'bottle', many: 'bottles' };

describe('deleteAccountMessage (DeleteAccountCopy.message)', () => {
  it('names the balance and the bottles given up', () => {
    expect(deleteAccountMessage(72_000n, 6, BOTTLE)).toBe(
      "You'll give up your $720.00 balance and 6 bottles in your collection. Your account will be gone for good. This can't be undone.",
    );
    expect(deleteAccountMessage(0n, 1, BOTTLE)).toBe("You'll give up 1 bottle in your collection. Your account will be gone for good. This can't be undone.");
    expect(deleteAccountMessage(5n, 0, BOTTLE)).toBe("You'll give up your $0.05 balance. Your account will be gone for good. This can't be undone.");
  });

  it('says plainly when there is nothing to lose', () => {
    expect(deleteAccountMessage(0n, 0, BOTTLE)).toBe("Your account will be gone for good. This can't be undone.");
  });
  it('uses the category noun', () => {
    expect(deleteAccountMessage(0n, 2, { one: 'watch', many: 'watches' })).toBe("You'll give up 2 watches in your collection. Your account will be gone for good. This can't be undone.");
  });
});

describe('deleting with bottles waiting to ship or money still to withdraw', () => {
  const preview = { balanceCents: '1500', withdrawableCents: '1500', items: 2, shippingItems: 1, pendingWithdrawals: [], withdrawalsEnabled: false };
  it('explains a hold before suggesting any withdrawal', () => {
    expect(deletionBlocker({ ...preview, paymentsHold: true, withdrawalsEnabled: true })).toContain('under review. Email support@ripwildcard.com');
  });
  it('says which bottles were waiting to ship', () => {
    expect(deleteAccountMessage(0n, 2, BOTTLE, 1)).toBe("You'll give up 2 bottles in your collection (1 waiting to ship, canceled without a fee refund). Your account will be gone for good. This can't be undone.");
  });
  it('asks to wait for a withdrawal, or to withdraw first while withdrawals are on', () => {
    expect(deletionBlocker(preview)).toBeNull();
    expect(deletionBlocker({ ...preview, withdrawalsEnabled: true })).toBe('Withdraw your $15.00 first, then delete your account.');
    expect(deletionBlocker({ ...preview, pendingWithdrawals: [{ id: 'w', amountCents: '1000' }] })).toBe('Your $10.00 withdrawal is in progress. Delete your account once it settles.');
  });

  it('added funds that still buy a pack: contact support without another purchase (a withdrawal on its way still comes first)', () => {
    const unspent = { ...preview, withdrawalsEnabled: true, withdrawableCents: '0', ripFirstCents: '2500' };
    expect(deletionBlocker(unspent)).toBe('Your $25.00 in added funds is unused. Email support@ripwildcard.com to close without buying a pack.');
    expect(deletionBlocker({ ...unspent, ripFirstCents: '0' })).toBeNull();
    expect(deletionBlocker({ ...unspent, pendingWithdrawals: [{ id: 'w', amountCents: '1000' }] })).toBe('Your $10.00 withdrawal is in progress. Delete your account once it settles.');
  });

  it('card money still clearing: says when it can be withdrawn, not "withdraw first" (a withdrawal would refuse it)', () => {
    const clearing = { ...preview, withdrawalsEnabled: true, withdrawableCents: '0', withdrawableLaterCents: '2500', clearsAt: '2026-12-19T17:00:00.000Z' };
    expect(deletionBlocker(clearing)).toBe('Your $25.00 can be withdrawn from Sat, Dec 19. Withdraw it, then delete your account.');
    // Under the minimum even then: nothing to wait for.
    expect(deletionBlocker({ ...clearing, withdrawableLaterCents: '500' })).toBeNull();
  });
});
