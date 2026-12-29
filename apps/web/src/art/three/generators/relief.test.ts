import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Guess } from '../../../../scripts/three-fit/schema';
import { Feel, type StageHost } from '../stage';
import { foldingWallet } from './folding';
import { zipper } from './zipWallet';
import { dress, edgeHeight, reliefEdge, type Relief } from './relief';
import { front, loft, rim, round, rowAt, volume, type Row } from './shape';

const levels: Row[] = [0, 1].map((y) => ({ y, c: 0, a: 1, ...round(1) }));
const shape = (f: Relief) => dress(levels, f, (y) => rowAt(levels, y));

describe('loft relief', () => {
  it('keeps the label on the projected front face', () => {
    for (const yaw of [-0.45, 0.45]) {
      const r = shape({ value: 'prism', yaw, depth: 0.5 });
      const [, nx, nz] = front(r, 0, 0.5);
      expect(nx / nz).toBeCloseTo(Math.tan(yaw), 4);
      expect(Math.max(...Array.from({ length: 80 }, (_, i) => reliefEdge(r[0]!, i)[0]))).toBeCloseTo(1, 3);
    }
  });

  it('dips at the measured fold and leaves the socket level', () => {
    const rows = shape({ value: 'wave', crest: [0, 0.12, 0.04], depth: 0.7 });
    expect(edgeHeight(rows.at(-1)!, 0)).toBeCloseTo(0.88);
    expect(edgeHeight(rows[0]!, 0)).toBe(0);
    const solid = loft(rows, { foot: 0, top: 1 });
    expect(volume(solid)).toBeGreaterThan(2);
    solid.dispose();
  });

  it('meets a circular bore with a downward facing lip under a hexagon', () => {
    const rows = shape({ value: 'cut', n: 6, depth: 0.95 });
    const lip = rim(rows[0]!, { y: 0, c: 0, a: 0.4, ...round(0.4) }, 1);
    const p = lip.attributes.position!;
    const index = lip.index!;
    let area = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const twice = (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a)) - (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a));
      expect(twice).toBeGreaterThanOrEqual(0);
      area += twice / 2;
    }
    expect(area).toBeCloseTo(2.85 - Math.PI * 0.16, 2);
    lip.dispose();
  });

  it('has outward faces and finite normals across repeated cuts', () => {
    for (const value of ['ribs', 'rings', 'knurl', 'cut', 'studs'] as const) {
      const solid = loft(shape({ value, n: 12 }), { top: 1, foot: 0 });
      expect(volume(solid)).toBeGreaterThan(2);
      expect(solid.attributes.normal!.array.every(Number.isFinite)).toBe(true);
      solid.dispose();
    }
  });
});

describe('wallet motion', () => {
  const host = { changed() {}, reduced: false } as StageHost;

  it('opens both folds in order and tucks the inner flap before closing', () => {
    const guess = <T extends string>(value: T): Guess<T> => ({ value, confidence: 1, by: 'script' });
    const wallet = foldingWallet(host, {
      category: 'wallets', v: 1, id: 'test', title: 'Trifold', brand: null, heightCm: 10,
      view: { keep: [0, 120], turn: 0, box: [0, 0, 120, 100] }, flags: [], symmetry: 1,
      split: { confidence: 1 }, print: { confidence: 1 }, width: 4800, left: -2400, art: [],
      parts: [{
        kind: 'leather', foot: 0, top: 4000, width: 4800, path: 'M-2400 0l4800 0 0 4000 -4800 0Z',
        fill: { down: [[0, '#282828']], across: Array.from({ length: 9 }, () => [0, 0, 0]) },
      }],
      wallet: {
        type: guess('trifold'), fold: guess('left'), leather: '#282828', texture: guess('smooth'), evenness: 1,
        stitching: { sides: [], color: null, inset: 0, confidence: 0 },
      },
    });
    const feel = new Feel();
    const tap = () => {
      wallet.act('open', true);
      for (let i = 0; i < 720 && wallet.busy(); i++) {
        wallet.step(1 / 120, feel);
        const { hinge, flap } = wallet.state();
        if (Number(flap) > 0.05) expect(Number(hinge)).toBeGreaterThan(2);
      }
      expect(wallet.busy()).toBe(false);
      return wallet.state();
    };
    expect(tap().hinge).toBeGreaterThan(2);
    expect(tap().flap).toBeGreaterThan(2);
    expect(tap().hinge).toBeLessThan(0.05);
    wallet.dispose?.();
  });

  it('stops the slider at both ends and goes idle', () => {
    const chain = zipper(host, { at: 3400, start: 1600, top: false, brass: false }, 1, 1 / 4000, new THREE.MeshBasicMaterial());
    for (const end of [-0.45, 0.4]) {
      chain.act('zip', true);
      for (let j = 0; j < 480 && chain.busy(); j++) chain.step(1 / 120);
      chain.sync();
      expect(chain.state().slider).toBeCloseTo(end, 3);
      expect(chain.busy()).toBe(false);
    }
  });
});
