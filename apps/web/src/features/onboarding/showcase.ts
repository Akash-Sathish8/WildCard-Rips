/**
 * The well-known bottles first-run art shows (the turntable on the account step, the pack faces
 * in How it works). iOS reads them from its bundled photo set by catalog key (MockCatalog.photo);
 * the web finds the same bottles in the live catalog: GET /packs, then the pools of the packs.
 * Public endpoints, so it works signed out.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { ItemCard } from '../../api/types';

/** "Creed Aventus EDP 100 ml" → "creed-aventus-edp-100", the key the iOS photo set uses. */
export function catalogKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\bml\b/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export interface Showcase {
  /** Catalog key → the item, for every bottle that has a photo. */
  byKey: Map<string, ItemCard>;
  /** Packs' best pulls with photos, in shelf order: stand-ins when a key isn't in this catalog. */
  fallback: ItemCard[];
}

async function loadShowcase(): Promise<Showcase> {
  const { packs } = await api.packs();
  const byKey = new Map<string, ItemCard>();
  const fallback: ItemCard[] = [];
  const add = (item: ItemCard) => {
    if (!item.imageUrl) return;
    const key = catalogKey(item.title);
    if (!byKey.has(key)) byKey.set(key, item);
  };
  for (const p of packs) {
    for (const item of p.topItems) {
      add(item);
      if (item.imageUrl && !fallback.some((f) => f.title === item.title)) fallback.push(item);
    }
  }
  // The men's shelf holds the bottles the art uses; its pools are read in parallel.
  const shelf = packs.filter((p) => p.audience === 'him' && p.status === 'active');
  const details = await Promise.all(shelf.map((p) => api.pack(p.id).catch(() => null)));
  for (const d of details) for (const row of d?.odds ?? []) add(row.item);
  return { byKey, fallback };
}

export function useShowcase() {
  return useQuery({ queryKey: ['onboarding', 'showcase'], queryFn: loadShowcase, staleTime: Infinity, gcTime: Infinity, retry: 1 });
}

/** The items for these keys, filling gaps with stand-ins; null until the catalog is in. */
export function pickShowcase(showcase: Showcase | undefined, keys: readonly string[]): ItemCard[] | null {
  if (!showcase) return null;
  const used = new Set<string>();
  const picked: (ItemCard | undefined)[] = keys.map((k) => {
    const item = showcase.byKey.get(k);
    if (item) used.add(item.title);
    return item;
  });
  const spare = showcase.fallback.filter((f) => !used.has(f.title));
  const out = picked.map((item) => item ?? spare.shift());
  return out.every(Boolean) ? (out as ItemCard[]) : null;
}

/** Resolves once every photo has loaded (or failed), so a set swaps in at once, like iOS. */
export function preloadImages(urls: string[]): Promise<void> {
  return Promise.all(
    urls.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = img.onerror = () => resolve();
          img.src = src;
        }),
    ),
  ).then(() => undefined);
}
