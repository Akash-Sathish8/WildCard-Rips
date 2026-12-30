import type { ItemCard, OddsRow, PackDetail } from '../../api/types';
import { percentFromPpm } from '../../lib/money';
import { RARITIES } from '../../lib/rarity';

// Independent of price and stock unit, so a reprice or a second pack can find the same item.
// Want lists are kept by it, and the API builds the same string (core views.ts productKeyOf): change one, change both.
export const productKey = ({ item }: { item: Pick<ItemCard, 'categoryId' | 'title' | 'subtitle' | 'badges'> }) => JSON.stringify([item.categoryId, item.title, item.subtitle, item.badges]);

/** The odds with the same product at the same value as one row. */
export function groupOdds(odds: OddsRow[]): { row: OddsRow; count: number; weight: number }[] {
  const out: { row: OddsRow; count: number; weight: number }[] = [];
  const at = new Map<string, number>();
  for (const row of odds) {
    const key = JSON.stringify([productKey(row), row.item.fmvCents]);
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, out.length);
      out.push({ row, count: 1, weight: row.weight });
    } else {
      out[i]!.count += 1;
      out[i]!.weight += row.weight;
    }
  }
  return out;
}

export interface Inside {
  row: OddsRow;
  chance: string;
}

/**
 * A fair cross-section of a pack: the likeliest item of each tier, best tier first, then the next
 * likeliest of each. `seen`: has a 3D model to show. Never a row of only its best: the first screen shows every tier it holds.
 */
export function crossSection(detail: Pool, seen: (item: ItemCard) => boolean, count = 8): Inside[] {
  const total = Number(detail.totalWeight);
  if (!(total > 0)) return [];
  const tiers = [...RARITIES]
    .reverse()
    .map((r) => groupOdds(detail.odds).filter((g) => g.row.rarity === r && g.weight > 0 && seen(g.row.item)).sort((a, b) => b.weight - a.weight))
    .filter((t) => t.length > 0);
  const out: Inside[] = [];
  for (let i = 0; out.length < count && tiers.some((t) => t.length > i); i++)
    for (const t of tiers) {
      const g = t[i];
      if (g && out.length < count) out.push({ row: g.row, chance: percentFromPpm(Math.max(1, Math.floor((g.weight * 1e6) / total))) });
    }
  return out;
}

type Pool = { odds: PackDetail['odds']; totalWeight: string };
