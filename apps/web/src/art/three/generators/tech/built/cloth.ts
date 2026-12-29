/** Woven and knitted goods: a band swept along a path, with threads that follow it. */
import * as T from 'three';
import { smooth, sweep, type Maker, type P2, type P3 } from './core';

/** A band with a texture grid of `unit` cm a repeat, told by its middle line. */
export function strap(line: number[][], section: (i: number, t: number) => P2[], unit: number, side: P3 = [1, 0, 0], loop = false) {
  const path = line as P3[], g = sweep(path, section, side, loop), n = section(0, 0).length, count = g.attributes.position!.count, uv = new Float32Array(count * 2);
  let long = 0;
  path.forEach((p, i) => {
    if (i) long += Math.hypot(p[0] - path[i - 1]![0], p[1] - path[i - 1]![1], p[2] - path[i - 1]![2]);
    section(i, i / (path.length - 1)).forEach(([x, y], j) => { uv[(i * n + j) * 2] = (x + y * .5) / unit; uv[(i * n + j) * 2 + 1] = long / unit; });
  });
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return g;
}

/** One repeat of the weave: slanted stitches in rows. */
export function weave(k: Maker, base: string, dark: string, light: string, rows = 4, slant = .5) {
  const draw = (c: CanvasRenderingContext2D, w: number, h: number) => {
    c.fillStyle = dark; c.fillRect(0, 0, w, h);
    const s = w / rows;
    for (let y = -1; y <= rows; y++) for (let x = -1; x <= rows; x++) {
      c.save();
      c.translate((x + .5) * s, (y + .5 + (x & 1) * .5) * s);
      c.rotate(slant);
      const g = c.createLinearGradient(-s * .4, 0, s * .4, 0);
      g.addColorStop(0, base); g.addColorStop(.45, light); g.addColorStop(1, base);
      c.fillStyle = g;
      c.beginPath(); c.ellipse(0, 0, s * .36, s * .56, 0, 0, 7); c.fill();
      c.restore();
    }
  };
  const map = k.canvas(128, 128, draw);
  if (map) map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}
export const course = (list: number[], width: number, count: number) => smooth(Array.from({ length: list.length / width }, (_, i) => list.slice(i * width, i * width + width)), count);
