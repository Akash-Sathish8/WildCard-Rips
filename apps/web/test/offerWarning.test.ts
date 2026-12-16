import { describe, expect, it } from 'vitest';
import { offerWarning } from '../src/lib/offerWarning';

describe('the sell-back deadline, for a screen reader', () => {
  it('says nothing until 30 seconds are left, then the same words until the price drops (read once)', () => {
    expect(offerWarning(10_000, 9_000, 119)).toBe('');
    expect(offerWarning(10_000, 9_000, 31)).toBe('');
    expect(offerWarning(10_000, 9_000, 30)).toBe('Full value ends in 30 seconds. Then 90%.');
    expect(offerWarning(10_000, 9_000, 1)).toBe('Full value ends in 30 seconds. Then 90%.');
    expect(offerWarning(10_000, 9_000, 0)).toBe('');
  });
  it('is quiet after full value (90% and 80% last hours, not seconds)', () => {
    expect(offerWarning(9_000, 8_000, 20)).toBe('');
    expect(offerWarning(8_000, null, null)).toBe('');
  });
});
