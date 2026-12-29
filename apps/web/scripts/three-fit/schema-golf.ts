import type { Fill, Guess, Hex, View } from './schema';
import type { Dozen } from '../../src/art/three/generators/golf/dozen';

export type Equipment = 'optics' | 'driver' | 'wedge' | 'putter' | 'bag' | 'wrist' | 'instrument' | 'accessory';
export type GolfShape = Equipment | 'fitted' | 'carton' | 'receiver' | 'handheld' | 'monitor' | 'overhead' | 'speaker' | 'loop speaker' | 'badge speaker' | 'trainer' | 'watch' | 'tripod' | 'tower' | 'fork' | 'board' | 'mesh';
export interface GolfItem {
  v: 1;
  skin?: { file: string; projection: 'front' | 'unfolded'; width: number; height: number; slab?: number; rear?: boolean; wall?: Hex };
  id: string;
  title: string;
  category: 'golf';
  brand: string | null;
  heightCm: number | null;
  view: View;
  flags: string[];
  /** Perspective fits measure bilateral symmetry on the unwrapped front. */
  sourceSymmetry?: number;
  symmetry: number;
  split: { confidence: number; join?: number };
  kind: string;
  model?: {
    shape: GolfShape;
    dozen?: Dozen;
    /** Solids fitted to an angled photo, in units of the photo height. */
    fit?: FitShape;
    equipment?: {
      variant: string;
      references: string[];
      // Fitted profile stations or dimensions, in the reference pose.
      sections?: number[][];
      dimensions?: number[];
      radii?: number[];
    };
    /** A reduced mesh beside the item, printed from the photo's camera. */
    mesh?: { file: string; focal: number; aspect: number; glow?: number; metal?: boolean; tubes?: { a: [number, number, number]; b: [number, number, number]; r: number; color: string }[]; shaft?: { from: [number, number, number]; dir: [number, number, number]; length: number; grip: number; radius: number; color: string } };
    heightCm: Guess<number>;
    depthCm: Guess<number>;
    back: Guess<Hex>;
    inside: Guess<string>;
    /** Device profile in shared 4000-unit coordinates. */
    outline?: string;
    camera?: { yaw: number; focal: number; horizon: number; aspect: number; ridge: number; width: number; depth: number };
    /** Unfolded print width, height and seam in half-canvas units. */
    atlas?: [number, number, number];
    /** Socket centres and radii as fractions of the cropped width and height. */
    sockets?: [number, number, number, number][];
    stand?: { join: number; axis: number; slope: number; radius: number; rear: number };
    prism?: { yaw: number; pitch: number; roll: number; focal: number; scale: number; x: number; y: number; width: number; radius: number; rim: number; depth: number; topVisible: boolean; aspect: number; lift?: number };
    fork?: { gap: number; disc: number; pivot?: Guess<{ y: number; cut: number; stud: [number, number] }> };
    watch?: { edge: number; top: number; bottom: number; keys: [number, number][] };
    grid?: { path: string; axes: [[number, number], [number, number]] };
    grille?: { bands: [number, number][]; path: string; level: number; top: number; foot: number };
    arc?: [number, number, number, number, number];
    base: Hex;
    fill: Fill;
    /** Flat inks and closed paths in half units of the cropped view, y down. */
    inks: [Hex, string][];
  };
}

export interface FitPart {
  type: 'box' | 'loft' | 'ball' | 'plate';
  /** A plate's profile: the outline, then its holes. */
  pts?: number[][][];
  name?: string;
  color: string;
  bare?: boolean;
  rough?: number;
  metal?: number;
  bands?: { from: number[]; to: number[]; color: string }[];
  /** How squarely a face must have met the camera to carry the photo. */
  fade?: number[];
  /** Side panels as [along, up] polygons in the part's own 0..1 bounds. */
  panels?: { color: string; pts: number[][] }[];
  ridges?: number;
  /** Print whole faces the camera sees, so it always ends at an edge. */
  faces?: 'own' | 'front' | 'face';
  fine?: boolean;
  solid?: {
    all?: boolean;
    shades?: string[];
    window?: number[][];
    farTo?: number;
    ribs?: { count: number; bend?: number; phase: number; dark: number; from: number; to: number; smoothTo?: number };
    back?: { from: number; rise: number; to: number; color: string };
    edge?: { from: number; color: string };
  };
  lin?: boolean;
  k?: number;
  on?: 'front' | 'rear' | 'top' | 'belly';
  t?: number; dy?: number;
  round?: number;
  x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number;
  w?: number; h?: number; d?: number; r?: number; tw?: number; td?: number; sx?: number; sz?: number; lean?: number; rake?: number;
  s?: number[][]; n?: number; rim?: number; len?: number;
}
export interface FitDetail {
  kind: 'lens' | 'eye' | 'key' | 'trim';
  at: [number, number, number];
  normal: [number, number, number];
  r: number;
  thick?: number;
  flush?: boolean;
  part?: number;
  color?: string;
  glass?: string;
  bare?: boolean;
}
export interface FitShape {
  turn: number; parts: FitPart[]; details?: FitDetail[];
  clean?: boolean;
  rear?: number;
  /** Small shifts across the photo (in picture heights, right and down) on an n by n net, so the housing meets the photo's outline. */
  warp?: { n: number; d: number[] };
  /** The skin's lower half is the near side without lettering; the far side wears it mirrored. */
  far?: boolean;
}
