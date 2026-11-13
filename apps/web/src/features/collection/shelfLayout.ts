/**
 * Where bottles stand on the shelves. Pure layout, so it can be tested. Port of
 * apps/ios/Rip/Features/Collection/ShelfLayout.swift. Phones hold four bottles per shelf (as iOS);
 * wide screens six to eight.
 */

/** Bottles per shelf on phones, filled left to right. */
export const PER_SHELF_PHONE = 4;
/** Shelves on the wall however small the collection: an empty wall still reads as shelving. */
export const MINIMUM_SHELVES = 3;

/** Bottles per shelf for a wall this wide: 4 on phones, 6 to 8 from 768px. */
export function perShelfFor(viewportWidth: number): number {
  if (viewportWidth >= 1024) return 8;
  if (viewportWidth >= 768) return 6;
  return PER_SHELF_PHONE;
}

/**
 * Photos are all cut to the same pixel height, so a travel spray and a 200 ml bottle would stand
 * equally tall. The real size is what sets height here.
 */
export function bottleScale(sizeMl: number | null): number {
  if (sizeMl === null) return 0.85;
  if (sizeMl <= 15) return 0.5;
  if (sizeMl <= 35) return 0.66;
  if (sizeMl <= 60) return 0.78;
  if (sizeMl <= 110) return 0.9;
  if (sizeMl <= 150) return 1.0;
  return 1.1;
}

/** "100 ml" in the item's Size fact -> 100 (ItemCard.sizeMl in BottleArt.swift). */
export function sizeMl(facts: readonly { label: string; value: string }[]): number | null {
  const size = facts.find((f) => f.label.toLowerCase() === 'size')?.value;
  if (!size) return null;
  const n = Number(size.split(' ')[0]);
  return Number.isInteger(n) ? n : null;
}

/**
 * Splits a collection into shelves, in order. A bottle's place depends only on its position in
 * the collection, so nothing already on a shelf moves when a new bottle arrives.
 */
export function shelves<T>(items: readonly T[], perShelf = PER_SHELF_PHONE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += perShelf) out.push(items.slice(i, i + perShelf));
  return out;
}

/** How many shelves the wall shows for a collection of `count` bottles. */
export function shelfCount(count: number, perShelf = PER_SHELF_PHONE): number {
  return Math.max(MINIMUM_SHELVES, Math.ceil(Math.max(count, 0) / perShelf));
}

/** Sizes for the shelves, all derived from the width they are given (ShelfMetrics). */
export class ShelfMetrics {
  constructor(
    readonly width: number,
    readonly perShelf = PER_SHELF_PHONE,
  ) {}

  /** Wall showing at each end of a shelf. */
  get inset(): number {
    return Math.max(12, this.width * 0.035);
  }
  get shelfWidth(): number {
    return this.width - this.inset * 2;
  }
  /** Clear board at each end of the row of bottles. */
  get endClearance(): number {
    return this.shelfWidth * 0.035;
  }
  get slotWidth(): number {
    return (this.shelfWidth - this.endClearance * 2) / this.perShelf;
  }
  /** Height of a full-size bottle. */
  get unit(): number {
    return Math.min(this.slotWidth * 1.8, 200);
  }
  /** Wall between a shelf and the one above it: the tallest size, and air over it. */
  get bay(): number {
    return this.unit * 1.26;
  }
  /** The board, seen from a little above: its top, then its front edge. */
  get topDepth(): number {
    return Math.max(10, this.unit * 0.075);
  }
  get edge(): number {
    return Math.max(8, this.unit * 0.055);
  }
  /** How far the board's back edge draws in at each end. */
  get slant(): number {
    return this.topDepth * 0.7;
  }
  /** One shelf and the wall above it. */
  get rowHeight(): number {
    return this.bay + this.topDepth + this.edge;
  }
  /** Where bottles stand: on the board, a little back from its front edge. */
  get base(): number {
    return this.bay + this.topDepth * 0.6;
  }

  height(scale: number): number {
    return this.unit * scale;
  }

  bottleWidth(scale: number): number {
    return Math.min(this.slotWidth * 0.94, this.height(scale) * 0.74);
  }

  /** Centre of the bottle's frame in place `index` along a shelf. */
  center(index: number, scale: number): { x: number; y: number } {
    return { x: this.inset + this.endClearance + this.slotWidth * (index + 0.5), y: this.base - this.height(scale) / 2 };
  }
}
