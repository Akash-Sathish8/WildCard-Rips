/** OWNER: art. A bag's JSON. Thousandths of the photo's longer side; x to the right, y down from its top, z towards the viewer. */
export type Pt = [x: number, y: number];
/** Two numbers lie on the bag's front (`on`) or at z = 0. */
export type At = [x: number, y: number, z?: number];

export type Finish = 'leather' | 'smooth' | 'pebble' | 'patent' | 'suede' | 'cloth' | 'metal' | 'satin' | 'thread' | 'clear';
export interface Mat {
  c: string;
  f?: Finish;
  /** The patch of the photo it is made of, repeated: for prints, weaves, exotic skins. */
  tile?: 1;
  /** How strong the grain is: 1 as made. */
  grain?: number;
}

interface Common {
  m: string;
  /** The photo is on what faces the front. Bodies, panels and straps: unless 0. Plates and the rest: only if 1. 2: only in front of the bag's middle, for a strap that goes on behind it. */
  photo?: 0 | 1 | 2;
  /** 1: the same piece again behind the bag. 2: only behind. */
  back?: 1 | 2;
}

/** The bag itself: the photo's outline with depth. */
export interface Body extends Common {
  k: 'body';
  line: Pt[];
  holes?: Pt[][];
  /** Half its depth by height: [y, half depth]. */
  d: [number, number][];
  /** How far in from its edge it is still rounding: small a box, large a pillow. */
  soft: number;
  /** Half the width of the wall between front and back, as a share of the depth: at the foot, the sides, the top. */
  rim: [foot: number, side: number, top: number];
  /** The side walls fold in by this much at the top. */
  tuck?: number;
  /** Open at the top: the lining is seen. The colour of the lining. */
  mouth?: string;
  /** Bands all round, for the sides and back: [from y, to y, colour, how far they stand out]. */
  zones?: [number, number, string, number?][];
  /** Stitched in a lattice: a crossing, the two ways its lines step, how deep. Only between these heights. */
  quilt?: { at: Pt; a: Pt; b: Pt; deep: number; y?: [number, number] };
  /** Seams or creases pressed in: lines, how deep, how wide. */
  seams?: { p: Pt[]; deep: number; w: number }[];
  /** Gathers: how many across, how deep, from this height (full) to that (gone). */
  folds?: { n: number; deep: number; y: [number, number]; at?: number };
  z?: number;
  /** A cord along the front and back edges: what it is made of, how thick. */
  piping?: [string, number];
}
/** A flap, pocket, tab: lies on the body and follows it. */
export interface Over extends Common {
  k: 'over';
  line: Pt[];
  holes?: Pt[][];
  t: number;
  soft?: number;
  /** Stands off the body: at its top and at its foot. */
  lift?: [number, number];
}
/** A flat piece with a rounded edge: a logo, a lock, a tag. Without z it lies on the bag's front. */
export interface Plate extends Common {
  k: 'plate';
  line: Pt[];
  holes?: Pt[][];
  z?: number;
  t: number;
  e?: number;
  /** Turned about its middle, degrees. */
  r?: [number, number, number];
}
/** A handle, strap, cord, bar, piping: along a line, w across it as seen, d deep. */
export interface Strap extends Common {
  k: 'strap';
  p: At[];
  w: number | number[];
  d: number;
  /** Round instead of a band. */
  round?: 1;
  /** Lies on the bag's front. */
  on?: 1;
  /** Straight from point to point. */
  hard?: 1;
  closed?: 1;
  /** Wound like a rope: turns along its length. */
  twist?: number;
}
export interface Chain extends Common { k: 'chain'; p: At[]; /** A link's length and width, and its wire. */ link: [number, number, number]; on?: 1 }
export interface Ball extends Common { k: 'ball'; at: At[]; r: number; /** Flatter: its share in depth. */ flat?: number; on?: 1; /** Cut like a pyramid. */ cut?: 1 }
/** A ring in the plane of the photo, turned by `r` degrees: half its width and height, its wire, how square. */
export interface Ring extends Common { k: 'ring'; at: At; p: [number, number]; wire: number; sq?: number; r?: [number, number, number]; on?: 1 }
/** Turned round an upright axis: [radius, height above `at`]. */
export interface Turn extends Common { k: 'turn'; at: At; p: [number, number][]; r?: [number, number, number]; on?: 1 }
/** Strands hanging from a line. */
export interface Fringe extends Common { k: 'fringe'; p: At[]; n: number; long: number | number[]; w: number; on?: 1 }

export type BagPart = Body | Over | Plate | Strap | Chain | Ball | Ring | Turn | Fringe;
export interface BagItem {
  v: 1;
  id: string;
  category: 'bags';
  title: string;
  bag: {
    /** The photo's width and height. */
    size: Pt;
    /** The photo, all of its edges carried on outwards. Without it the bag is built from its colours alone. */
    skin?: string;
    /** The photo with what is draped over the body taken away. */
    under?: string;
    /** What the back looks like: the photo with all hardware and lettering taken away. */
    rear?: string;
    /** The repeated patch, and its size. */
    tile?: string;
    tileSize?: Pt;
    /** Where in the photo it lies: a print goes on round the side from there. */
    tileAt?: Pt;
    mats: Record<string, Mat>;
    parts: BagPart[];
    view?: [yaw: number, pitch: number];
  };
}
