import * as THREE from 'three';

type Point = [number, number];
export interface Studs {
  depth: number;
  /** facets were sampled from this bottle, so its chamfers keep them. */
  own?: boolean;
  width: number;
  radius: number;
  columns: number;
  ring: [number, number][];
  plate: [number, number, number, number];
  collar: number;
  foot: number;
  /** where the liquid ends and the clear studded base begins: no row mixes the two. */
  base?: number;
  /** every side wears the facets sampled from the front: the same cut glass all the way round. */
  round?: boolean;
  /** how strongly the facets away from the front catch light and dark (1 = as sampled). */
  cut?: number;
  gradient: [number, string][];
  // Per row, from the centre to the chamfer. Each facet has six pairs
  // of RGB565 reflection colours, sampled from valley to apex.
  facets: string[];
}

const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

// Measurements in 400ths of total height, from the cap down.
export function studdedBottle(group: THREE.Group, s: Studs, unit: number, top: number, seat: number) {
  const root = new THREE.Group();
  group.add(root);
  root.scale.setScalar(unit);
  const { columns, width, depth, ring } = s;
  const pitch = width / columns;
  const rise = pitch * 0.28;
  const half = width / 2;
  const side = pitch * 1.5;
  const z = depth - rise;
  const x = s.radius;
  const positions: number[] = [];
  const colors: number[] = [];
  const front: number[] = [];
  const frontColors: number[] = [];
  const heel: number[] = [];
  const clear: number[] = [];
  const liquid: number[] = [];
  const dye: number[] = [];
  const gradient = s.gradient.map(([h, color]) => ({ h, color: new THREE.Color(color) }));
  function tint(h: number) {
    const i = gradient.findIndex(a => a.h >= h);
    if (i <= 0) return gradient[i === 0 ? 0 : gradient.length - 1]!.color.clone();
    const a = gradient[i - 1]!, b = gradient[i]!;
    return a.color.clone().lerp(b.color, (h - a.h) / (b.h - a.h));
  }
  const point = ([u, v]: Point, h: number, scale: number) => new THREE.Vector3(u * scale, 400 - h, v * scale);
  const V = THREE.Vector3;
  // Traverse one closed perimeter. Each chamfer is a complete cell whose
  // end vertices are also the first vertices on the adjoining flat face.
  const cells: { a: Point; b: Point; column: number }[] = [];
  function line(a: Point, b: Point, count: number, corner = false) {
    const at = (i: number): Point => [a[0] + (b[0] - a[0]) * i / count, a[1] + (b[1] - a[1]) * i / count];
    for (let i = 0; i < count; i++) cells.push({ a: at(i), b: at(i + 1), column: corner ? (columns + 1) / 2 : Math.abs(i - (count - 1) / 2) });
  }
  for (const d of [1, -1]) {
    line([-half * d, z * d], [half * d, z * d], columns);
    line([half * d, z * d], [x * d, side * d], 1, true);
    line([x * d, side * d], [x * d, -side * d], 3);
    line([x * d, -side * d], [half * d, -z * d], 1, true);
  }
  for (const { a, b, column } of cells) {
    const outward = new V(a[1] - b[1], 0, b[0] - a[0]).normalize();
    for (let j = 1; j < ring.length; j++) {
      const [hi, r] = ring[j - 1]!, [lo, t] = ring[j]!;
      const ends = [point(a, hi, r), point(a, lo, t), point(b, lo, t), point(b, hi, r)];
      const relief = Math.min(a[0] === b[0] ? 7 : rise, (lo - hi) * 0.46) * Math.min(r, t);
      const tip = ends[0]!.clone().lerp(ends[2]!, 0.5).addScaledVector(outward, relief);
      if (a[0] === b[0] && j > 1 && j < ring.length - 1) tip.y += Math.min(6, (lo - hi) * .23);
      const swatch = s.facets[j - 1]!;
      let mean = 0;
      for (let at = 0; at < swatch.length; at += 4) {
        const rgb = parseInt(swatch.slice(at, at + 4), 16);
        mean += lum(new THREE.Color().setRGB((rgb >> 11) / 31, ((rgb >> 5) & 63) / 63, (rgb & 31) / 31, THREE.SRGBColorSpace));
      }
      mean = Math.max(0.01, mean / (swatch.length / 4));
      for (let f = 0; f < 4; f++) {
        const p = ends[f]!, q = ends[(f + 1) % 4]!;
        // Reflect the lighting samples on the opposite half of the mould.
        const facet = (a[0] + b[0]) * (b[0] - a[0]) < 0 && f % 2 === 0 ? 2 - f : f;
        const shade = (n: number) => {
          const start = ((column * 4 + facet) * 12 + n) * 4;
          const rgb = parseInt(swatch.slice(start, start + 4), 16);
          return new THREE.Color().setRGB((rgb >> 11) / 31, ((rgb >> 5) & 63) / 63, (rgb & 31) / 31, THREE.SRGBColorSpace);
        };
        const vertex = (v: THREE.Vector3, c: THREE.Color) => {
          // Only the face the photo saw keeps its sampled reflections. Everywhere else the
          // colour comes from true height, so the liquid lies level on every face.
          const seen = a[1] > 0 && b[1] > 0 && (s.own || a[1] === b[1]);
          const out = seen || s.round || hi >= s.foot ? c : tint(s.base === undefined ? 400 - v.y : hi >= s.base ? Math.max(400 - v.y, s.base + 1) : Math.min(400 - v.y, s.base)).multiplyScalar(s.cut ? THREE.MathUtils.clamp((lum(c) / mean) ** s.cut, 0.5, 1.45) : THREE.MathUtils.clamp(lum(c) / mean, 0.72, 1.3));
          if (seen) { front.push(...v.toArray()); frontColors.push(...out.toArray()); return; }
          (hi >= s.foot ? heel : positions).push(...v.toArray());
          (hi >= s.foot ? clear : colors).push(...out.toArray());
        };
        // A narrow polished valley, a bevel, and the broad face of the cut.
        let previous = [p, q];
        for (const [index, fraction] of [.055, .13, .32, .68, 1].entries()) {
          const next = [p.clone().lerp(tip, fraction), q.clone().lerp(tip, fraction)];
          const a0 = shade(index * 2), a1 = shade(index * 2 + 1);
          const b0 = shade(index * 2 + 2), b1 = shade(index * 2 + 3);
          vertex(previous[0]!, a0); vertex(previous[1]!, a1); vertex(next[0]!, b0);
          if (fraction < 1) {
            vertex(next[0]!, b0); vertex(previous[1]!, a1); vertex(next[1]!, b1);
          }
          previous = next;
        }
      }
      if (j === 1 || j === ring.length - 1) {
        const h = j === 1 ? hi : lo;
        const cap = j === 1 ? [ends[0]!, ends[3]!] : [ends[2]!, ends[1]!];
        for (const p of [...cap, new V(0, 400 - h, 0)]) {
          positions.push(...p.toArray()); colors.push(...tint(h).toArray());
        }
      }
    }
    // The cavity has a single continuous vertical dye gradient.
    for (let j = 1; j < gradient.length; j++) {
      const h = gradient[j - 1]!.h, l = gradient[j]!.h;
      const radius = (y: number) => Math.min(.94, .61 + (y - ring[0]![0]) * .006);
      const p = point(a, h, radius(h)), q = point(a, l, radius(l)), u = point(b, l, radius(l)), v = point(b, h, radius(h));
      const wall = [p, q, u, u, v, p];
      if (j === 1) wall.push(p, v, new V(0, 400 - h, 0));
      if (l === s.foot) wall.push(u, q, new V(0, 400 - l, 0));
      for (const pt of wall) { liquid.push(...pt.toArray()); dye.push(...tint(400 - pt.y).toArray()); }
    }
  }
  function mesh(pos: number[], rgb: number[], material: THREE.Material, name: string) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.name = name;
    root.add(m);
    return m;
  }
  mesh(liquid, dye, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .96, toneMapped: false }), 'liquid').renderOrder = 1;
  const crystal = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .16, specularIntensity: .28, envMapIntensity: .42, transparent: true, opacity: .91, toneMapped: false });
  crystal.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = diffuseColor.rgb * .95 + outgoingLight * .035 + reflectedLight.indirectSpecular * .4;
      #include <opaque_fragment>`);
  };
  mesh(positions, colors, crystal, 'cut crystal').renderOrder = 2;
  // The face the photo saw carries the body print (skin.ts looks for "glass").
  mesh(front, frontColors, crystal, 'glass').renderOrder = 2;
  if (heel.length) {
    const base = crystal.clone();
    base.onBeforeCompile = crystal.onBeforeCompile;
    base.side = THREE.DoubleSide;
    base.opacity = .7;
    base.specularIntensity = .72;
    mesh(heel, clear, base, 'heel').renderOrder = 2;
  }
  const black = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: .52 });
  const [cx, cy, w, h] = s.plate;
  // A shallow lip follows the edge of the print. Neither the lip nor the
  // perimeter of the plaque carries the projected lettering.
  const lip = new THREE.Mesh(new THREE.BoxGeometry(w + 4, h + 4, rise + 1),
    new THREE.MeshPhysicalMaterial({ color: tint(cy).multiplyScalar(.65), roughness: .21, clearcoat: .6 }));
  lip.position.set(cx, 400 - cy, z + (rise + 1) / 2 - .7);
  root.add(lip);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(w, h, rise + 1.5), black);
  plate.position.set(cx, 400 - cy, z + (rise + 1.5) / 2 - .3);
  plate.name = 'glass'; // Only this front plane receives the body decal.
  root.add(plate);
  const height = (seat - top) / unit, y = top / unit;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(s.collar, s.collar, height, 64), black);
  band.position.y = y + height / 2;
  band.name = 'collar';
  root.add(band);
  const pyramid = new THREE.ConeGeometry(s.collar * .435, s.collar * .28, 4);
  pyramid.rotateY(Math.PI / 4);
  for (let i = 0; i < 10; i++) {
    const angle = i * Math.PI / 5;
    const stud = new THREE.Mesh(pyramid, black);
    stud.name = 'collar';
    stud.rotation.x = Math.PI / 2;
    stud.position.set(0, y + height * .47, s.collar * 1.085);
    const pivot = new THREE.Group();
    pivot.rotation.y = angle;
    pivot.add(stud);
    root.add(pivot);
  }
}
