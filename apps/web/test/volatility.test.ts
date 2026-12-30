import { describe, expect, it, vi } from 'vitest';
import type { PackDetail, Rarity, RarityOdds, VolatilityOption } from '../src/api/types';
import { boardTiers } from '../src/features/packs/VolatilityBoard';
import { chaseOddsAt, chaseOddsLine, effectiveLevel, optionsOf, rarityOddsAt } from '../src/lib/volatility';

// The board's caption reads the category's noun from the browser-only app shell; the rows don't.
vi.mock('../src/lib/categories', () => ({ aNoun: (n: string) => n, useCategoryNoun: () => 'item', useChaseNoun: () => ({ one: 'console', many: 'consoles' }) }));

const opt = (id: VolatilityOption['id'], available = true): VolatilityOption => ({ id, label: id, available, evRatioBps: 9000, chanceAtLeastPricePpm: 300_000 });
const pack = (volatilities?: VolatilityOption[]) => ({ volatilities, evRatioBps: 9000, chanceAtLeastPricePpm: 300_000 });

describe('volatility', () => {
  it('uses the chosen level only when the pack offers it', () => {
    expect(effectiveLevel(pack([opt('steady'), opt('classic'), opt('wild')]), 'wild')).toBe('wild');
    expect(effectiveLevel(pack([opt('steady', false), opt('classic'), opt('wild', false)]), 'wild')).toBe('classic');
  });

  it('treats a server from before volatility as Classic only', () => {
    expect(optionsOf(pack()).map((o) => o.id)).toEqual(['classic']);
    expect(effectiveLevel(pack(), 'steady')).toBe('classic');
  });

  it('shows the chosen level’s tier odds, falling back to Classic', () => {
    const classic = [{ rarity: 'common' as const, probabilityPpm: 1_000_000 }];
    const wild = [{ rarity: 'legendary' as const, probabilityPpm: 1_000_000 }];
    const detail = { rarityOdds: classic, rarityOddsBy: { steady: null, classic, wild } } as unknown as PackDetail;
    expect(rarityOddsAt(detail, 'wild')).toBe(wild);
    expect(rarityOddsAt(detail, 'steady')).toBe(classic);
  });

  describe('the odds board', () => {
    const VALUE: Record<Rarity, string> = { common: '400', uncommon: '800', rare: '1500', epic: '3000', legendary: '6000' };
    /** A pack holding one item of every tier, with these tier odds. */
    const board = (rarityOdds: RarityOdds[]) =>
      boardTiers({ odds: rarityOdds.map((r) => ({ rarity: r.rarity, item: { fmvCents: VALUE[r.rarity] } })), rarityOdds } as unknown as PackDetail).map((t) => [t.rarity, t.percent]);

    it('lists a tier under 1 in a million as a bound, and leaves out a tier nobody can pull', () => {
      expect(
        board([
          { rarity: 'common', probabilityPpm: 999_998, belowOnePpm: false },
          { rarity: 'uncommon', probabilityPpm: 0, belowOnePpm: false },
          { rarity: 'rare', probabilityPpm: 0 },
          { rarity: 'epic', probabilityPpm: 1, belowOnePpm: false },
          { rarity: 'legendary', probabilityPpm: 0, belowOnePpm: true },
        ]),
      ).toEqual([['legendary', '< 0.0001%'], ['epic', '<0.1%'], ['common', '100.0%']]);
    });

    it('leaves ordinary odds as they were', () => {
      expect(
        board([
          { rarity: 'common', probabilityPpm: 600_000, belowOnePpm: false },
          { rarity: 'uncommon', probabilityPpm: 278_500, belowOnePpm: false },
          { rarity: 'rare', probabilityPpm: 121_000 },
          { rarity: 'epic', probabilityPpm: 999 },
          { rarity: 'legendary', probabilityPpm: 1 },
        ]),
      ).toEqual([['legendary', '<0.1%'], ['epic', '<0.1%'], ['rare', '12.1%'], ['uncommon', '27.9%'], ['common', '60.0%']]);
    });
  });

  it('reads the fixed chase odds at a level and how they split', () => {
    const odds = [{ chase: true }, { chase: true }, { chase: true }, { chase: false }, {}] as PackDetail['odds'];
    const volatilities = [{ ...opt('steady'), chaseOneIn: 1000 }, { ...opt('classic'), chaseOneIn: 500 }, { ...opt('wild'), chaseOneIn: 250 }];
    const classic = chaseOddsAt({ odds, volatilities }, 'classic')!;
    expect(classic).toEqual({ oneIn: 500, count: 3 });
    expect(chaseOddsLine(classic, { one: 'console', many: 'consoles' })).toBe('Any console: 1 in 500 · each of 3 consoles: 1 in 1,500');
    expect(chaseOddsLine(chaseOddsAt({ odds, volatilities }, 'steady')!, { one: 'console', many: 'consoles' })).toContain('1 in 1,000');
    expect(chaseOddsLine({ oneIn: 250, count: 1 }, { one: 'console', many: 'consoles' })).toBe('Any console: 1 in 250');
    expect(chaseOddsAt({ odds: odds.slice(3), volatilities }, 'classic')).toBeNull();
    expect(chaseOddsAt({ odds, volatilities: [opt('classic')] }, 'classic')).toBeNull();
  });
});
