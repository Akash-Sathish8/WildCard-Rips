import { describe, expect, it } from 'vitest';
import type { CategoryManifest, PackSummary } from '../src/api/types';
import { shelvesFor } from '../src/lib/shelves';
import { cutGap } from '../src/features/packs/ShelfTabs';
import { vaultSections } from '../src/features/packs/VaultView';

const category = (id: string, displayName: string, shelves: [string, string][], rippable = true) =>
  ({ id, displayName, rippable, shelves: shelves.map(([sid, label]) => ({ id: sid, label })) }) as unknown as CategoryManifest;
const pack = (categoryId: string, shelf: string, priceCents = '1500') => ({ id: `${categoryId}-${shelf}-${priceCents}`, categoryId, shelf, priceCents }) as PackSummary;

const CATEGORIES = [
  category('fragrances', 'Fragrances', [['him', 'Colognes'], ['her', 'Perfumes']]),
  category('makeup', 'Makeup', [['her', 'Makeup']]),
  category('bags', 'Bags', [['her', 'Bags']], false),
  category('wallets', 'Wallets', [['him', 'Wallets']]),
  category('tech', 'Tech', [['vault', 'Tech']]),
  category('gaming', 'Gaming', []),
  category('lego', 'LEGO', [['vault', 'LEGO']]),
];
const PACKS = [
  pack('fragrances', 'her'), pack('fragrances', 'him', '10000'), pack('fragrances', 'him', '2500'), pack('makeup', 'her'),
  pack('bags', 'her'), pack('wallets', 'him'), pack('tech', 'vault'), pack('gaming', ''),
];

describe('the Packs tabs', () => {
  it('one for each kind of item, coming soon last, none without packs', () => {
    expect(shelvesFor(CATEGORIES, PACKS).map((t) => [t.label, t.key])).toEqual([
      ['Colognes', 'fragrances:him'],
      ['Perfumes', 'fragrances:her'],
      ['Makeup', 'makeup:her'],
      ['Wallets', 'wallets:him'],
      ['Tech', 'tech:vault'],
      ['Gaming', 'gaming:'],
      ['Bags', 'bags:her'],
    ]);
  });
  it('the Vault has every pack, a section for each tab, cheapest first', () => {
    const sections = vaultSections(CATEGORIES, PACKS);
    expect(sections.map((s) => s.tab)).toEqual(shelvesFor(CATEGORIES, PACKS));
    expect(sections.flatMap((s) => s.packs)).toHaveLength(PACKS.length);
    expect(sections[0]!.packs.map((p) => p.priceCents)).toEqual(['2500', '10000']);
  });
});

describe('a row of tabs wider than the screen', () => {
  const words = [68, 67, 57, 54, 34, 32, 40];
  it('always ends in the middle of a word, so it is seen to go on', () => {
    for (let room = 200; room < 340; room += 1) {
      const gap = cutGap(words, room)!;
      let x = 0;
      const cut = words.some((w) => {
        const inside = room + 10 > x + w * 0.15 && room + 10 < x + w * 0.85;
        x += w + gap;
        return inside;
      });
      expect(cut, `${room}px, gap ${gap}`).toBe(true);
    }
  });
  it('is left alone when it fits', () => {
    expect(cutGap(words, 472)).toBeNull();
  });
});
