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
      if (used.has(key)) tabs.push({ key, categoryId: c.id, ...s });
    }
  }
  return tabs;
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

/** The pack list with the manifests it came with (one cache entry for every screen that lists packs). */
export function usePacks() {
  return useQuery({ queryKey: ['packs'], queryFn: () => api.packs() });
}
