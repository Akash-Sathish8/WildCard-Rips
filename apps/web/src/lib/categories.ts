/**
 * Categories as the apps see them: everything category-specific (what an item is called, the
 * shelves on the Packs screen) comes from the server's manifests, so a new category shows up
 * with no app change. Port: apps/ios/Rip/Core/Categories.swift.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { CategoryManifest, PackSummary } from '../api/types';

/** One tab on the Packs screen: a category's shelf, or the whole category when it has none. */
export interface Shelf {
  /** `${categoryId}:${shelfId}`, stable for storage and links ("fragrances:her", "watches:"). */
  key: string;
  categoryId: string;
  shelf: string;
  label: string;
  /** The category's name, for the category row on a shared shelf ("Fragrances", "Makeup", "Bags"). */
  category: string;
}

/**
 * One tab of the top switch: a shelf id (For Him, For Her) and every category on it. Categories
 * share a shelf by naming the same shelf id (makeup and bags sit on fragrance's "her"): the
 * switch shows the shelf once, and a category row under it picks the category. A category with
 * no shelves is a group of its own.
 */
export interface ShelfGroup {
  /** The shelf id ("her"), or the tab key for a one-shelf category. */
  id: string;
  label: string;
  tabs: Shelf[];
}

export const shelfKey = (p: Pick<PackSummary, 'categoryId' | 'shelf'>) => `${p.categoryId}:${p.shelf}`;

/** The tabs for these packs, in manifest order; shelves with no packs are left out. */
export function shelvesFor(categories: readonly CategoryManifest[], packs: readonly PackSummary[]): Shelf[] {
  const used = new Set(packs.map(shelfKey));
  const tabs: Shelf[] = [];
  for (const c of categories) {
    const own = c.shelves.length ? c.shelves.map((s) => ({ shelf: s.id, label: s.label })) : [{ shelf: '', label: c.displayName }];
    for (const s of own) {
      const key = `${c.id}:${s.shelf}`;
      if (used.has(key)) tabs.push({ key, categoryId: c.id, ...s, category: c.displayName });
    }
  }
  return tabs;
}

/** The top switch's groups, in first-seen order; each group's tabs keep manifest order. */
export function shelfGroups(tabs: readonly Shelf[]): ShelfGroup[] {
  const groups: ShelfGroup[] = [];
  for (const t of tabs) {
    const id = t.shelf || t.key;
    const g = groups.find((x) => x.id === id);
    if (g) g.tabs.push(t);
    else groups.push({ id, label: t.label, tabs: [t] });
  }
  return groups;
}

export { aNoun, capitalized, countOf, ITEM_NOUN, nounFor, type Noun } from './noun';
import { nounFor, type Noun } from './noun';

export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: async () => (await api.categories()).categories, staleTime: 10 * 60_000 });
}

/** What items are called in copy, e.g. { one: 'bottle', many: 'bottles' }. "item" until the categories are in. */
export function useNoun(): Noun {
  return nounFor(useCategories().data);
}

/** What one item of `categoryId` is called ("bag", "product"), for screens about that item; the app-wide noun otherwise. */
export function useCategoryNoun(categoryId: string | null | undefined): Noun {
  const categories = useCategories().data;
  return categories?.find((c) => c.id === categoryId)?.noun ?? nounFor(categories);
}

/** Whether packs of `categoryId` can be opened. True until the categories are in (the API refuses anyway). */
export function useRippable(categoryId: string | null | undefined): boolean {
  return useCategories().data?.find((c) => c.id === categoryId)?.rippable !== false;
}

/** Whether `categoryId` is marked Coming soon: its packs show, dimmed, and don't open. */
export function useComingSoon(): (categoryId: string | null | undefined) => boolean {
  const categories = useCategories().data;
  return (categoryId) => categories?.find((c) => c.id === categoryId)?.comingSoon === true;
}

/** The pack list with the manifests it came with (one cache entry for every screen that lists packs). */
export function usePacks() {
  return useQuery({ queryKey: ['packs'], queryFn: () => api.packs() });
}
