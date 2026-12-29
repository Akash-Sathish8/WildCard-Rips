/**
 * OWNER: art. A polished part mirrors the photographer's room: light panels, dark flags and the pale room round
 * them, standing still about the camera. Each point looks up the panel its own surface turns to, so the
 * reflections run over the metal and the glass as the bottle turns. Nothing here belongs to the surface.
 * Opt-in: `studio` on a part of three-items/<id>.json.
 */
import * as THREE from 'three';
import type { Hex } from '../../../../scripts/three-fit/schema';

/** A panel in the room, seen in a mirror ball: thousandths of the ball's radius, right and up. */
interface Panel {
  at: [number, number][];
  color: Hex;
  opacity?: number;
  /** Blurred by about this much; absent: a hard edge. */
  soft?: number;
  /** Straight sides between the points. */
  straight?: boolean;
}
/** The room at grazing angles: from `from` to the ball's edge, strongest towards `side`. */
interface Edge { from: number; color: Hex; opacity: number; side?: [number, number]; power?: number }
export interface Studio {
  /** The part is a piece of this flattened ball: half width, height and depth, and the height of its middle. */
  ball: [number, number, number, number];
  panels: Panel[];
  edges?: Edge[];
}

const SIZE = 1024;

function trace(q: CanvasRenderingContext2D, p: Panel, size: number): void {
  const at = p.at.map(([x, y]) => [(0.5 + x / 2000) * size, (0.5 - y / 2000) * size] as const);
  const n = at.length;
  q.beginPath();
  at.forEach((a, i) => {
    if (i === 0) q.moveTo(a[0], a[1]);
    const [z, b, c] = [at[(i + n - 1) % n]!, at[(i + 1) % n]!, at[(i + 2) % n]!];
    if (p.straight) q.lineTo(b[0], b[1]);
    else q.bezierCurveTo(a[0] + (b[0] - z[0]) / 6, a[1] + (b[1] - z[1]) / 6, b[0] - (c[0] - a[0]) / 6, b[1] - (c[1] - a[1]) / 6, b[0], b[1]);
  });
  q.closePath();
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
}

function room(s: Studio): THREE.CanvasTexture {
  const [c, q] = canvas(SIZE);
  q.imageSmoothingQuality = 'high';
  for (const p of s.panels) {
    q.globalAlpha = p.opacity ?? 1;
    if (!p.soft) {
      q.fillStyle = p.color;
      trace(q, p, SIZE);
      q.fill();
      continue;
    }
    // Soft: the same panel laid over itself a little shifted (no canvas filter: Safari has none).
    const [m, w] = canvas(SIZE / 4);
    const around = 32;
    w.globalCompositeOperation = 'lighter';
    w.globalAlpha = 1 / around;
    for (let i = 0; i < around; i++) {
      const r = (p.soft / 2000) * (SIZE / 4) * Math.sqrt((i + 0.5) / around);
      w.setTransform(1, 0, 0, 1, r * Math.cos(i * 2.39996), r * Math.sin(i * 2.39996));
      trace(w, p, SIZE / 4);
      w.fill();
    }
    // Coloured at the end: thin layers of a dark colour would be rounded away.
    w.setTransform(1, 0, 0, 1, 0, 0);
    w.globalAlpha = 1;
    w.globalCompositeOperation = 'source-in';
    w.fillStyle = p.color;
    w.fillRect(0, 0, SIZE / 4, SIZE / 4);
    q.drawImage(m, 0, 0, SIZE, SIZE);
  }
  q.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.premultiplyAlpha = true;
  t.anisotropy = 4;
  return t;
}

const g = (v: number) => v.toFixed(5);

/** `up`: how far the mesh's own origin stands above the item's foot, in fitted units. */
export function mirror<M extends THREE.MeshPhysicalMaterial>(m: M, s: Studio | undefined, k: number, textures: THREE.Texture[], up = 0): M {
  if (!s) return m;
  const map = room(s);
  textures.push(map);
  // One room at a time: clear glass no longer mirrors the general one as well.
  if (m.metalness < 0.5) m.specularIntensity = 0;
  const [a, b, c, at] = s.ball;
  const before = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  const edges = (s.edges ?? []).map((e) => {
    const l = Math.hypot(...(e.side ?? [1, 0]));
    const part = e.side ? `pow(max(0.0, 0.5 + 0.5 * dot(normalize(ball.xy + 1e-5), vec2(${g(e.side[0] / l)}, ${g(e.side[1] / l)}))), ${g(e.power ?? 2)})` : '1.0';
    return `gl_FragColor = mix(gl_FragColor, vec4(${new THREE.Color(e.color).convertLinearToSRGB().toArray().map(g).join(', ')}, 1.0), ${g(e.opacity)} * ballOn * ${part} * pow(smoothstep(${g(e.from / 1000)}, 1.0, length(ball)), 1.6));`;
  });
  m.customProgramCacheKey = () => `${key} studio ${s.ball.join()} ${up} ${JSON.stringify(s.edges ?? [])}`;
  m.onBeforeCompile = (o, renderer) => {
    before.call(m, o, renderer);
    o.uniforms.roomMap = { value: map };
    o.vertexShader = o.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBall;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBall = normalMatrix * (vec3(position.x, position.y - ${g((at - up) * k)}, position.z) / vec3(${g((a * k) ** 2)}, ${g((b * k) ** 2)}, ${g((c * k) ** 2)}));`);
    o.fragmentShader = o.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D roomMap; varying vec3 vBall;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        vec3 ballV = normalize(vViewPosition);
        vec3 ballX = normalize(vec3(ballV.z, 0.0, -ballV.x));
        vec3 ballN = normalize(vBall);
        vec2 ball = vec2(dot(ballX, ballN), dot(cross(ballV, ballX), ballN));
        // Only where the part really is that ball: not on a flat top or an inner lip.
        float ballOn = smoothstep(0.55, 0.88, dot(normalize(vNormal), ballN));
        vec4 lamp = texture2D(roomMap, 0.5 + 0.5 * ball) * ballOn;
        gl_FragColor = gl_FragColor * (1.0 - lamp.a) + lamp;
        ${edges.join('\n        ')}`);
  };
  return m;
}

/** A seam that dips towards the sides, cap, glass and liquid alike. Heights in fitted units. */
export interface Dip { at: number; drop: number; up: number; down: number; half: number }
export function dipped<G extends THREE.BufferGeometry>(geo: G, d: Dip | undefined, k: number, up = 0): G {
  if (!d) return geo;
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / k + up - d.at;
    const t = Math.max(0, 1 - Math.abs(y) / (y > 0 ? d.up : d.down));
    p.setY(i, p.getY(i) - d.drop * k * (p.getX(i) / (d.half * k)) ** 2 * t * t * (3 - 2 * t));
  }
  geo.computeBoundingSphere();
  return geo;
}
