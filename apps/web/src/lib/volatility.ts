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

/** The same at every level, short enough for a URL. A pack's list may only be shown with the price and odds of the same offer. */
export function offerKey(pack: Pick<PackSummary, 'priceCents' | 'volatilities'>): string {
  return [pack.priceCents, ...(pack.volatilities ?? []).map((o) => (o.offerVersion ?? '').slice(0, 16))].join('-');
}

/** Tier odds at a level (Classic's when the level isn't there). */
export function rarityOddsAt(detail: PackDetail, level: Volatility): PackDetail['rarityOdds'] {
  return detail.rarityOddsBy?.[level] ?? detail.rarityOdds;
}

export interface ChaseOdds {
  group: 'new' | 'retro';
  /** "1 in N" for any chase item of the group at this level. */
  oneIn: number;
  /** Items sharing it, equally. */
  count: number;
}

/** The pack's fixed published chase odds at a level, one per group; empty when it has none. */
export function chaseOddsAt(detail: Pick<PackDetail, 'volatilities'>, level: Volatility): ChaseOdds[] {
  const groups = detail.volatilities?.find((o) => o.id === level)?.chaseGroups ?? [];
  return groups.filter((g) => g.oneIn > 0 && g.items > 0).map((g) => ({ group: g.group, oneIn: g.oneIn, count: g.items }));
}

/**
 * One line per group, never one combined number: "Any new console: 1 in 500 · each of 3: 1 in 1,500".
 * A pack with one group leaves the group's name out ("Any console: 1 in 500").
 */
export function chaseOddsLines(groups: readonly ChaseOdds[], noun: { one: string; many: string }): string[] {
  const n = (x: number) => x.toLocaleString('en-US');
  return groups.map((g) => {
    const any = `Any ${groups.length > 1 ? `${g.group} ` : ''}${noun.one}: 1 in ${n(g.oneIn)}`;
    return g.count > 1 ? `${any} · each of ${g.count}: 1 in ${n(g.oneIn * g.count)}` : any;
  });
}
