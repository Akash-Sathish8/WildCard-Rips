/** The Packs screen's tabs, from the server's categories. No imports that run: the first screen uses it too (app/earlyBox.ts). */
import type { CategoryManifest, PackSummary } from '../api/types';

/** One tab on the Packs screen: a category, or each of its shelves when it has more than one (Colognes, Perfumes). */
export interface Shelf {
  /** `${categoryId}:${shelfId}`, stable for storage and links ("fragrances:her", "watches:"). */
  key: string;
  categoryId: string;
  shelf: string;
  label: string;
  /** Not open yet (rippable: false). */
  soon: boolean;
}

export const shelfKey = (p: Pick<PackSummary, 'categoryId' | 'shelf'>) => `${p.categoryId}:${p.shelf}`;

/** What a shelf is called: its own name beside another of the same category, the category's name alone. */
export const shelfName = (category: Pick<CategoryManifest, 'displayName' | 'shelves'>, label: string) =>
  category.shelves.length > 1 ? label : category.displayName;

/** The tabs for these packs, in manifest order, the ones coming soon last; shelves with no packs are left out. */
export function shelvesFor(categories: readonly CategoryManifest[], packs: readonly PackSummary[]): Shelf[] {
  const used = new Set(packs.map(shelfKey));
  const tabs: Shelf[] = [];
  for (const c of categories) {
    for (const s of c.shelves.length ? c.shelves : [{ id: '', label: c.displayName }]) {
      const key = `${c.id}:${s.id}`;
      if (used.has(key)) tabs.push({ key, categoryId: c.id, shelf: s.id, label: shelfName(c, s.label), soon: c.rippable === false });
    }
  }
  return [...tabs.filter((t) => !t.soon), ...tabs.filter((t) => t.soon)];
}
