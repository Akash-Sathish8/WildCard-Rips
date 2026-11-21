import { describe, expect, it } from 'vitest';
import { deleteAccountMessage } from './copy';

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
    expect(deleteAccountMessage(0n, 0, BOTTLE)).toBe("Your account and everything in it will be gone for good. This can't be undone.");
  });
  it('uses the category noun', () => {
    expect(deleteAccountMessage(0n, 2, { one: 'watch', many: 'watches' })).toBe("You'll give up 2 watches in your collection. Your account will be gone for good. This can't be undone.");
  });
});
