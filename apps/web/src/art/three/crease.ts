import type { BufferGeometry } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Units across, at least: what `toCreasedNormals` needs to tell a shape's corners apart. */
const ROOM = 1000;

/**
 * three's `toCreasedNormals`, at any size. It takes corners less than 0.01 apart for one: on a shape
 * a tenth of a unit wide that joins far more than it should, which rounds small detail off and takes seconds.
 */
export function creased(g: BufferGeometry, angle: number): BufferGeometry {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const size = Math.max(max.x - min.x, max.y - min.y, max.z - min.z);
  if (!(size > 0) || size >= ROOM) return toCreasedNormals(g, angle);
  // A power of two: scaling there and back leaves every position as it was.
  const k = 2 ** Math.ceil(Math.log2(ROOM / size));
  const p = g.attributes.position!.array;
  for (let i = 0; i < p.length; i++) p[i]! *= k;
  const out = toCreasedNormals(g, angle);
  for (const a of new Set([p, out.attributes.position!.array])) for (let i = 0; i < a.length; i++) a[i]! /= k;
  out.boundingBox = g.boundingBox = null;
  return out;
}
