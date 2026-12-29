import * as T from 'three';
import type { CaseItem, CaseKind } from '../../../../../scripts/three-fit/schema-cases';
import type { Item, StageHost } from '../../stage';
import { steel } from '../../materials';
import { profile, lathe } from '../turned';
import { finish, plated, polished, mirror, ring, enamel, pressed } from './finish';
import { applySkin, loadSkin } from './skin';
import { acrylic, decorate } from './decoration';
import { outline, mould, print } from './solid';
import { assemble } from './assembly';
import { raise } from './built';
import { craft } from './crafted';

export function kindOf(item: CaseItem): CaseKind | null {
  if (item.category !== 'makeup' || item.review !== 'pass' || item.flags.length || (!item.tray && !item.jar && !item.parts && !item.solids && !item.crafted))
    return null;
  return item.kind;
}

export async function generatorFor(item: CaseItem, address?:string, reference=false): Promise<((host: StageHost) => Item) | null> {
  if (!reference && !kindOf(item)) return null;
  const image=await loadSkin(item,address);
  return host => item.crafted ? craft(host,item,reference,image) : item.solids ? raise(host,item,reference,image) : item.parts ? assemble(host,item,reference,image) : build(host,item,reference,image);
}

function palette(group: T.Group, lid: T.Group, item: CaseItem, k: number) {
  const t = item.tray!, cap = t.lid, W = t.w * k, H = t.h * k, R = t.r * k, D = t.depth.value * k;
  const inset = t.inset * k;
  const shell = t.rings ? ring(t.rings[0], H / 2, W / 2, inset) : t.latch ? enamel(t.shell) : finish(t.shell, .11);
  const deck = t.rings ? ring(t.rings[1], H / 2, W / 2 - inset, (W - t.pans[0]![2] * k) / 2 - inset) : finish(t.deck, .05);
  decorate(deck, t.table, 0, H / 2, W, H);
  const cut = t.pans.map(([x, y, w, h, r]) => outline(w * k, h * k, r * k, y * k, x * k));
  if (item.slot) {
    const [y, width, height] = item.slot;
    cut.push(outline(width * k, height * k, .011, y * k));
  }
  const floor = -Math.min(D * .45, .021);
  mould(group, 'base', outline(W, H, R, H / 2), -D, floor, shell, [], .004);
  mould(group, 'tray', outline(W - 2 * inset, H - 2 * inset, Math.max(R - inset, .0005), H / 2), floor, 0, deck, cut, .00045);
  const well = floor * .84;
  if (item.slot) {
    const [y, width, height] = item.slot;
    mould(group, 'applicator recess', outline(width * k - .003, height * k - .003, .01, y * k), well, well + .001, finish('#171413', .02));
  }
  if (t.latch && inset > .006) {
    const width = W * .17;
    const clasp = enamel('#080808');
    clasp.clearcoat = .92;
    clasp.clearcoatRoughness = .14;
    mould(group, 'catch', outline(width, inset * .91, inset * .18, inset * .5), floor, .0012, clasp, [], .002);
    mould(group, 'catch lip', outline(width * .29, .002, .0006, inset * .7), .0012, .0017, steel());
  }
  const metal = new T.MeshStandardMaterial({ color: 0xb6a699, metalness: .82, roughness: .32 });
  for (const [index, [x, y, w, h, r, color, grain]] of t.pans.entries()) {
    const gap = t.relief && t.pans.length > 1 ? .0003 : Math.min(.0036, Math.min(w, h) * k * .022);
    const rim = outline(w * k - gap * .35, h * k - gap * .35, r * k - gap * .175, y * k, x * k);
    const cake = outline(w * k - 2 * gap, h * k - 2 * gap, r * k - gap, y * k, x * k);
    mould(group, 'pan', rim, well, well * .46, metal, [], gap * .3);
    const surface = pressed(color, grain, x * k, y * k, w * k - 2 * gap, h * k - 2 * gap, r * k - gap, t.relief?.[index], k);
    decorate(surface, t.pressed?.[index], x * k, y * k, w * k - 2 * gap, h * k - 2 * gap);
    mould(group, 'powder', cake, well * .46, well * .16, surface, [], gap);
  }
  const w = cap.w * k, h = cap.h * k, r = cap.r * k, d = cap.depth.value * k;
  const pin = Math.min(.006, H * .015, d * .27);
  // A hinge that stands up from the tray carries the lid's axis at its top.
  const rise = (t.hinge?.rise ?? 0) * k;
  lid.position.set(0, H + pin + rise, pin);
  const cover = new T.Group();
  cover.position.set(cap.offset * k, -pin - rise, 0);
  lid.add(cover);
  const edge = enamel(cap.edge);
  const roundShoulder = R > H * .22;
  if (roundShoulder) {
    edge.clearcoat = t.latch ? .95 : t.rings ? .68 : .48;
    edge.clearcoatRoughness = .2;
  }
  const contour = outline(w, h, r, -h / 2, 0, cap.taper * k);
  const roll = Math.min(t.latch ? .015 : t.rings ? .03 : roundShoulder ? .009 : .002, (d - .001) * .28);
  const skirt = t.edgePrint ? decorate(finish(cap.edge,.09), t.edgePrint, 0,d/2,w,d,0,false,undefined,'edge') : edge;
  mould(cover, 'lid', contour, 0, d - .001, t.clear ? acrylic() : skirt, [], roll);
  const coating = outline(w - 2 * roll, h - 2 * roll, Math.max(.001, r - roll), -h / 2, 0, cap.taper * k);
  const lacquer = t.print ? decorate(finish(cap.face, .12), t.print, 0, -h/2, w, h, cap.taper*k, t.clear) : enamel(cap.face);
  mould(cover, 'enamel', coating, d - .001, d, lacquer, [], .00025);
  if (t.lip) {
    const [span, drop, top] = t.lip;
    mould(cover, 'tongue', outline(span*k, .012, .002, -h-.006), -drop*k, top === undefined ? d+.001 : top*k, finish(cap.edge,.18));
  }
  const bead = Math.min(w, h) * (t.latch ? .037 : .055);
  const glass = outline(w - 2 * bead, h - 2 * bead, Math.max(.002, r - bead), -h / 2, 0, cap.taper * k);
  if (!t.clear) {
    const lining = t.lining ? decorate(finish(cap.face), t.lining, 0, -h/2, w, h, cap.taper*k,false,undefined,'back') : mirror(t, k);
    mould(cover, 'mirror', t.lining ? contour : glass, -pin * .45, 0, lining, [], .00048);
  }
  for (const a of item.art)
    if (a.on === 'cap')
      print(cover, a.path, a.color, k, d + .00006);
    else
      print(group, a.path, a.color, k, .00006);
  if (t.hinge) {
    // Printed from the photo where it faces the front. One closed barrel in the case's own colour from side to side: no light between the leaves at any angle, no pin.
    const long = t.hinge.span * k, coat = finish(t.hinge.color ?? cap.edge, .11), x = (t.hinge.at ?? 0) * k;
    const add = (g: T.BufferGeometry, name: string, y: number, z: number, m: T.Material = coat) => {
      const part = new T.Mesh(g, m);
      part.position.set(x, y, z);
      part.name = name;
      group.add(part);
      return part;
    };
    add(new T.CylinderGeometry(pin * 1.04, pin * 1.04, long, 28), 'hinge block', H + pin + rise, rise ? 0 : pin * .9).rotation.z = Math.PI / 2;
    // Behind the lid's swing: it never comes further back than its axis.
    if (rise) mould(group, 'hinge block', outline(long, rise + pin * 1.9, pin * .6, H + (rise + pin * 1.9) / 2 - pin * .2, x), -D * .5, pin * .96, coat, [], pin * .3);
    else add(new T.BoxGeometry(long, pin * 1.7, D * .5), 'hinge block', H + pin * .8, -D * .25);
    return;
  }
  const barrel = t.hingeSpan ? t.hingeSpan*k : Math.min(.41 * W, Math.max(.105 * W, W - 2 * R - .01));
  // Fixed knuckle on the rear rail, with a tongue up to the bearing.
  // The moving leaf lies wholly on the other side of the pivot plane.
  const rail = new T.Mesh(new T.BoxGeometry(barrel * .92, pin * 1.8, D * .58), edge);
  rail.position.set(0, H + .9 * pin, -D * .29);
  rail.name = 'hinge seat';
  group.add(rail);
  const leaf = new T.Mesh(new T.BoxGeometry(barrel * .32, pin, pin * .84), edge);
  leaf.position.set(0, -pin * .5, pin * 1.42);
  leaf.name = 'hinge leaf';
  lid.add(leaf);
  const alloy = steel();
  for (let i = -1; i <= 1; i++) {
    const joint = new T.Mesh(new T.CylinderGeometry(pin, pin, barrel / 3, 20), i ? edge : alloy);
    joint.rotation.z = Math.PI / 2;
    joint.position.set(i * barrel / 3, H + pin, pin);
    joint.name = 'hinge';
    group.add(joint);
  }
}

function pot(group: T.Group, lid: T.Group, item: CaseItem, k: number) {
  const jar = item.jar!, seat = jar.seam * k, W = item.width * k;
  const rim = W * .37;
  const neck = Math.min(.066, (4000 * k - seat) * .45);
  const rows = jar.profile.map(([y, r]) => [r * k, y * k] as [
    number,
    number
  ]).reverse();
  const barrel = (points: [
    number,
    number,
    number?
  ][], parent: T.Group, name: string, m: T.Material, n = 72) => {
    const obj = new T.Mesh(lathe(profile(points), n), m);
    obj.name = name;
    parent.add(obj);
    return obj;
  };
  barrel([[0, 0], ...rows.filter(([, y]) => y < seat), [W * .496, seat, .002], [rim, seat], [rim, seat + neck, .003], [rim - .014, seat + neck, .003], [rim - .014, seat - .022], [0, seat - .022]], group, 'base', polished(jar.glass, seat, W, jar.facet), jar.sides * 3);
  barrel([[0, seat - .022], [rim - .014, seat - .022], [rim - .014, seat + .001], [0, seat + .001]], group, 'cream', finish(jar.product, .035, .04), jar.sides * 3);
  const helix = [];
  for (let i = 0; i <= 88; i++) {
    const a = Math.PI * 2 * i / 72;
    helix.push(new T.Vector3(rim * Math.sin(a), seat + neck * (.12 + .76 * i / 88), rim * Math.cos(a)));
  }
  const resin = finish(jar.shell, .21);
  group.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(helix), 88, .002, 6), resin));
  for (const end of [helix[0]!, helix.at(-1)!]) {
    const stop = new T.Mesh(new T.SphereGeometry(.002, 10, 6), resin);
    stop.position.copy(end);
    group.add(stop);
  }
  const opening = rim + .005;
  // Smooth subpixel variation along the straight skirt. A thin seal
  // separates the two hard surfaces when the cap is screwed down.
  const seal = .004;
  const skirt = rows.filter(([, y]) => y > seat + seal);
  for (let i = 1; i < skirt.length - 1; i++) {
    const [r, y] = skirt[i]!;
    if (r > W * .491) skirt[i] = [(skirt[i - 1]![0] + r * 2 + skirt[i + 1]![0]) / 4, y];
  }
  const gasket = barrel([[opening, 0], [W * .497, 0], [W * .497, seal], [opening, seal], [opening, 0]], lid, 'gasket', finish('#493a3d'), jar.sides);
  gasket.geometry.rotateY(Math.PI / jar.sides);
  gasket.geometry.scale(1 / Math.cos(Math.PI / jar.sides), 1, 1 / Math.cos(Math.PI / jar.sides));
  const shell: T.Mesh = barrel([[0, neck + .005], [opening, neck + .005], [opening, seal], [W * .5, seal, .001], ...skirt.map(([r, y]) => [r, y - seat] as [
    number,
    number
  ]), [0, 4000 * k - seat]], lid, 'cap', plated(jar.cap), jar.sides * 2);
  // Two points per corner leave a polished bevel between facets.
  const original = shell.geometry;
  const vertices = original.getAttribute('position');
  const width = jar.facet[1] * 2;
  const bevel = .007;
  const corner = [[width - bevel, 1], [width + bevel, 1 - bevel],
  [1 - bevel, width + bevel], [1, width - bevel]] as const;
  for (let i = 0; i < vertices.count; i++) {
    const side = Math.round(Math.atan2(vertices.getX(i), vertices.getZ(i)) / Math.PI * jar.sides);
    const a = Math.floor(side / 4) * Math.PI / 2;
    const [x, z] = corner[(side + 16) % 4]!;
    const r = Math.hypot(vertices.getX(i), vertices.getZ(i));
    vertices.setX(i, r * (x * Math.cos(a) + z * Math.sin(a)));
    vertices.setZ(i, r * (z * Math.cos(a) - x * Math.sin(a)));
  }
  shell.geometry = original.toNonIndexed();
  const pos = shell.geometry.getAttribute('position');
  const n = shell.geometry.getAttribute('normal');
  for (let i = 0; i < n.count; i += 3) {
    const points = [i, i + 1, i + 2].map(j => new T.Vector3().fromBufferAttribute(pos, j));
    const face = T.Triangle.getNormal(points[0]!, points[1]!, points[2]!, new T.Vector3());
    const angle = Math.atan2(face.x, face.z);
    for (let j = i; j < i + 3; j++) {
      const r = Math.hypot(n.getX(j), n.getZ(j));
      n.setXYZ(j, r * Math.sin(angle), n.getY(j), r * Math.cos(angle));
    }
  }
  original.dispose();
  lid.position.y = seat;
}

// One constrained coordinate. The pitch advances while the threads engage,
// then the cap clears the neck, travels sideways and comes to rest on the desk.
export function screw(t: number, w: number, seat: number) {
  const turn = T.MathUtils.smoothstep(t, 0, .55);
  const over = T.MathUtils.smoothstep(t, .56, .84);
  const down = T.MathUtils.smoothstep(t, .84, 1);
  return { x: w * 1.06 * over, y: (seat + .041 * turn + w * .22 * T.MathUtils.smoothstep(t, .43, .62)) * (1 - down), spin: 2 * Math.PI * turn };
}

export function build(host: StageHost, item: CaseItem, reference = false, image?:HTMLImageElement): Item {
  const group = new T.Group(), lid = new T.Group();
  lid.name = 'cover';
  group.add(lid);
  const k = (item.kind === 'jar' ? .73 : item.kind === 'compact' ? .79 : 1.23) / item.width;
  const w = item.width * k, h = 4000 * k;
  if (item.jar)
    pot(group, lid, item, k);
  else
    palette(group, lid, item, k);
  if (image && item.tray) applySkin(item,image,group,lid,k);
  const seat = lid.position.y;
  const open = item.tray?.lid.stop ?? 1;
  const photo = (item.tray?.lid.angle ?? 0) / open;
  let t = reference || host.alone ? photo : 0, goal = t, v = 0, held: number | null = null, used = false;
  const pose = (q: number) => {
    if (item.jar) {
      const p = screw(q, w, seat);
      lid.rotation.y = p.spin;
      lid.position.set(p.x, p.y, 0);
    }
    else
      lid.rotation.x = -q * open;
    lid.updateMatrix();
  };
  pose(t);
  const settle = (to: number) => {
    goal = to;
    used = true;
    if (host.reduced) {
      t = goal;
      v = 0;
      pose(t);
    }
    if (to && item.jar)
      host.glance(.49);
    host.changed();
  };
  // The first tap reaches the photographed angle. The next carries the
  // hinge through to the stop. A drag can reach any of the three detents.
  // A second tap during the first motion cancels it before the photo detent.
  const closingAction = () => goal >= .999 || (!item.jar && goal === photo && photo > 0 && (t !== goal || v !== 0));
  const toggle = () => settle(closingAction() ? 0 : goal === 0 && photo > 0 ? photo : 1);
  return {
    name: item.kind, group, frame: { width: w, height: h },
    middle: () => lid.position.x * .5,
    room: () => item.jar ? 1 / (1 + lid.position.x / w) : 1 - .1 * T.MathUtils.smoothstep(t, .67, 1),
    step(dt) {
      const wasClosing = closingAction();
      const aim = held ?? goal;
      const speed = held !== null ? 34 : item.jar ? 6.4 : 9.5;
      const brake = Math.abs(aim - t) < .06 ? 2.18 : 1.68;
      v += ((aim - t) * speed * speed - v * speed * brake) * dt;
      t = T.MathUtils.clamp(t + v * dt, 0, 1);
      if ((t === 0 && v < 0) || (t === 1 && v > 0))
        v = 0;
      if (Math.abs(aim - t) < .0002 && Math.abs(v) < .003) {
        t = aim;
        v = 0;
        if (wasClosing !== closingAction()) host.changed();
      }
    },
    sync: () => pose(t),
    busy: () => held !== null || v !== 0 || t !== goal,
    grab(hit) {
      let onLid = false;
      hit.object.traverseAncestors(o => {
        if (o === lid)
          onLid = true;
      });
      if (!onLid)
        return null;
      const start = t, local = lid.worldToLocal(hit.point.clone());
      const to = host.follow(q => {
        pose(q);
        return local.clone().applyMatrix4(lid.matrix).applyMatrix4(group.matrixWorld);
      }, start, 0, 1);
      pose(t);
      return {
        move(_ray, dx, dy) {
          if (held === null && Math.hypot(dx, dy) < 4)
            return;
          held = item.jar ? T.MathUtils.clamp(start + (dx - dy * .46) / 190, 0, 1) : to(dx, dy);
          if (host.reduced) {
            t = held;
            pose(t);
          }
        },
        end(tap) {
          const last = held;
          held = null;
          if (tap)
            toggle();
          else if (last !== null) {
            const projected = last + v * .055;
            const targets = item.jar ? [0, 1] : [0, photo, 1];
            settle(targets.reduce((a, b) => Math.abs(a - projected) < Math.abs(b - projected) ? a : b));
          }
        }
      };
    },
    nudge() {
      if (!host.reduced)
        v = t > .5 ? -.62 : .62;
    },
    hint: () => used ? '' : item.jar ? 'Twist lid' : closingAction() ? 'Close it' : 'Open it',
    actions: () => [{ id: 'open', label: closingAction() ? 'Close' : 'Open' }],
    act(id, down) {
      if (!down) return;
      if (id === 'open') toggle();
      if (id === 'stop') settle(1);
      if (id === 'close') settle(0);
    },
    state: () => ({ open: goal > .25, travel: t, angle: item.jar ? lid.rotation.y : -lid.rotation.x })
  };
}
