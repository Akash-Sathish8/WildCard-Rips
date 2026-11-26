import { describe, expect, it } from 'vitest';
import { packTheme } from '../src/art/packTheme';
import { kitGlow } from '../src/features/vault/metrics';
import { packColors } from '../src/features/packs/theme';

const hex = (c: number[] | { r: number; g: number; b: number }) =>
  '#' + (Array.isArray(c) ? c : [c.r, c.g, c.b]).slice(0, 3).map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();

describe('the For Her box', () => {
  it('is the same box in blush: the tier numerals, berry shading, rose gold on Ace', () => {
    const tiers = ['minis', 'starter', 'core', 'elite'];
    expect(tiers.map((t) => packTheme(t, 'rose').numeral)).toEqual(['2', 'J', 'K', 'A']);
    expect(tiers.map((t) => packTheme(t, 'rose').numeral)).toEqual(tiers.map((t) => packTheme(t).numeral));
    expect(tiers.map((t) => hex(packTheme(t, 'rose').ink))).toEqual(['#7D6870', '#9E4F5B', '#A87A3E', '#8E4B55']);
    expect(tiers.map((t) => !!packTheme(t, 'rose').goldFoil)).toEqual([false, false, false, true]);
    const her = packTheme('starter', 'rose');
    expect([hex(her.light), hex(her.base), hex(her.deep)]).toEqual(['#FFFBFA', '#F7E9E6', '#E7C9C4']);
    expect(hex(her.shade)).toBe('#6E323E');
    expect(her.vanity).toBe(true);
    expect(packTheme('starter').vanity).toBeFalsy();
  });

  it('lights each tier of the shelf in its own colour', () => {
    expect(['minis', 'starter', 'core', 'elite'].map((t) => packColors(t, 'rose').light)).toEqual(['#D9C3C9', '#F0A9B3', '#E8C48C', '#F0B8B0']);
  });
});

describe('the stage light', () => {
  it('is the kit’s mint and volt, or for a For Her pack rose and champagne', () => {
    expect([0, 2, 3, 4].map((r) => hex(kitGlow(r)))).toEqual(['#7CFFC4', '#7CFFC4', '#E9FF8A', '#E9FF8A']);
    expect([0, 2, 3, 4].map((r) => hex(kitGlow(r, 'vanity')))).toEqual(['#F2B8C0', '#F2B8C0', '#F6D7B0', '#F6D7B0']);
  });
});
