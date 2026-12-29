/**
 * OWNER: art. What is inside a clear bottle, in its photo's colours: liquid up to a surface that
 * moves, the empty glass over it, and the tube of the pump seen through both. Drawn solid, so a phone
 * draws it once.
 */
import * as THREE from 'three';
import type { LiquidEdge } from '../../../../scripts/three-fit/schema';
import type { LiquidUniforms } from '../materials';
import { SEEN_GLSL } from './seen';

export interface ContentLook {
  /** Dark edges of surface and floor, in scene units; half: half the width of the bottle. */
  edge?: LiquidEdge & { half: number };
  seen: THREE.Texture;
  round: boolean;
  graded?: boolean;
  /** How far down the photo (0 to 1) the surface stands when the bottle does. */
  line: number;
  /** Half depth of the cavity and wall thickness as a fraction of full width. */
  depth: number;
  inset: number;
  wall: number;
  floor: number;
  /** The tube: middle, radius, lowest and highest point. Radius 0: none. */
  tubeColor?: string;
  tube: { x: number; r: number; from: number; to: number; bend?: THREE.Vector2 };
}

export function content(u: LiquidUniforms, look: ContentLook): THREE.ShaderMaterial {
  const { tube, edge } = look;
  const g = (v: number) => v.toFixed(5);
  // How dark an edge is at `s` from its line, fading out where it ends.
  const dark = (s: string, reach: number) => `(1.0 - smoothstep(${g(edge!.width * 0.3)}, ${g(edge!.width * 0.6)} + fwidth(p.y) * 0.7, abs(${s}))) * (1.0 - smoothstep(${g(reach * 0.75)}, ${g(reach)}, abs(p.x) / ${g(edge!.half)}))`;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      ...u,
      seenMap: { value: look.seen },
      how: { value: new THREE.Vector4(look.round ? 1 : 0, look.line, look.wall, look.floor) },
      section: { value: new THREE.Vector2(look.depth, look.inset) },
      ...(tube.bend && { tubeBend: { value: tube.bend } }),
      ...(edge && { edgeDye: { value: new THREE.Color(edge.color) } }),
      ...(look.tubeColor && { tubeDye: { value: new THREE.Color(look.tubeColor) } }),
      tube: { value: new THREE.Vector4(tube.x, tube.r, tube.from, tube.to) },
    },
    vertexShader: /* glsl */ `
      attribute vec2 seen; varying vec2 vSeen;
      varying float sideWall; varying vec3 p; varying vec3 n; varying vec3 e; varying vec3 o;
      void main() {
        sideWall = smoothstep(0.72, 1.0, abs(normal.x));
        vSeen = seen; p = position; n = normalMatrix * normal;
        o = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        e = -mv.xyz; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 up; uniform float level; uniform float swirl; uniform vec4 how; uniform vec4 tube; uniform vec2 section;
      ${tube.bend ? 'uniform vec2 tubeBend;' : ''} ${look.tubeColor ? 'uniform vec3 tubeDye;' : ''} ${edge ? 'uniform vec3 edgeDye;' : ''}
      ${SEEN_GLSL}
      varying float sideWall; varying vec3 p; varying vec3 n; varying vec3 e; varying vec3 o;
      void main() {
        float s = dot(p, up) - level - swirl * (dot(p.xz, p.xz) - 0.03);
        ${edge ? `s -= ${g(edge.bow)} * p.x * p.x / ${g(edge.half ** 2)} * max(up.y, 0.0);` : ''}
        float edge = abs(s) / max(fwidth(s), 0.002);
        bool front_ = gl_FrontFacing;
        // Over the surface only the far wall is seen.
        if (s > 0.0 && front_) discard;
        vec3 m = normalize(n) * (front_ ? 1.0 : -1.0);
        // On the narrow sides the path through the liquid runs across the bottle.
        float side = sideWall * (1.0 - how.x) * smoothstep(0.25, 0.85, abs(dot(m, normalize(e))));
        float u = mix(${look.graded ? 'seenAcross(front_ ? m : -m, how.x)' : 'seenAcross(m, how.x)'}, 0.5 - 0.5 * p.z / section.x, side);
        float across = mix(section.y, 1.0 - section.y, u);
        // Keep the gradient on the glass. Where the surface moves past its rest line,
        // carry the colour just below it up, or reveal the empty glass just above it.
        float down = vSeen.y;
        if (s <= 0.0 && down < how.y) down = how.y + 0.035;
        if (s > 0.0 && down > how.y) down = max(0.0, how.y - 0.03);
        vec3 c = texture2D(seenMap, vec2(across, down)).rgb;
        float f = abs(dot(m, normalize(e)));
        // The inner wall mirrors the studio at grazing angles. A second, rounded
        // transition at the floor catches light even on the flat face of a slab.
        float rim = min(f, (p.y - how.w) / how.z);
        float wall = smoothstep(0.0, 0.014, min(u, 1.0 - u));
        rim = min(rim, wall);
        float line = 1.0 - smoothstep(0.0, 0.18, abs(rim - 0.39));
        c *= (1.0 - side * 0.14) * (0.61 + 0.39 * smoothstep(0.04, 0.46, rim));
        c += line * (0.25 * c + 0.008);
        // The meniscus has a dark contact line, then a thin bright underside.
        c *= 0.73 + 0.27 * smoothstep(0.0, 1.2, edge);
        c += (0.11 * c + 0.015) * (1.0 - smoothstep(0.0, 1.3, abs(edge - 1.65)));
        if (!front_ && s <= 0.0) c = mix(c, texture2D(seenMap, vec2(across, how.y + 0.04)).rgb, 0.6) * 1.08 + 0.025;
        if (tube.y > 0.0) {
          vec3 d = normalize(p - o);
          float flat_ = max(length(d.xz), 1e-4);
          vec2 q = vec2(p.x - tube.x, p.z);
          float y = p.y - d.y * dot(q, d.xz) / (flat_ * flat_);
          float bend = 1.0 - smoothstep(tube.z, tube.w, y);
          ${tube.bend ? 'q.x -= bend * mix(2.0 * tubeBend.x, tubeBend.y, bend);' : 'q.x -= 2.8 * tube.y * bend * bend;'}
          float off = (d.x * q.y - d.z * q.x) / flat_ / tube.y;
          float in_ = (1.0 - smoothstep(0.85, 1.05, abs(off))) * smoothstep(tube.z - 0.004, tube.z + 0.004, y) * step(y, tube.w);
          ${look.tubeColor ? 'c = mix(c, tubeDye, in_ * 0.92);' : ''}
          c *= 1.0 - in_ * (0.045 + 0.26 * smoothstep(0.3, 0.9, abs(off)));
          c += in_ * (0.18 * c + 0.012) * (1.0 - smoothstep(0.0, 0.36, abs(off + 0.38)));
        }
        ${edge ? `if (front_) c = mix(c, edgeDye, max(${dark(`s + ${g(edge.width * 0.5)}`, edge.reach)}, ${edge.floor ? dark(`p.y - ${g(edge.floor.at)} - ${g(edge.floor.bow)} * p.x * p.x / ${g(edge.half ** 2)}`, edge.floor.reach) : '0.0'}));` : ''}
        gl_FragColor = vec4(unTone(c), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
