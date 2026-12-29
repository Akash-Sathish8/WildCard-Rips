import { skinFinish } from './skin';
import * as THREE from 'three';
import type { GolfItem } from '../../../../../scripts/three-fit/schema-golf';
import { fillTexture, paint } from '../seen';

export type Fitted = GolfItem & { model: NonNullable<GolfItem['model']> };

export function unpack(code: string, draw: CanvasRenderingContext2D): void {
  let at = 0;
  function integer(): number {
    let result = 0;
    for (let power = 1; at < code.length; power *= 45) {
      const ascii = code.charCodeAt(at++);
      const digit = ascii - 33 - Number(ascii > 34) - Number(ascii > 92);
      result += power * (digit % 45);
      if (digit < 45) return result;
    }
    throw Error('Truncated golf path');
  }
  function delta(): number {
    const n = integer();
    return n % 2 ? -(n + 1) / 2 : n / 2;
  }
  while (at < code.length) {
    const n = integer();
    let x = 0, y = 0;
    for (let i = 0; i < n; i++) {
      x += delta();
      y += delta();
      if (i) draw.lineTo(x, y);
      else draw.moveTo(x, y);
    }
    draw.closePath();
  }
}

export function finish(item: Fitted) {
  if(item.skin)return skinFinish(item);
  const [x, y, r, b] = item.view.box;
  const canvas = document.createElement('canvas');
  canvas.width = 2 * (item.model.atlas?.[0] ?? (r - x));
  canvas.height = 2 * (item.model.atlas?.[1] ?? (b - y));
  const ctx = canvas.getContext('2d')!;
  const gradient = fillTexture(item.model.fill);
  const { width, height, data } = gradient.image;
  const background = Object.assign(document.createElement('canvas'), { width, height });
  background.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data!), width, height), 0, 0);
  ctx.drawImage(background, 0, 0, canvas.width, canvas.height);
  gradient.dispose();
  if (item.model.arc) {
    const [start, width, left, centre, right] = item.model.arc;
    const curve = (left + right - 2 * centre) / (2 * 0.24 ** 2);
    const slope = (right - left) / 0.48;
    ctx.save();
    ctx.beginPath();
    ctx.rect(start * 2, 0, width * 2, canvas.height * 0.36);
    ctx.clip();
    for (let i = 10; i >= 1; i--) {
      ctx.beginPath();
      ctx.moveTo(2 * start, 2 * (centre + curve / 4 - slope / 2));
      ctx.quadraticCurveTo(2 * start + width, 2 * (centre - curve / 4), 2 * (start + width), 2 * (centre + curve / 4 + slope / 2));
      ctx.lineWidth = i * 10;
      ctx.strokeStyle = 'rgba(218,232,248,0.042)';
      ctx.stroke();
    }
    ctx.restore();
  }
  for (const [color, ink] of item.model.inks) {
    ctx.beginPath();
    unpack(ink, ctx);
    if (item.model.arc && new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l < 0.025) {
      ctx.strokeStyle = '#a8acb4';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.fill();
  }
  const { grid, grille } = item.model;
  if (grid) {
    ctx.save();
    ctx.beginPath();
    unpack(grid.path, ctx);
    ctx.clip();
    ctx.fillStyle = 'rgba(253,255,237,0.9)';
    const [[x0, dx], [y0, dy]] = grid.axes;
    for (let i = x0; i < canvas.width / 2; i += dx) ctx.fillRect(i * 2 - 1, 0, 3, canvas.height);
    for (let i = y0; i < canvas.height / 2; i += dy) ctx.fillRect(0, i * 2 - 1, canvas.width, 3);
    ctx.fillStyle = '#222a14';
    for (let i = x0; i < canvas.width / 2; i += dx) for (let j = y0; j < canvas.height / 2; j += dy)
      ctx.fillRect(i * 2 + dx - 3, j * 2 + dy - 3, 6, 6);
    ctx.restore();
  }
  if (grille) {
    ctx.save();
    ctx.beginPath();
    unpack(grille.path, ctx);
    ctx.clip('evenodd');
    const light = grille.level;
    const tile = Object.assign(document.createElement('canvas'), { width: light > 50 ? 16 : 24, height: 20 });
    const g = tile.getContext('2d')!;
    g.fillStyle = light > 50 ? '#282b34' : '#0a0b0c';
    g.fillRect(0, 0, tile.width, 20);
    g.fillStyle = light > 50 ? '#858a93' : '#2a2b2c';
    for (let j = 0; j < 2; j++) for (let i = -1; i <= 1; i++) {
      g.beginPath();
      g.ellipse((i + 0.25 + j * 0.5) * tile.width, j * 10 + 5, tile.width / 3, 4, -0.7, 0, Math.PI * 2);
      g.fill();
    }
    ctx.fillStyle = ctx.createPattern(tile, 'repeat')!;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }
  if (grille?.bands.length === 2) {
    const w = canvas.width, h = canvas.height;
    // Soften the reflected light on the collars without softening the
    // fine fabric, the keys or the contrasting trim rings.
    const copy = Object.assign(document.createElement('canvas'), { width: w, height: h });
    copy.getContext('2d')!.drawImage(canvas, 0, 0);
    const blur = (a: number, b: number) => {
      if (a >= b) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, a * h, w, (b - a) * h);
      ctx.clip();
      ctx.filter = 'blur(8px)';
      ctx.drawImage(copy, 0, 0);
      ctx.restore();
    };
    const [top, bottom] = grille.bands;
    blur(0, top![0] - 0.004);
    blur(top![1] + 0.003, grille.top);
    blur(Math.max(grille.foot, bottom![0] - 0.024), bottom![0] - 0.004);
    blur(bottom![1] + 0.003, 1);
  }
  const seen = new THREE.CanvasTexture(canvas);
  seen.flipY = false;
  seen.anisotropy = 4;
  const paper = item.model.shape === 'carton';
  const material = paint(new THREE.MeshPhysicalMaterial({
    roughness: paper ? 0.48 : 0.29, specularIntensity: 0.18, envMapIntensity: 0.36,
  }), { seen, glow: paper ? 0.65 : 0.78, lit: 0.82, shine: 0.002 });
  return { material, seen, dispose: () => seen.dispose() };
}

/** Apply the printing only to the visible faces, leaving sides and rear in the shell finish. */
export function printFaces(g: THREE.BufferGeometry, show: (nx: number, nz: number, ny: number) => boolean) {
  const normal = g.attributes.normal!;
  const ink: number[] = [], bare: number[] = [];
  const idx = g.getIndex();
  const at = (i: number) => idx ? idx.getX(i) : i;
  for (let i = 0; i < (idx?.count ?? normal.count); i += 3) {
    const j = at(i);
    (show(normal.getX(j), normal.getZ(j), normal.getY(j)) ? ink : bare).push(j, at(i + 1), at(i + 2));
  }
  g.clearGroups();
  g.setIndex(ink.concat(bare));
  g.addGroup(0, ink.length, 0);
  g.addGroup(ink.length, bare.length, 1);
}
