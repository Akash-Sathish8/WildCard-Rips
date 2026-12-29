import { expect, it } from 'vitest';
import { BoxGeometry, IcosahedronGeometry, type BufferGeometry } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { creased } from './crease';

const normals = (g: BufferGeometry) => [...g.attributes.normal!.array].map((v) => Math.round(v * 1e3) / 1e3 + 0);
const bumpy = (r: number) => {
  const g = new IcosahedronGeometry(1, 12);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const k = r * (1 + 0.02 * Math.sin(p.getX(i) * 20) * Math.sin(p.getY(i) * 20));
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  return g;
};

it('gives a small shape the same edges as the same shape large, and moves nothing', () => {
  const small = bumpy(2 ** -5);
  const was = small.attributes.position!.array.slice();
  const out = creased(small, 0.9);
  expect(normals(out)).toEqual(normals(toCreasedNormals(bumpy(2 ** 10), 0.9)));
  expect(out.attributes.position!.array).toEqual(was);
  expect(small.attributes.position!.array).toEqual(was);
});

it('leaves a large shape to three as it is', () => {
  const box = () => new BoxGeometry(2000, 1000, 500);
  expect(creased(box(), 0.5).attributes.normal!.array).toEqual(toCreasedNormals(box(), 0.5).attributes.normal!.array);
});
