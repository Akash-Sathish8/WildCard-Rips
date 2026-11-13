/**
 * BottleSpec and the ItemCard fact readers from BottleArt.swift. Derived from the item's facts,
 * so the same line (brand + name) always gets the same bottle on every device, and the same
 * bottle the iOS app draws.
 */
import type { ItemCard } from '../api/types';
import { hex, type RGBA } from './color';

export type Silhouette = 'tower' | 'block' | 'flask' | 'orb' | 'faceted' | 'travel';
export type Cap = 'metal' | 'gold' | 'resin' | 'wood' | 'stone';

export const SILHOUETTES: readonly Silhouette[] = ['tower', 'block', 'flask', 'orb', 'faceted', 'travel'];
export const CAPS: readonly Cap[] = ['metal', 'gold', 'resin', 'wood', 'stone'];

export interface BottleSpec {
  silhouette: Silhouette;
  cap: Cap;
  /** Juice colour, from the scent family. */
  juice: RGBA;
  /** Dark smoked glass instead of clear. */
  smoked: boolean;
  /** 0…1 of the usable inner height. */
  fill: number;
}

export function juiceForFamily(family: string | null | undefined): RGBA {
  switch ((family ?? '').toLowerCase()) {
    case 'fresh':
      return hex(0xcfe4ee);
    case 'citrus':
      return hex(0xf1e08f);
    case 'aquatic':
      return hex(0x6fb7e0);
    case 'aromatic':
      return hex(0xc9cf8e);
    case 'woody':
      return hex(0xc48e52);
    case 'amber':
      return hex(0xd8742a);
    case 'leather':
      return hex(0x7a4326);
    case 'gourmand':
      return hex(0xb9682c);
    case 'floral':
      return hex(0xedb9c8);
    default:
      return hex(0xd9c08a);
  }
}

const MASK64 = (1n << 64n) - 1n;

/** Stable 64-bit FNV-1a over UTF-8, identical to BottleSpec.hash in Swift. */
export function fnv1a64(s: string): bigint {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(s)) h = ((h ^ BigInt(b)) * 0x100000001b3n) & MASK64;
  return h;
}

/** `item.fact("Brand")`: case-insensitive label match. */
export function fact(item: Pick<ItemCard, 'facts'>, label: string): string | null {
  const l = label.toLowerCase();
  return item.facts.find((f) => f.label.toLowerCase() === l)?.value ?? null;
}

export const brandOf = (item: Pick<ItemCard, 'facts'>) => fact(item, 'Brand');
export const fragranceNameOf = (item: Pick<ItemCard, 'facts'>) => fact(item, 'Fragrance');
export const concentrationOf = (item: Pick<ItemCard, 'facts'>) => fact(item, 'Concentration');
export const sizeLabelOf = (item: Pick<ItemCard, 'facts'>) => fact(item, 'Size');
export const conditionOf = (item: Pick<ItemCard, 'facts'>) => fact(item, 'Condition');
export const familyOf = (item: Pick<ItemCard, 'facts'>) => fact(item, 'Family');

/** "100 ml" -> 100 (Swift `Int(first word)`: digits only, optional sign). */
export function sizeMlOf(item: Pick<ItemCard, 'facts'>): number | null {
  const first = sizeLabelOf(item)?.split(' ').find((p) => p.length > 0) ?? '';
  return /^[+-]?\d+$/.test(first) ? parseInt(first, 10) : null;
}

/** "Partial, 80% full" -> 0.8; everything else is a full bottle. */
export function fillFractionOf(item: Pick<ItemCard, 'facts'>): number {
  const c = conditionOf(item);
  if (!c || !c.toLowerCase().startsWith('partial')) return 1;
  const digits = c.split(/[^0-9]+/).find((p) => p.length > 0);
  if (!digits) return 1;
  return Math.min(Math.max(Number(digits) / 100, 0.05), 1);
}

/** The one badge worth showing on the art: rarity of the bottle itself, then condition. */
export function highlightBadgeOf(item: Pick<ItemCard, 'facts' | 'badges'>): string | null {
  if (item.badges.includes('Discontinued')) return item.badges.find((b) => b.endsWith(' batch')) ?? 'Discontinued';
  const c = conditionOf(item);
  if (c && c !== 'Sealed') return c.split(',').find((p) => p.length > 0) ?? null;
  return null;
}

/** `item.bottle`: how to draw this item's bottle. */
export function bottleSpec(item: Pick<ItemCard, 'facts' | 'title'>): BottleSpec {
  const h = fnv1a64(`${brandOf(item) ?? item.title}|${fragranceNameOf(item) ?? ''}`);
  const shapes: Silhouette[] = ['tower', 'block', 'flask', 'orb', 'faceted'];
  const family = familyOf(item)?.toLowerCase() ?? null;
  return {
    silhouette: (sizeMlOf(item) ?? 100) <= 15 ? 'travel' : shapes[Number(h % BigInt(shapes.length))]!,
    cap: CAPS[Number((h >> 8n) % BigInt(CAPS.length))]!,
    juice: juiceForFamily(family),
    smoked: family === 'leather' || (h >> 16n) % 7n === 0n,
    fill: fillFractionOf(item),
  };
}
