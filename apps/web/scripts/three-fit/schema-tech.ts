import type { Art, Fill, Guess, View } from './schema';

export type TechKind = 'speaker' | 'desktop' | 'camera' | 'controller' | 'laptop' | 'earbuds' | 'watch' | 'glasses' | 'tablet' | 'phone' | 'headphones' | 'input' | 'other';
export type Port = [x: number, y: number, width: number, height: number];

/** Normalized lengths (one unit high, y up). Print uses the shared 4000-unit convention. */
export interface TechItem {
  v: 1;
  category: 'tech';
  id: string;
  title: string;
  kind: TechKind;
  view: View;
  symmetry: number;
  width: number;
  split: { confidence: number; };
  flags: string[];
  photo?: string;
  skin?: { file: string; projection: "camera"; width: number; height: number; /** Rows at the foot of the picture that are not photo: a print for hidden parts. */ extra?: number; /** Keep the photo's whites as they are. */ whites?: true };
  /** A cut badge instead of the print's: x, y, size. */
  mark?: [number, number, number];
  /** Corner radius of the case, if measured. */
  round?: number;
  /** A reduced mesh beside the item, printed from the photo's camera. */
  scan?: { file: string; focal: number; aspect: number; glow?: number };
  back?: string;
  /** A tower with lobed rubber ends (generators/tech/lobed.ts). */
  lobed?: import('../../src/art/three/generators/tech/lobed').Lobed;
  /** Loose pieces sold with the item, each an outline in the item's own units (generators/tech/beside.ts). */
  beside?: { path: [number, number][]; depth: number; round: number; z: number; color: string; metal?: number; rough?: number; pale?: boolean }[];
  /** Assembled from parts in centimetres, seen by its own photo camera (generators/tech/built). */
  built?: { kind: string; size?: number; form: Record<string, number | number[]>; shot: { yaw: number; pitch: number; roll: number; far: number; high: number; x: number; y: number; aspect: number; pose?: 'photo' }; look?: Record<string, string> };
  spec?: { mm: [number, number, number]; source: string; scope?: string };
  camera?: { distance?: number; horizon?: number; angles: [number, number, number]; limits: [number, number, number]; from: string };
  repair?: { box: number[]; radius: number; filled: number; method: string };
  wrist?: { case: number[]; screen: number[]; loop: number[][]; radius: number; bandWidth:number };
  trace?: { lens: [number,number][]; rim: [number,number][] };
  ramps?: string[][];
  selection?: string;
  variant?: string;
  /** A headphone's own colours, #rrggbb. Without them: the ones its variant is drawn in. */
  tones?: { shell: string; pad: string; band: string };
  references?: string[];
  model?: 'mesh' | 'built' | 'imac' | 'portable' | 'charging' | 'handheld' | 'stick' | 'board' | 'tag' | 'lamp' | 'echo' | 'doorbell' | 'bank' | 'standCamera' | 'party' | 'slab' | 'notebook' | 'band' | 'frames' | 'phones' | 'trackpad' | 'shellMouse' | 'pill' | 'tower' | 'monitor' | 'mat' | 'computer' | 'buds' | 'pod' | 'orb' | 'keyboard' | 'deck' | 'remote' | 'transmitter' | 'pad' | 'pedal' | 'mouse';
  sections?: [number, number, number][];
  offset?: boolean;
  red?: boolean;
  keys?: Port[];
  dark?: boolean;
  mesh?: boolean;
  /** Key legends in quarter photo pixels from the top left of the tight box. */
  legends?: string;
  depth?: Guess<number>;
  guesses?: string[];
  fill?: Fill;
  art?: Art[];
  ports?: Port[];
  seam?: number;
  profile?: [radius: number, y: number][];
}
