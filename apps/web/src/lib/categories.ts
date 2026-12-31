/**
 * Categories as the apps see them: everything category-specific (what an item is called, the
 * shelves on the Packs screen) comes from the server's manifests, so a new category shows up
 * with no app change. Port: apps/ios/Rip/Core/Categories.swift.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

export { EVERYONE, packsOn, shelfGroups, shelfKey, shelvesFor, type Shelf, type ShelfGroup } from './shelves';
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

/** What `categoryId`'s fixed-odds chase items are called ("console"), next to their odds. */
export function useChaseNoun(categoryId: string | null | undefined): Noun {
  return useCategories().data?.find((c) => c.id === categoryId)?.chaseNoun ?? { one: 'chase item', many: 'chase items' };
}

/** Whether packs of `categoryId` can be opened. True until the categories are in (the API refuses anyway). */
export function useRippable(categoryId: string | null | undefined): boolean {
  return useCategories().data?.find((c) => c.id === categoryId)?.rippable !== false;
}

/** The pack list with the manifests it came with (one cache entry for every screen that lists packs). */
export function usePacks() {
  return useQuery({ queryKey: ['packs'], queryFn: () => api.packs() });
}
