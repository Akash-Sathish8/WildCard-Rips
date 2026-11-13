import { describe, expect, it } from 'vitest';
import { deleteAccountMessage } from './copy';

describe('deleteAccountMessage (DeleteAccountCopy.message)', () => {
  it('names the balance and the bottles given up', () => {
    expect(deleteAccountMessage(72_000n, 6)).toBe(
      "You'll give up your $720.00 balance and 6 bottles in your collection. Your account will be gone for good. This can't be undone.",
    );
    expect(deleteAccountMessage(0n, 1)).toBe("You'll give up 1 bottle in your collection. Your account will be gone for good. This can't be undone.");
    expect(deleteAccountMessage(5n, 0)).toBe("You'll give up your $0.05 balance. Your account will be gone for good. This can't be undone.");
  });

  it('says plainly when there is nothing to lose', () => {
    expect(deleteAccountMessage(0n, 0)).toBe("Your account and everything in it will be gone for good. This can't be undone.");
  });
});
