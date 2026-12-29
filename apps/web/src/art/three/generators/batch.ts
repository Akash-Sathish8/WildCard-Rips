/**
 * OWNER: art. Development only (scripts/three-fit/render.mjs loads it from the dev server; nothing in
 * the app imports it): draws many items in one page, each from the front as its photo was taken and
 * once from the side, and looks for faults in their shape.
 */
import * as THREE from 'three';
import type { ThreeItem } from '../../../../scripts/three-fit/schema';
import { Stage } from '../stage';
import { FINISHES } from './bottle';
import { dressed } from './dressed';
import { generatorFor, kindOf } from './index';
import { paint } from './seen';
import { volume } from './shape';

const TALL = 480;
const canvas = Object.assign(document.createElement('canvas'), { style: 'position:fixed;inset:0;width:390px;height:780px' });
document.body.append(canvas);
export const stage = new Stage(canvas, true, () => {}, () => {});
const white = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
const outside = new THREE.MeshBasicMaterial({ toneMapped: false });
const lens = new THREE.PerspectiveCamera(0.8, 1, 1, 400);

/** The camera an item was photographed with, for one taken at an angle or from close by: radians, distance in item heights. */
interface PhotoCamera { yaw: number; pitch?: number; roll: number; distance: number; fov: number; aspect: number; rise?: number }

/** The item alone, `TALL` pixels high, with what is around it cut away. */
export function snap(yaw: number, pitch: number, alone: boolean, cam?: PhotoCamera): { canvas: HTMLCanvasElement; w: number; h: number; mask: Uint8ClampedArray | null; inner: number } {
  const { renderer, scene, item } = stage;
  stage.face(yaw, pitch);
  item!.sync();
  const box = new THREE.Box3();
  item!.group.updateMatrixWorld(true);
  item!.group.traverse((o) => {
    if (o instanceof THREE.Mesh && o.layers.isEnabled(0)) box.expandByObject(o, true);
  });
  const size = box.getSize(new THREE.Vector3());
  const at = box.getCenter(new THREE.Vector3());
  const wide = cam ? cam.aspect * size.y : alone ? size.x : Math.hypot(size.x, size.z);
  const tall = alone ? size.y : size.y + size.z * Math.sin(Math.abs(pitch));
  const h = cam ? 600 : alone ? TALL : 360;
  const w = Math.max(40, Math.round((h * wide * 1.06) / (tall * 1.04)));
  lens.fov = 0.8;
  const d = (tall * 0.52) / Math.tan((lens.fov * Math.PI) / 360);
  lens.aspect = w / h;
  lens.near = d - 6;
  lens.far = d + 6;
  lens.position.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(d).add(at);
  lens.lookAt(at);
  lens.view = null;
  if (cam) {
    const { yaw: turn, pitch: up = 0, rise = 0, roll, distance } = cam;
    lens.fov = cam.fov;
    lens.near = size.y * 0.3;
    lens.far = size.y * (distance + 2);
    lens.position.set(-Math.sin(turn) * Math.cos(up), Math.sin(up), Math.cos(turn) * Math.cos(up)).multiplyScalar(distance * size.y).add(at);
    lens.lookAt(at);
    lens.position.y += rise * size.y;
    lens.rotateZ(roll);
    if (rise) lens.setViewOffset(1, 1, 0, rise / distance / 2 / Math.tan((cam.fov * Math.PI) / 360), 1, 1);
  }
  lens.updateProjectionMatrix();
  lens.updateMatrixWorld();
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  const copy = () => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    c.getContext('2d', { willReadFrequently: true })!.drawImage(renderer.domElement, 0, 0);
    return c;
  };
  renderer.render(scene, lens);
  const picture = copy();
  if (!alone) return { canvas: picture, w, h, mask: null, inner: 0 };
  // The same view as a flat shape, once with every face and once with only those that look outwards.
  const hidden = scene.children.filter((o) => o.visible && !(o as THREE.Light).isLight && !o.children.includes(item!.group));
  // Print lies on clear film that has no shape of its own.
  item!.group.traverse((o) => void (o.name === 'letters' && hidden.push(o)));
  for (const o of hidden) o.visible = false;
  const shape = (m: THREE.Material) => {
    scene.overrideMaterial = m;
    renderer.setClearColor(0, 1);
    renderer.render(scene, lens);
    return copy().getContext('2d')!.getImageData(0, 0, w, h).data;
  };
  const all = shape(white);
  const out = shape(outside);
  scene.overrideMaterial = null;
  for (const o of hidden) o.visible = true;
  let [n, bad] = [0, 0];
  for (let i = 0; i < all.length; i += 4) {
    n += +(all[i]! > 127);
    bad += +(all[i]! > 127 && out[i]! < 128);
  }
  const g = picture.getContext('2d')!;
  const px = g.getImageData(0, 0, w, h);
  for (let i = 0; i < all.length; i += 4) px.data[i + 3] = all[i]!;
  g.putImageData(px, 0, 0);
  return { canvas: picture, w, h, mask: all, inner: bad / n };
}

/** What is wrong with the shape as it stands. */
function faults(mask: Uint8ClampedArray, w: number, h: number, inner: number): string[] {
  const out: string[] = [];
  if (inner > 0.004) out.push(`inside out ${inner.toFixed(3)}`);
  stage.item!.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const p = o.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) return void out.push(`broken ${o.name}`);
    if (['cap', 'glass', 'collar', 'base', 'liquid'].includes(o.name) && o.geometry.index && volume(o.geometry) <= 0) out.push(`inside out ${o.name}`);
  });
  // Rows with nothing between the top and the foot: parts apart.
  let [first, last, empty] = [-1, -1, 0];
  const full = (y: number) => {
    for (let x = 0; x < w; x++) if (mask[(y * w + x) * 4]! > 127) return true;
    return false;
  };
  for (let y = 0; y < h; y++) if (full(y)) [first, last] = [first < 0 ? y : first, y];
  for (let y = first; y < last; y++) empty += +!full(y);
  if (empty) out.push('parts apart');
  return [...new Set(out)];
}

const url = (c: HTMLCanvasElement, type: string) => c.toDataURL(type, 0.86).split(',')[1]!;

export async function render(id: string): Promise<{ id: string; kind?: string; front?: string; side?: string; open?: string; faults: string[]; ms?: number; triangles?: number; none?: true }> {
  const item = (await (await fetch(`/three-items/${id}.json`)).json()) as ThreeItem;
  const make = await dressed(item, generatorFor(item));
  if (!make) return { id, faults: [], none: true };
  try {
    const t = performance.now();
    stage.show(make);
    const a = snap(0, 0, true, (item as { photoCamera?: PhotoCamera }).photoCamera);
    const ms = performance.now() - t;
    const wrong = faults(a.mask!, a.w, a.h, a.inner);
    const b = snap(-0.62, 0.24, false);
    // And opened, the way a tap opens it.
    stage.face(-0.35, 0.3);
    const first = stage.item!.actions()[0];
    if (first && first.id !== 'spray') stage.item!.act(first.id, true);
    const c = snap(-0.35, 0.3, false);
    return { id, kind: kindOf(item)!, front: url(a.canvas, 'image/png'), side: url(b.canvas, 'image/webp'), open: url(c.canvas, 'image/webp'), faults: wrong, ms, triangles: stage.renderer.info.render.triangles };
  } catch (e) {
    return { id, faults: [String((e as Error).stack).slice(0, 400)] };
  }
}

/** How each finish answers the studio from the front: its shine alone (black) and with white under it. */
export function calibrate(): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  const dot = (v: number) => {
    const t = new THREE.DataTexture(new Uint8Array([v, v, v, 255]), 1, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  for (const [name, make] of Object.entries(FINISHES)) {
    const read = (v: number, tilt = 0) => {
      const g = new THREE.BoxGeometry(0.6, 1, 0.2);
      g.setAttribute('seen', g.attributes.uv!);
      const mesh = new THREE.Mesh(g, paint(make(), { seen: dot(v), glow: 0, lit: 1, shine: 0 }));
      mesh.position.y = 0.5;
      const group = new THREE.Group().add(mesh);
      stage.show(() => ({ name, group, frame: { width: 0.6, height: 1 }, step() {}, sync() {}, busy: () => false, grab: () => null, nudge() {}, hint: () => '', actions: () => [], act() {}, state: () => ({}) }));
      const s = snap(tilt, 0, true);
      const d = s.canvas.getContext('2d')!.getImageData(s.w >> 1, s.h >> 1, 1, 1).data;
      return [0, 1, 2].map((i) => new THREE.Color().setRGB(d[i]! / 255, 0, 0, THREE.SRGBColorSpace).r);
    };
    const [black, half] = [read(0), read(128)];
    const grey = new THREE.Color().setRGB(128 / 255, 0, 0, THREE.SRGBColorSpace).r;
    out[name] = [...black, ...half.map((v, i) => (v - black[i]!) / grey)].map((v) => Math.round(v * 1000) / 1000);
  }
  return out;
}
