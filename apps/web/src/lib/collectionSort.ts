/**
 * How the collection's shelves are ordered and which category they show. Mirrors
 * apps/ios/Rip/Core/CollectionSort.swift; both remember the choice on the device.
 */
import type { PullView } from '../api/types';
import { rarityRank } from './rarity';

export type CollectionSort = 'recent' | 'value' | 'rarity';

export const SORTS: readonly { id: CollectionSort; label: string }[] = [
  { id: 'recent', label: 'Recent' },
  { id: 'value', label: 'Value' },
  { id: 'rarity', label: 'Rarity' },
];

export const isSort = (v: unknown): v is CollectionSort => v === 'recent' || v === 'value' || v === 'rarity';

const time = (p: PullView) => Date.parse(p.createdAt);
const value = (p: PullView) => BigInt(p.item.fmvCents);
const cmp = (a: bigint | number, b: bigint | number) => (a > b ? -1 : a < b ? 1 : 0);

/** Newest first; most valuable first; rarest first (ties: most valuable, then newest). */
export function sortPulls(pulls: readonly PullView[], sort: CollectionSort): PullView[] {
  const out = [...pulls];
  switch (sort) {
    case 'recent':
      return out.sort((a, b) => cmp(time(a), time(b)));
    case 'value':
      return out.sort((a, b) => cmp(value(a), value(b)) || cmp(time(a), time(b)));
    case 'rarity':
      return out.sort((a, b) => cmp(rarityRank(a.rarity), rarityRank(b.rarity)) || cmp(value(a), value(b)) || cmp(time(a), time(b)));
  }
}

/** The category ids the pulls span, in first-seen order. Chips show only when there are two or more. */
export function categoriesIn(pulls: readonly PullView[]): string[] {
  const seen: string[] = [];
  for (const p of pulls) if (!seen.includes(p.item.categoryId)) seen.push(p.item.categoryId);
  return seen;
}

/** 'all', or a category the pulls still have; anything else falls back to all. */
export function filterPulls(pulls: readonly PullView[], category: string): PullView[] {
  if (category === 'all' || !categoriesIn(pulls).includes(category)) return [...pulls];
  return pulls.filter((p) => p.item.categoryId === category);
}

/** A remembered setting, or the fallback in private mode. */
export function remembered(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: not remembered.
  }
}
