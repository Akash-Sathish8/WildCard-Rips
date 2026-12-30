import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FRAGRANCE_SHIPPING, isValidPostalCode, normalizeUsername, relativeTime, sellOfferCaption, stateCode, usernameProblem } from '../src/lib/rules';

describe('rules (mirrors the iOS app)', () => {
  it('usernames', () => {
    expect(normalizeUsername(' @Scent.Hunter ')).toBe('scent.hunter');
    expect(usernameProblem('ab')).toBe('3 to 20 characters.');
    expect(usernameProblem('a'.repeat(21))).toBe('3 to 20 characters.');
    expect(usernameProblem('héllo')).toBe('Letters, numbers, _ and . only.');
    expect(usernameProblem('.abc')).toBe('No dot at the start or end, or two in a row.');
    expect(usernameProblem('a..b')).toBe('No dot at the start or end, or two in a row.');
    expect(usernameProblem('oud_queen')).toBeNull();
  });

  it('states and ZIPs', () => {
    expect(stateCode('nc')).toBe('NC');
    expect(stateCode('North Carolina')).toBe('NC');
    expect(stateCode('Narnia')).toBeNull();
    expect(isValidPostalCode('27514')).toBe(true);
    expect(isValidPostalCode('27514-1234')).toBe(true);
    expect(isValidPostalCode('2751')).toBe(false);
  });

  it.each(['terms', 'support'])('shows the same offer and shipping rules on %s', (page) => {
    const copy = readFileSync(new URL(`../public/${page}.html`, import.meta.url), 'utf8');
    expect(copy).toContain('2 minutes after the pull, 90% for the next 24 hours, then 80%');
    expect(copy).toContain('$9.99 per item');
    expect(copy).toContain('5–10 business days');
    expect(copy).toContain(FRAGRANCE_SHIPPING);
    expect(copy).toContain('credit your balance with the shipping fee and the full value at the pull');
  });

  it('sell offer caption', () => {
    expect(sellOfferCaption(10000, 9000, 102)).toBe('Full value for 1:42 · then 90%');
    expect(sellOfferCaption(9000, 8000, 86_400)).toBe('90% of value for 24h 0m · then 80%');
    expect(sellOfferCaption(9000, 8000, 23 * 3600 + 5 * 60 + 30)).toBe('90% of value for 23h 5m · then 80%');
    expect(sellOfferCaption(9000, 8000, 59 * 60 + 1)).toBe('90% of value for 60m · then 80%');
    expect(sellOfferCaption(9000, 8000, 20)).toBe('90% of value for 1m · then 80%');
    expect(sellOfferCaption(8000, null, null)).toBe('80% of value');
    expect(sellOfferCaption(10000, 9000, 0)).toBe('Offer updating…');
  });

  it('relative time', () => {
    const now = new Date('2026-11-12T12:00:00Z');
    expect(relativeTime('2026-11-12T11:57:00Z', now)).toBe('3 minutes ago');
    expect(relativeTime('2026-11-11T12:00:00Z', now)).toBe('yesterday');
    expect(relativeTime('2026-11-12T09:00:00Z', now)).toBe('3 hours ago');
    expect(relativeTime('2026-10-29T12:00:00Z', now)).toBe('2 weeks ago');
    // Rounded within the unit, as iOS shows it.
    expect(relativeTime('2026-11-12T09:28:00Z', now)).toBe('3 hours ago');
    expect(relativeTime('2026-11-12T09:40:00Z', now)).toBe('2 hours ago');
  });
});
