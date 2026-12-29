/** Smart glasses: one bevelled front, real lenses, thick arms on hinges, camera and light in the corners. */
import * as T from 'three';
import { cyl, hoop, look, rings, rrect, smooth, sweep, turned, type Maker, type P2, type P3 } from './core';

const N = 84;

export function eyewear(k: Maker, colors: Record<string, string>) {
  const g = k.group, clear = colors.clear === 'yes';
  const frame = look(colors.frame!, { rough: .28, coat: .35, print: .82, tol: .5 });
  const inside = look(colors.arm ?? colors.frame!, { rough: .32, coat: .25, print: .82, tol: .5 });
  const metal = look('#b9bcc0', { metal: .8, rough: .3, print: .8, tol: .5 });
  const cx = k.n('cx'), cy = k.n('cy'), bend = k.n('bend'), thick = k.n('thick'), tip = k.n('tilt');
  const inner = k.a('inner'), outer = k.a('outer');
  const radius = (list: number[]) => smooth(list.map((r) => [r]), N, true).map((r) => r[0]!);
  const [ri, ro] = [radius(inner), radius(outer)];
  const front = new T.Group();
  front.rotation.x = tip;
  front.userData.warp = 'front';
  g.add(front);
  // The front follows a shallow curve from ear to ear.
  const zAt = (x: number, y: number) => -bend * x * x - k.n('dome') * y * y;
  const slope = (x: number) => Math.atan(-2 * bend * x);
  const at = (x: number, y: number, back: number): P3 => { const s = slope(x); return [x + Math.sin(s) * back, y, zAt(x, y) - Math.cos(s) * back]; };

  for (const side of [1, -1]) {
    const flip = (p: P3): P3 => [p[0] * side, p[1], p[2]];
    const sections: P3[][] = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const r0 = ri[i]!;
      let r1 = Math.max(ro[i]!, r0 + .15), joined = false;
      if (cx + c * r1 < 0) { r1 = cx / -c; joined = true; }
      const w = r1 - r0, b = Math.min(.09, w * .3), e = joined ? 0 : b;
      const q = (u: number, back: number) => flip(at(cx + c * (r0 + u), cy + s * (r0 + u), back));
      // Thicker at the brow, thinner under the lens.
      const t = thick * (1 + .12 * s);
      sections.push([q(0, b * 1.2), q(b * .3, b * .35), q(b, 0), q(w * .5, -.015), q(w - e, 0), q(w - e * .3, e * .3), q(w, e), q(w, t - e), q(w - e * .3, t - e * .3), q(w - e, t), q(b, t), q(0, t - b)]);
    }
    k.add(rings(sections, { loop: true }), frame, front, [0, 0, 0], .9);
    // Lens: two curved faces a real distance apart, seated in the groove of the rim.
    const lens: P3[][] = [];
    for (const [u, back] of [[.001, .3], [.5, .3], [.85, .3], [1.02, .3], [1.02, .14], [.85, .14], [.5, .14], [.001, .14]] as const)
      lens.push(ri.map((r, i) => { const a = (i / N) * Math.PI * 2; return flip(at(cx + Math.cos(a) * r * u, cy + Math.sin(a) * r * u, back)); }));
    const glass = clear
      ? look(colors.lens!, { opacity: .1, rough: .03, coat: 1, glow: .1 })
      : look(colors.lens!, { opacity: Number(colors.tint ?? .9), rough: .06, coat: 1, glow: .6 });
    const pane = k.add(rings(lens), glass, front, [0, 0, 0], .7);
    pane.renderOrder = 2;
    if (clear) pane.userData.hole = true;
    pane.userData.pane = true;
    // Nose pad, moulded in one piece with the rim.
    const [px, py, pz, pw, ph, pd, lean] = k.a('pad') as [number, number, number, number, number, number, number];
    const pad = k.add(new T.SphereGeometry(1, 28, 20), inside, front, [px * side, py, zAt(px, py) - pz], 0);
    pad.scale.set(pw, ph, pd);
    pad.rotation.set(0, side * k.n('padTurn'), side * lean);
    // Camera on one corner, light on the other: the same ring on both.
    const [ex, ey, er] = k.a('eye') as [number, number, number];
    const eye = new T.Group();
    eye.position.set(...flip(at(ex, ey, 0)));
    eye.rotation.y = side * slope(ex) * -1;
    front.add(eye);
    k.add(turned([[0, -.05], [er, -.05], [er, .03], [er * .93, .05], [er * .8, .045], [er * .76, .015], [0, .015]], 40), look(colors.ring!, { metal: .6, rough: .25, print: .6, tol: .5 }), eye);
    k.add(turned([[0, 0], [er * .74, 0], [er * .7, .03], [er * .42, .042], [0, .05]], 40), look('#0b0c10', { rough: .05, coat: 1, print: .6, tol: .5 }), eye);
    if (side < 0) k.add(turned([[0, 0], [er * .3, 0], [er * .22, .02], [0, .03]], 28), look('#27304a', { rough: .02, coat: 1, print: 0 }), eye, [0, 0, .045]);
    k.mark(side > 0 ? 'eyeR' : 'eyeL', ...flip(at(ex, ey, -.04)), front);

    // Corner block that turns back from the front to the hinge.
    const [hx, hy0, hz] = k.a('hinge') as [number, number, number], hy = hy0 + k.a('lift')[side > 0 ? 0 : 1]!;
    const tall = k.a('tall'), wide = k.a('wide');
    const back0 = zAt(hx, hy);
    const sec = (w: number, h: number, r: number): P2[] => rrect(w, h, r, 5);
    const block: P3[] = [[side * (hx - .05), hy + k.n('rise'), back0 - .06], [side * hx, hy + k.n('rise') * .8, back0 - .3], [side * hx, hy, -hz]];
    k.add(sweep(block, (i) => sec(wide[0]!, tall[0]! * (i ? 1 : .97), .13)), frame, front, [0, 0, 0], .7);

    // The arm. It hangs on a pin on the inner side of the corner block.
    const arm = new T.Group();
    arm.name = 'temple';
    arm.position.set(side * (hx - wide[0]! / 2), 0, -hz);
    front.add(arm);
    arm.userData.warp = side > 0 ? 'right' : 'left';
    // The arm's course is told by its heading at a few places, so it can only bend smoothly.
    const [turnAt, heads] = [[0, .2, .4, .52, .62, .71, .8, .9, 1], k.a('armTurn')], reach = k.n('armLong') * (1 - side * k.n('stretch'));
    const along = (list: number[], u: number) => { let i = 0; while (i < 7 && u > turnAt[i + 1]!) i++; const m = (q: number) => q <= 0 || q >= 8 ? 0 : (list[q + 1]! - list[q - 1]!) / (turnAt[q + 1]! - turnAt[q - 1]!), d = turnAt[i + 1]! - turnAt[i]!, t = (u - turnAt[i]!) / d; return list[i]! * (1 + 2 * t) * (1 - t) ** 2 + m(i) * d * t * (1 - t) ** 2 + list[i + 1]! * t * t * (3 - 2 * t) + m(i + 1) * d * t * t * (t - 1); };
    const path: number[][] = [];
    for (let i = 0, z = 0, y = 0; i <= 320; i++) {
      const u = i / 320;
      if (i <= 210 ? i % 7 === 0 : i <= 300 ? i % 5 === 0 : i % 2 === 0) path.push([z, y, along(tall.slice(1), u), along(wide.slice(1), u)]);
      const h = along(heads, u);
      z += Math.cos(h) * reach / 320; y += Math.sin(h) * reach / 320;
    }
    const [s1, s2] = k.a('splay') as [number, number];
    const long = path.at(-1)![0]!;
    const line: P3[] = path.map(([z, y]) => { const u = Math.min(1, z! / long); return [side * (wide[0]! / 2 + s1 * u + s2 * u * u), hy + y!, -.012 - z!]; });
    const last = path.length - 1;
    const limb = k.add(sweep(line, (i) => {
      const [, , h, w] = path[i]!;
      // The ear tip ends round.
      const e = Math.hypot(path[i]![0]! - path[last]![0]!, path[i]![1]! - path[last]![1]!), R = h! * .5, f = e >= R ? 1 : Math.sqrt(Math.max(.01, 1 - (1 - e / R) ** 2));
      return sec(w! * (.4 + .6 * f), h! * f, Math.min(.16, w! * .4, h! * f * .4));
    }), inside, arm, [0, 0, 0], .7);
    arm.rotation.x = k.a('dip')[side > 0 ? 0 : 1]!;
    k.mark(side > 0 ? 'tipR' : 'tipL', ...line[last]!, arm);
    k.mark(side > 0 ? 'jointR' : 'jointL', line[0]![0] + side * wide[1]! / 2, line[0]![1] + tall[1]! / 2, line[0]![2], arm);
    // Hinge: a plate on the inside of the arm, a barrel with a pin.
    const inX = side * (wide[0]! / 2 - wide[1]! / 2 - .012);
    const plate = k.add(cyl(.42, .05, 28), metal, arm, [inX, hy - .1, -.8]);
    plate.rotation.y = Math.PI / 2;
    plate.scale.set(1.35, 1, 1);
    for (const dy of [-.36, 0, .36]) k.add(cyl(.13, .3, 20, .02), metal, arm, [inX - side * .06, hy + dy, .02]).rotation.x = Math.PI / 2;
    // Charging contacts, vents and the touch strip's seam are too small to need more than a line.
    k.add(new T.CylinderGeometry(.028, .028, .02, 12), metal, arm, [inX, hy - .3, -1.5], 0).rotation.z = Math.PI / 2;

    if (colors.logo && !k.fast) {
      const map = decal(k, colors.logo);
      const [lz, ly, lw, lh] = k.a('logo') as [number, number, number, number];
      const i = path.findIndex((p) => p[0]! >= lz), y = line[i]![1] + ly, x = line[i]![0] + side * (path[i]![3]! / 2 + .012);
      const m = look('#ffffff', { map, opacity: 1, rough: .3, metal: .3 });
      const label = k.add(new T.PlaneGeometry(lw, lh), m, arm, [x, y, -lz], 0);
      label.rotation.y = side * Math.PI / 2;
      label.renderOrder = 1;
      label.rotateZ(side * Math.atan2(line[i + 1]![1] - line[i - 1]![1], line[i - 1]![2] - line[i + 1]![2]) * 1);
      // Where the photo shows the lettering itself the drawn copy stays off.
      if (side === Number(colors.logoSeen ?? 1)) label.visible = false;
    }
    if (colors.inside) {
      const map = k.canvas(1024, 96, (c) => { c.fillStyle = colors.insideInk ?? '#5a5c60'; c.font = '600 62px Arial'; c.textAlign = 'center'; c.fillText(colors.inside!, 512, 68); });
      const label = k.add(new T.PlaneGeometry(3.6, .34), look('#ffffff', { map, opacity: 1 }), arm, [side * (wide[0]! / 2 + s1 * .3 + s2 * .09) - side * (wide[2]! / 2 + .015), hy + path[14]![1]!, -path[14]![0]!], 0);
      label.rotation.y = -side * Math.PI / 2;
      label.renderOrder = 1;
      if (side < 0) label.visible = false;
    }
    void limb;
    k.joint(arm, side > 0 ? 'Fold right arm' : 'Fold left arm', (t) => { const u = side > 0 ? t : t * 1; arm.rotation.y = side * u * (side > 0 ? 1.5 : 1.56); arm.position.z = -hz - (side < 0 ? .35 * t : 0); });
  }
  k.mark('bridge', 0, ...bridge(ro, cx), front);
  void hoop;
  function bridge(r: number[], c: number): [number, number] {
    let y = 0;
    for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; if (Math.sin(a) > 0 && c + Math.cos(a) * r[i]! < 0) y = Math.max(y, cy + Math.sin(a) * c / -Math.cos(a)); }
    return [y, 0];
  }
}

/** Metal script letters for the arms, drawn with strokes. */
function decal(k: Maker, name: string) {
  return k.canvas(512, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.font = `italic 700 ${name.length > 8 ? 60 : 118}px "Brush Script MT", "Snell Roundhand", cursive`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 5; c.strokeStyle = '#15161a'; c.strokeText(name, w / 2, h / 2);
    c.fillStyle = '#d6d8dc'; c.fillText(name, w / 2, h / 2);
  });
}
