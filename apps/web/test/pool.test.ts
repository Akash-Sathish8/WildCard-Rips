import { describe, expect, it } from 'vitest';
import type { OddsRow, Rarity } from '../src/api/types';
import { crossSection } from '../src/features/packs/pool';

const row = (id: string, rarity: Rarity, weight: number, imageUrl: string | null = 'x.webp') =>
  ({ rarity, weight, item: { id, title: id, subtitle: '', badges: [], categoryId: 'c', fmvCents: '100', imageUrl } }) as unknown as OddsRow;

const seen = (item: { imageUrl: string | null }) => item.imageUrl !== null;

describe('What could be inside', () => {
  const odds = [row('e1', 'epic', 1), row('e2', 'epic', 2), row('e3', 'epic', 1), row('r1', 'rare', 10), row('u1', 'uncommon', 30), row('u2', 'uncommon', 56)];
  const picks = crossSection({ odds, totalWeight: '100' }, seen, 5);

  it('starts with one of every tier, the likeliest of each, so it never reads as all best pulls', () => {
    expect(picks.map((p) => p.row.item.id)).toEqual(['e2', 'r1', 'u2', 'e1', 'u1']);
  });

  it('gives the item its own published chance', () => {
    expect(picks[2]!.chance).toBe('56.0%');
  });

  it('leaves out what cannot be pulled or has no 3D model', () => {
    expect(crossSection({ odds: [row('a', 'epic', 0), row('b', 'rare', 5, null), row('c', 'common', 95)], totalWeight: '100' }, seen).map((p) => p.row.item.id)).toEqual(['c']);
  });
});
