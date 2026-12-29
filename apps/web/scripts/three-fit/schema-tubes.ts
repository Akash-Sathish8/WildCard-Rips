import type { Art, Fill, Guess, Hex, View } from './schema';

export type TubeKind = 'actuator' | 'airless' | 'lipstick' | 'stick' | 'gloss' | 'mascara' | 'liner' | 'dropper' | 'tube' | 'pump' | 'pencil' | 'brush' | 'set';
export interface Shell {
  kind: 'cap' | 'body';
  /** Pairs of height, half-width, in 4000ths of overall height. */
  outline: number[];
  /** Successive finishes, ending in thousandths down the part. */
  coats?: [number, Fill][];
  projection?: [number, number, number];
  centers?: number[];
  piston?: Fill;
  /** Optional second finish above the body, measured from its top in thousandths. */
  trim?: { at: number; fill: Fill };
  band?: { at: number; fill: Fill };
  fill: Fill;
}
export interface PiecePose { x: number; y: number; angle: number }
export interface OpenLayout {
  body: PiecePose;
  cap: PiecePose | null;
  flip: boolean;
  handle: number;
  /** A cap that tips over on its way (flip): its printed side ends at the front. */
  print?: 'front';
  /** The cap's mouth is as wide as the wall below it, not as its widest ring. */
  rim?: 'wall';
  /** How far the closed cap's edge slips into a slightly wider body, in the units of the outline. */
  sink?: number;
  nibs?: { base: number; points: { x: number; radius: number; length: number }[] };
}

export interface TubeItem {
  roundAbove?: number;
  facets?: number;
  glossy?: boolean;
  squeeze?: boolean;
  spool?: [number, number];
  reservoir?: [number,number];
  coil?: Hex;
  skin?: {file: string; width: number; height: number};
  lean?: number;
  crimp?: boolean;
  display?: PiecePose & { late?: number; offset: number; part: Shell };
  pieces?: { x: number; scale: number; model: TubeItem }[];
  open?: OpenLayout;
  shadeSource: 'guess' | 'liquid' | 'tip' | 'wand';
  v: 1;
  id: string;
  title: string;
  category: 'makeup';
  heightCm: number;
  brand: string;
  view: View;
  tube: TubeKind;
  symmetry: number;
  flags: string[];
  split: { confidence: number; at: number; bottom: boolean };
  footprint: Guess<'round' | 'rectangular' | 'oval'>;
  guesses: { cap?: string; brush?: 'short' | 'long'; back: string; inside: string; depth: number; shade: Hex; finish: string; size: string };
  parts: Shell[];
  art: Art[];
}
