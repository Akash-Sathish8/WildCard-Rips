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

/** True when the item is drawn as a bottle (glass, liquid, the drawn fallback); everything else is its photo. */
export function isBottle(item: Pick<ItemCard, 'display'>): boolean {
  return item.display.art.kind === 'bottle';
}

const hintString = (v: unknown) => (typeof v === 'string' ? v : null);

/**
 * `item.bottle`: how to draw this item's bottle, from the category's art hints (`seed`, `family`,
 * `fill`, `travel`). The same seed always draws the same bottle, on every device.
 */
export function bottleSpec(item: Pick<ItemCard, 'display' | 'title'>): BottleSpec {
  const { brand, name, art } = item.display;
  const hints = art.hints;
  const h = fnv1a64(hintString(hints.seed) ?? `${brand ?? item.title}|${name}`);
  const shapes: Silhouette[] = ['tower', 'block', 'flask', 'orb', 'faceted'];
  const family = hintString(hints.family)?.toLowerCase() ?? null;
  const fill = typeof hints.fill === 'number' ? Math.min(Math.max(hints.fill, 0.05), 1) : 1;
  return {
    silhouette: hints.travel === true ? 'travel' : shapes[Number(h % BigInt(shapes.length))]!,
    cap: CAPS[Number((h >> 8n) % BigInt(CAPS.length))]!,
    juice: juiceForFamily(family),
    smoked: family === 'leather' || (h >> 16n) % 7n === 0n,
    fill,
  };
}
