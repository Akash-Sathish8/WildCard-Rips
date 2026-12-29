/** A golf hitting net: a sheet that hangs back between two poles, a cloth target on it, a hem along the ground and two bowed rods. 100 photo pixels = 1 unit. */
import * as T from 'three';
import { look, smooth, sweep, type Maker, type P2, type P3 } from './core';
import { ring } from './mats';

const PI = Math.PI, clamp = (t: number) => Math.min(1, Math.max(0, t));
/** Reads a smooth curve given as rising pairs (where, value). */
const along = (pairs: P2[]) => (t: number) => {
  let i = 0; while (i < pairs.length - 2 && t > pairs[i + 1]![0]) i++;
  const [a, b] = [pairs[i]!, pairs[i + 1]!], p = pairs[i - 1] ?? a, q = pairs[i + 2] ?? b, h = b[0] - a[0], u = clamp((t - a[0]) / h);
  const m = i ? (b[1] - p[1]) / (b[0] - p[0]) : (b[1] - a[1]) / h, n = i < pairs.length - 2 ? (q[1] - a[1]) / (q[0] - a[0]) : (b[1] - a[1]) / h;
  return (2 * u ** 3 - 3 * u * u + 1) * a[1] + (u ** 3 - 2 * u * u + u) * h * m + (3 * u * u - 2 * u ** 3) * b[1] + (u ** 3 - u * u) * h * n;
};
/** A sheet over a square of (u, v); side 1 faces the player, -1 faces away. */
function sheet(at: (u: number, v: number) => P3, nu: number, nv: number, side: number, scale: number) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = at(i / nu, j / nv); pos.push(...p); uv.push(p[0] * scale, p[1] * scale); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; if (side > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export function hitnet(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.skirt = 1;
  const X = (x: number) => (x - 320) / 100, Y = (y: number) => (312 - y) / 100, depth = k.n('depth');
  const line = (name: string) => { const l = k.a(name); return along(Array.from({ length: l.length / 2 }, (_, i) => [l[2 * i]!, l[2 * i + 1]!] as P2)); };
  // Everything below is read in photo pixels: the poles by height, the top and the hem by width.
  const left = line('left'), right = line('right'), top = line('top'), foot = line('foot'), y0 = 12, y1 = 552;
  const own = { print: 1, tol: .5, graze: .3 };
  const weave = k.canvas(256, 256, (d) => {
    d.fillStyle = c.gap!; d.fillRect(0, 0, 256, 256); d.lineCap = 'round';
    for (const [w, v] of [[9, c.halo!], [5, c.cord!]] as [number, string][]) { d.strokeStyle = v; d.lineWidth = w; for (let i = -4; i < 9; i++) for (const s of [-1, 1]) { d.beginPath(); d.moveTo(i * 64, 0); d.lineTo(i * 64 + s * 256, 256); d.stroke(); } }
    d.fillStyle = c.cord!; for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) if ((x + y) % 2 === 0) { d.beginPath(); d.arc(x * 32, y * 32, 6.5, 0, 7); d.fill(); }
  });
  if (weave) { weave.wrapS = weave.wrapT = T.RepeatWrapping; weave.anisotropy = 16; }
  const mesh = (o: object) => look(weave ? '#ffffff' : c.gap!, { rough: .95, ...(weave ? { map: weave } : {}), ...o });
  // How far the net hangs back: most in the middle, nothing at the poles, with soft folds near them.
  const hang = (u: number, v: number) => { const a = Math.sin(PI * clamp(u)), e = Math.exp(-(((Math.min(u, 1 - u) - .13) / .09) ** 2)); return -depth * a ** .7 * (.42 + .58 * Math.sin(PI * (.12 + .74 * v))) - .05 * e * Math.sin(u * 62) * clamp(v * 1.6) * clamp((1 - v) * 5); };
  const net = (u: number, v: number, off = 0): P3 => {
    let y = y0 + (y1 - y0) * v; const l0 = left(y), r0 = right(y), x = l0 + (r0 - l0) * u; y = top(x) + (foot(x) - top(x)) * v;
    const l = left(y), r = right(y); return [X(l + (r - l) * u), Y(y), hang(u, v) + off];
  };
  const [nu, nv] = k.fast ? [24, 12] : [80, 48];
  k.add(sheet(net, nu, nv, 1, 2.4), mesh(own), g, [0, 0, 0], 0);
  k.add(sheet((u, v) => net(u, v, -.02), nu, nv, -1, 2.4), mesh({ print: 0 }), g, [0, 0, 0], 0);
  // Target: a square of cloth on the net, printed in front and plain behind.
  const tl = line('tleft'), tr = line('tright'), tt = line('ttop'), tb = line('tfoot');
  const cloth = (off: number) => (u: number, v: number): P3 => { let y = 150 + 248 * v; const x = tl(y) + (tr(y) - tl(y)) * u; y = tt(x) + (tb(x) - tt(x)) * v; const U = (x - left(y)) / (right(y) - left(y)), V = (y - top(x)) / (foot(x) - top(x)); return [X(x), Y(y), hang(U, V) + off * (1 - .5 * Math.max(Math.abs(2 * u - 1), Math.abs(2 * v - 1)) ** 8)]; };
  k.add(sheet(cloth(.05), 26, 26, 1, 1), look(c.cloth!, { rough: .75, ...own }), g, [0, 0, 0], 0);
  k.add(sheet(cloth(-.06), 26, 26, -1, 1), look(c.cloth!, { rough: .85, print: 0 }), g, [0, 0, 0], 0);
  // Hem: one clean padded band along the ground, and a thin bound cord along the top.
  const hem = k.a('hem') as P2, N = k.fast ? 16 : 48;
  const row = (v: number) => Array.from({ length: N + 1 }, (_, i) => net(i / N, v, -.01));
  k.add(sweep(row(1), (i) => ring(1, k.fast ? 6 : 12).map(([a, b]) => { const s = .5 + .5 * Math.sin(PI / 2 * Math.min(1, Math.min(i, N - i) / N * 5)); return [a * hem[1] * s, b * hem[0] * s] as P2; }), [0, 0, 1]), look(c.hem!, { rough: .9, print: 0 }), g, [0, 0, 0], .8);
  k.add(sweep(row(0), () => ring(.014, 5), [0, 0, 1]), look('#4a4a4b', { rough: .9, print: 0 }), g, [0, 0, 0], .8);
  // Poles, bowed rods with their pale sleeves, and the short arms that join them.
  const pipe = (pts: number[], r: number, m: T.Material, n = 40) => k.add(sweep(smooth(Array.from({ length: pts.length / 3 }, (_, i) => [X(pts[3 * i]!), Y(pts[3 * i + 1]!), pts[3 * i + 2]!]), k.fast ? 14 : n) as P3[], () => ring(r, k.fast ? 5 : 10), [0, 0, 1]), m, g, [0, 0, 0], .8);
  const black = look(c.pole!, { rough: .45, print: 0 }), rodm = look(c.rod!, { rough: .5, print: 0 }), pale = look('#a9a9aa', { rough: .5, metal: .2, print: 0 }), rp = k.n('pole');
  // On the right the net is wrapped round the pole, so it stands just behind the edge.
  for (const [f, s, z, t] of [[left, 0, .02, 10], [right, -72 * rp, -.03 - rp, 17]] as [typeof left, number, number, number][]) pipe(Array.from({ length: 13 }, (_, i) => { const y = t + (556 - t) * i / 12; return [f(y) + s, y, z]; }).flat(), rp, black, 44);
  const rod = k.n('rod'), a = k.a('rodl'), b = k.a('rodr'), lift = (l: number[]) => Array.from({ length: l.length / 2 }, (_, i) => [l[2 * i]!, l[2 * i + 1]!, .02]).flat();
  pipe(lift(a), rod, rodm, 80); pipe(lift(b), rod, rodm, 60);
  // The photo cuts the upper right rod off, so it bows back behind its pole.
  pipe([629, 297, .02, 623, 270, -.12, 614, 200, -.3, 607, 110, -.3, 600, 50, -.2, 596, 20, -.1], rod, rodm, 40);
  pipe([4, 297, .02, 26, 297, .02], .055, black, 4); pipe([right(297), 297, .02, 630, 297, .02], .05, black, 4);
  pipe([11, 165, .02, 8, 182, .02, 7, 198, .02], rod * 1.35, pale, 10); pipe([9, 396, .02, 13, 412, .02, 16, 430, .02], rod * 1.35, pale, 10); pipe([637, 384, .02, 634.8, 399, .02, 630.8, 428, .02], rod * 1.35, pale, 10);
}
