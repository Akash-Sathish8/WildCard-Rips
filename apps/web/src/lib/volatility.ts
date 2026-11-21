/**
 * Steady / Classic / Wild: the odds a player picks on a pack's page before ripping. Same pack and
 * price; only the spread changes (and Wild pays back a little more). The choice is remembered
 * for every pack, like @AppStorage("packs.volatility") on iOS.
 */
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { PackDetail, PackSummary, Volatility, VolatilityOption } from '../api/types';

export const VOLATILITIES: readonly Volatility[] = ['steady', 'classic', 'wild'];

export const VOLATILITY_LABEL: Record<Volatility, string> = { steady: 'Steady', classic: 'Classic', wild: 'Wild' };

/** One line under the picker. */
export const VOLATILITY_CAPTION: Record<Volatility, string> = {
  steady: 'Most pulls land near the price.',
  classic: 'The standard odds.',
  wild: 'Long shots at the top items. Pays back a bit more.',
};

const KEY = 'packs.volatility';
export const isVolatility = (v: unknown): v is Volatility => v === 'steady' || v === 'classic' || v === 'wild';

/** The remembered choice, with `?volatility=wild` as a deep link for this visit (never saved). */
export function useVolatility(): [Volatility, (v: Volatility) => void] {
  const [params] = useSearchParams();
  const [level, setLevel] = useState<Volatility>(() => {
    const linked = params.get('volatility');
    // Not with ?resume=open: a link that may open a box never picks its odds.
    if (isVolatility(linked) && !params.has('resume')) return linked;
    try {
      const saved = localStorage.getItem(KEY);
      return isVolatility(saved) ? saved : 'classic';
    } catch {
      return 'classic';
    }
  });
  const set = useCallback((v: Volatility) => {
    setLevel(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      // Private mode: the choice just isn't remembered.
    }
  }, []);
  return [level, set];
}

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

/** Tier odds at a level (Classic's when the level isn't there). */
export function rarityOddsAt(detail: PackDetail, level: Volatility): PackDetail['rarityOdds'] {
  return detail.rarityOddsBy?.[level] ?? detail.rarityOdds;
}
