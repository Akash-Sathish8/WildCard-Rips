import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Feel } from '../stage';
import { setJewelry, type Setting } from './setting';
import { front, round } from './shape';
import { tassels } from './tassel';

const rows = [0, 1].map(y => ({ y, a: 1, c: 0, ...round(1) }));

function decorate(details: Setting, offset = 0) {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  setJewelry({
    kind: 'cap', foot: 0, top: 1000, width: 2000, path: '', fill: { down: [], across: [] }, ...details,
  }, rows, group, 0.001, offset, textures);
  return { group, textures };
}

describe('applied ornaments', () => {
  it('leaves a plain part alone', () => {
    const { group, textures } = decorate({});
    expect(group.children).toHaveLength(0);
    expect(textures).toHaveLength(0);
  });

  it('seats a stone and bezel on the curved face in moving cap coordinates', () => {
    const { group } = decorate({ stones: [[600, 750, 50]], cabochons: [[-600, 750, 40]] }, 0.5);
    expect(group.children).toHaveLength(3);
    group.position.y = 1.5;
    for (const child of group.children) {
      const point = child.getWorldPosition(new THREE.Vector3());
      expect(point.y).toBeCloseTo(1.75);
      expect(point.z).toBeCloseTo(front(rows, point.x, 0.75)[0]);
    }
    expect(group.children[2]!.rotation.y).toBeLessThan(0);
  });

  it('spaces the links between the rim and clasp in one instance buffer', () => {
    const { group } = decorate({ seal: {
      circle: [0, 200, 100], edge: '#ffff00', face: '#000000', engraving: [], chain: { top: 900, links: 12 },
    } });
    const links = group.children[0]!.children.find(o => o instanceof THREE.InstancedMesh)!;
    expect(links.count).toBe(12);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < links.count; i++) {
      links.getMatrixAt(i, matrix);
      expect(matrix.elements.every(Number.isFinite)).toBe(true);
      expect(matrix.elements[13]).toBeCloseTo(0.875 - i * 0.05);
    }
  });

  it('lets the tied fringe swing after a tap and return to rest', () => {
    const group = new THREE.Group();
    const trim = tassels({
      anchor: [0, 900, 40], color: '#ffeecc',
      cords: [{ path: [[0, 800, 60], [10, 600, 70]], end: [10, 250, 70], radius: 20 }],
    }, 0.001, group);
    const pivot = group.children[0]!;
    const feel = new Feel();
    expect(trim.busy()).toBe(false);
    trim.grab({ object: pivot.children[0] } as THREE.Intersection)!.end!(true);
    trim.step(1 / 120, feel);
    expect(pivot.rotation.z).toBeGreaterThan(0);
    for (let i = 0; i < 360; i++) trim.step(1 / 120, feel);
    expect(trim.busy()).toBe(false);
    expect(pivot.rotation.z).toBe(0);
  });
});
