import { describe, expect, it } from 'vitest';
import type { ItemCard } from '../src/api/types';
import { cannotChoose, packKind, packKindShort } from '../src/features/packs/choices';

const CATEGORIES = [
  { id: 'fragrances', displayName: 'Fragrances', shelves: [{ id: 'him', label: 'For Him' }, { id: 'her', label: 'For Her' }] },
  { id: 'lego', displayName: 'LEGO', shelves: [{ id: 'vault', label: 'Vault' }] },
];
const golf = (...details: (string | null)[]) => cannotChoose('golf', details.map((detail) => ({ item: { display: { detail } } as unknown as ItemCard })));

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

describe('what can’t be chosen', () => {
  it('reads the hand from the pack’s own list, never assumes it', () => {
    expect(golf('Driver · Right-handed · Stiff · 10.5°', 'Golf balls')).toBe('Clubs are right-handed. You can’t choose flex or loft.');
    expect(golf('Putter · Left-handed · 34 in')).toMatch(/^Clubs are left-handed\./);
    expect(golf('Driver · Right-handed', 'Driver · Left-handed')).toBe('You can’t choose hand, flex or loft.');
    expect(golf('Golf balls', null)).toBeNull();
    expect(cannotChoose('golf', null)).toBeNull();
  });
  it('is said for shades and colors, and not where there is nothing to say', () => {
    expect(cannotChoose('makeup', [])).toBe('You can’t choose the shade.');
    expect(cannotChoose('wallets', [])).toBe('You can’t choose the color.');
    expect(cannotChoose('tech', [])).toBe('You can’t choose the color or storage.');
    expect(cannotChoose('lego', [])).toBeNull();
  });
});
