import type { Art, Guess, Hex, View } from './schema';
export type CaseKind = 'palette' | 'compact' | 'jar';

// Image-space lengths in 1/4000 of fitted height. Pan centres measured
// from the middle of the tray horizontally, from its foot vertically.
export type Pan = [
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  color: Hex,
  grain: number
];

export interface Tray {
  print?: Design;
  edgePrint?: Design;
  hingeSpan?: number;
  hinge?: { span: number; rise?: number; at?: number; color?: Hex };
  glass?: boolean;
  reflection?: number;
  lining?: Design;
  table?: Design;
  pressed?: (Design | null)[];
  clear?: boolean;
  lip?: [number, number, number?];
  brush?: { head: Hex; handle: Hex; double: boolean; count: number };
  sleeve?: { motif: string; height: number; color: Hex; foil: Hex };
  w: number;
  h: number;
  r: number;
  shell: Hex;
  rings?: [Hex[], Hex[]];
  inset: number;
  deck: Hex;
  latch: boolean;
  pans: Pan[];
  relief?: string[];
  depth: Guess<number>;
  lid: {
    offset: number;
    w: number;
    h: number;
    r: number;
    taper: number;
    face: Hex;
    lettering: 'traced' | 'plain' | 'vector' | 'skin';
    stop: number;
    edge: Hex;
    angle: number;
    depth: Guess<number>;
  };
}

export interface Pot {
  facet: [
    number,
    number,
    number
  ];
  glass: [
    number,
    Hex
  ][][];
  seam: number;
  shell: Hex;
  product: Hex;
  cap: Hex;
  profile: [
    number,
    number
  ][];
  sides: number;
}

/** One solid of a set, traced in photo pixels. */
export interface Part {
  name: string; color: string; depth: number; z: number; round: number;
  outline?: number[]; lathe?: number[]; axis?: number; yaw?: number;
  /** Ellipses (middle and half sizes) hidden in the photo by a part in front. */
  covered?: [number, number, number, number][];
  /** Where it goes when put together: across, down, forward, width and height factors, turn. */
  to?: [number, number, number, number, number, number];
  /** A hinged lid: it swings shut onto the first part. */
  flip?: boolean;
}

/** A true primitive placed as photographed. Lengths in photo pixels. */
export interface Solid {
  n: string; s: 'r' | 'e' | 'o'; w: number; h: number; d: number; r?: number; taper?: number;
  /** Middle of the front face: across, down, toward the viewer. */
  c: [number, number, number];
  tilt?: number; yaw?: number; turn?: number;
  color: string; side?: string; gloss?: number; print?: boolean; wall?: boolean;
  /** Hinge line (down, forward) and how far the leaf swings. */
  swing?: [number, number, number];
  /** Upright hinge line (across, forward) and swing. */
  swingY?: [number, number, number];
  /** A turned part: pairs of height below c and half width. */
  rows?: number[]; back?: number; metal?: number; dome?: number; under?: number[];
  /** A loose lid: where its front face goes, and its tilt there. */
  to?: [number, number, number, number];
}

/** One closed loft: an outline (round or rounded box) carried along a profile of [inset, height]; inset -1 is the middle. */
export interface CraftedPart {
  n: string; team: string; s: 'e' | 'r' | 'p'; w: number; h: number; r?: number;
  prof: [number, number][]; mats: number[]; at: [number, number, number]; q: [number, number, number, number];
  /** A free outline (s 'p') in a unit box. */
  pts?: [number, number][];
  /** A wide round-over along the far edge: radius, first ring, inset. */
  roll?: [number, number, number];
  /** Tower tiers: [z, w, h, e?, cx?, cy?][]. */
  tiers?: [number, number, number, number?, number?, number?][];
  shut?: boolean;
  /** Soft pillow cushion loops, puff depth, depth scale, cylinder bend. */
  soft?: { loops: number[][]; puff: number; deep?: number; bend?: [number, number] };
  /** Taper exponent on a lip. */
  taper?: number;
  /** A thumb notch in the front of a round part: depth, and how fast it runs out. */
  cut?: [number, number];
  /** A bent bar instead: inner and outer radius, foot, top, first and last angle. */
  arc?: [number, number, number, number, number, number];
}
export interface Crafted {
  /** The photo shows it shut, so its other end is open. */
  shut?: boolean;
  /** Rests on its own lowest point rather than photo bottom. */
  rest?: boolean;
  /** Photographed closed stand. */
  stand?: boolean;
  /** Tallest opened height in photo pixels. */
  tall?: number;
  /** Camera room factor [closed, open]. */
  room?: [number, number];
  /** Label pair when a single action moves all teams together. */
  all?: [string, string];
  /** Independent actions with their labels and tap target teams. */
  acts?: { say: [string, string]; shut?: boolean; tap: string[] }[];
  /** The photographing camera's perspective: its pivot and distance, in photo pixels. */
  lens?: [number, number, number, number];
  atlas: [number, number]; rects: Record<string, [number, number, number, number]>;
  mats: { c?: string; t?: string; wall?: boolean; gloss?: number; metal?: number;
    look?: string;
    mask?: string;
    /** Light caught at grazing angles only: its color, and how far the face must have turned away. */
    sheen?: [string, number];
    /** See-through: how much of the plastic itself shows; pure green in its picture is bare plastic. */
    clear?: number;
    /** Fades as the lid lifts. */
    fade?: boolean }[];
  parts: CraftedPart[];
  balls?: { t: string; m: number; cols: number; at: [number, number, number]; q: [number, number, number, number]; list: [number, number, number, number, number][] };
  moves: { team: string; hinge?: [number, number, number]; axis?: [number, number, number]; angle?: number;
    wide?: number; rides?: string; act?: number;
    path?: [number, number, number][]; spin?: [number, number, number, number]; when?: [number, number] }[];
}

export interface CaseItem {
  crafted?: Crafted;
  /** Outline, color, lettering: against the repaired reference, and against the untouched cut-out. */
  scores?: { repaired: (number | null)[]; cutout: (number | null)[] };
  solids?: Solid[];
  shut?: boolean;
  frame?: [number, number];
  parts?: Part[];
  skin?: { file: string; projection: 'reference'; seam?: number; shift?: number; under?: number };
  v: 1;
  category: 'makeup';
  title: string;
  brand: string;
  heightCm: number | null;
  id: string;
  view: View;
  kind: CaseKind;
  review?: 'pass' | 'photo';
  flags: string[];
  split: {
    confidence: number;
  };
  symmetry: number;
  width: number;
  guesses: string[];
  omissions: string[];
  slot?: [number, number, number];
  tray?: Tray;
  jar?: Pot;
  art: Art[];
}

// Artwork coordinates are measured on the part, with the origin at top left.
// A gradient is an ordered list of pigments, evenly spaced along the Y axis.
export type Mark =
  | [color: Hex, path: string, stroke?: number]
  | [color: Hex, word: string, x: number, y: number, width: number, height: number, font?: string];
export interface Design {
  size: [number, number];
  ground?: Hex[];
  across?: boolean;
  marks: Mark[];
  effect?: 'satin' | 'linen' | 'glitter';
}
