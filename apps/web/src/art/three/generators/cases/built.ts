/** OWNER: art. Cases, compacts and jars made of true primitives (rounded box, disc, octagon) with real
 * thickness, hinged or with a loose lid, placed as photographed and printed from the photo. */
import * as T from "three";
import type { CaseItem, Solid } from "../../../../../scripts/three-fit/schema-cases";
import type { Item, StageHost } from "../../stage";

const vertex = `
varying vec3 face; varying vec3 seen; varying vec2 at; varying vec3 spot; uniform vec4 frame;
void main() {
  face = normal; spot = position; seen = normalize(normalMatrix * normal);
  at = vec2(position.x / frame.x + .5, position.y / frame.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const fragment = `
varying vec3 face; varying vec3 seen; varying vec2 at; varying vec3 spot; uniform vec3 pole; uniform vec3 shell; uniform vec4 hid;
uniform vec4 frame; uniform float thick; uniform sampler2D stock; uniform vec3 pigment; uniform float printed, gloss, back, middle, metal; uniform vec3 fore; uniform vec4 under;
void main() {
  vec3 n = normalize(seen);
  if (!gl_FrontFacing) n = -n;
  float light = .8 + .24 * max(dot(n, normalize(vec3(-.35, .55, .75))), 0.);
  // A face turned away from the front is the outside of the case, never the powder or the tray.
  vec3 coat = dot(normalize(face), fore) < -.9 && !(back > 0.) ? shell : pigment;
  vec3 plain = coat * light + vec3(gloss) * pow(max(dot(n, normalize(vec3(-.3, .5, .81))), 0.), 24.);
  // The lid's outer face carries the lid's artwork, upright once the case is shut.
  bool behind = back > 0. && dot(normalize(face), fore) < -.9;
  // A point on the outer face takes the art from the point straight through the leaf.
  vec2 near = behind ? at + fore.xy * thick / frame.xy : at;
  vec2 uv = behind && back < 1.5 ? vec2(near.x, 2. * middle - near.y) : near;
  // What a round lid covered in the photo is taken from the same place across the middle of the base.
  if (hid.z > 0. && dot(normalize(face), fore) > .9 && length((at - hid.xy) / hid.zw) < 1.) uv.y = 2. * middle - at.y;
  vec4 dye = texture2D(stock, uv, -.8);
  if (hid.z > 0. && length((uv - hid.xy) / hid.zw) < 1. && dot(normalize(face), fore) > .9) dye.a = 0.;
  // A turned part keeps the photo on its front; round the sides and back each height takes the clean colour near its left edge.
  if (pole.z > 0.) {
    vec2 out2 = spot.xz - pole.xy;
    float r = length(out2);
    vec4 round = texture2D(stock, vec2((pole.x - .72 * r) / frame.x + .5, at.y), -.8);
    dye = mix(round, dye, smoothstep(.2, .7, out2.y / max(r, 1e-5)));
  }
  // Polished metal: broad light and dark sweeps across the face in place of one flat tone.
  if (metal > 0.) plain = coat * (.66 + .34 * sin(7. * at.x + 4. * at.y + 5. * n.x + 3. * n.y)) + vec3(.3) * pow(max(sin(3.1 * at.x - 2.3 * at.y + 4. * n.x + 1.), 0.), 10.);
  float weight = printed * (behind || pole.z > 0. ? 1. : smoothstep(.03, .14, normalize(face).z)) * smoothstep(.3, .85, dye.a);
  if (under.z > 0. && dot(normalize(face), fore) > .9 && length((at - under.xy) / under.zw) < 1.) weight = 0.;
  gl_FragColor = vec4(mix(plain, dye.rgb, weight), 1.);
  #include <colorspace_fragment>
}`;

function contour(kind: Solid["s"], w: number, h: number, r: number): T.Vector2[] {
  const pts: T.Vector2[] = [];
  if (kind === "e") {
    for (let i = 0; i < 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new T.Vector2((Math.cos(a) * w) / 2, (Math.sin(a) * h) / 2));
    }
    return pts;
  }
  r = Math.max(w * 0.004, Math.min(r, w * 0.499, h * 0.499));
  const corners = [[w / 2 - r, h / 2 - r], [r - w / 2, h / 2 - r], [r - w / 2, r - h / 2], [w / 2 - r, r - h / 2]] as const;
  // An octagon is the rounded box with each corner cut straight.
  const n = kind === "o" ? 1 : 24;
  corners.forEach(([x, y], j) => {
    for (let i = 0; i <= n; i++) {
      const a = ((j + i / n) * Math.PI) / 2;
      pts.push(new T.Vector2(x + Math.cos(a) * r, y + Math.sin(a) * r));
    }
  });
  return pts;
}

/** Height and half width pairs: the profile of a turned part about its own upright axis. */
function turned(rows: number[], k: number): T.Vector2[] {
  const pts: T.Vector2[] = [];
  for (let i = 0; i < rows.length; i += 2) pts.push(new T.Vector2(rows[i + 1]! * k, -rows[i]! * k));
  pts.sort((a, b) => a.y - b.y);
  return [new T.Vector2(0.0001, pts[0]!.y), ...pts, new T.Vector2(0.0001, pts.at(-1)!.y)];
}

export function raise(host: StageHost, item: CaseItem, reference: boolean, image?: HTMLImageElement): Item {
  const [vw, vh] = item.frame!;
  const k = Math.min(1.25 / vh, 1.15 / vw);
  const group = new T.Group();
  const film = image ? new T.Texture(image) : new T.Texture();
  if (image) {
    film.colorSpace = T.SRGBColorSpace;
    film.anisotropy = 4;
    film.needsUpdate = true;
  }
  const place = ([x, y, z]: [number, number, number]) => new T.Vector3((x - vw / 2) * k, (vh - y) * k, z * k);
  const frame = new T.Vector4(vw * k, vh * k, 0, 0);
  const made: T.Material[] = [];
  // The footprint of a round lid on the photo, for the base under it.
  const cover = (s?: Solid) => {
    const lid = item.solids!.find((o) => o.n === "lid" && o.s === "e");
    if (!lid || s?.n !== "base" || s.s !== "e" || item.shut) return new T.Vector4();
    // The lid's side wall shows below its face, so the footprint reaches that much lower.
    const wall = lid.d * Math.abs(Math.sin(lid.tilt ?? 0)) + lid.d * 0.4, ry = (lid.h / 2) * Math.abs(Math.cos(lid.tilt ?? 0));
    return new T.Vector4(lid.c[0] / vw, (vh - lid.c[1] - wall / 2) / vh, (lid.w / 2 + 4) / vw, (ry + wall / 2 + 4) / vh);
  };
  const paint = (color: string, printed: boolean, gloss: number, s?: Solid) => {
    const m = new T.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, side: T.DoubleSide,
      uniforms: { frame: { value: frame }, stock: { value: film }, pigment: { value: new T.Color(color) },
        printed: { value: printed ? 1 : 0 }, gloss: { value: gloss }, back: { value: s?.back ?? 0 }, thick: { value: (s?.d ?? 0) * k }, metal: { value: s?.metal ?? 0 },
        hid: { value: cover(s) },
        shell: { value: new T.Color(s?.side ?? color) },
        pole: { value: s?.rows ? new T.Vector3(place(s.c).x, place(s.c).z, 1) : new T.Vector3() },
        middle: { value: s ? (vh - s.c[1]) / vh : 0 },
        fore: { value: new T.Vector3(0, 0, 1).applyEuler(new T.Euler(s?.tilt ?? 0, s?.yaw ?? 0, s?.turn ?? 0, "XYZ")) },
        under: { value: new T.Vector4(...((s?.under ?? [0, 0, 0, 0]) as [number, number, number, number])) } } });
    made.push(m);
    return m;
  };
  const movers: { pivot: T.Group; pose(q: number): void }[] = [];
  for (const s of item.solids!) {
    const w = s.w * k, h = s.h * k, depth = s.d * k;
    const bevel = Math.min(depth * 0.18, w * 0.012);
    const geometry = s.rows ? new T.LatheGeometry(turned(s.rows, k), 128) : new T.ExtrudeGeometry(new T.Shape(contour(s.s, w, h, (s.r ?? 0) * k)), {
      depth: Math.max(0.0005, s.dome ? depth * 0.02 : depth - 2 * bevel), bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel,
      bevelSegments: 3, curveSegments: 1,
      // A domed lid: the edge rounds over the whole thickness.
      ...(s.dome ? { bevelThickness: depth * 0.49, bevelSize: Math.min(w, h) * 0.07, bevelOffset: -Math.min(w, h) * 0.07, bevelSegments: 12 } : {}) });
    // The front face sits at z = 0 and the body runs back from it.
    if (!s.rows) geometry.translate(0, 0, (s.dome ? depth * 0.49 : bevel) - depth);
    if (s.taper) {
      const p = geometry.getAttribute("position");
      for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - s.taper * (p.getY(i) / h + 0.5)));
      geometry.computeVertexNormals();
    }
    const home = place(s.c);
    const lie = new T.Quaternion().setFromEuler(new T.Euler(s.tilt ?? 0, s.yaw ?? 0, s.turn ?? 0, "XYZ"));
    geometry.applyMatrix4(new T.Matrix4().compose(home, lie, new T.Vector3(1, 1, 1)));
    const front = paint(s.color, s.print ?? true, s.gloss ?? 0.05, s);
    const mesh = new T.Mesh(geometry, s.rows ? front : [front, paint(s.side ?? s.color, s.wall ?? true, s.gloss ?? 0.05)]);
    mesh.name = s.n;
    const pivot = new T.Group(), inner = new T.Group();
    inner.add(mesh);
    pivot.add(inner);
    group.add(pivot);
    if (s.swingY) {
      // A leaf turning about an upright hinge.
      const axis = place([s.swingY[0], s.c[1], s.swingY[1]]);
      axis.y = home.y;
      pivot.position.copy(axis);
      inner.position.copy(axis).negate();
      const turn = s.swingY[2];
      movers.push({ pivot, pose: q => { pivot.rotation.y = turn * q; } });
      const rod = new T.Mesh(new T.CylinderGeometry(depth * 0.2, depth * 0.2, h * 0.36, 24), paint(s.side ?? s.color, false, 0.12));
      rod.position.copy(axis);
      rod.position.x -= Math.sign(turn) * -depth * 0.25;
      rod.name = "hinge";
      group.add(rod);
    } else if (s.swing) {
      // A leaf turning about its hinge line.
      const axis = place([s.c[0], s.swing[0], s.swing[1]]);
      axis.x = home.x;
      pivot.position.copy(axis);
      inner.position.copy(axis).negate();
      const under = item.solids!.find(o => o.n === "base");
      // Shut, the lid lies parallel to the base: a standing lid folds over, a hanging one lays back.
      const turn = item.shut || !under ? s.swing[2] : ((s.tilt ?? 0) > 0 ? Math.PI : 0) + (under.tilt ?? 0) - (s.tilt ?? 0);
      const sx = under ? under.w / s.w : 1, sy = under ? under.h / s.h : 1;
      const cover = new T.Group();
      cover.position.copy(axis);
      group.add(cover);
      cover.add(pivot);
      pivot.position.set(0, 0, 0);
      movers.push({ pivot, pose: q => {
        pivot.rotation.x = turn * q;
        cover.scale.set(1 + (sx - 1) * q, 1 + (sy - 1) * q, 1);
      } });
      const rod = new T.Mesh(new T.CylinderGeometry(depth * 0.2, depth * 0.2, w * 0.36, 24), paint(s.side ?? s.color, false, 0.12));
      rod.rotation.z = Math.PI / 2;
      rod.position.copy(axis);
      rod.position.y -= depth * 0.22;
      rod.position.z -= depth * 0.2;
      rod.name = "hinge";
      group.add(rod);
      // The knuckle that joins the lid's foot to the top of the base, so no light shows between them.
      const b = item.solids!.find(o => o.n === "base");
      if (b) {
        const at = (o: Solid, y: number) => new T.Vector3(0, y * o.h * k, -o.d * k / 2)
          .applyEuler(new T.Euler(o.tilt ?? 0, o.yaw ?? 0, o.turn ?? 0, "XYZ")).add(place(o.c));
        const top = at(b, 0.5), foot = at(s, -0.5), thin = Math.min(b.d, s.d) * k, gap = top.distanceTo(foot);
        if (gap < Math.max(b.d, s.d) * k * 2) {
          const knuckle = new T.Mesh(new T.CylinderGeometry(1, 1, Math.min(b.w, s.w) * k * (s.s === "e" ? 0.3 : 0.7), 24), paint(s.side ?? s.color, false, 0.12));
          const radius = Math.min(gap / 2 + thin * 0.2, thin * 0.6);
          knuckle.scale.set(radius, 1, radius);
          knuckle.rotation.z = Math.PI / 2;
          knuckle.position.copy(top).add(foot).multiplyScalar(0.5);
          // Kept behind both front faces, so it never draws a line across the photographed side.
          knuckle.position.z = Math.min(knuckle.position.z, axis.z - radius - 0.002);
          knuckle.name = "knuckle";
          group.add(knuckle);
        }
      }
    } else if (s.to) {
      // A loose lid lifted across and set down on its base.
      const [x, y, z, tilt] = s.to;
      const end = place([x, y, z]);
      const last = new T.Quaternion().setFromEuler(new T.Euler(tilt, 0, 0));
      const spin = last.clone().multiply(lie.clone().invert()), still = new T.Quaternion();
      pivot.position.copy(home);
      inner.position.copy(home).negate();
      const lift = w * 0.45;
      movers.push({ pivot, pose: q => {
        pivot.position.lerpVectors(home, end, q);
        pivot.position.z += Math.sin(Math.PI * q) * lift;
        pivot.quaternion.slerpQuaternions(still, spin, q);
      } });
    }
  }
  let t = 0, goal = 0, speed = 0, held: number | null = null, used = false;
  const pose = (q: number) => movers.forEach(m => m.pose(q));
  // A case photographed shut is opened by a tap; every other one is shut by it.
  const shut = item.shut ?? false;
  const settle = (to: number) => {
    goal = to;
    used = true;
    if (host.reduced) { t = to; speed = 0; pose(t); }
    host.changed();
  };
  const toggle = () => { if (movers.length) settle(goal > 0.5 ? 0 : 1); };
  if (reference) pose(0);
  return {
    name: item.kind, group, frame: { width: vw * k, height: vh * k },
    step(dt) {
      const aim = held ?? goal;
      speed += ((aim - t) * 60 - speed * 13) * dt;
      t = T.MathUtils.clamp(t + speed * dt, 0, 1);
      if ((t === 0 && speed < 0) || (t === 1 && speed > 0)) speed = 0;
      if (Math.abs(aim - t) < 0.0004 && Math.abs(speed) < 0.005) { t = aim; speed = 0; }
    },
    sync: () => pose(t),
    busy: () => held !== null || speed !== 0 || t !== goal,
    grab(hit) {
      if (!movers.some(m => !!m.pivot.getObjectById(hit.object.id))) return null;
      const start = t;
      return {
        move(_ray, dx, dy) {
          if (held === null && Math.hypot(dx, dy) < 4) return;
          held = T.MathUtils.clamp(start + (start < 0.5 ? 1 : -1) * Math.hypot(dx, dy) / 200, 0, 1);
          if (host.reduced) { t = held; pose(t); }
        },
        end(tap) {
          const last = held;
          held = null;
          if (tap) toggle();
          else if (last !== null) settle(last > 0.5 ? 1 : 0);
        },
      };
    },
    nudge() { if (movers.length && !host.reduced) speed = t > 0.5 ? -0.6 : 0.6; },
    hint: () => used || !movers.length ? "" : shut ? "Open it" : "Close it",
    actions: () => movers.length ? [{ id: "open", label: (goal > 0.5) === shut ? "Close" : "Open" }] : [],
    act(id, down) {
      if (!down || !movers.length) return;
      if (id === "open") toggle();
      if (id === "other") settle(1);
      if (id === "stop") settle(0);
      if (id === "mid") { t = goal = 0.5; speed = 0; pose(t); host.changed(); }
    },
    state: () => ({ open: (goal > 0.5) === shut, travel: t }),
    dispose: () => { film.dispose(); made.forEach(m => m.dispose()); },
  };
}
