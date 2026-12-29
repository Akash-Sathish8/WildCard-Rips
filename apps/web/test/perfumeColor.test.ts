import { describe, expect, it } from 'vitest';
import type { Art, Fill, Part } from '../scripts/three-fit/schema';
import { clearShoulder } from '../src/art/three/generators/bottle';
import { fillTexture } from '../src/art/three/generators/seen';

const body: Part = { kind: 'body', top: 3000, foot: 0, width: 2000, path: '', fill: { across: [], down: [] } };
const glints = 'M0 2900l400 0 0 12-400 0ZM-300 2680l600 0 0 24-600 0ZM-200 2590l300 0 0 10-300 0Z';
const letter = 'M0 2100l100 0 0 200-100 0ZM20 2120l0 160 60 0 0-160Z';
const ink: Art = { kind: 'ink', on: 'body', color: '#252525', confidence: 1, path: glints + letter };

describe('perfume glass', () => {
  it('removes clustered dark shoulder reflections without filling a letter counter', () => {
    expect(clearShoulder(ink, body).path).toBe(letter);
    expect(ink.path).toBe(glints + letter);
  });

  it('keeps isolated strokes, panels and gold details', () => {
    const path = 'M0 2900l400 0 0 12-400 0Z' + letter;
    expect(clearShoulder({ ...ink, path }, body).path).toBe(path);
    expect(clearShoulder({ ...ink, kind: 'panel' }, body).path).toBe(ink.path);
    expect(clearShoulder({ ...ink, color: '#ddb75a' }, body).path).toBe(ink.path);
  });

  it('distinguishes a few small glints from a faceted shoulder or a tall glyph', () => {
    const small = [2900, 2800, 2700].map((y) => `M0 ${y}l120 0 0 14-120 0Z`).join('');
    const tall = 'M300 2700l20 0 0 130-20 0Z';
    const clean = (path: string) => clearShoulder({ ...ink, path }, body).path;
    expect(clean(small + letter)).toBe(letter);
    expect(clean(small + tall)).toBe(small + tall);
    expect(clean(small.repeat(5))).toBe(small.repeat(5));
  });

  it('keeps a label band from casting a dark patch outside its boundary', () => {
    const across: Fill['across'] = Array.from({ length: 9 }, () => [0, 0, 0]);
    const fill: Fill = {
      down: [[0, '#333333'], [495, '#333333'], [505, '#eeeeee'], [1000, '#eeeeee']],
      across,
      levels: [across, [[-55, 0, 0], ...across.slice(1)]],
    };
    const map = fillTexture(fill, 1, true);
    const { data, width } = map.image;
    expect(data![width * 4 * 76]).toBeCloseTo(51, 0);
    expect(data![width * 4 * 84]).toBeLessThan(135);
    map.dispose();
  });
});
