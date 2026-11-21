import { describe, expect, it } from 'vitest';
import type { PackDetail, VolatilityOption } from '../src/api/types';
import { effectiveLevel, optionsOf, rarityOddsAt } from '../src/lib/volatility';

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
});
