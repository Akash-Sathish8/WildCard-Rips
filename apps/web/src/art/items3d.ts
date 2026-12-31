/**
 * OWNER: art. The one way from an item to what is seen of it: its 3D model, or that model's still
 * (scripts/three-stills.mjs). Never the shop's photo: nothing else in the app reads `imageUrl`
 * (test/items3d.test.ts), which is used here only as the item's name, `…/<id>.<hash>.webp`.
 * A new model needs no code: its JSON and a line in _passes.json (vite.config.ts threeItems).
 */
import models from 'virtual:models';
import gift from './gift.webp?no-inline';
import { readModels } from './modelIndex';

type Pictured = { imageUrl?: string | null };

/** A model's still: its hash, and whether it comes in a box of its own (LEGO). */
const drawn = readModels(models);

/** Stands in, in 3D, for an item whose model isn't there: nothing is ever a tile with a name on it. */
const GIFT = 'wildcard-gift';

/** The item's own 3D model, or null when it has none yet. */
export function modelOf(item: Pictured | null | undefined): string | null {
  const id = item?.imageUrl?.split('/').pop()!.split('.')[0];
  return id && drawn(id) ? id : null;
}

/** What is shown of an item: its own model, else the gift box. */
export const shownModel = (item: Pictured | null | undefined): string | null => modelOf(item) ?? (item && drawn(GIFT) ? GIFT : null);

/** The gift box, small: for an item whose still can't be fetched. A file of its own, not in the first download. */
export const giftHere: string = gift;

/** Fetched well after the page is in use, so it is here before a picture fails, even once the line is gone. */
export function keepGift(): void {
  const get = () => void (new Image().src = gift);
  const quiet = () => void setTimeout(() => (typeof requestIdleCallback === 'function' ? requestIdleCallback(get) : get()), 5_000);
  if (document.readyState === 'complete') quiet();
  else window.addEventListener('load', quiet, { once: true });
}

/**
 * The still of what is shown of the item, cut out, standing on its foot. `small`: for tiles in lists.
 * `boxed`: as it comes out of a rip, a LEGO set in its shut box; everything else looks the same.
 */
export function stillOf(item: Pictured | null | undefined, as?: 'small' | 'boxed'): string | null {
  const id = shownModel(item);
  if (!id) return null;
  const { hash, box } = drawn(id)!;
  return `/assets/stills/${id}.${hash}${as === 'small' ? '.s' : as === 'boxed' && box ? '.b' : ''}.webp`;
}

/** The item a pack's box shows: its best one with a model. */
export const frontOf = <T extends Pictured>(best: readonly T[]): T | null => best.find((i) => modelOf(i)) ?? null;

/** What `imageUrl` holds for an item the app itself makes up from a model (How it works). */
export const pictured = (id: string): Required<Pictured> => ({ imageUrl: `${id}.webp` });
