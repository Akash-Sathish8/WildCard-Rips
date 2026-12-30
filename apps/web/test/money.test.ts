import { describe, expect, it } from 'vitest';
import { applyBps, formatMoney, formatMoneyCompact, oneIn, oneInShort, parseMoney, payLabel, percentFromBps, percentFromPpm, type Cents } from '../src/lib/money';

describe('money (mirrors Money.swift)', () => {
  it('formats', () => {
    expect(formatMoney(0n)).toBe('$0.00');
    expect(formatMoney(5n)).toBe('$0.05');
    expect(formatMoney(-5n)).toBe('-$0.05');
    expect(formatMoney(123456n)).toBe('$1,234.56');
    expect(formatMoney(100000000n)).toBe('$1,000,000.00');
    expect(formatMoneyCompact(2500n)).toBe('$25');
    expect(formatMoneyCompact(305000n)).toBe('$3,050');
    expect(formatMoneyCompact(2269n)).toBe('$22.69');
  });

  it('parses', () => {
    expect(parseMoney('25')).toBe(2500n);
    expect(parseMoney('25.5')).toBe(2550n);
    expect(parseMoney('25.50')).toBe(2550n);
    expect(parseMoney('$1,000')).toBe(100000n);
    expect(parseMoney(' 7 ')).toBe(700n);
    expect(parseMoney('1.234')).toBeNull();
    expect(parseMoney('-5')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('1.')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });

  it('reads a decimal comma (a phone set to a comma-decimal region has no "." key)', () => {
    expect(parseMoney('10,50')).toBe(1050n);
    expect(parseMoney('10,5')).toBe(1050n);
    expect(parseMoney('1.000,50')).toBe(100050n);
    expect(parseMoney('1 000,50')).toBe(100050n);
    // Three digits after a comma is a thousands separator, as before.
    expect(parseMoney('1,000')).toBe(100000n);
    expect(parseMoney('$1,000.50')).toBe(100050n);
  });

  it('applies basis points toward zero', () => {
    expect(applyBps(999n, 9000)).toBe(899n);
    expect(applyBps(10000n, 8000)).toBe(8000n);
  });

  it('formats odds', () => {
    expect(percentFromBps(9020)).toBe('90.2%');
    expect(percentFromPpm(0)).toBe('0%');
    expect(percentFromPpm(99)).toBe('<0.01%');
    expect(percentFromPpm(12500)).toBe('1.25%');
    expect(percentFromPpm(620000)).toBe('62.0%');
    expect(oneIn(12500)).toBe('1 in 80');
    expect(oneIn(6000)).toBe('1 in 167');
    expect(oneIn(1)).toBe('1 in 1,000,000');
    expect(oneIn(0)).toBe('—');
  });
});

describe('the Pay button', () => {
  it('never promises less than the card is charged: the total with tax, or "+ tax" before it is known', () => {
    expect(payLabel(1500n as Cents, 105n as Cents)).toBe('Pay $16.05');
    expect(payLabel(1500n as Cents, 0n as Cents)).toBe('Pay $15.00');
    expect(payLabel(1500n as Cents, null)).toBe('Pay $15.00 + tax');
  });

  it('shortens "1 in N" for a small label, never to a rounder unit than it has', () => {
    expect([1, 48, 1204, 9999, 10_000, 29_283, 999_499, 999_500, 2_928_261, 14_400_000, 999_499_999, 2_100_000_000].map(oneInShort)).toEqual([
      '1 in 1', '1 in 48', '1 in 1,204', '1 in 9,999', '1 in 10K', '1 in 29K', '1 in 999K', '1 in 1M', '1 in 2.9M', '1 in 14M', '1 in 999M', '1 in 2.1B',
    ]);
  });
});
