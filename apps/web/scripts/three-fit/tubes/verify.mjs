import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { alphaMask, bbox, resize } from '../lib/image.mjs';
import { PHOTOS } from '../lib/items.mjs';
import { out, read } from './io.mjs';

// The shared comparison rounds to three decimals. Independently count the
// intersection and union for the final review, with no rounding at the cutoff.
function silhouette(img) {
  const [l,t,r,b] = bbox(alphaMask(img), img.w, img.h);
  const w = r - l, h = b - t;
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const start = ((t + y) * img.w + l) * 4;
    d.set(img.d.subarray(start, start + 4*w), y * 4*w);
  }
  const scaled = resize({ w, h, d }, Math.round(w * 320 / h), 320);
  return { w: scaled.w, mask: alphaMask(scaled) };
}

export function outlineOf(j) {
  const raw = silhouette(read(PHOTOS + j.id + '.webp'));
  const front = silhouette(read(out + j.id + '.png'));
  const w = Math.max(raw.w, front.w);
  const at = (img, x, y) => {
    const u = x - ((w - img.w) >> 1);
    return u >= 0 && u < img.w ? img.mask[y * img.w + u] : 0;
  };
  let intersection = 0, union = 0;
  for (let y = 0; y < 320; y++) for (let x = 0; x < w; x++) {
    const a = at(raw, x, y), b = at(front, x, y);
    intersection += a & b;
    union += a | b;
  }
  const iou = intersection / union;
  if (Math.round(iou * 1000) / 1000 !== j.outline) throw Error('Check photo framing ' + j.id);
  return { i: j.i, id: j.id, intersection, union, iou, clearsOutline: intersection * 100 >= union * 97 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const jobs = JSON.parse(readFileSync(out + '_scores.json'));
  const selected = new Set(process.argv.slice(2).map(Number));
  const audit = jobs.filter(j => j.build && (!selected.size || selected.has(j.i))).map(outlineOf);
  console.log(JSON.stringify(audit, null, 2));
}
