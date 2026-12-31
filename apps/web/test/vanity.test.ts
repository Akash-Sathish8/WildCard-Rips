import { describe, expect, it } from 'vitest';
import { heroRim } from '../src/art/drawPack';
import { packTheme } from '../src/art/packTheme';
import { kitGlow } from '../src/features/vault/metrics';
import { packColors } from '../src/features/packs/theme';

const hex = (c: number[] | { r: number; g: number; b: number }) =>
  '#' + (Array.isArray(c) ? c : [c.r, c.g, c.b]).slice(0, 3).map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();

describe('the Perfumes box', () => {
  it('is the same box in pearl: the tier numerals, graphite shading, the tier rose as an accent, rose gold on Ace', () => {
    const tiers = ['minis', 'starter', 'core', 'elite'];
    expect(tiers.map((t) => packTheme(t, 'rose').numeral)).toEqual(['2', 'J', 'K', 'A']);
    expect(tiers.map((t) => packTheme(t, 'rose').numeral)).toEqual(tiers.map((t) => packTheme(t).numeral));
    expect(tiers.map((t) => hex(packTheme(t, 'rose').ink))).toEqual(['#1C1C1E', '#1C1C1E', '#1C1C1E', '#1C1C1E']);
    expect(tiers.map((t) => hex(packTheme(t, 'rose').mark))).toEqual(['#7D6870', '#9E4F5B', '#A87A3E', '#8E4B55']);
    expect(tiers.map((t) => !!packTheme(t, 'rose').goldFoil)).toEqual([false, false, false, true]);
    const her = packTheme('starter', 'rose');
    expect([hex(her.light), hex(her.base), hex(her.deep)]).toEqual(['#FFFFFF', '#F2F2F7', '#C7C7CC']);
    expect(hex(her.shade)).toBe('#3A3A3C');
    expect(her.vanity).toBe(true);
    expect(packTheme('starter').vanity).toBeFalsy();
  });

  it('has no rim light round its bottle (the dark boxes do: black glass on a dark plate)', () => {
    for (const tier of ['minis', 'starter', 'core', 'elite']) {
      expect(heroRim(packTheme(tier, 'rose'), 120)).toBeNull();
      const rim = heroRim(packTheme(tier), 120)!;
      expect(rim.blur).toBeCloseTo(3.6);
      expect(rim.color).toMatch(/^rgba?\(255[, ]+255[, ]+255/);
    }
    // Never thinner than a pixel and a half, however small the box.
    expect(heroRim(packTheme('minis'), 20)!.blur).toBe(1.5);
  });

  it('lights each tier of the shelf in its own colour', () => {
    expect(['minis', 'starter', 'core', 'elite'].map((t) => packColors(t, 'rose').light)).toEqual(['#D9C3C9', '#F0A9B3', '#E8C48C', '#F0B8B0']);
  });
});

describe('the stage light', () => {
  it('is a cool white up to rare and a pale gold for epic and legendary, for every shelf', () => {
    expect([0, 2, 3, 4].map((r) => hex(kitGlow(r)))).toEqual(['#E5E7EB', '#E5E7EB', '#F2E3C6', '#F2E3C6']);
    expect([0, 2, 3, 4].map((r) => hex(kitGlow(r, 'vanity')))).toEqual(['#E5E7EB', '#E5E7EB', '#F2E3C6', '#F2E3C6']);
  });
});
