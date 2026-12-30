import type { ItemCard } from '../api/types';

/**
 * An item's brand and name on one line ("Creed Aventus", "Hugo Boss Bottled"). The API words it
 * (a house is said once: 12 Dec 2026 user test, "Coach Coach", "Hugo Boss Boss Bottled"); never
 * join `display.brand` and `display.name` in a screen. The join below is only for an answer from
 * an API older than the label.
 */
export function itemLabel(item: Pick<ItemCard, 'title' | 'display'>): string {
  const d = item.display;
  return d.label ?? ([d.brand, d.name].filter(Boolean).join(' ') || item.title);
}

/** Complete name when there is no separate line for the variant. */
export function fullItemLabel(item: Pick<ItemCard, 'title' | 'display'>): string {
  return item.display.fullLabel ?? item.title;
}

/**
 * A size stays with its unit when a line wraps: "100 ml" never leaves "ml" alone on the next line
 * (12 Dec 2026 user test, sizes-05). The space becomes a no-break space.
 */
export function keepUnits(text: string): string {
  return text.replace(/(\d)\s+(fl\.?\s?oz|ml|oz|mm|cm|g|in(?=\s*(?:·|$))|GB|TB)\b/gi, (_, n: string, unit: string) => `${n}\u00a0${unit.replace(/\s/g, '\u00a0')}`);
}
