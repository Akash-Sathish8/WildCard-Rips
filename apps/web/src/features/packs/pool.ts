import type { ItemCard, OddsRow, PackDetail } from '../../api/types';
import { percentFromPpm } from '../../lib/money';
import { RARITIES } from '../../lib/rarity';

// Independent of price and stock unit, so a reprice or a second pack can find the same item.
// Want lists are kept by it, and the API builds the same string (core views.ts productKeyOf): change one, change both.
export const productKey = ({ item }: { item: Pick<ItemCard, 'categoryId' | 'title' | 'subtitle' | 'badges'> }) => JSON.stringify([item.categoryId, item.title, item.subtitle, item.badges]);

type GroupedRow = { row: OddsRow; count: number; weight: number };
type GroupedOdds = readonly Readonly<GroupedRow>[];
const groupedCache = new WeakMap<readonly OddsRow[], GroupedOdds>();

/** The odds with the same product at the same value as one row. Kept per list: odds are never changed in place, a new answer is a new list. */
export function groupOdds(odds: readonly OddsRow[]): GroupedOdds {
  const cached = groupedCache.get(odds);
  if (cached) return cached;
  const out: GroupedRow[] = [];
  const at = new Map<string, number>();
  for (const row of odds) {
    const key = `${productKey(row)}\0${row.item.fmvCents}`;
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, out.length);
      out.push({ row, count: 1, weight: row.weight });
    } else {
      out[i]!.count += 1;
      out[i]!.weight += row.weight;
    }
  }
  groupedCache.set(odds, out);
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
  const grouped = groupOdds(detail.odds);
  // Group by rarity and sort by weight first, then test `seen` lazily only for the candidates we need.
  const byTier = new Map<string, GroupedOdds[number][]>();
  for (const g of grouped) {
    if (!(g.weight > 0)) continue;
    let list = byTier.get(g.row.rarity);
    if (!list) byTier.set(g.row.rarity, (list = []));
    list.push(g);
  }
  const tiers = [...RARITIES]
    .reverse()
    .map((r) => byTier.get(r)?.sort((a, b) => b.weight - a.weight))
    .filter((t): t is GroupedOdds[number][] => !!t && t.length > 0);
  const cursors = tiers.map(() => 0);
  const out: Inside[] = [];
  let progressed = true;
  while (out.length < count && progressed) {
    progressed = false;
    for (let ti = 0; ti < tiers.length && out.length < count; ti++) {
      const t = tiers[ti]!;
      let ci = cursors[ti]!;
      while (ci < t.length && !seen(t[ci]!.row.item)) ci++;
      cursors[ti] = ci + 1;
      const g = t[ci];
      if (!g) continue;
      progressed = true;
      out.push({ row: g.row, chance: percentFromPpm(Math.max(1, Math.floor((g.weight * 1e6) / total))) });
    }
  }
  return out;
}

type Pool = { odds: PackDetail['odds']; totalWeight: string };
