import { describe, expect, it } from 'vitest';
import type { CategoryManifest, PackSummary } from '../src/api/types';
import { packsOn, shelfGroups, shelvesFor } from '../src/lib/shelves';

const HIM = { id: 'him', label: 'For Him' };
const HER = { id: 'her', label: 'For Her' };
const VAULT = { id: 'vault', label: 'Vault' };
const category = (id: string, shelves: { id: string; label: string }[], rippable = true) => ({ id, displayName: id, shelves, rippable }) as unknown as CategoryManifest;
const pack = (categoryId: string, shelf: string) => ({ id: `${categoryId}-${shelf}`, categoryId, shelf }) as PackSummary;

const groupsOf = (categories: CategoryManifest[], packs: PackSummary[]) =>
  Object.fromEntries(shelfGroups(shelvesFor(categories, packs)).map((g) => [g.label, g.tabs.map((t) => t.key)]));

describe('shelves', () => {
  const categories = [category('fragrances', [HIM, HER]), category('wallets', [HIM]), category('tech', [VAULT]), category('golf', [VAULT])];
  const packs = [pack('fragrances', 'him'), pack('fragrances', 'her'), pack('wallets', 'him'), pack('tech', 'vault'), pack('golf', 'vault')];

  it('what is for everyone is on For Him, For Her and the Vault', () => {
    expect(groupsOf(categories, packs)).toEqual({
      'For Him': ['fragrances:him', 'wallets:him', 'tech:him', 'golf:him'],
      'For Her': ['fragrances:her', 'tech:her', 'golf:her'],
      Vault: ['tech:vault', 'golf:vault'],
    });
  });

  it('shows the same packs on each', () => {
    const tech = shelvesFor(categories, packs).filter((t) => t.categoryId === 'tech');
    expect(tech.map((t) => packsOn(packs, t).map((p) => p.id))).toEqual([['tech-vault'], ['tech-vault'], ['tech-vault']]);
  });

  it('one not open yet stays in the Vault', () => {
    const soon = categories.map((c) => (c.id === 'golf' ? category('golf', [VAULT], false) : c));
    expect(groupsOf(soon, packs)).toMatchObject({ 'For Her': ['fragrances:her', 'tech:her'], Vault: ['tech:vault', 'golf:vault'] });
  });

  it('makes no For Him or For Her of its own', () => {
    expect(groupsOf(categories, [pack('tech', 'vault')])).toEqual({ Vault: ['tech:vault'] });
    expect(groupsOf(categories, [pack('fragrances', 'him'), pack('tech', 'vault')])).toEqual({ 'For Him': ['fragrances:him', 'tech:him'], Vault: ['tech:vault'] });
  });
});
