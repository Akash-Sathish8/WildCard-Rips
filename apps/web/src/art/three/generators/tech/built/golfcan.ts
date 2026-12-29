/** Golf speaker: an upright can with a chrome line at both ends, cloth round the sides and back, and a long flat display let into a collar on the front. x right, y up, z to the front. */
import * as T from 'three';
import { look, rings, type Maker, type P2, type P3 } from './core';

export function golfcan(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = Number(c.skirt ?? 2);
  const own = { print: .97, tol: .3, graze: .34 }, n = k.fast ? 72 : 144, D = Math.PI / 180;
  const [rt, yt, rb, yb] = k.a('can') as [number, number, number, number];
  const R = (y: number) => rb + (rt - rb) * Math.min(1, Math.max(0, (y - yb) / (yt - yb)));
  const weave = k.canvas(64, 64, (d) => {
    d.fillStyle = c.gap!; d.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const up = (i + j) % 2; d.fillStyle = up ? c.thread! : c.thread2!; d.beginPath(); d.ellipse(i * 16 + 8, j * 16 + 8, up ? 8 : 6.4, up ? 5.6 : 7.4, .5, 0, 7); d.fill(); }
  });
  if (weave) { weave.wrapS = weave.wrapT = T.RepeatWrapping; }
  // The studio's light and dark bands run along the can: read off the photo near both ends, they go on where it sees nothing.
  const bands = k.canvas(256, 64, (d) => {
    const rows = [c.bandsTop!, c.bandsLow!].map((q) => q.match(/.{6}/g)!.map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))));
    for (let y = 0; y < 64; y++) { const e = d.createLinearGradient(0, 0, 256, 0), t = y / 63; rows[0]!.forEach((a, i) => e.addColorStop(i / (rows[0]!.length - 1), `rgb(${a.map((v, j) => Math.round(v + (rows[1]![i]![j]! - v) * t)).join()})`)); d.fillStyle = e; d.fillRect(0, y, 256, 1); }
  });
  const banded = (f: T.BufferGeometry) => { const p = f.attributes.position!; f.setAttribute('uv', new T.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => [Math.atan2(p.getX(i), p.getZ(i)) / (2 * Math.PI) + .5, (p.getY(i) - yb) / (yt - yb)]).flat(), 2)); return f; };
  const body = look(bands ? '#ffffff' : c.body!, { rough: .5, emit: .75, ...own, ...(bands ? { map: bands } : {}) }), capped = look(c.foot!, { rough: .7, print: 0 }), line = look(c.chrome!, { rough: .16, metal: .9, print: 0 }), chrome = look(c.chrome!, { rough: .16, metal: .9, ...own }), foot = look(c.foot!, { rough: .7, ...own }), pit = look(c.pit!, { rough: .9, ...own }), disc = look(c.disc!, { rough: .55, ...own });
  const cloth = look(weave ? '#ffffff' : c.thread!, { rough: .95, ...own, ...(weave ? { map: weave } : {}) }), seam = look(c.seam!, { rough: .9, ...own }), glass = look(c.glass!, { rough: .12, coat: .6, print: 1, tol: .3, graze: .3, emit: .55 }), rim = look(c.rim!, { rough: .35, ...own });
  const turn = (rows: P2[], m: T.Material, crease = .5) => k.add(rings(rows.map(([r, y]) => Array.from({ length: n }, (_, i) => { const a = -i / n * 2 * Math.PI; return [Math.max(r, 1e-3) * Math.sin(a), y, Math.max(r, 1e-3) * Math.cos(a)] as P3; })), { cap: false }), m, g, [0, 0, 0], crease);
  // The can, then each end: chrome line, soft edge, a floor falling in towards the opening, a groove and the drum.
  {
    const p: number[] = [], uv: number[] = [], ix: number[] = [], M = 9;
    for (let i = 0; i <= n; i++) for (let j = 0; j < M; j++) { const a = (i / n * 2 - 1) * Math.PI, y = yb + (yt - yb) * j / (M - 1); p.push(R(y) * Math.sin(a), y, R(y) * Math.cos(a)); uv.push(i / n, j / (M - 1)); if (i < n && j < M - 1) { const s = i * M + j; ix.push(s, s + M, s + 1, s + 1, s + M, s + M + 1); } }
    const f = new T.BufferGeometry(); f.setAttribute('position', new T.Float32BufferAttribute(p, 3)); f.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); f.setIndex(ix); f.computeVertexNormals(); k.add(f, body, g, [0, 0, 0], 0);
  }
  const [ch, bulge, edge, lip, fall, hole, deep, drum, dome] = k.a('end') as [number, number, number, number, number, number, number, number, number];
  for (const [r, y, s, h] of [[rb, yb, -1, ch], [rt, yt, 1, k.n('line')]] as const) {
    const q = r / rb, at = (d: number) => y + s * d;
    turn([[r - .012, at(-.004)], [r + bulge * .7, at(h * .2)], [r + bulge, at(h * .5)], [r + bulge * .6, at(h * .85)], [r - .014, at(h)]], s > 0 ? line : chrome, .7);
    turn([[r - .014, at(h - .004)], [r - .018, at(h + .012)], [edge * q + .012, at(lip - .02)], [edge * q, at(lip)], [edge * q - .03, at(lip + .008)], [(edge * .5 + hole * .5) * q, at(lip * .5 + fall * .5 + .006)], [hole * q + .02, at(fall + .004)], [hole * q, at(fall - .015)]], s > 0 ? capped : foot, .5);
    turn([[hole * q, at(fall - .014)], [hole * q - .012, at(-deep)], [drum * q, at(-deep)]], pit, .5);
    turn([[drum * q, at(-deep - .02)], [drum * q - .004, at(-deep * .5)], [drum * q - .03, at(-deep * .5 + .02)], [drum * q * .6, at(-deep * .5 + dome * .75)], [.001, at(-deep * .5 + dome)]], disc, .5);
  }
  // Cloth: from one side round the back to the other, its corners rounded.
  const [a0, top, foot2, rx, ry] = k.a('cloth') as [number, number, number, number, number], tile = k.n('tile');
  const patch = (grow: number, lift: number, m: T.Material) => {
    const N = k.fast ? 40 : 120, M = 6, p: number[] = [], uv: number[] = [], ix: number[] = [], w = rx + grow, h = ry + grow, from = a0 - grow / rb / D;
    for (let i = 0; i <= N; i++) {
      // closer together at both corners
      const t = i / N, e = t < .3 ? .5 * (t / .3) ** 1.8 * .3 : t > .7 ? 1 - .5 * ((1 - t) / .3) ** 1.8 * .3 : .15 + (t - .3) / .4 * .7, a = (from + (360 - 2 * from) * e) * D, d = Math.min(a - from * D, (360 - from) * D - a) * rb;
      const cut = d < w ? h * (1 - Math.sqrt(Math.max(0, 1 - (1 - d / w) ** 2))) : 0, hi = top + grow - cut, lo = foot2 - grow + cut;
      for (let j = 0; j <= M; j++) { const y = lo + (hi - lo) * j / M, r = R(y) + lift; p.push(r * Math.sin(a), y, r * Math.cos(a)); uv.push(a * rb / tile, y / tile); }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
    const f = new T.BufferGeometry(); f.setAttribute('position', new T.Float32BufferAttribute(p, 3)); f.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); f.setIndex(ix); f.computeVertexNormals();
    k.add(f, m, g, [0, 0, 0], 0);
  };
  patch(.014, .004, seam); patch(0, .009, cloth);
  // Display: a long pill, its glass level with the collar round it; the collar runs down into the can.
  const [w, h, mid, z, frame, collar] = k.a('pane') as [number, number, number, number, number, number], m = k.fast ? 24 : 48;
  const pill = (o: number): P2[] => { const r = w / 2 + o, l = h / 2 - w / 2, q: P2[] = []; for (const s of [1, -1]) { for (let i = 0; i <= m; i++) { const a = i / m * Math.PI; q.push([s * r * Math.cos(a), mid + s * (l + r * Math.sin(a))]); } for (let i = 1; i < 12; i++) q.push([-s * r, mid + s * l * (1 - 2 * i / 12)]); } return q; };
  const ground = (x: number, y: number) => Math.sqrt(Math.max(0, R(y) ** 2 - x * x));
  const slope = [[0, 0], [.08, .05], [.22, .2], [.45, .5], [.7, .8], [.9, .96], [1, 1.03]] as P2[];
  k.add(banded(rings([...slope.slice().reverse().map(([o, d]) => pill(o * collar).map(([x, y]) => [x, y, z - (z - ground(x, y) + .006) * d] as P3)), pill(-.012).map(([x, y]) => [x, y, z - .012] as P3)], { cap: false })), body, g, [0, 0, 0], .9);
  k.add(rings([pill(-.004).map(([x, y]) => [x, y, z - .05] as P3), pill(-.004).map(([x, y]) => [x, y, z - .004] as P3), pill(-.01).map(([x, y]) => [x, y, z + .002] as P3), pill(-frame).map(([x, y]) => [x, y, z + .002] as P3)], { cap: false }), rim, g, [0, 0, 0], .6);
  k.add(rings([pill(-frame + .002).map(([x, y]) => [x, y, z - .01] as P3), pill(-frame + .001).map(([x, y]) => [x, y, z + .003] as P3), pill(-w * .3).map(([x, y]) => [x, y, z + .003] as P3), pill(-w * .49).map(([x, y]) => [x, y, z + .003] as P3)]), glass, g, [0, 0, 0], .6);
  const on = (name: string, x: number, y: number) => k.mark(name, x, y, z);
  on('padT', 0, mid + h / 2); on('padB', 0, mid - h / 2); on('padL', -w / 2, mid); on('padR', w / 2, mid);
  for (const [name, a, y] of [['chromeF', -30, yb], ['chromeL', -80, yb], ['topF', -30, yt], ['topL', -90, yt]] as const) k.mark(name, R(y) * Math.sin(a * D), y, R(y) * Math.cos(a * D));
}
