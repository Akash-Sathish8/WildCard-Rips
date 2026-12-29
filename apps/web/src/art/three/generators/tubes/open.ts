import * as THREE from 'three';
import type { OpenLayout, Shell, TubeItem } from '../../../../../scripts/three-fit/schema-tubes';
import type { Item, StageHost } from '../../stage';
import { rowAt, type Row, UNITS } from '../shape';
import { Slide } from './motion';
const { sin, cos, PI, min, max, abs } = Math;
const { smoothstep, lerp } = THREE.MathUtils;
type ShellBuilder = (part: Shell, rows: Row[], parent: THREE.Group, up: boolean, hole: number, depth: number, name?: string) => void;
function split(rows: Row[], y: number): [
  Row[],
  Row[]
] {
  const r = rowAt(rows, y);
  return [[...rows.filter(q => q.y < y), r], [r, ...rows.filter(q => q.y > y)]];
}

/** In the catalog the wand can stand brush up, or lean away from the neck.
 * Rotate it in free space, with the tip fully withdrawn before translating. */
export function presented(host: StageHost, item: TubeItem, layout: OpenLayout, k: number, body: Row[], lid: Row[], shell: ShellBuilder, group: THREE.Group, barrel: THREE.Group, cap: THREE.Group, tip: THREE.Group): Item {
  const h = UNITS * k, top = body.at(-1)!.y, tall = lid.at(-1)!.y;
  const seat = item.split.at * k, bottom = item.split.bottom, sign = bottom ? -1 : 1;
  const stick = item.tube === 'stick' || item.tube === 'lipstick';
  const wand = !!layout.handle;
  const pump = item.tube === 'actuator';
  const screw = wand || bottom || item.squeeze;
  const slide = new Slide(), twist = new Slide(), press = new Slide();
  slide.position = slide.goal = 1;
  if (stick)
    twist.position = twist.goal = 1;
  const bottle = item.parts.find(p => p.kind === 'body')!;
  const handle = item.parts.find(p => p.kind === 'cap')!;
  const radius = (rows: Row[]) => max(...rows.map(r => r.a + abs(r.c)));
  const safe = (rows: Row[]) => min(...rows.map(r => min(r.a, r.b) - abs(r.c)));
  const pivot = wand ? layout.handle * k : bottom ? tall : 0;
  const reach = wand ? (layout.flip ? tall - pivot : pivot) : 0;
  const neck = bottom ? seat : top - seat;
  const move = new THREE.Group();
  cap.add(move);
  move.position.y = -pivot;
  const stroke = new THREE.Group();
  move.add(stroke);
  let compression = 1;
  let contact = seat, retract = 0;

  // Stop at the first shoulder wider than the inner lip. Do not let the
  // rounded shoulder enter the lid, even at the last fraction of a turn.

  function restAt(hole: number) {
    const rows = bottom ? body : [...body].reverse();
    const wide = rows.findIndex(r => max(r.a, r.b) + abs(r.c) > hole);
    if (wide < 1)
      return;
    const a = rows[wide - 1]!, b = rows[wide]!;
    const edge = (r: Row) => max(r.a, r.b) + abs(r.c);
    contact = lerp(a.y, b.y, (hole - edge(a)) / (edge(b) - edge(a)));
  }
  if (item.squeeze) {
    const [pad, jar] = split(body, .26*h);
    shell(bottle, pad, tip, false, 0, 0, 'soft base');
    shell(bottle, jar, barrel, true, .008*h, .05*h);
  } else if (stick || pump) {
    const [base, head] = split(body, seat);
    const bore = safe(base.filter(r => r.y > seat - neck * 1.15)) * .98;
    shell(bottle, base, barrel, true, bore, neck * 1.08);
    const scale = min(1, bore * .99 / radius(head));
    shell(bottle, head, tip, true, 0, 0, stick ? 'balm' : 'pump');
    tip.scale.set(scale, 1, scale);
  }
  else if (wand || bottom) {
    const depth = wand ? min(top * .98, reach + neck + h * .024) : neck * 1.1;
    const bore = .9 * safe(body.filter(r => bottom ? r.y < depth : r.y > top - depth));
    shell(bottle, body, barrel, !bottom, bore, depth);
    if (wand) {
      const [low, high] = split(lid, pivot);
      const shaft = layout.flip ? high : low;
      const grip = layout.flip ? low : high;
      const wall = grip.filter(r => abs(r.y - pivot) < neck + h * .008);
      const lip = layout.flip ? grip.at(-1)! : grip[0]!;
      // The mouth takes the widest ring of the cap, or keeps to the wall under it.
      const width = layout.rim === 'wall' ? rowAt(grip, pivot + (layout.flip ? -1 : 1) * .012 * h).a : radius(grip);
      lip.a = lip.b = lip.rx = lip.rz = width;
      lip.c = 0;
      for (const r of wall)
        if (abs(r.y - pivot) < .005 * h) {
          r.a = r.b = r.rx = r.rz = width;
          r.c = 0;
        }
      const hole = safe(wall) * .96;
      restAt(hole);
      shell(handle, grip, move, layout.flip, hole, neck + h * .004);
      const rod = shaft.map(r => ({ ...r }));
      const base = layout.flip ? rod[0]! : rod.at(-1)!;
      const adjacent = rod.find(r => abs(r.y - pivot) > .012 * h && abs(r.y - pivot) < .035 * h) ?? rowAt(rod, pivot + (layout.flip ? 1 : -1) * .025 * h);
      for (const r of rod)
        if (abs(r.y - pivot) < .012 * h)
          Object.assign(r, adjacent, { y: r.y });
      Object.assign(base, adjacent, { y: pivot + (layout.flip ? -1 : 1) * (neck + h * .004) });
      compression = min(1, bore * .97 / radius(rod));
      if (item.tube === 'mascara') {
        // The silhouette of a spoolie encloses air. Replace the outer layer
        // with individual bristles following its measured taper.
        const sign = layout.flip ? 1 : -1;
        const shaftRadius = rowAt(rod, pivot + sign * .4 * reach).a;
        const shoulder = rod.filter(r => abs(r.y - pivot) > .56 * reach && r.a > shaftRadius * 1.17).sort((a, b) => abs(a.y - pivot) - abs(b.y - pivot))[0];
        const brushLength = shoulder ? reach - abs(shoulder.y - pivot) : .33 * reach;
        const start = pivot + sign * (reach - brushLength);
        rod.push(rowAt(rod, start - sign * .001 * h));
        rod.sort((a, b) => a.y - b.y);
        const n = 420;
        const bristles = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 5), new THREE.MeshStandardMaterial({ color: item.guesses.shade, roughness: .68 }), n);
        const o = new THREE.Object3D();
        for (let i = 0; i < n; i++) {
          const y = pivot + sign * (reach - (i + .5) * brushLength / n);
          const r = rowAt(rod, y);
          const a = i * 2.4;
          o.position.set(r.c + cos(a) * r.a * .57, y, -sin(a) * r.a * .57);
          o.rotation.set(0, a, -PI / 2, 'YXZ');
          o.scale.set(h * .0028, r.a * 1.03, h * .0028);
          o.updateMatrix();
          bristles.setMatrixAt(i, o.matrix);
        }
        stroke.add(bristles);
        for (const r of rod)
          if (abs(r.y - pivot) > reach - brushLength) {
            r.a = r.b = r.rx = r.rz = r.a * .96;
          }
      }
      shell(handle, rod, stroke, false, 0, 0, 'applicator');
    }
  }
  else if (layout.nibs) {
    const { base, points } = layout.nibs;
    shell(bottle, split(body, base * k)[0], barrel, true, 0, 0);
    const ink = new THREE.MeshStandardMaterial({ color: item.guesses.shade, roughness: .68 });
    for (const p of points) {
      const nib = new THREE.Mesh(new THREE.CylinderGeometry(.14 * p.radius * k, p.radius * k, p.length * k, 12), ink);
      nib.position.set(p.x * k, (base + p.length / 2) * k, 0);
      barrel.add(nib);
    }
  }
  else
    shell(bottle, body, barrel, true, 0, 0);
  if (!wand) {
    const depth = layout.cap ? min(tall * .97, neck + .018 * h) : tall * .98;
    const wall = lid.filter(r => bottom ? r.y > tall - depth : r.y < depth);
    const hole = safe(wall) * (layout.cap ? .97 : stick ? .936 : .895);
    restAt(hole);
    // A separate lipstick or stick cap seats on the case shoulder, and a lipstick
    // too long for its cap is twisted down first, as the real one is.
    if (layout.cap && !bottom && (item.tube === 'lipstick' || stick)) {
      const radii = lid.map(r => r.a).sort((a, b) => a - b);
      const shoulder = [...body].reverse().find(r => r.a > radii[radii.length >> 1]! * .9);
      if (shoulder) {
        contact = shoulder.y;
        if (!stick) retract = max(0, max(...body.map(r => r.y)) - (contact + tall * .96));
      }
    }
    shell(handle, lid, move, bottom, hole, depth);
  }
  const angle = layout.body.angle;
  const px = layout.body.x * k, py = layout.body.y * k;
  // The photo's view into the mouth is printed on the cap's edge: once on, that edge slips behind the body's.
  if (layout.sink) contact -= layout.sink * k;
  const cx = px + contact * sin(angle), cy = py + contact * cos(angle);
  const placed = layout.cap;
  const tx = placed ? placed.x * k + pivot * sin(placed.angle) : cx;
  const ty = placed ? placed.y * k + pivot * cos(placed.angle) : cy;
  const clearance = neck + reach + .04 * h;
  const offset = layout.flip ? PI : 0;
  const front = layout.flip && layout.print === 'front';
  const forward = placed && abs(placed.angle) > .1 ? radius(body) + radius(lid) : 0;
  if (!placed) cap.traverse(mesh => {
    if (mesh instanceof THREE.Mesh) mesh.receiveShadow = mesh.castShadow = true;
  });
  let closing = false, release = false;

  function sync() {
    const t = slide.position;
    const turn = screw ? smoothstep(t, 0, .19) : 0;
    const lift = smoothstep(t, screw ? .19 : 0, placed ? .48 : 1);
    const side = smoothstep(t, .48, .76);
    const down = smoothstep(t, .76, 1);
    const distance = placed ? clearance : .78 * h;
    const raised = distance * (lift * (screw ? .94 : 1) + turn * .06);
    const bodyLift = bottom ? (1 - down) * (tall - cy + raised) : 0;
    barrel.position.set(px, py + bodyLift, 0);
    barrel.rotation.set(0, twist.position * 2 * PI, -angle, 'ZYX');
    const shift = stick ? (twist.position - 1) * neck * .98 : -press.position * neck * .05;
    tip.position.set(px + shift * sin(angle), py + shift * cos(angle), 0);
    if (item.squeeze) {
      tip.scale.y = 1 - .09*press.position;
      tip.position.y = py + (1-tip.scale.y)*.26*h;
    }
    const drop = retract * (1 - smoothstep(t, 0, .2));
    tip.position.x -= drop * sin(angle);
    tip.position.y -= drop * cos(angle);
    tip.rotation.z = -angle;
    cap.position.set(
      lerp(cx + sign * raised * sin(angle), tx, placed ? side : 0),
      lerp(cy + bodyLift + sign * raised * cos(angle), ty, placed ? down : 0),
      side * forward,
    );
    // A cap that tips over shows its back once it is on. Half a turn of the thread less and its print faces front.
    const spin = sign * (front ? 1 + turn : 2 * turn) * PI;
    cap.rotation.set(offset * (1 - side), spin, -lerp(angle, placed?.angle ?? angle, side), 'ZYX');
    const scale = lerp(compression, 1, smoothstep(lift, .92, 1));
    stroke.scale.set(scale, 1, scale);
    // A cap absent in the source enters from beyond the frame.
    if (!placed && t === 1)
      cap.removeFromParent();
    else if (!cap.parent)
      group.add(cap);
  }
  sync();

  function settle(goal: number) {
    closing = stick && !goal && twist.position > 0 && !host.reduced;
    if (!goal)
      twist.settle(0, host.reduced);
    if (!closing)
      slide.settle(goal, host.reduced);
    host.changed();
  }
  const width = 2 * max(abs(px) + radius(body), placed ? abs(tx) + radius(lid) : radius(lid));
  return {
    name: item.tube, group, frame: { height: h, width },
    sync,
    step(dt) {
      twist.step(dt);
      press.step(dt);
      if (release && press.position > .9) {
        release = false;
        press.settle(0, false);
      }
      if (closing && !twist.busy())
        settle(0);
      slide.step(dt, true);
    },
    busy: () => slide.busy() || twist.busy() || press.busy() || closing,
    middle: () => lerp(px, 0, smoothstep(slide.position, .48, .76)),
    room() {
      const t = slide.position;
      const high = bottom ? 0 : placed ? clearance * (smoothstep(t, 0, .43) - smoothstep(t, .76, 1)) : 0;
      return 1 / max(1, 2 * (cy + high + (layout.flip ? pivot : tall - pivot) - h * .5) / h * (1 - smoothstep(t, .76, 1)));
    },
    grab(hit) {
      const lidHit = !!cap.getObjectById(hit.object.id);
      const headHit = !!tip.getObjectById(hit.object.id);
      const point = hit.point && group.worldToLocal(hit.point.clone());
      const local = point ? (point.y - py) * cos(angle) + (point.x - px) * sin(angle) : h;
      if ((pump || item.squeeze) && headHit && slide.position === 1) {
        press.settle(1, host.reduced);
        return {
          end(tap) {
            release = tap && !host.reduced;
            if (!release) press.settle(0, host.reduced);
          },
        };
      }
      const rotary = stick && !headHit && !lidHit && local < .38 * h && slide.position === 1;
      if (!lidHit && !rotary && (placed || slide.position < .99 || local < .64 * h)) return null;
      const which = rotary ? twist : slide;
      const start = which.position;
      const follow = host.follow(t => new THREE.Vector3(cx + sign * h * .45 * t * sin(angle), cy + sign * h * .45 * t * cos(angle), 0), start, 0, 1);
      return {
        move(_ray, dx, dy) {
          if (Math.hypot(dx, dy) < 4)
            return;
          if (!rotary && twist.position) {
            twist.settle(0, host.reduced);
            return;
          }
          which.held = true;
          which.settle(rotary ? start + dx / 135 : follow(dx, dy), host.reduced);
        },
        end(tap) {
          const goal = tap ? +(start < .5) : +(which.goal + which.speed * .04 > (start < .5 ? .23 : .77));
          which.held = false;
          if (rotary)
            twist.settle(goal, host.reduced);
          else
            settle(goal);
        },
      };
    },
    hint: () => slide.goal ? (stick ? 'Twist base' : 'Replace cap') : screw ? 'Unscrew cap' : 'Pull cap',
    nudge() { }, actions: () => [], act() { },
    state: () => ({ open: slide.position, twist: twist.position, press: press.position }),
  };
}
