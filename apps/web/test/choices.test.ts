import { describe, expect, it } from 'vitest';
import { packKind } from '../src/features/packs/choices';

const CATEGORIES = [
  { id: 'fragrances', displayName: 'Fragrances', shelves: [{ id: 'him', label: 'Colognes' }, { id: 'her', label: 'Perfumes' }] },
  { id: 'lego', displayName: 'LEGO', shelves: [{ id: 'vault', label: 'LEGO' }] },
];

describe('what a pack is of', () => {
  it('is the name of its tab', () => {
    expect(packKind({ categoryId: 'lego', shelfLabel: 'LEGO' }, CATEGORIES)).toBe('LEGO');
    expect(packKind({ categoryId: 'fragrances', shelfLabel: 'Colognes' }, CATEGORIES)).toBe('Colognes');
  });
  it('says the shelf until the categories are in', () => {
    expect(packKind({ categoryId: 'lego', shelfLabel: 'LEGO' }, undefined)).toBe('LEGO');
  });
});
