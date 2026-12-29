/**
 * OWNER: art. What a box of a dozen golf balls holds (item.model.dozen, opt-in): four card sleeves with a window, three dimpled
 * balls in each. All twelve balls share one low sphere; the dimples are a normal map made here, the print a small patch in front.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** A one-colour mark cut from the box's own print: outline in its own pixels, y down. */
export interface Mark { path: string; w: number; h: number; /** Drawn as a line this thick instead of filled. */ line?: number }
/** Print on the great circle the maker uses for its alignment line: 'side' has the logo at its pole, 'front' runs through the logo. In
 *  millimetres from the middle of the line, y down; 'own' as a colour is the sleeve's own. */
export interface Ring {
  at: 'side' | 'front'; /** Only one time round, not on both sides. */ once?: boolean;
  art?: [string, string][]; /** Rows of dots all round: colour, height, size, step. */ dots?: [string, number, number, number][];
  say?: [string, number, number, number, string][]; /** The number once more, x and height. */ number?: [number, number][];
}
export interface Dozen {
  marks: Record<string, Mark>;
  ball: {
    color: string; ink: string; /** Colour of the number. */ number: string; /** Wordmark and its width in millimetres. */ logo: string; wide: number;
    /** Second mark under the number, and its width. */ name?: string; nameWide?: number; nameInk?: string;
    /** Heights of wordmark, number and second mark, millimetres below the middle. */ at?: [number, number, number];
    /** What the four sleeves are numbered, how tall, leaning. */ digits?: string[]; tall?: number; slant?: boolean; thin?: boolean; bare?: boolean;
    /** More print by the wordmark: colour and path in millimetres. */ art?: [string, string][];
    ring?: Ring; /** Sprinkled with paint in these colours, this far from the ring's middle line. */ splash?: string[]; band?: number;
    /** Each sleeve's own colour. */ own?: string[];
    matte?: boolean;
  };
  sleeve: { color: string; ink: string; /** Marks above and below the window, their widths in millimetres. */ top: string; topWide: number; foot: string; footWide: number; /** A line round the window. */ trim?: string; footInk?: string };
}
/** Millimetres to scene units (10 cm). */
const MM = 0.01, R = 21.335 * MM;

/** Normals of a ball with 362 dimples, in the ball's own axes, laid out as SphereGeometry's uv. */
export function dimples(): THREE.DataTexture {
  const W = 1024, H = 512, data = new Uint8Array(W * H * 4), n = new THREE.Vector3(), c = new THREE.Vector3();
  const put = (i: number, x: number, y: number, z: number) => { const l = 127.5 / Math.hypot(x, y, z); data[i] = 127.5 + x * l; data[i + 1] = 127.5 + y * l; data[i + 2] = 127.5 + z * l; data[i + 3] = 255; };
  const at = (px: number, py: number) => { const f = ((px + 0.5) / W) * 2 * Math.PI, t = (1 - (py + 0.5) / H) * Math.PI, s = Math.sin(t); return n.set(-Math.cos(f) * s, Math.cos(t), Math.sin(f) * s); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { at(x, y); put((y * W + x) * 4, n.x, n.y, n.z); }
  const grid = new THREE.IcosahedronGeometry(1, 5).attributes.position!, seen = new Set<string>(), size = 0.094, turn = new THREE.Euler(0.3, 0.2, 0.1);
  for (let i = 0; i < grid.count; i++) {
    c.fromBufferAttribute(grid, i);
    const key = c.toArray().map((v) => Math.round(v * 500)).join();
    if (seen.has(key)) continue;
    seen.add(key);
    c.applyEuler(turn).normalize();
    const lat = Math.acos(c.y), lon = Math.atan2(c.z, -c.x), row = (1 - lat / Math.PI) * H, tall = Math.ceil((size / Math.PI) * H) + 1;
    for (let y = Math.max(0, Math.floor(row - tall)); y < Math.min(H, row + tall); y++) {
      const s = Math.sin((1 - (y + 0.5) / H) * Math.PI), wide = Math.min(W / 2, Math.ceil((size / Math.max(s, 0.05) / 2 / Math.PI) * W * 1.1) + 1), mid = Math.round((lon / 2 / Math.PI) * W);
      for (let k = -wide; k < wide; k++) {
        const x = (((mid + k) % W) + W) % W;
        at(x, y);
        const cos = n.dot(c), a = Math.acos(Math.min(1, cos)) / size;
        if (a >= 1.12) continue;
        // A shallow bowl: the surface leans towards the middle, more so near the rim, and rolls over at the edge.
        const lean = 0.42 * a * (1 - THREE.MathUtils.smoothstep(a, 0.82, 1.12)), f = lean / Math.max(1e-4, Math.sqrt(1 - cos * cos));
        put((y * W + x) * 4, n.x + (c.x - n.x * cos) * f, n.y + (c.y - n.y * cos) * f, n.z + (c.z - n.z * cos) * f);
      }
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  Object.assign(t, { wrapS: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return t;
}

const canvas = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });
function picture(c: HTMLCanvasElement) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
function stamp(g: CanvasRenderingContext2D, m: Mark, x: number, y: number, wide: number, ink: string) {
  g.save(); g.translate(x, y); g.scale(wide / m.w, wide / m.w); g.translate(-m.w / 2, -m.h / 2);
  if (m.line) { g.strokeStyle = ink; g.lineWidth = m.line; g.lineJoin = 'round'; g.stroke(new Path2D(m.path)); } else { g.fillStyle = ink; g.fill(new Path2D(m.path), 'evenodd'); }
  g.restore();
}

/** Half the angle the printed patch covers. */
const REACH = 0.62;

export function dozen(group: THREE.Group, spec: Dozen, room: { wide: number; low: number; high: number; front: number; back: number }) {
  const gone: { dispose(): void }[] = [], keep = <T extends { dispose(): void }>(x: T) => (gone.push(x), x);
  const { marks, ball: B, sleeve: S } = spec, pitch = room.wide / 4, tall = room.high - room.low, mid = (room.high + room.low) / 2;

  // One sleeve: a windowed front, two sides, two ends and a back, all of thin card.
  const card = 0.35 * MM, w = pitch - 0.6 * MM, h = tall - 0.6 * MM, deep = room.front - room.back;
  const face = new THREE.Shape([[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => new THREE.Vector2(x! / 2, y! / 2)));
  const a = Math.min(w / 2 - 3.6 * MM, 18.4 * MM), b = h / 2 - 17 * MM, r = 5 * MM, hole = new THREE.Path();
  hole.moveTo(-a + r, -b).lineTo(a - r, -b).absarc(a - r, -b + r, r, -Math.PI / 2, 0, false).lineTo(a, b - r).absarc(a - r, b - r, r, 0, Math.PI / 2, false)
    .lineTo(-a + r, b).absarc(-a + r, b - r, r, Math.PI / 2, Math.PI, false).lineTo(-a, -b + r).absarc(-a + r, -b + r, r, Math.PI, 1.5 * Math.PI, false);
  face.holes = [hole];
  const front = keep(new THREE.ExtrudeGeometry(face, { depth: card, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, room.front - card));
  const at = front.attributes.position!, uv = front.attributes.uv!;
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / w + 0.5, at.getY(i) / h + 0.5);
  const box = (x: number, y: number, z: number, l: number, m: number, n: number) => new THREE.BoxGeometry(l, m, n).translate(x, y, z), zc = (room.front + room.back) / 2;
  const walls = keep(mergeGeometries([box(-w / 2 + card / 2, 0, zc - card, card, h, deep - 2 * card), box(w / 2 - card / 2, 0, zc - card, card, h, deep - 2 * card), box(0, h / 2 - card / 2, zc - card, w, card, deep - 2 * card),
    box(0, -h / 2 + card / 2, zc - card, w, card, deep - 2 * card), box(0, 0, room.back + card / 2, w, h, card)])!);
  const px = 6 / MM, sheet = canvas(Math.round(w * px), Math.round(h * px)), g = sheet.getContext('2d')!, mm = px * MM;
  g.fillStyle = S.color; g.fillRect(0, 0, sheet.width, sheet.height);
  const cx = sheet.width / 2;
  stamp(g, marks[S.top]!, cx, 8.6 * mm, S.topWide * mm, S.ink);
  stamp(g, marks[S.foot]!, cx, sheet.height - 8.6 * mm, S.footWide * mm, S.footInk ?? S.ink);
  if (S.trim) { g.strokeStyle = S.trim; g.lineWidth = 0.7 * mm; const o = 1.1 * MM * px; g.beginPath(); g.roundRect(cx - a * px - o, sheet.height / 2 - b * px - o, 2 * (a * px + o), 2 * (b * px + o), r * px + o); g.stroke(); }
  const print = keep(new THREE.MeshStandardMaterial({ map: keep(picture(sheet)), roughness: 0.45 })), plain = keep(new THREE.MeshStandardMaterial({ color: S.color, roughness: 0.5 }));

  // The balls.
  const bumps = keep(dimples());
  const globe = keep(new THREE.SphereGeometry(R, 40, 26)), patch = keep(new THREE.SphereGeometry(R, 14, 14, Math.PI / 2 - REACH, 2 * REACH, Math.PI / 2 - REACH, 2 * REACH));
  const ringed = new THREE.Quaternion();
  if (B.ring?.at === 'side') ringed.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  // The patch hangs on the turned ball, so its dimples are the ball's.
  patch.applyQuaternion(ringed.clone().invert());
  const p = patch.attributes.position!, whole = new Float32Array(p.count * 2), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); whole[2 * i] = Math.atan2(v.z, -v.x) / 2 / Math.PI; whole[2 * i + 1] = 1 - Math.acos(v.y) / Math.PI; }
  patch.setAttribute('uv1', new THREE.BufferAttribute(whole, 2));
  const rough = B.matte ? 0.62 : 0.3, along = keep(bumps.clone()); along.channel = 1; along.needsUpdate = true;
  const digits = B.digits ?? ['1', '2', '3', '4'], font = (px: number) => (B.slant ? 'italic ' : '') + (B.thin ? '500 ' : '700 ') + px + 'px "Helvetica Neue", Arial, sans-serif';
  const shell = (i = 0) => {
    let map: THREE.Texture | null = null;
    const G = B.ring;
    if (G || B.splash) {
      const each = B.own || G?.number, W = each ? 1536 : 2048, H = W / 2, c = canvas(W, H), q = c.getContext('2d')!, k = W / (2 * Math.PI * 21.335), hue = (c: string) => (c === 'own' ? B.own![i]! : c);
      q.fillStyle = B.color; q.fillRect(0, 0, W, H);
      let seed = 7; const any = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const top = B.band ? Math.sin(B.band / 21.335) : 1;
      for (const color of B.splash ?? []) {
        q.fillStyle = color;
        for (let n = 0; n < 420; n++) {
          const y = Math.acos(top * (1 - 2 * any())) / Math.PI, s = Math.max(0.12, Math.sin(y * Math.PI)), d = (0.12 + 0.5 * any() ** 3) * k, x = any() * W, m = 5 + Math.floor(3 * any());
          q.beginPath(); for (let e = 0; e < m; e++) { const f = (e / m) * 2 * Math.PI, l = d * (0.55 + 0.9 * any()); q.lineTo(x + (Math.cos(f) * l) / s, y * H + Math.sin(f) * l); } q.fill();
        }
      }
      for (const m of G ? (G.once ? [-W, 0, W] : [0, W / 2]) : []) {
        q.save(); q.translate(W / 4 + m, H / 2); q.scale(k, k);
        for (const [color, path] of G!.art ?? []) { q.fillStyle = hue(color); q.fill(new Path2D(path)); }
        for (const [mark, x, y, wide, ink] of G!.say ?? []) stamp(q, marks[mark]!, x, y, wide, hue(ink));
        q.fillStyle = B.number; q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = font(10);
        for (const [x, size] of G!.number ?? []) { q.save(); q.translate(x, 0); q.scale(size / 10, size / 10); q.fillText(digits[i]!, 0, 0.6); q.restore(); }
        q.restore();
      }
      for (const [color, up, size, step] of G?.dots ?? []) {
        q.fillStyle = hue(color); const n = Math.round(W / k / step);
        for (let e = 0; e < n; e++) { q.beginPath(); q.arc(((e + 0.5) / n) * W, H / 2 - up * k, (size / 2) * k, 0, 7); q.fill(); }
      }
      map = keep(picture(c)); map.wrapS = THREE.RepeatWrapping;
    }
    return keep(new THREE.MeshStandardMaterial({ color: map ? '#ffffff' : B.color, map, roughness: rough, normalMap: bumps, normalMapType: THREE.ObjectSpaceNormalMap }));
  };
  const shared = B.own || B.ring?.number ? null : shell(), [ly, ny, sy] = B.at ?? [-2.6, 3.6, 8.4], up = new THREE.Quaternion(), aside = ringed.clone().invert(), back = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), off = new THREE.Euler();
  if (B.ring?.at === 'front') aside.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * pitch, pack = new THREE.Group();
    pack.position.set(x, mid, 0);
    pack.add(new THREE.Mesh(front, [print, plain]), new THREE.Mesh(walls, plain));
    const c = canvas(512, 512), q = c.getContext('2d')!, k = 512 / (2 * REACH * 21.335);
    stamp(q, marks[B.logo]!, 256, 256 + ly * k, B.wide * k, B.ink);
    if (!B.bare) { q.fillStyle = B.number; q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = font((B.tall ?? 4.6) * k); q.fillText(digits[i]!, 256, 256 + ny * k); }
    if (B.name) stamp(q, marks[B.name]!, 256, 256 + sy * k, (B.nameWide ?? 11) * k, B.nameInk ?? B.ink);
    q.save(); q.translate(256, 256); q.scale(k, k); for (const [color, path] of B.art ?? []) { q.fillStyle = color; q.fill(new Path2D(path), 'evenodd'); } q.restore();
    const label = keep(new THREE.MeshStandardMaterial({ map: keep(picture(c)), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: rough, normalMap: along, normalMapType: THREE.ObjectSpaceNormalMap }));
    const skin = shared ?? shell(i);
    for (let j = 0; j < 3; j++) {
      const m = new THREE.Mesh(globe, skin), l = new THREE.Mesh(patch, label), t = i * 3 + j;
      m.add(l); m.position.set(0, (1 - j) * 2 * (R + 0.05 * MM), room.front - card - 0.1 * MM - R);
      // Set down by hand, not by a machine.
      off.set(0.05 * Math.sin(t * 2.1), 0.09 * Math.sin(t * 3.7 + 1), 0.16 * Math.sin(t * 5.3 + 2));
      m.quaternion.copy(ringed);
      // Most show the logo; some lie with their line in the window, as they come.
      if (B.ring) { const full = i % 2 === 1 && j === 1, half = i % 2 === 0 && j === 2; up.identity(); if (full) up.copy(aside); else if (half) { if (B.ring.at === 'front') up.copy(back); else up.slerp(aside, 0.55); } m.quaternion.premultiply(up); }
      m.quaternion.premultiply(up.setFromEuler(off));
      pack.add(m);
    }
    group.add(pack);
  }
  return { dispose: () => gone.forEach((x) => x.dispose()) };
}
