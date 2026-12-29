import { describe, expect, it } from 'vitest';
import { packKind, packKindShort } from '../src/features/packs/choices';

const CATEGORIES = [
  { id: 'fragrances', displayName: 'Fragrances', shelves: [{ id: 'him', label: 'For Him' }, { id: 'her', label: 'For Her' }] },
  { id: 'lego', displayName: 'LEGO', shelves: [{ id: 'vault', label: 'Vault' }] },
];

describe('what a pack is of', () => {
  it('names the category, not only the shelf it stands on', () => {
    expect(packKind({ categoryId: 'lego', shelfLabel: 'Vault' }, CATEGORIES)).toBe('LEGO');
    expect(packKind({ categoryId: 'fragrances', shelfLabel: 'For Him' }, CATEGORIES)).toBe('Fragrances · For Him');
    expect(packKindShort({ categoryId: 'lego', shelfLabel: 'Vault' }, CATEGORIES)).toBe('LEGO');
    expect(packKindShort({ categoryId: 'fragrances', shelfLabel: 'For Him' }, CATEGORIES)).toBe('For Him');
  });
  it('says the shelf until the categories are in', () => {
    expect(packKind({ categoryId: 'lego', shelfLabel: 'Vault' }, undefined)).toBe('Vault');
  });
});
