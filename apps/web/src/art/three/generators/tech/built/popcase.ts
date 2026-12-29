/** JLab Go Pop ANC: a clear purple case 55.9 x 25.4 x 40.6 mm standing open, one bud in it and one before it. */
import * as T from 'three';
import { box, cyl, look, rings, rrect, slab, smooth, sweep, turned, type Maker, type P2, type P3 } from './core';

const FLAT = -Math.PI / 2;
/** The JLab mark: three arms turned about the middle, as a plate `d` thick. */
function badge(size: number, d: number) {
  const parts: T.Shape[] = [];
  for (let q = 0; q < 3; q++) {
    const a = (q * 2 * Math.PI) / 3, at = (x: number, y: number) => new T.Vector2((x * Math.cos(a) - y * Math.sin(a)) * size, (x * Math.sin(a) + y * Math.cos(a)) * size);
    parts.push(new T.Shape([at(-.08, .1), at(-.08, .66), at(-.56, .38), at(-.56, .12), at(-.3, .27), at(-.3, .02)]));
    parts.push(new T.Shape([at(.06, .1), at(.06, .7), at(.27, .7), at(.27, -.02)]));
  }
  return new T.ExtrudeGeometry(parts, { depth: d, bevelEnabled: false });
}

export function popcase(k: Maker) {
  const g = k.group, W = 5.59, D = k.n('deep'), H = k.n('base');
  g.userData.warp = 'body';
  const clear = look('#7a2a96', { opacity: .78, through: true, rough: .12, coat: 1, print: .94, tol: .6, graze: .3, glow: .7 });
  const deep = look('#27093a', { rough: .3, coat: .4, print: .94, tol: .14, graze: .3 }), rim = look('#75607f', { rough: .3, coat: .6, print: .92, tol: .25, graze: .3 });
  const bright = look('#dc6be6', { rough: .3, coat: .3, print: .98, tol: 9, graze: .1, emit: .8 });
  const gold = look('#e0a23c', { metal: .9, rough: .2, print: .7, tol: .6 });
  const oval = (w: number, d: number, y: number): P3[] => rrect(w, d, Math.min(w, d) * .5, 14, 2.15).map(([x, z]) => [x, y, z]);

  // Three pictures: the lid, the case with the seated bud, the loose bud, each filled in behind what stands before it.
  const layer = (n: number) => { const q = new T.Group(); q.userData.layer = n; g.add(q); return q; };
  const [lidLayer, caseLayer, budLayer] = [layer(0), layer(1), layer(2)] as [T.Group, T.Group, T.Group];

  // Base: a soft tub under a grey lip.
  const base = new T.Group();
  caseLayer.add(base);
  const half = k.a('tub'), rows: P3[][] = [];
  let curve = smooth(half.map((a, i) => [a, -H * (1 - (1 - i / (half.length - 1)) ** 1.9)]), 16);
  curve.push([half.at(-1)! * .62, -H - .012]);
  for (let n = 0; n < 2; n++) curve = curve.flatMap((p, i) => { const q = curve[i + 1]; return !q ? [p] : [...(i ? [] : [p]), [p[0]! * .75 + q[0]! * .25, p[1]! * .75 + q[1]! * .25], [p[0]! * .25 + q[0]! * .75, p[1]! * .25 + q[1]! * .75]]; });
  for (const [a, y] of curve) rows.push(oval(2 * a!, D * (a! / half[0]!) ** k.n('round'), y!));
  k.add(rings(rows), clear, base, [0, -.02, 0], .8);
  const lip: P3[][] = [[W, D, -.2], [W + .02, D + .02, -.1], [W - .03, D - .03, .02], [W - .14, D - .14, .1], [W - .34, D - .34, .1], [W - .5, D - .5, .04], [W - .56, D - .56, -.12], [W - .3, D - .3, -.22]].map(([w, d, y]) => oval(w!, d!, y!));
  k.add(rings(lip, { loop: true }), rim, base, [0, 0, 0], .9);
  // Inside: the deck with its two wells, the battery and the board.
  const well = 1.17, deck = new T.Shape(rrect(W - .5, D - .5, (D - .5) / 2, 12, 2.15).map(([x, y]) => new T.Vector2(x, y)));
  for (const s of [-1, 1]) deck.holes.push(new T.Path(rrect(1.96, 1.8, .9, 12).map(([x, y]) => new T.Vector2(x + s * well, y))));
  k.add(new T.ExtrudeGeometry(deck, { depth: .1, bevelEnabled: false, curveSegments: 6 }), deep, base, [0, -.24, 0]).rotation.x = FLAT;
  for (const s of [-1, 1]) k.add(turned([[1.0, .0], [1.04, -.02], [1.02, -.25], [.85, -.62], [.5, -.86], [0, -.93], [0, -.88], [.48, -.81], [.8, -.58], [.96, -.24]], 40), deep, base, [s * well, -.18, 0]).rotation.x = FLAT;
  const pins = k.a('pins');
  for (const [i, x] of [pins[0]!, pins[1]!].entries()) {
    k.add(cyl(.035, .5, 14, .012), gold, base, [x, pins[2]! - .1, pins[3]!]).rotation.x = FLAT;
    k.add(cyl(.06, .1, 14, .02), gold, base, [x, pins[2]! - .05, pins[3]!]).rotation.x = FLAT;
    k.mark('pin' + i, x, pins[2]! + .1, pins[3]!, base);
  }
  k.add(box(4.6, .5, 1.5, .2, .06), deep, base, [0, -.62, 0]);
  k.add(box(1.9, .75, 1.1, .12, .05), look('#6d3480', { print: 0 }), base, [.2, -1.45, 0]);
  k.add(box(1.1, .5, .9, .1, .04), look('#4b1a60', { print: 0 }), base, [-1.35, -1.35, 0]);
// the status light shines through the tub: it is in the photo's print, nothing stands in front of it
  k.add(box(.95, .34, .08, .16, .03), look('#1a0d22', { print: 0 }), base, [0, -1.15, -D / 2 * .93]);

  // Lid, hinged along the back.
  const lid = new T.Group();
  lid.position.set(0, .06, -D / 2 + .12);
  lidLayer.add(lid);
  const hw = k.n('lidW'), hd = k.n('lidD'), top = k.n('lidH'), shell: P3[][] = [];
  const put = (list: P3[][], w: number, d: number, y: number) => list.push(oval(w, d, y).map(([x, yy, z]) => [x, yy, z + hd / 2 - .12]));
  const outside = look('#b964c8', { rough: .2, coat: .8, print: 0 }), inner: P3[][] = [], rc = k.n('corner');
  for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI / 2, s = Math.sin(a) ** .8; put(shell, hw - 1.5 * (1 - s), hd - 1.5 * (1 - s), top * Math.cos(a) ** .8); }
  put(shell, hw - .02, hd - .02, -.02); put(shell, hw - .08, hd - .08, -.03);
  // the thick edge is darker, as clear plastic is where it is looked at end on
  const lip2: P3[][] = []; put(lip2, hw - .02, hd - .02, -.034); put(lip2, hw - .22, hd - .22, -.034); put(lip2, hw - .25, hd - .25, .03);
  { const f = rings(lip2, { cap: false }), n = f.attributes.normal!; if (n.getY(0) > 0) { const ix = f.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); } f.computeVertexNormals(); } k.add(f, look('#7d2f97', { rough: .3, coat: .4, print: 0 }), lid, [0, 0, 0], 0); }
  put(inner, hw - .24, hd - .24, .0);
  for (let i = 12; i >= 0; i--) { const a = (i / 12) * Math.PI / 2, s = Math.sin(a), y = k.n('deck') - rc * (1 - Math.cos(a)); put(inner, hw - .24 - 2 * rc * (1 - s), hd - .24 - 2 * rc * (1 - s), y); }
  // plain outside; inside a flat ceiling with the photo's mark. Each skin closes its own end.
  const flat = (list: P3[], up: boolean, m: T.Material) => { const f = new T.ShapeGeometry(new T.Shape(list.map(([x, , z]) => new T.Vector2(x, -z)))); f.rotateX(FLAT); if (!up) { const ix = f.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); } f.computeVertexNormals(); } k.add(f, m, lid, [0, list[0]![1], 0], 0); };
  k.add(rings(shell, { cap: false }), outside, lid, [0, 0, 0], .8); { const f = rings(inner, { cap: false }), ix = f.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); } f.computeVertexNormals(); k.add(f, bright, lid, [0, 0, 0], .8); }
  flat(shell[0]!, true, outside); flat(inner.at(-1)!, false, bright);
  k.add(cyl(.1, 2.6, 20), look('#5b3d68', { rough: .4, print: 0 }), lid, [0, -.02, 0]).rotation.y = Math.PI / 2;
  const open = k.n('open');
  lid.rotation.x = -open;
  // the mark inside the lid, raised a little, and the one the photo cannot show on top of it
  const plate = k.add(badge(.42, .03), look('#8f3fa6', { rough: .35, print: 0 }), lid, [-1.15, top + .0, hd / 2 - .12]);
  plate.rotation.x = FLAT;
  k.mark('lidL', -hw / 2, 0, hd / 2 - .12, lid); k.mark('lidR', hw / 2, 0, hd / 2 - .12, lid); k.mark('lidT', 0, 0, hd - .12, lid);

  // A bud: domed shell, cap with the mark, a seam, and the nozzle with its silicone tip.
  const bud = (R: number, flat: number, nozzle: boolean) => {
    const smoke = look('#5a3566', { rough: .18, coat: 1, print: .97, tol: .6, graze: .16 }), mark = look('#a052b4', { rough: .35, print: .95, tol: .6, graze: .2 }), ink = look('#31203c', { rough: .3, coat: .5, print: .95, tol: .6, graze: .2 });
    const b = new T.Group();
    const prof: P2[] = [[0, -R * .72]];
    for (let i = 1; i <= 7; i++) { const a = (i / 7) * Math.PI / 2; prof.push([R * .97 * Math.sin(a), -R * (.1 + .62 * Math.cos(a))]); }
    prof.push([R, -R * .06], [R * .985, -R * .03], [R, 0]);
    for (let i = 1; i <= 12; i++) { const a = (i / 12) * Math.acos(.6); prof.push([R * Math.cos(a), flat * R * Math.sin(a) / Math.sin(Math.acos(.6))]); }
    prof.push([R * .57, flat * R + .015], [R * .56, flat * R - .02], [0, flat * R - .02]);
    k.add(turned(prof, 60), smoke, b, [0, 0, 0], .5);
    k.add(cyl(R * .545, .05, 48, .015), ink, b, [0, 0, flat * R - .012]);
    k.add(new T.TorusGeometry(R * .56, .022, 8, 56), mark, b, [0, 0, flat * R + .008], 0);
    k.add(badge(R * .53, .03), mark, b, [0, 0, flat * R + .01]).rotation.z = k.n('spin');
    k.add(cyl(.035, .03, 14), ink, b, [-R * .78, R * .1, flat * R * .62]).rotation.set(0, -.9, 0);
    if (nozzle) {
      const [nx, ny, nz] = k.a('nozzle') as P3, dir = new T.Vector3(nx, ny, nz).normalize(), stem = new T.Group();
      stem.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), dir);
      stem.position.copy(dir).multiplyScalar(R * .7);
      b.add(stem);
      k.add(turned([[0, 0], [.42, 0], [.36, .25], [.33, .55], [.3, .8], [0, .8]], 36), smoke, stem);
      const [tr, tl, ts] = k.a('tip') as P3, tip: P2[] = [[.2, ts], [tr * .82, ts + .02]];
      for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI / 2; tip.push([.17 + (tr - .17) * Math.cos(a) ** .7, ts + .12 + (tl - .12) * Math.sin(a)]); }
      tip.push([.15, ts + tl - .06], [.15, ts + .1]);
      k.add(rings(tip.map(([r, z]) => Array.from({ length: 40 }, (_, i) => [r * Math.cos(i / 20 * Math.PI), r * Math.sin(i / 20 * Math.PI), z] as P3)), { loop: true }), look('#a24db0', { rough: .35, coat: .3, print: .93, tol: .6, graze: .3 }), stem, [0, 0, 0], .6);
    }
    return b;
  };
  const [lx, ly, lz, lr] = k.a('seated') as [number, number, number, number];
  const seat = bud(lr, k.n('dome'), false);
  seat.position.set(lx, ly, lz);
  seat.rotation.x = FLAT + k.n('tilt');
  caseLayer.add(seat);
  k.mark('capL', 0, 0, k.n('dome') * lr, seat);
  const [fx, fy, fz, fr] = k.a('loose') as [number, number, number, number];
  const loose = bud(fr, k.n('dome2'), true);
  loose.position.set(fx, fy, fz);
  loose.rotation.set(k.a('facing')[0]!, k.a('facing')[1]!, 0);
  loose.userData.warp = 'loose';
  budLayer.add(loose);
  k.mark('capR', 0, 0, k.n('dome2') * fr, loose);
  k.joint(lid, 'Close the lid', (t) => { lid.rotation.x = -open * (1 - t); seat.position.y = ly - .2 * t; }, false, 12);
  void slab; void sweep;
}
