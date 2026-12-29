/** Small block speaker in knitted cloth: smooth panels on both ends, top and bottom, a carry loop at one corner. y up, x along the block. */
import * as T from 'three';
import { box, look, rrect, slab, sweep, type Maker, type P2, type P3 } from './core';

/** Round the block's section by arc length from the middle of the top, towards the front: z, y and the outward normal. */
function round(D: number, H: number, r: number) {
  const f = D / 2 - r, v = H - 2 * r, q = r * Math.PI / 2, half = 2 * f + v + 2 * q;
  const side = (s: number): [number, number, number, number] => {
    if (s < f) return [s, H / 2, 0, 1];
    s -= f; if (s < q) { const a = s / r; return [f + r * Math.sin(a), H / 2 - r + r * Math.cos(a), Math.sin(a), Math.cos(a)]; }
    s -= q; if (s < v) return [D / 2, H / 2 - r - s, 1, 0];
    s -= v; if (s < q) { const a = s / r; return [f + r * Math.cos(a), -H / 2 + r - r * Math.sin(a), Math.cos(a), -Math.sin(a)]; }
    return [f - (s - q), -H / 2, 0, -1];
  };
  return { half, at: (s: number): [number, number, number, number] => { const p = side(Math.min(half, Math.abs(s))); return s < 0 ? [-p[0], p[1], -p[2], p[3]] : p; } };
}
/** A sheet of rows of points with a picture laid along it. */
export function sheet(rows: P3[][], uv: (i: number, j: number) => P2) {
  const w = rows[0]!.length, pos: number[] = [], st: number[] = [], idx: number[] = [];
  rows.forEach((r, i) => r.forEach((p, j) => { pos.push(...p); st.push(...uv(i, j)); if (i && j) { const d = i * w + j; idx.push(d - w - 1, d - w, d, d - w - 1, d, d - 1); } }));
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(st, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
export function gospeaker(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all';
  const own = { print: .96, tol: .35, graze: .42 }, bare = { print: 0 };
  const [W, H, D, r, e] = k.a('body') as [number, number, number, number, number], R = round(D, H, r);
  const knit = k.canvas(64, 64, (d) => { d.fillStyle = '#1a1a1b'; d.fillRect(0, 0, 64, 64); for (let i = 0; i < 2; i++) for (let j = -1; j < 3; j++) { d.save(); d.translate(i * 32 + 16, j * 32 + 16 + i * 16); d.rotate(i ? .55 : -.55); const l = d.createLinearGradient(-13, 0, 13, 0); l.addColorStop(0, '#2b2b2c'); l.addColorStop(.5, '#4a4a4b'); l.addColorStop(1, '#262627'); d.fillStyle = l; d.beginPath(); d.ellipse(0, 0, 14, 8.5, 0, 0, 7); d.fill(); d.restore(); } });
  if (knit) knit.wrapS = knit.wrapT = T.RepeatWrapping;
  const cloth = look(knit ? '#ffffff' : c.cloth!, { rough: .95, ...own, ...(knit ? { map: knit } : {}) }), panel = look(c.panel!, { rough: .7, ...own, graze: .3 }), band = look(c.band!, { rough: .9, ...own, graze: .3, double: true }), seam = look('#161617', { rough: .9, ...bare }), foot = look('#1c1c1d', { rough: .95, ...bare });
  // Cloth: once round the block, drawn in at both ends.
  const cols = k.fast ? 64 : 120, turn = 9, rows: P3[][] = [], along: number[] = [];
  const add = (x: number, inset: number, u: number) => { const q = inset ? round(D - 2 * inset, H - 2 * inset, Math.max(.2, r - inset * .75)) : R; along.push(u); rows.push(Array.from({ length: cols + 1 }, (_, j) => { const [z, y] = q.at((j / cols * 2 - 1) * q.half); return [x, y, z] as P3; })); };
  for (let i = 0; i <= turn; i++) { const a = i / turn * Math.PI / 2; add(-W / 2 + e * (1 - Math.cos(a)), e * (1 - Math.sin(a)), -W / 2 + e - e * (Math.PI / 2 - a)); }
  for (let i = 1; i < 12; i++) { const x = (W / 2 - e) * (i / 6 - 1); add(x, 0, x); }
  for (let i = turn; i >= 0; i--) { const a = i / turn * Math.PI / 2; add(W / 2 - e * (1 - Math.cos(a)), e * (1 - Math.sin(a)), W / 2 - e + e * (Math.PI / 2 - a)); }
  // rows run left to right and columns back over the top to the front, so the sheet faces out
  k.add(sheet(rows, (i, j) => [along[i]! / .36, (j / cols * 2 - 1) * R.half / .36]), cloth, g, [0, 0, 0], 0);
  // End panels in a dark groove.
  for (const s of [-1, 1]) {
    const p = new T.Group(); p.position.set(s * W / 2, 0, 0); p.rotation.y = s * Math.PI / 2; g.add(p);
    const pw = D - 2 * e, ph = H - 2 * e, pr = Math.max(.2, r - e * .75), shape = (o: number) => (i: number) => rrect(pw + 2 * o - 2 * i, ph + 2 * o - 2 * i, Math.max(.05, pr + o - i), 10);
    k.add(slab(shape(.12), .3, .02, 0, 2), seam, p, [0, 0, -.19], .5);
    k.add(slab(shape(-.05), .3, .09, 0, 4), panel, p, [0, 0, -.1], .5);
    k.mark(s < 0 ? 'endL' : 'endR', 0, 0, .05, p); if (s < 0) { k.mark('endT', 0, ph / 2, .03, p); k.mark('endB', 0, -ph / 2, .03, p); }
  }
  // Smooth panels let into the cloth above and below, following its curve.
  const [wide, ts, tr] = k.a('top') as P3, tw = Math.min(wide, W / 2 - e * .95);
  for (const up of [1, -1]) {
    const n = 40, m = 20, list: P3[][] = [];
    for (let i = 0; i <= n; i++) {
      const x = -tw * Math.cos(i / n * Math.PI), d = Math.max(0, Math.abs(x) - (tw - tr)), a = ts - tr + Math.sqrt(Math.max(0, tr * tr - d * d));
      list.push(Array.from({ length: m + 1 }, (_, j) => { const u = j / m * 2 - 1, edge = Math.min(1, Math.min((1 - Math.abs(u)) * a, tw - Math.abs(x)) / .12), [z, y, nz, ny] = R.at(u * a), o = -.03 + .06 * Math.sqrt(Math.max(0, edge)); return [x, up * (y + ny * o), up * (z + nz * o)] as P3; }));
    }
    k.add(sheet(list, () => [0, 0]), panel, g, [0, 0, 0], 0);
    if (up < 0) for (const s of [-1, 1]) k.add(box(.7, 1.1, .1, .3, .03), foot, g, [s * (tw - 1.1), -H / 2 - .02, 0]).rotation.x = Math.PI / 2;
    else { k.mark('topL', -tw, H / 2, 0); k.mark('topR', tw, H / 2, 0); }
  }
  // Loop: a thick woven band. Both ends run into the block through a slot plate on its end; the band lies a little
  // slanted, so it shows its width from every side.
  const [y0, lean, long, belly] = k.a('loop') as [number, number, number, number], z = k.n('loopz'), w = k.n('loopw'), t = .075, x0 = W / 2 - .3, hang = new T.Group(); hang.position.set(x0, y0, z); g.add(hang);
  const steps = k.fast ? 40 : 60, pts = Array.from({ length: steps + 1 }, (_, i) => { const a = Math.PI * i / steps, u = long * Math.sin(a) ** 1.5, v = -belly * Math.sin(2 * a) * Math.sin(a) ** .6 - .1 * Math.cos(a); return [u * Math.cos(lean) - v * Math.sin(lean), u * Math.sin(lean) + v * Math.cos(lean), 0] as P3; });
  k.add(sweep(pts, () => [[-w / 2 + .04, -t], [w / 2 - .04, -t], [w / 2, -t * .5], [w / 2, t * .5], [w / 2 - .04, t], [-w / 2 + .04, t], [-w / 2, t * .5], [-w / 2, -t * .5]] as P2[], [.3, -.35, .88]), band, hang, [0, 0, 0], .5);
  const slot = new T.Group(); slot.position.set(W / 2 + .06, y0, z); slot.rotation.y = Math.PI / 2; g.add(slot);
  k.add(box(w + .3, 1.05, .14, .3, .05), seam, slot, [0, 0, -.05], .5);
  k.joint(hang, 'Swing the loop', (t) => { hang.rotation.z = -.45 * t; });
}
