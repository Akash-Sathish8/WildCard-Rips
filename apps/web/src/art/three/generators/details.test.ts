import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Part } from '../../../../scripts/three-fit/schema';
import { innerRows } from './cavity';
import { stitches } from './leather';
import { paint } from './seen';
import { mount } from './settings';
import { loft, round, volume } from './shape';
import { surface } from './surface';

const part: Part = {
  kind: 'cap', path: 'M-500 0l1000 0 0 1000 -1000 0Z', width: 1000, foot: 0, top: 1000,
  fill: { down: [[0, '#ffffff']], across: [] },
};
const rows = [0, 0.5, 1].map((y) => ({ y, a: 0.5, c: 0, ...round(0.5) }));

describe('bottle details', () => {
  it('leaves plain parts and their shader keys alone', () => {
    const group = new THREE.Group();
    const m = new THREE.MeshPhysicalMaterial();
    const key = m.customProgramCacheKey();
    const compile = m.onBeforeCompile;
    mount(group, part, rows, 0.001);
    expect(group.children).toHaveLength(0);
    expect(surface(m, part, 0.001)).toBe(m);
    expect(m.onBeforeCompile).toBe(compile);
    expect(m.customProgramCacheKey()).toBe(key);
    m.dispose();
  });

  it('keeps the painted glass shader and separates different finishes in the cache', () => {
    const seen = new THREE.Texture();
    const compile = (value: string) => {
      const m = paint(new THREE.MeshPhysicalMaterial(), { seen, veil: 0.1 });
      const decorated = { ...part, finish: { value, pitch: 32 } };
      surface(m, decorated, 0.001);
      const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
      m.onBeforeCompile(shader as Parameters<typeof m.onBeforeCompile>[0], {} as THREE.WebGLRenderer);
      expect(shader.fragmentShader).toContain('cover * coating');
      expect(shader.vertexShader).toContain('stock = position.xz');
      expect(shader.uniforms).toHaveProperty('seenMap.value', seen);
      expect(shader.uniforms).toHaveProperty('etch.value.z', 0.032);
      m.dispose();
      return m.customProgramCacheKey();
    };
    expect(compile('mesh')).not.toEqual(compile('flutes'));
    seen.dispose();
  });

  it('uses the traced floor and shoulder while keeping the contents inside the wall', () => {
    const inside = innerRows(rows, 0.05, 0.001, {
      value: [[100, 125], [200, 300], [800, 400], [950, 600]], by: 'model', confidence: 0.8,
    });
    expect(inside[0]!.a).toBeCloseTo(0.125);
    expect(inside.find((r) => r.y === 0.5)!.a).toBeCloseTo(0.35);
    expect(inside.every((r) => r.a <= 0.45 && r.rx <= r.a)).toBe(true);
    expect(rows[0]!.a).toBe(0.5);
    const solid = loft(inside, { foot: 0, top: 1 });
    expect(volume(solid)).toBeGreaterThan(0);
    expect(solid.attributes.normal!.array.every(Number.isFinite)).toBe(true);
    solid.dispose();
  });

  it('seats an entire row of stones relative to the moving cap', () => {
    const group = new THREE.Group();
    const cap = { ...part, setting: { value: 'stones', rings: [[750, 8, 25, 0]], color: '#ffddaa' } };
    mount(group, cap, rows, 0.001, 0.5);
    expect(group.children).toHaveLength(2);
    for (const child of group.children) {
      const m = child as THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>;
      expect(m.count).toBe(8);
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, matrix);
        const p = new THREE.Vector3().setFromMatrixPosition(matrix);
        expect(p.y).toBeCloseTo(0.25);
        expect(Math.hypot(p.x, p.z)).toBeCloseTo(0.5);
      }
      m.geometry.dispose();
      m.material.dispose();
      m.dispose();
    }
  });
});

it('thread too fine to see is not sewn', () => {
  expect(stitches([[0, 0], [1, 0]], 0, () => 0, 0.002).count).toBe(0);
});

it('shorter stitches cover the same run with finer thread', () => {
  const line: [number, number][] = [[0, 0], [0.31, 0]];
  const regular = stitches(line, 0, () => 0);
  const fine = stitches(line, 0, () => 0, 0.5);
  expect(regular.count).toBe(10);
  expect(fine.count).toBe(20);
  for (const m of [regular, fine]) {
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
    m.dispose();
  }
});
