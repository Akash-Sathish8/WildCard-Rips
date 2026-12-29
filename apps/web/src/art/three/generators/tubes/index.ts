import * as THREE from 'three';
import type { Shell, TubeItem, TubeKind } from '../../../../../scripts/three-fit/schema-tubes';
import type { Fill, ThreeItem } from '../../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../../stage';
import { lacquer, steel } from '../../materials';
import { FINISHES, LIGHT, print } from '../bottle';
import { fillTexture, paint } from '../seen';
import { loft, printOf, rim, round, rowAt, type Row, UNITS } from '../shape';
import { lathe, profile } from '../turned';
import { presented } from './open';
import { project, skinTexture } from './skin';
export { loadTube } from './skin';
import { kit } from './kit';
import { disposeObject } from '../../dispose';
import { assemble, type Solids } from './assembly';
import { craft } from '../cases/crafted';
import type { CaseItem } from '../../../../../scripts/three-fit/schema-cases';
import { motion } from './motion';

export function kindOf(item: TubeItem | ThreeItem): TubeKind | null {
  if (item.category !== 'makeup' || !('tube' in item) || item.flags.length || item.split.confidence < .5)
    return null;
  if ('solids' in item || 'crafted' in item) return item.tube;
  if (item.tube === 'set')
    return item.pieces && item.pieces.length > 1 && item.pieces.every(p => p.model.tube !== 'set' && kindOf(p.model)) ? 'set' : null;
  if (item.parts.length !== (item.tube === 'brush' ? 1 : 2)) return null;
  return item.tube;
}

export function generatorFor(item: TubeItem | ThreeItem): ((host: StageHost) => Item) | null {
  if (item.category !== 'makeup' || !('tube' in item) || !kindOf(item)) return null;
  return host => {
    const atlas = item.skin && skinTexture(item);
    if ('crafted' in item) {
      const made = craft(host, item as unknown as CaseItem, false, atlas ? atlas.image as HTMLImageElement : undefined);
      atlas?.dispose();
      return made;
    }
    if ('solids' in item) {
      const made = assemble(host, item as unknown as Solids, atlas ? atlas.image as HTMLImageElement : undefined);
      atlas?.dispose();
      return made;
    }
    const build = (host: StageHost, model: TubeItem) => tube(host, model, atlas, item.skin);
    const result = item.tube === 'set' ? kit(host, item, build) : build(host, item);
    if (!atlas) return result;
    return { ...result, dispose() { result.dispose?.(); atlas.dispose(); } };
  };
}

/** The shared texture builder uses nine stops. Interleave samples of a finer
 * cross-sectional gradient for polished cylinders with narrow light strips. */
function gradient(fill: Fill): THREE.DataTexture {
  if (fill.across.length === 9) return fillTexture(fill);
  const count = fill.across.length;
  const data = new Uint8Array(count * 160 * 4);
  for (let offset = 0; offset < count; offset += 3) {
    const section = (row: Fill["across"]) => Array.from({ length: 9 }, (_, i) => row[Math.min(count - 1, offset + Math.floor(i / 3))]!);
    const map = fillTexture({ ...fill, across: section(fill.across), levels: fill.levels?.map(section) }, 1, false, [6, 18, 30]);
    const bytes = map.image.data!;
    for (let y = 0; y < 160; y++)
      for (let i = 0; i < 3 && i + offset < count; i++) {
        const start = (36 * y + i * 12 + 6) * 4;
        data.set(bytes.subarray(start, start + 4), (count * y + offset + i) * 4);
      }
    map.dispose();
  }
  const map = new THREE.DataTexture(data, count, 160);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function finishMap(part: Shell): THREE.DataTexture {
  if (part.coats?.length) {
    // Map each finish independently. Keep hard jumps at the boundaries of
    // foil bands, painted ferrules, and transparent feet.
    const layers: [number, Fill][] = [...part.coats, [1000, part.fill]];
    const width = Math.max(...layers.map(([, f]) => f.across.length), 36);
    const data = new Uint8Array(width * 512 * 4);
    let first = 0;
    for (const [until, fill] of layers) {
      const end = Math.round(until * .512);
      const map = gradient(fill);
      const src = map.image;
      for (let y = first; y < end; y++) {
        const row = Math.floor((y + .5 - first) / (end - first) * src.height);
        for (let x = 0; x < width; x++) {
          const i = (row * src.width + Math.floor((x + .5) * src.width / width)) * 4;
          data.set(src.data!.subarray(i, i + 4), (y * width + x) * 4);
        }
      }
      first = end;
      map.dispose();
    }
    const map = new THREE.DataTexture(data, width, 512);
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return map;
  }
  const lower = gradient(part.fill);
  if (!part.band) return lower;
  const upper = gradient(part.band.fill);
  const trim = part.trim && gradient(part.trim.fill);
  const boundary = (part.trim?.at ?? 0)/1000;
  const data = new Uint8Array(48 * 256 * 4);
  const seam = part.band.at / 1000;
  for (let y = 0; y < 256; y++) {
    const v = (y + .5) / 256;
    const image = v < boundary ? trim!.image : v < seam ? upper.image : lower.image;
    const row = Math.floor((v < boundary ? v/boundary : v < seam ? (v-boundary)/(seam-boundary) : (v - seam) / (1 - seam)) * image.height);
    for (let x = 0; x < 48; x++) {
      const i = (row * image.width + Math.floor((x + .5) * image.width / 48)) * 4;
      data.set(image.data!.subarray(i, i + 4), (y * 48 + x) * 4);
    }
  }
  lower.dispose();
  upper.dispose();
  trim?.dispose();
  const map = new THREE.DataTexture(data, 48, 256);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function tube(host: StageHost, item: TubeItem, atlas?: THREE.Texture, size?: TubeItem['skin']): Item {
  const group = new THREE.Group();
  const cap = new THREE.Group(), barrel = new THREE.Group(), tip = new THREE.Group();
  group.add(cap, barrel, tip);
  const textures: THREE.Texture[] = [];
  const h = THREE.MathUtils.clamp(item.heightCm, 7, 16) / 10;
  const k = h / UNITS;
  const kind = item.tube;
  const { bottom } = item.split;
  const seat = item.split.at * k;
  const stick = kind === 'lipstick' || kind === 'stick';
  const exposed = kind === 'actuator';
  const pump = kind === 'pump' || kind === 'airless';
  const brush = kind === 'mascara';
  const wand = brush || kind === 'liner' || kind === 'gloss' || kind === 'dropper';
  const screw = wand || kind === 'tube';
  const capH = bottom ? seat : h - seat;
  const bodyH = h - capH;
  const body = item.parts.find(p => p.kind === 'body')!;
  const lid = item.parts.find(p => p.kind === 'cap') ?? body;

  function rowsOf(part: Shell): Row[] {
    const rows: Row[] = [];
    for (let i = 0; i < part.outline.length; i += 2) {
      const y = part.outline[i]! * k, a = part.outline[i + 1]! * k;
      const square = item.footprint.value === 'rectangular' &&
        !(atlas && ((part === body && (stick || exposed || item.open?.handle) && y > seat) ||
        (item.open?.handle && part === lid && y > item.open.handle * k && item.open.flip) ||
        (exposed && part === lid) || (item.brand === 'Dior' && stick && ((part === lid && y > .87*h) || (part === body && item.open && y < .12*h))) || (part === body && item.roundAbove && y > item.roundAbove*k)));
      // A heat-sealed tube flattens continuously from its circular neck to a folded seam.
      const flat = item.crimp && part === body ? THREE.MathUtils.smoothstep(h - y, h - seat, h * .96) : bottom && part === body ? THREE.MathUtils.smoothstep(y, seat, h * .96) : 0;
      const b = a * item.guesses.depth * (1 - flat * .95);
      rows.push({ y, a, b, c: (part.centers?.[i / 2] ?? 0) * k, rx: square ? a * .17 : a, rz: square ? b * .17 : b });
    }
    return rows;
  }
  const capRows = rowsOf(lid), bodyRows = rowsOf(body);
  const radius = (r: Row) => Math.min(r.a, r.b);
  const mouth = (rows: Row[], up: boolean) => rows[up ? rows.length - 1 : 0]!;
  const span = (rows: Row[], length: number) => {
    const limit = seat + (mouth(rows, true).y === seat ? -length : length);
    const section = rows.filter(r => Math.abs(r.y - seat) <= length);
    return Math.min(...[...section, rowAt(rows, limit)].map(r => radius(r) - Math.abs(r.c)));
  };
  const depth = capH * (kind === 'airless' ? .95 : pump ? .82 : stick ? .72 : .45);
  const R = Math.min(span(capRows, depth), span(bodyRows, bodyH * .1));
  const well = exposed ? Math.max(...capRows.map(r => r.a)) * 1.02 : wand ? Math.min(R * .36, span(bodyRows, bodyH * .83) * .65) : R * .32;
  const capHole = R * (kind === 'airless' ? .94 : .87);
  const floor = wand ? bodyH * .82 : bodyH * .18;
  const inside = new THREE.MeshStandardMaterial({ color: 0x30272b, roughness: .58 });
  const metal = steel();
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  };

  function shell(part: Shell, rows: Row[], parent: THREE.Group, up: boolean, hole: number, depth: number, name: string = part.kind) {
    const foot = rows[0]!.y, top = rows.at(-1)!.y;
    const seen = finishMap(part);
    textures.push(seen);
    const finish = FINISHES.satin();
    const clear = kind === 'airless' && part === lid;
    const pen = part.coats || item.open && (kind === 'pencil' || kind === 'mascara');
    finish.specularIntensity = clear ? .42 : pen ? .035 : .22;
    finish.clearcoat = clear ? .45 : pen ? 0 : .05;
    const surface = paint(finish, { seen, round: (!part.coats || item.glossy) && item.footprint.value === 'round' && !bottom && !(item.open && kind==='dropper' && part===lid), glow: .84, lit: .84, shine: pen ? .001 : .004, veil: clear ? .014 : undefined });
    if (part === body && name === 'body' && item.reservoir) {
      // The filled inner vessel and its clear outer wall have separate
      // surfaces. Only print and metalwork are present on the skin here.
      const [from, to] = item.reservoir;
      const base = Math.max(foot, to*k), neck = Math.min(top, from*k);
      const outer = [rowAt(rows,base), ...rows.filter(r=>r.y>base && r.y<neck), rowAt(rows,neck)];
      const glass = new THREE.MeshPhysicalMaterial({color:0xf8f9ff, roughness:.19, transparent:true, opacity:.026,
        depthWrite:false, clearcoat:.45, specularIntensity:.38});
      add(parent,loft(outer,{foot,top}),glass,'outer glass');
      rows = rows.map(r => r.y>neck || r.y<base ? r : {...r,a:r.a*.987,b:r.b*.987,rx:r.rx*.987,rz:r.rz*.987});
    }
    if (part === body && name === 'body' && item.coil) {
      const R = rowAt(rows,h*.45).a;
      const curve = new THREE.CatmullRomCurve3(Array.from({length:120},(_,i)=>{
        const t=i/119, angle=2*Math.PI*3.45*t;
        return new THREE.Vector3(Math.sin(angle)*R*.655,h*(.20+.448*t),Math.cos(angle)*R*.655);
      }));
      add(parent,new THREE.TubeGeometry(curve,128,R*.325,14),new THREE.MeshStandardMaterial({
        color:item.coil,roughness:.58
      }),'primer');
      surface.transparent=true;
      surface.depthWrite=false;
      surface.opacity=.83;
    }
    const solid = !hole || (exposed && !item.open && part === lid);
    const domain = item.open ? { foot: 0, top: part.outline.at(-2)! * k } : { foot, top };
    const g = loft(rows, domain, solid ? {} : { foot: up, top: !up });
    if (item.facets && name !== 'balm' && !(item.display && part === item.display.part)) {
      const p = g.attributes.position!, sector = 2*Math.PI/item.facets;
      for (let j=0;j<p.count;j++) {
        const r = rowAt(rows,p.getY(j)), x = p.getX(j)-r.c, z = p.getZ(j);
        const t = Math.atan2(z,x);
        const distance = Math.cos(sector/2)/Math.cos(t - (Math.floor(t/sector)+.5)*sector);
        p.setXYZ(j, r.c+x*distance,p.getY(j),z*distance);
      }
      g.computeVertexNormals();
    }
    if (item.spool && part === body) {
      const [lo,hi]=item.spool.map(t=>t*k) as [number,number];
      const p=g.attributes.position!;
      for(let j=0;j<p.count;j++){
        const y=p.getY(j);
        if(y<lo || y>hi)continue;
        const r=rowAt(rows,y);
        p.setXYZ(j,r.c+(p.getX(j)-r.c)*.42,y,p.getZ(j)*.42);
      }
      const count=230, o=new THREE.Object3D();
      const hairs=new THREE.InstancedMesh(new THREE.ConeGeometry(1,1,4),lacquer(0x191617),count);
      for(let j=0;j<count;j++){
        const y=lo+(hi-lo)*j/count,r=rowAt(rows,y),a=j*2.41;
        o.rotation.set(0,a,-Math.PI/2,'YXZ');
        o.position.set(r.c+Math.cos(a)*r.a*.5,y,-Math.sin(a)*r.a*.5);
        o.scale.set(h*.0018,r.a,h*.0018);
        o.updateMatrix();
        hairs.setMatrixAt(j,o.matrix);
      }
      parent.add(hairs);
    }
    if (atlas && size && part.projection) project(surface, g, part, k, atlas, size);
    add(parent, g, surface, name);
    if (!solid) {
      const seat = up ? top : foot;
      const circle = (y: number): Row => ({ y, c: 0, a: hole, ...round(hole) });
      const lip = mouth(rows, up);
      const ring = rim(lip, circle(seat), up ? 0 : 1);
      if (up) {
        const ix = ring.index!.array;
        for (let i = 0; i < ix.length; i += 3)
          [ix[i], ix[i + 1]] = [ix[i + 1]!, ix[i]!];
        ring.attributes.normal!.array.forEach((v, i, a) => a[i] = -v);
      }
      add(parent, ring, atlas ? paint(FINISHES.satin(), {seen, glow:.78, lit:.84}) : surface, 'rim');
      const cavity = [circle(seat), circle(seat + (up ? -depth : depth))].sort((a, b) => a.y - b.y);
      const lining = clear ? paint(FINISHES.satin(), { seen, glow: .83, lit: .85, veil: .11 }) : inside;
      add(parent, loft(cavity, { foot, top }, { foot: up, top: !up, inward: true }), lining, 'lining');
    }
    // Transfer vector ink directly onto the outer triangles. No floating decal at shoulders.
    if (name !== part.kind) return;
    const ink = printOf(item.art.filter(p => p.on === part.kind), k);
    if (!ink)
      return;
    textures.push(ink.map);
    const film = g.clone();
    const p = film.attributes.position!, uv = film.attributes.seen!;
    for (let i = 0; i < p.count; i++)
      uv.setXY(i, (p.getX(i) - ink.x0) / (ink.x1 - ink.x0), (ink.y1 - p.getY(i)) / (ink.y1 - ink.y0));
    const index = g.index!.array, front: number[] = [];
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]!, b = index[i + 1]!, c = index[i + 2]!;
      if (p.getZ(a) + p.getZ(b) + p.getZ(c) > 0 && (p.getY(a) !== p.getY(b) || p.getY(a) !== p.getY(c)))
        front.push(a, b, c);
    }
    film.setIndex(front);
    add(parent, film, paint(print(), { seen: ink.map, glow: .78, ...LIGHT.satin }), 'letters').renderOrder = 3;
  }
  if (kind === 'brush') {
    metal.dispose();
    inside.dispose();
    shell(body, bodyRows, barrel, true, 0, 0);
    return {
      name: kind, group, frame: {height: h, width: Math.max(...bodyRows.map(r => 2 * r.a))},
      sync() {}, step() {}, busy: () => false, grab: () => null, hint: () => '',
      nudge() {}, actions: () => [], act() {}, state: () => ({}),
      dispose() { for (const t of textures) t.dispose(); disposeObject(group); }
    };
  }
  if (item.display) {
    const {part, x, y, offset} = item.display;
    const detail = new THREE.Group();
    detail.position.set(x*k, y*k, 0);
    shell(part, rowsOf(part), detail, true, 0, 0, 'detail');
    group.add(detail);
    if (!item.open) {
      const assembly = new THREE.Group();
      assembly.position.x = offset*k;
      assembly.add(cap, barrel, tip);
      group.add(assembly);
    }
  }
  if (item.open) {
    metal.dispose();
    const model = presented(host,item,item.open,k,bodyRows,capRows,shell,group,barrel,cap,tip);
    return { ...model, dispose() {
      if (!cap.parent) group.add(cap);
      for (const t of textures) t.dispose();
      inside.dispose();
      disposeObject(group);
    }};
  }
  if (item.lean) {
    const assembly = new THREE.Group();
    assembly.rotation.z = -item.lean;
    assembly.position.set(-Math.sin(item.lean) * h / 2, (1 - Math.cos(item.lean)) * h / 2, 0);
    assembly.add(cap, barrel, tip);
    group.add(assembly);
  }
  shell(lid, capRows, cap, bottom, capHole, depth);
  shell(body, bodyRows, barrel, !bottom, well, floor);

  // Interior fittings use a common local axis, positive out of the mouth.
  function mount(parent: THREE.Group) {
    const o = new THREE.Group();
    o.position.y = seat;
    if (bottom)
      o.rotation.x = Math.PI;
    parent.add(o);
    return o;
  }
  const fixed = mount(barrel), moving = mount(cap), slug = mount(tip);
  type Point = [
    number,
    number,
    number?
  ];
  const turn = (to: THREE.Group, name: string, m: THREE.Material, points: Point[]) => add(to, lathe(profile(points), 36), m, name);
  const shade = new THREE.MeshStandardMaterial({ color: item.guesses.shade, roughness: .4 });
  const black = lacquer(0x181518);
  const neck = Math.min(R * .58, depth * .68);
  const reach = wand ? floor * .9 : 0;
  let extension = 0;
  if (exposed) {
    // The exposed head slides into a recessed shoulder.
    turn(moving, 'stem', metal, [[0, -floor * .65], [well * .4, -floor * .65], [well * .4, 0], [0, 0]]);
  }
  else if (stick) {
    const tall = depth * .78, r = R * .61;
    extension = Math.min(h * .16, tall * .74);
    turn(fixed, 'sleeve', metal, [[r, 0], [R * .79, 0], [R * .79, tall * .13, .002], [R * .72, tall * .16], [R * .72, tall, .002], [r, tall], [r, 0]]);
    const wax = turn(slug, 'balm', shade, [[0, 0], [r * .97, 0], [r * .97, tall, .09 * tall], [0, tall]]);
    const p = wax.geometry.attributes.position!;
    const slope = kind === 'lipstick' ? Math.min(.36, tall * .22 / r) : 0;
    for (let i = 0; i < p.count; i++)
      if (p.getY(i) > 0)
        p.setY(i, p.getY(i) + slope * p.getX(i));
    wax.geometry.computeVertexNormals();
  }
  else if (wand || kind === 'tube') {
    const r = R * .56;
    turn(fixed, 'neck', black, [[well, 0], [r, 0], [r, neck, .002], [well, neck], [well, 0]]);
    const thread = new THREE.CurvePath<THREE.Vector3>();
    const path = Array.from({ length: 65 }, (_, i) => {
      const a = i * Math.PI / 22;
      return new THREE.Vector3(Math.sin(a) * r, neck * (.13 + .72 * i / 64), Math.cos(a) * r);
    });
    thread.add(new THREE.CatmullRomCurve3(path));
    add(fixed, new THREE.TubeGeometry(thread, 64, Math.min(R * .048, neck * .07), 6), black, 'thread');
    if (wand) {
      const t = well * .39, end = reach * (brush ? (item.guesses.brush === 'short' ? .8 : .61) : .76);
      const stem = kind === 'dropper' ? new THREE.MeshPhysicalMaterial({ color: 0xe5f2fa, transparent: true, opacity: .58 }) : black;
      turn(moving, 'stem', stem, [[0, -end], [t, -end], [t, depth], [0, depth]]);
      if (kind === 'dropper') {
        // A pipette narrows to a rounded hollow end instead of carrying a brush.
        turn(moving, 'pipette', stem, [[t * .37, -reach], [t * .56, -reach], [t, -end], [t * .68, -end], [t * .37, -reach]]);
      }
      else if (brush) {
        turn(moving, 'core', black, [[0, -reach], [t * .52, -reach], [t * .6, -end], [0, -end]]);
        const n = 230;
        const bristles = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 5), black, n);
        const o = new THREE.Object3D();
        for (let i = 0; i < n; i++) {
          const u = i / n, a = i * 2.4;
          const len = well * (.58 + .32 * Math.sin(Math.PI * u));
          o.scale.set(t * .24, len, t * .24);
          o.rotation.set(0, a, -Math.PI / 2, 'YXZ');
          o.position.set(Math.cos(a) * len / 2, -reach + (reach - end) * u, -Math.sin(a) * len / 2);
          o.updateMatrix();
          bristles.setMatrixAt(i, o.matrix);
        }
        moving.add(bristles);
      }
      else {
        const r = well * (kind === 'liner' ? .34 : .8);
        const swab = turn(moving, 'applicator', shade, [[0, -reach], [r * .38, -reach, .002], [r * .88, -reach * .96, .002], [r * .86, -reach * .87, .002], [t, -end], [0, -end]]);
        if (kind === 'gloss') {
          const p = swab.geometry.attributes.position!;
          for (let i = 0; i < p.count; i++) {
            const u = (-p.getY(i) - end) / (reach - end);
            p.setX(i, p.getX(i) * .78 + u * r * .32);
            p.setZ(i, p.getZ(i) * .7);
          }
          swab.geometry.computeVertexNormals();
        }
      }
    }
  }
  else if (kind === 'pencil') {
    turn(fixed, 'ferrule', black, [[0, 0], [R * .7, 0], [R * .49, depth * .53], [0, depth * .53]]);
    turn(fixed, 'point', shade, [[0, depth * .53], [R * .46, depth * .53], [R * .09, depth * .86], [0, depth * .86]]);
  }
  else if (kind === 'airless') {
    const seen = gradient(lid.piston!);
    textures.push(seen);
    const piston = paint(FINISHES.satin(), { seen, round: true, glow: .86, lit: .82, shine: .006 });
    piston.specularIntensity = .13;
    piston.clearcoat = .02;
    const finishPiston = (mesh: THREE.Mesh) => mesh.geometry.setAttribute('seen', mesh.geometry.attributes.uv!);
    finishPiston(turn(fixed, 'collar', piston, [[well, 0], [R * .84, 0], [R * .84, depth * .57, .003], [well, depth * .57], [well, 0]]));
    finishPiston(turn(slug, 'pump', piston, [[0, depth * .18], [well * .88, depth * .18], [well * .88, depth * .635], [R * .63, depth * .635], [R * .63, depth * .97, .003], [0, depth * .97]]));
    const port = add(slug, new THREE.CylinderGeometry(R * .09, R * .09, R * .03, 16), inside, 'outlet');
    port.rotation.x = Math.PI / 2;
    port.position.set(0, depth * .8, -R * .62);
  }
  else {
    turn(fixed, 'collar', metal, [[well, 0], [R * .8, 0], [R * .8, depth * .32], [well, depth * .32], [well, 0]]);
    turn(slug, 'pump', black, [[0, 0], [R * .26, 0], [R * .26, depth * .51], [R * .65, depth * .51], [R * .65, depth * .87, .004], [0, depth * .87]]);
    const outlet = add(slug, new THREE.CylinderGeometry(R * .13, R * .13, R * .09, 16), metal, 'outlet');
    outlet.rotation.x = Math.PI / 2;
    outlet.position.set(0, depth * .69, R * .645);
  }
  for (const m of [shade, black, metal]) {
    let worn = false;
    group.traverse(o => { if (o instanceof THREE.Mesh && o.material === m)
      worn = true; });
    if (!worn)
      m.dispose();
  }
  const beside = Math.max(...capRows.map(r => r.a)) + Math.max(...bodyRows.map(r => r.a)) + h * .05;
  const travel = { seat, height: h, clear: reach + (wand ? neck : depth) + .025 * h, beside, bottom, screw, wand: reach, extension, exposed, press: exposed ? capH * .13 : kind === 'airless' ? depth * .055 : pump ? depth * .15 : 0 };
  const joint = motion(host, travel, cap, barrel, tip);
  return {
    name: kind, group, frame: { height: h, width: item.display ? beside * 2 : beside },
    ...joint,
    sync() {
      joint.sync();
      // The second depiction in a catalog view is the same wand. Move
      // the real handle in front when the user withdraws it.
      if (item.display) cap.position.z = (item.display.late ? THREE.MathUtils.smoothstep(joint.state().open, .56, .7) : Math.min(1, joint.state().open * 2)) * beside;
    },
    dispose() { for (const t of textures) t.dispose(); disposeObject(group); },
  };
}
