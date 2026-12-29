export interface LegoItem {
  v: 1;
  category: 'lego';
  id: string;
  title: string;
  set: number;
  kind: string;
  angles: [yaw: number, pitch: number];
  guesses: string[];
  credits: { source: string; author: string; license: string; changes: string }[];
  /** Gzipped header and signed varints. Coordinates in quarter LDraw units. */
  assembly?: string;
  box: { mm: [number, number, number]; pieces?: number; age?: string; ageSource?: string; source?: string };
  skin: { file: string; placement: 'carton front'; projection: 'front orthographic' };
  /** The assembled set: packed mesh and the photo that is projected on it. */
  built?: { file: string; skin: string };
  shape?: { file: string; angles: [number, number, number]; color: number };
}

export type Assembly = {
  // vertices, then triangles with a palette index (-1 inherits from placement)
  parts: [number[], number[]][];
  palette: number[];
  // template, colour, 3x4 row-major transform and wheel axle index
  placements: number[][];
  axles: number[][];
};
