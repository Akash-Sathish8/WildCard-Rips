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
  if (viewportWidth >= 1280) return 10;
  if (viewportWidth >= 1024) return 8;
  if (viewportWidth >= 768) return 6;
  return PER_SHELF_PHONE;
}

/**
 * Photos are all cut to the same pixel height, so a travel spray and a 200 ml bottle would stand
 * equally tall. The category sets each item's real size as `display.scale` (1 = full size, at most
 * MAX_SCALE, which the layout below is sized for).
 */
export const MAX_SCALE = 1.1;
export function itemScale(scale: number | null | undefined): number {
  return typeof scale === 'number' && Number.isFinite(scale) ? Math.min(MAX_SCALE, Math.max(0.1, scale)) : 0.85;
}

/** Places a wide item (a tote, a palette: wider than tall) takes on a shelf; anything else takes one. */
export function spanOf(aspect: number | null | undefined): number {
  return typeof aspect === 'number' && aspect > 1.05 ? 2 : 1;
}

/**
 * Splits a collection into shelves, in order, each holding `perShelf` places (a wide item takes
 * two; one that doesn't fit starts the next shelf). A bottle's place depends only on what came
 * before it, so nothing already on a shelf moves when a new one arrives.
 */
export function shelves<T>(items: readonly T[], perShelf = PER_SHELF_PHONE, span: (item: T) => number = () => 1): T[][] {
  const out: T[][] = [];
  let used = perShelf;
  for (const item of items) {
    const s = Math.min(perShelf, Math.max(1, span(item)));
    if (used + s > perShelf) {
      out.push([]);
      used = 0;
    }
    out[out.length - 1]!.push(item);
    used += s;
  }
  return out;
}

/** Where each item of a shelf starts, in places (the running total of the spans before it). */
export function placesOf<T>(row: readonly T[], span: (item: T) => number = () => 1): number[] {
  let at = 0;
  return row.map((item) => {
    const start = at;
    at += Math.max(1, span(item));
    return start;
  });
}

/** How many shelves the wall shows for a collection of `count` bottles (or `rows` filled shelves, when items can be wide). */
export function shelfCount(count: number, perShelf = PER_SHELF_PHONE, rows?: number): number {
  return Math.max(MINIMUM_SHELVES, rows ?? Math.ceil(Math.max(count, 0) / perShelf));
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

  bottleWidth(scale: number, aspect?: number | null, span = 1): number {
    const shape = typeof aspect === 'number' && aspect > 0 ? aspect : 0.74;
    return Math.min(this.slotWidth * span * 0.94, this.height(scale) * shape);
  }

  /** Centre of the item's frame starting at place `index` along a shelf, `span` places wide. */
  center(index: number, scale: number, span = 1): { x: number; y: number } {
    return { x: this.inset + this.endClearance + this.slotWidth * (index + span / 2), y: this.base - this.height(scale) / 2 };
  }
}
