/**
 * Steady / Classic / Wild: the odds a pack can offer. Same pack and price; only the spread changes.
 */
import type { PackDetail, PackSummary, Volatility, VolatilityOption } from '../api/types';

export const VOLATILITIES: readonly Volatility[] = ['steady', 'classic', 'wild'];

export const VOLATILITY_LABEL: Record<Volatility, string> = { steady: 'Steady', classic: 'Classic', wild: 'Wild' };

export const isVolatility = (v: unknown): v is Volatility => v === 'steady' || v === 'classic' || v === 'wild';

/** The pack's three levels (Classic only, from a server before volatility). */
export function optionsOf(pack: Pick<PackSummary, 'volatilities' | 'evRatioBps' | 'chanceAtLeastPricePpm'>): VolatilityOption[] {
  return (
    pack.volatilities ?? [{ id: 'classic', label: 'Classic', available: true, evRatioBps: pack.evRatioBps, chanceAtLeastPricePpm: pack.chanceAtLeastPricePpm }]
  );
}

/** The level a rip uses: the player's choice when this pack offers it, else Classic. */
export function effectiveLevel(pack: Pick<PackSummary, 'volatilities' | 'evRatioBps' | 'chanceAtLeastPricePpm'>, chosen: Volatility): Volatility {
  return optionsOf(pack).some((o) => o.id === chosen && o.available) ? chosen : 'classic';
}

/** What a rip of this pack is at this moment: its price, odds and item values. Two that differ are two offers. */
export function offerOf(pack: Pick<PackSummary, 'priceCents' | 'volatilities'>, level: Volatility = 'classic'): string {
  const v = pack.volatilities?.find((o) => o.id === level);
  return [pack.priceCents, v?.oddsVersion ?? '', v?.offerVersion ?? ''].join(' ');
}

/** Tier odds at a level (Classic's when the level isn't there). */
export function rarityOddsAt(detail: PackDetail, level: Volatility): PackDetail['rarityOdds'] {
  return detail.rarityOddsBy?.[level] ?? detail.rarityOdds;
}
