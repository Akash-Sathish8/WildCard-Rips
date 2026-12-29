/** OWNER: art. Sets, cartons, compacts with a loose lid: solid parts traced from the photo,
 * each printed by projecting the photo from its own camera, plain where it turns away. */
import * as T from 'three';
import type { CaseItem, Part } from '../../../../../scripts/three-fit/schema-cases';
import type { Item, StageHost } from '../../stage';

const vertex = `
varying vec3 rest; varying vec3 face; varying vec3 seen; varying vec2 at; uniform vec4 frame;
void main() {
  rest = position; face = normal; seen = normalize(normalMatrix * normal);
  at = vec2(position.x / frame.x + .5, position.y / frame.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const fragment = `
varying vec3 rest; varying vec3 face; varying vec3 seen; varying vec2 at;
uniform sampler2D stock; uniform vec3 pigment; uniform vec4 covered[3];
void main() {
  vec3 n = normalize(seen);
  float light = .8 + .24 * max(dot(n, normalize(vec3(-.35, .55, .75))), 0.);
  vec3 plain = pigment * light + vec3(.05) * pow(max(dot(n, normalize(vec3(-.3, .5, .81))), 0.), 24.);
  vec4 dye = texture2D(stock, at);
  float weight = smoothstep(.1, .34, normalize(face).z) * smoothstep(.3, .85, dye.a);
  for (int i = 0; i < 3; i++) if (covered[i].z > 0.) {
    vec2 d = (at - covered[i].xy) / covered[i].zw;
    weight *= smoothstep(.97, 1.01, length(d));
  }
  gl_FragColor = vec4(mix(plain, dye.rgb, weight), 1.);
  #include <colorspace_fragment>
}`;

export function assemble(host: StageHost, item: CaseItem, reference: boolean, image?: HTMLImageElement): Item {
  const [vw, vh] = item.frame!;
  const k = Math.min(1.25 / vh, 1.15 / vw);
  const group = new T.Group();
  const film = image ? new T.Texture(image) : new T.Texture();
  if (image) {
    film.colorSpace = T.SRGBColorSpace;
    film.anisotropy = 4;
    film.needsUpdate = true;
  }
  const at = (x: number, y: number) => new T.Vector2((x - vw / 2) * k, (vh - y) * k);
  const moving: { part: Part; pivot: T.Group }[] = [];
  const textures = { frame: { value: new T.Vector4(vw * k, vh * k, 0, 0) }, stock: { value: film } };
  const boxes: T.Box3[] = [];
  for (const part of item.parts!) {
    const paint = new T.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, side: T.DoubleSide, uniforms: {
      ...textures, pigment: { value: new T.Color(part.color) },
      covered: { value: [0, 1, 2].map(i => {
        const c = part.covered?.[i];
        return c ? new T.Vector4(c[0] / vw, 1 - c[1] / vh, c[2] / vw, c[3] / vh) : new T.Vector4(0, 0, 0, 0);
      }) },
    } });
    const depth = part.depth * k;
    let geometry: T.BufferGeometry;
    if (part.lathe) {
      // Rows of height and half width about one upright axis.
      const rows: T.Vector2[] = [];
      for (let i = 0; i < part.lathe.length; i += 2) rows.push(new T.Vector2(part.lathe[i + 1]! * k, (vh - part.lathe[i]!) * k));
      rows.sort((a, b) => a.y - b.y);
      geometry = new T.LatheGeometry([new T.Vector2(.0001, rows[0]!.y), ...rows, new T.Vector2(.0001, rows.at(-1)!.y)], 40);
      const wide = Math.max(...rows.map(r => r.x));
      geometry.scale(1, 1, Math.min(1, depth / (2 * wide)));
      geometry.translate(at(part.axis!, 0).x, 0, part.z * k);
    }
    else {
      const points: T.Vector2[] = [];
      for (let i = 0; i < part.outline!.length; i += 2) points.push(at(part.outline![i]!, part.outline![i + 1]!));
      const bevel = Math.min(part.round * k, depth * .45);
      geometry = new T.ExtrudeGeometry(new T.Shape(points), { depth: Math.max(.0005, depth - 2 * bevel), bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 1 });
      geometry.translate(0, 0, part.z * k - depth / 2 + bevel);
      if (part.yaw) {
        const middle = points.reduce((n, p) => n + p.x, 0) / points.length;
        geometry.translate(-middle, 0, -part.z * k + depth / 2);
        geometry.rotateY(part.yaw);
        geometry.translate(middle, 0, part.z * k - depth / 2);
      }
    }
    const mesh = new T.Mesh(geometry, paint);
    mesh.name = part.name;
    const pivot = new T.Group(), inner = new T.Group();
    geometry.computeBoundingBox();
    boxes.push(geometry.boundingBox!.clone());
    const centre = geometry.boundingBox!.getCenter(new T.Vector3());
    pivot.position.copy(centre);
    inner.position.copy(centre).negate();
    inner.add(mesh);
    pivot.add(inner);
    group.add(pivot);
    if (part.to || part.flip) moving.push({ part, pivot });
  }
  // The photographed pose is where it starts; a tap puts the loose parts on.
  let t = 0, goal = 0, speed = 0, held: number | null = null, used = false;
  const home = moving.map(m => m.pivot.position.clone());
  const pose = (q: number) => moving.forEach(({ part, pivot }, i) => {
    if (part.flip) {
      // Swings over to lie on the base (the first part) and fill it: a photographed lid leans
      // back, so it reads shorter than it is.
      const base = boxes[0]!, lid = boxes[item.parts!.indexOf(part)]!;
      const over = base.getCenter(new T.Vector3()), mine = lid.getSize(new T.Vector3()), under = base.getSize(new T.Vector3());
      const reach = (home[i]!.y - over.y) / 2, front = base.max.z + mine.z / 2, a = Math.PI * q;
      pivot.position.set(T.MathUtils.lerp(home[i]!.x, over.x, q), (home[i]!.y + over.y) / 2 + reach * Math.cos(a),
        T.MathUtils.lerp(home[i]!.z, front, q) + Math.abs(reach) * Math.sin(a));
      pivot.scale.set(T.MathUtils.lerp(1, under.x / mine.x, q), T.MathUtils.lerp(1, under.y / mine.y, q), 1);
      pivot.rotation.x = a;
      return;
    }
    const [dx, dy, dz, sx, sy, turn] = part.to!;
    pivot.position.set(home[i]!.x + dx * k * q, home[i]!.y - dy * k * q, home[i]!.z + dz * k * q + Math.sin(Math.PI * q) * .22);
    pivot.scale.set(1 + (sx - 1) * q, 1 + (sy - 1) * q, 1);
    pivot.rotation.z = turn * q;
  });
  const settle = (to: number) => {
    goal = to;
    used = true;
    if (host.reduced) { t = to; speed = 0; pose(t); }
    host.changed();
  };
  const toggle = () => { if (moving.length) settle(goal > .5 ? 0 : 1); };
  if (reference) pose(0);
  return {
    name: item.kind, group, frame: { width: vw * k, height: vh * k },
    step(dt) {
      const aim = held ?? goal;
      speed += ((aim - t) * 60 - speed * 13) * dt;
      t = T.MathUtils.clamp(t + speed * dt, 0, 1);
      if ((t === 0 && speed < 0) || (t === 1 && speed > 0)) speed = 0;
      if (Math.abs(aim - t) < .0004 && Math.abs(speed) < .005) { t = aim; speed = 0; }
    },
    sync: () => pose(t),
    busy: () => held !== null || speed !== 0 || t !== goal,
    grab(hit) {
      const found = moving.find(m => !!m.pivot.getObjectById(hit.object.id));
      if (!found) return null;
      const start = t;
      return {
        move(_ray, dx, dy) {
          if (held === null && Math.hypot(dx, dy) < 4) return;
          held = T.MathUtils.clamp(start + (start < .5 ? 1 : -1) * Math.hypot(dx, dy) / 200, 0, 1);
          if (host.reduced) { t = held; pose(t); }
        },
        end(tap) {
          const last = held;
          held = null;
          if (tap) toggle();
          else if (last !== null) settle(last > .5 ? 1 : 0);
        },
      };
    },
    nudge() { if (moving.length && !host.reduced) speed = t > .5 ? -.6 : .6; },
    hint: () => used || !moving.length ? '' : 'Close it',
    actions: () => moving.length ? [{ id: 'open', label: goal > .5 ? 'Open' : 'Close' }] : [],
    act(id, down) {
      if (!down || !moving.length) return;
      if (id === 'open') toggle();
      if (id === 'close') settle(1);
      if (id === 'stop') settle(0);
    },
    state: () => ({ open: goal < .5, travel: t }),
    dispose: () => film.dispose(),
  };
}
