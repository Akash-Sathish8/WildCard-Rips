import { describe, expect, it } from 'vitest';
import { amountsFor } from '../src/features/wallet/depositAmounts';

const of = (price: bigint, balance: bigint) => amountsFor(price, balance).map((a) => [a.amount, a.packs]);

describe('Add funds suggests what the pack in view takes', () => {
  it('one, two and three of it from nothing', () => {
    expect(of(2_500n, 0n)).toEqual([[2_500n, 1], [5_000n, 2], [7_500n, 3]]);
  });
  it('counts what is already there, up to the next whole dollar', () => {
    expect(of(2_500n, 1_050n)).toEqual([[1_500n, 1], [4_000n, 2], [6_500n, 3]]);
    expect(of(2_500n, 4_000n)).toEqual([[1_000n, 2], [3_500n, 3], [6_000n, 4]]);
  });
  it('never under the card minimum, and says what that really covers', () => {
    expect(of(500n, 0n)).toEqual([[1_000n, 2], [1_500n, 3]]);
  });
  it('never over the most one deposit can be', () => {
    expect(of(100_000n, 0n)).toEqual([[100_000n, 1], [200_000n, 2]]);
    expect(of(300_000n, 0n)).toEqual([]);
  });
});
