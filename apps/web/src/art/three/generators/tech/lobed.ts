import * as T from 'three';
import { add, block, satin, Motion, type Kit } from './kit';

export interface Lobed {
  /** Half the width of the fabric tube at heights 0..1. */
  body: [radius: number, y: number][];
  /** Each end, measured from the middle: the big lobes front and back, the ones on the sides, the dip between, and where the fabric stops (at a lobe, between). */
  ends: { front: number; side: number; dip: number; seam: [number, number]; /** Degrees: where a lobe's flat top ends, and its foot. */ wide?: [number, number]; girth?: number }[];
  floor: number;
  /** Where the keys are, degrees round from the front. */
  keys: number;
  rubber: string; fabric: string;
  /** Angles between which the photo's weave is clean; it runs to and fro there around the back. */
  fold: [number, number];
}

/** An upright fabric speaker whose rubber ends rise in four lobes around a sunken disc. */
export function lobed(k: Kit) {
  const { group: g, fit } = k, s = fit.lobed!, N = 144;
  const wave = (a: number, from: number, to: number) => { const d = Math.abs(((a + Math.PI / 4) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2) - Math.PI / 4) * 180 / Math.PI; return 1 - T.MathUtils.smoothstep(d, from, to); };
  const peak = (a: number, e: Lobed['ends'][number]) => { const c = Math.cos(a) ** 2; return e.dip + (T.MathUtils.lerp(e.side, e.front, T.MathUtils.smoothstep(c, .3, .7)) - e.dip) * wave(a, e.wide?.[0] ?? 15, e.wide?.[1] ?? 35); };
  const seam = (a: number, e: Lobed['ends'][number]) => T.MathUtils.lerp(e.seam[1], e.seam[0], wave(a, 6, 40));
  const radius = (y: number) => { const b = s.body, i = Math.max(1, b.findIndex(p => p[1] >= y)); const [p, q] = [b[i - 1]!, b[i]!]; return T.MathUtils.lerp(p[0], q[0], T.MathUtils.clamp((y - p[1]) / (q[1] - p[1]), 0, 1)); };
  const surface = (rows: ((a: number) => [number, number])[]) => {
    const p: number[] = [], index: number[] = [];
    for (const row of rows) for (let i = 0; i <= N; i++) { const a = (i / N * 2 - 1) * Math.PI * .999999, [r, y] = row(a); p.push(r * Math.sin(a), .5 + y, r * Math.cos(a)); }
    for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1; index.push(a, b, b + N + 1, a, b + N + 1, a + N + 1); }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(p, 3)); geo.setIndex(index); geo.computeVertexNormals();
    const n = geo.attributes.normal!, v = new T.Vector3(), w = new T.Vector3();
    for (let j = 0; j < rows.length; j++) { const a = j * (N + 1), b = a + N; v.fromBufferAttribute(n, a).add(w.fromBufferAttribute(n, b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
    return geo;
  };
  const [top, foot] = s.ends as [Lobed['ends'][number], Lobed['ends'][number]];
  const cloth = add(g, surface(Array.from({ length: 41 }, (_, j) => (a: number): [number, number] => { const y = T.MathUtils.lerp(-seam(a, foot) + .0004, seam(a, top) - .0004, j / 40); return [radius(.5 + y), y]; })), satin(new T.Color(s.fabric).getHex(), 0, .8));
  cloth.userData.fold2 = s.fold;
  cloth.userData.tuck = .07; // the seams dip where the folded weave comes from
  const rubber = satin(new T.Color(s.rubber).getHex(), .02, .62);
  for (const [e, up] of [[top, 1], [foot, -1]] as const) {
    const rows: [r: number, t: number, drop: number][] = [[NaN, 0, 0], [.1748, .06, 0], [.1728, .35, 0], [.1672, .67, 0], [.1622, .82, 0], [.157, .93, 0], [.150, 1, 0], [.1425, 1, .0025], [.136, 1, .008], [.131, 1, .018]];
    const wall = rows.map(([r, t, drop]) => (a: number): [number, number] => { const y0 = seam(a, e); return [Number.isNaN(r) ? radius(.5 + up * y0) - .0008 : r * T.MathUtils.lerp(1, e.girth ?? 1, T.MathUtils.smoothstep(t, .06, .5)), up * (T.MathUtils.lerp(y0, peak(a, e), t) - drop)]; });
    wall.push(() => [.1285, up * s.floor], () => [.112, up * (s.floor - .001)]);
    add(g, surface(up > 0 ? wall : wall.reverse()), rubber);
    add(g, new T.CylinderGeometry(.113, .113, .004, 72), satin(0x232326, .1, .5), 0, .5 + up * (s.floor - .003));
    const cone = add(g, new T.TorusGeometry(.094, .006, 12, 72), satin(0x151517), 0, .5 + up * (s.floor - .001)); cone.rotation.x = Math.PI / 2;
    add(g, new T.CylinderGeometry(.07, .07, .003, 64), satin(0x3a3a3e, .35, .4), 0, .5 + up * s.floor);
  }
  // The rubber keys sit on a strip along one side.
  const a = radius(.5), strip = new T.Group(); g.add(strip); strip.rotation.y = s.keys * Math.PI / 180;
  add(strip, block(.05, .39, .012, .024), satin(0x222226), 0, .5, a - .0055);
  for (const y of [.40, .50, .60]) {
    const button = add(strip, block(.036, .059, .008, .016), satin(0x343338), 0, y, a - .0005);
    k.joints.push(new Motion(k.host, button, 'Press a key', t => { button.position.z = a - .0005 - .002 * t; }, 30, true));
  }
  const item = k.item(1.8);
  g.scale.setScalar(1.8); // the photo's own proportions, measured at the same places as its outline
  return item;
}
