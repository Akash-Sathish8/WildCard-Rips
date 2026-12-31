/**
 * Procedural product art: how an item with no photo yet is drawn, by art kind. A category picks
 * its kind in its manifest (`art: 'watch'`); each item can steer it with hints:
 *
 *   seed    string  the same seed always draws the same piece (default: brand|name)
 *   tint    string  the main colour: a name from TINTS ("burgundy", "tan") or "#RRGGBB"
 *   accent  string  the metal: "gold", "silver", "rose", "black", "gunmetal"
 *   variant string  pick a shape outright ("tote", "square", ...) instead of from the seed
 *
 * Everything is drawn in a 72×100 box (the bottle's aspect), standing on the bottom edge, so
 * every kind fits every place the bottle does. Its colours are mirrored in ItemTint.swift: change both.
 */
import type { ItemCard } from '../../api/types';
import { bottleSpec, fnv1a64 } from '../bottle';
import { hex, type RGBA } from '../color';

export const PRODUCT_KINDS = ['watch', 'bag', 'lipstick', 'compact', 'sneaker', 'ring'] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

export const isProductKind = (kind: string): kind is ProductKind => (PRODUCT_KINDS as readonly string[]).includes(kind);

/** Named colours a category can use for `tint`. */
export const TINTS: Record<string, number> = {
  black: 0x1d1d20,
  white: 0xf1eee8,
  cream: 0xeadfc8,
  tan: 0xc08a55,
  camel: 0xb5844c,
  brown: 0x6e4428,
  cognac: 0x9a4f22,
  burgundy: 0x6d1a2a,
  red: 0xb3202c,
  coral: 0xe5685a,
  pink: 0xe58fa8,
  nude: 0xc99a86,
  mauve: 0x9c6b7d,
  plum: 0x5a2346,
  navy: 0x1c2a4a,
  blue: 0x2f5fb3,
  teal: 0x1f7a78,
  green: 0x2f6b46,
  olive: 0x6b6a3a,
  grey: 0x8c8c92,
  silver: 0xc9ccd2,
  gold: 0xd4af5a,
  champagne: 0xe8d3a6,
};

/** Metals for `accent`: [light, mid, dark]. */
export const METALS: Record<string, [number, number, number]> = {
  gold: [0xfbe7a6, 0xd4af5a, 0x8a6a22],
  silver: [0xf4f6f8, 0xbfc4cc, 0x6d737c],
  rose: [0xf8d6c8, 0xd7967e, 0x8e5544],
  black: [0x6a6a70, 0x2a2a2e, 0x0e0e10],
  gunmetal: [0xa4a8ae, 0x5c6066, 0x2a2d31],
};

const MASK = (1n << 64n) - 1n;

/** The drawing's inputs, resolved from the item: shape, colours, and a few seeded choices. */
export interface ProductSpec {
  kind: ProductKind;
  /** Shape within the kind. */
  variant: string;
  tint: number;
  metal: [number, number, number];
  /** 0…1 values for small seeded choices (strap style, stitching, ...). */
  r: [number, number, number];
}

const VARIANTS: Record<ProductKind, string[]> = {
  watch: ['round', 'square', 'tonneau'],
  bag: ['tote', 'satchel', 'clutch', 'bucket'],
  lipstick: ['classic', 'slim'],
  compact: ['round', 'square'],
  sneaker: ['low', 'high'],
  ring: ['solitaire', 'band', 'halo'],
};

/** Colours that suit each kind when the item doesn't name one. */
const DEFAULT_TINTS: Record<ProductKind, string[]> = {
  watch: ['black', 'navy', 'white', 'green', 'champagne', 'blue'],
  bag: ['black', 'tan', 'cognac', 'burgundy', 'cream', 'olive', 'navy'],
  lipstick: ['red', 'nude', 'mauve', 'coral', 'plum', 'pink', 'burgundy'],
  compact: ['nude', 'pink', 'cream', 'coral', 'mauve'],
  sneaker: ['white', 'black', 'navy', 'red', 'grey', 'cream'],
  ring: ['white', 'blue', 'red', 'green', 'pink'],
};

const DEFAULT_METALS: Record<ProductKind, string[]> = {
  watch: ['silver', 'gold', 'rose', 'gunmetal'],
  bag: ['gold', 'silver', 'gold'],
  lipstick: ['gold', 'black', 'silver', 'rose'],
  compact: ['gold', 'silver', 'rose', 'black'],
  sneaker: ['silver', 'black'],
  ring: ['gold', 'silver', 'rose'],
};

export function parseTint(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const named = TINTS[v.toLowerCase()];
  if (named !== undefined) return named;
  const m = /^#?([0-9a-f]{6})$/i.exec(v.trim());
  return m ? parseInt(m[1]!, 16) : null;
}

export function productSpec(item: Pick<ItemCard, 'display' | 'title'>, kind: ProductKind): ProductSpec {
  const { brand, name, art } = item.display;
  const hints = art.hints;
  const seed = typeof hints.seed === 'string' ? hints.seed : `${brand ?? item.title}|${name}`;
  const h = fnv1a64(seed);
  const pick = <T,>(list: readonly T[], shift: bigint) => list[Number((h >> shift) % BigInt(list.length))]!;
  const variants = VARIANTS[kind];
  const variant = typeof hints.variant === 'string' && variants.includes(hints.variant) ? hints.variant : pick(variants, 0n);
  const tint = parseTint(hints.tint) ?? TINTS[pick(DEFAULT_TINTS[kind], 8n)]!;
  const metal = METALS[typeof hints.accent === 'string' ? hints.accent.toLowerCase() : ''] ?? METALS[pick(DEFAULT_METALS[kind], 16n)]!;
  const unit = (shift: bigint) => Number(((h >> shift) & MASK & 0xffffn)) / 0xffff;
  return { kind, variant, tint, metal, r: [unit(24n), unit(40n), unit(48n)] };
}

/**
 * The colour an item lights its stage with (the glow behind it on cards and thumbnails, the
 * caustic in the vault): a bottle's juice, a product's tint, else a warm neutral.
 */
export function stageTint(item: Pick<ItemCard, 'display' | 'title'>): RGBA {
  const kind = item.display.art.kind;
  if (kind === 'bottle') return bottleSpec(item).juice;
  if (isProductKind(kind)) return hex(productSpec(item, kind).tint);
  return hex(0xd9c08a);
}
