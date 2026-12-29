/**
 * What fit.mjs writes for each item (three-items/<id>.json). No photo pixels: outlines, flat colours, guesses.
 *
 * Lengths are in units of 1/4000 of the item's height: x from its middle, y up from its foot.
 * Real size: units / 4000 * heightCm. The shop's heightCm is a class average, not a measurement.
 * Paths are SVG path strings using only M, C, l and Z; holes wind the other way.
 */

/** A value nobody measured. `by` says who guessed; `script` keeps the script's answer when a model overruled it. */
export interface Guess<T> {
  value: T;
  confidence: number;
  by: 'script' | 'model' | 'script and model' | 'name' | 'text model';
  script?: T;
}

export type Lab = [number, number, number];
/** Dark edges seen through clear glass: the liquid's surface and, with `floor`, the inner floor of the bottle.
 * They rise towards the side walls by `bow`; `reach` is how far they go, 1 = the wall. The surface moves with the liquid. */
export interface LiquidEdge { color: Hex; width: number; bow: number; reach: number; floor?: { at: number; bow: number; reach: number } }
export type Hex = `#${string}`;

export type CapMaterial = 'metal gold' | 'metal silver' | 'black plastic' | 'clear' | 'wood' | 'other' | 'none';
export type Footprint = 'rectangular' | 'round' | 'oval' | 'other';

export interface Fill {
  /** Colour stops from the top of the part (0) to its foot (1000), straight lines between. */
  down: [number, Hex][];
  /** How nine strips from left to right differ from `down`. */
  across: Lab[];
  /** The same strips at up to five heights, top first. */
  levels?: Lab[][];
}

export interface Part {
  kind: 'cap' | 'collar' | 'body' | 'base' | 'leather';
  path: string;
  top: number;
  foot: number;
  width: number;
  fill: Fill;
  /** Caps and collars. */
  material?: Guess<CapMaterial>;
  /** The part is, or holds, a bare spray head. */
  atomizer?: Guess<boolean>;
}

export interface Art {
  on: Part['kind'];
  kind: 'panel' | 'ink';
  /** Panels only. */
  shape?: 'rect' | 'round' | 'diamond' | 'free';
  color: Hex;
  path: string;
  confidence: number;
}

/** How the photo was straightened, so it can be compared again: kept columns, degrees turned, box in photo pixels. */
export interface View {
  keep: [number, number];
  turn: number;
  box: [number, number, number, number];
}

interface Item {
  v: 1;
  id: string;
  title: string;
  brand: string | null;
  heightCm: number | null;
  view: View;
  flags: string[];
  width: number;
  /** Left edge, so -left is how far the middle is from it. */
  left: number;
  /** 1 = the outline mirrors perfectly. */
  symmetry: number;
  split: { confidence: number };
  parts: Part[];
  /** Panels first, then lettering; at most four colours. */
  art: Art[];
  print: { confidence: number };
  /** A vision model's reading of the flat redraw; only items that passed on numbers were read. */
  read?: { name: 'readable' | 'partly' | 'absent' | 'none on product'; stray: boolean; by: 'model' };
}

export interface PerfumeItem extends Item {
  category: 'fragrances';
  footprint: Guess<Footprint>;
  glass: { clear: Guess<boolean>; tint: Hex; liquid: { at: number; confidence: number; edge?: LiquidEdge } | null };
}

export type WalletType = 'bifold' | 'trifold' | 'card holder' | 'money clip' | 'long or zip' | 'document holder' | 'other';

export interface WalletItem extends Item {
  category: 'wallets';
  wallet: {
    type: Guess<WalletType>;
    fold: Guess<'left' | 'right' | 'top' | 'bottom' | 'none'>;
    /** Card holders: the open edge of each pocket, points from left to right, top pocket first. */
    slots?: [number, number][][];
    leather: Hex;
    /** 1 = one flat colour. */
    evenness: number;
    texture: Guess<'smooth' | 'grain' | 'weave' | 'monogram' | 'other'>;
    stitching: { sides: string[]; inset: number; color: Hex | null; confidence: number };
  };
}

export type ThreeItem = PerfumeItem | WalletItem;

export type Verdict = 'pass' | 'fix' | 'photo';

/** One line of _scores.json. */
export interface Score {
  id: string;
  category: ThreeItem['category'];
  /** Shared outline over joined outline. */
  outline: number;
  /** Mean Lab distance. */
  color: number;
  /** How well lettering lines up; null when neither picture has any. */
  label: number | null;
  /** Share of the face covered by fine photo detail the picture lacks: facets, reflections, pattern, missed print. */
  missed: number;
  risk: string[];
  verdict: Verdict;
}
