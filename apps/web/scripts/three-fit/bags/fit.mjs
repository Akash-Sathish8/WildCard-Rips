/**
 * Writes bags (three-items-bags/<id>.json and pictures) from their photos and the values set by hand in data/*.mjs.
 *   node scripts/three-fit/bags/fit.mjs <photo dir> [id or part of one …]
 *   node scripts/three-fit/bags/fit.mjs <photo dir> --grid <out dir> <id …>   the photo with a ruler, to read the values off
 *   node scripts/three-fit/bags/fit.mjs --passes    writes _passes.json: every bag marked `passed: 1` in its data file
 * Everything is in thousandths of the photo's longer side, y down.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { cleaned, cropped, decode, filled, inside, largest, levelled, median, opened, poly, simpler, traced } from './image.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const OUT = fileURLToPath(new URL('../../../three-items-bags/', import.meta.url));
const r1 = (v) => Math.round(v * 10) / 10;

/** All the hand-set values: one file for each builder. */
export async function handSet() {
  const all = {};
  for (const f of readdirSync(`${HERE}data`).filter((f) => f.endsWith('.mjs')).sort())
    for (const [id, v] of Object.entries((await import(`./data/${f}`)).default)) {
      if (all[id]) throw new Error(`${id} is in two files`);
      all[id] = v;
    }
  return all;
}

const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
/** Is this pixel gold, silver, dark …: how plates find their outline in a box. */
const KINDS = {
  gold: (r, g, b) => r - b > 34 && r > 85 && g > b,
  silver: (r, g, b) => lum(r, g, b) > 95 && Math.max(r, g, b) - Math.min(r, g, b) < 40,
  light: (r, g, b) => lum(r, g, b) > 120,
  dark: (r, g, b) => lum(r, g, b) < 60,
  any: () => true,
};

export function fitBag(id, title, hand, photo) {
  if (hand.crop) {
    // `crop` and `only` are in thousandths of the whole photo; everything else in thousandths of what they leave.
    const k = Math.max(photo.w, photo.h) / 1000;
    photo = cropped(photo, hand.crop.map((v) => v * k), hand.only?.map(([x, y]) => [x * k, y * k]));
  }
  const { w, h } = photo;
  const S = 1000 / Math.max(w, h);
  const px = (line) => poly(line).map(([x, y]) => [x / S, y / S]);
  const alpha = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : photo.d[(Math.floor(y) * w + Math.floor(x)) * 4 + 3]);
  const maskOf = (test) => Uint8Array.from({ length: w * h }, (_, i) => (test((i % w) + 0.5, Math.floor(i / w) + 0.5, i) ? 1 : 0));
  const lines = (mask, by, hole = 0, blur = 1) => {
    const all = traced(mask, w, h, blur);
    if (!all.length) throw new Error(`${id}: nothing to trace`);
    const out = ({ l }) => simpler(l.map(([x, y]) => [x * S, y * S]), by).map(([x, y]) => [r1(x), r1(y)]);
    return [out(all[0]), ...(hole ? all.slice(1).filter((l) => l.a * S * S > hole).map(out) : [])];
  };

  /** `in`: only there. `cut`: not there. `add`: there as well. `open`: what is thinner goes. */
  const region = (t, test = () => true) => {
    const [within, cut, add] = [t.in && px(t.in), (t.cut ?? []).map(px), (t.add ?? []).map(px)];
    let mask = maskOf((x, y, i) => {
      const [r, g, b, a] = photo.d.subarray(i * 4, i * 4 + 4);
      return a > 127 && (!within || inside(x, y, within)) && !cut.some((c) => inside(x, y, c)) && test(r, g, b);
    });
    if (add.length) mask = maskOf((x, y, i) => mask[i] || add.some((c) => inside(x, y, c)));
    if (t.open) mask = opened(mask, w, h, t.open / S);
    return largest(mask, w, h);
  };

  /** A line through the middle of what it runs along in the photo, and how wide that is. */
  const snapped = (p, wide) => {
    const flat = [];
    p.forEach(([x, y, z], i) => {
      if (!i) return void flat.push([x, y, z]);
      const [ax, ay, az] = p[i - 1];
      const n = Math.max(1, Math.round(Math.hypot(x - ax, y - ay) / 45));
      const c = [p[i - 2] ?? p[i - 1], p[i - 1], p[i], p[i + 1] ?? p[i]];
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const cr = (q) => c[1][q] + 0.5 * t * (c[2][q] - c[0][q] + t * (2 * c[0][q] - 5 * c[1][q] + 4 * c[2][q] - c[3][q] + t * (3 * (c[1][q] - c[2][q]) + c[3][q] - c[0][q])));
        flat.push([cr(0), cr(1), z === undefined || az === undefined ? z : az + (z - az) * t]);
      }
    });
    const found = flat.map(([x, y, z], i) => {
      const [a, b] = [flat[Math.max(0, i - 1)], flat[Math.min(flat.length - 1, i + 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, [nx, ny] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      const on = (s) => alpha((x + nx * s) / S, (y + ny * s) / S) > 127;
      let start = null;
      for (let s = 0; s <= wide * 1.6 && start === null; s += 0.5) start = on(s) ? s : on(-s) ? -s : null;
      if (start === null) return [x, y, z, null];
      let [lo, hi] = [start, start];
      while (on(lo) && lo > start - wide * 3) lo -= 0.5;
      while (on(hi) && hi < start + wide * 3) hi += 0.5;
      // Wider than a strap: it lies on something there.
      if (hi - lo > wide * 1.9) return [x, y, z, null];
      const mid = (lo + hi) / 2;
      return [x + nx * mid, y + ny * mid, z, hi - lo];
    });
    const known = found.map((f) => f[3]).filter((v) => v !== null);
    const usual = known.length ? known.sort((a, b) => a - b)[known.length >> 1] : wide;
    const w = found.map((f) => r1(f[3] ?? usual));
    return { p: found.map(([x, y, z]) => (z === undefined ? [r1(x), r1(y)] : [r1(x), r1(y), r1(z)])), w: w.map((v, i) => r1((w[Math.max(0, i - 1)] + v + w[Math.min(w.length - 1, i + 1)]) / 3)) };
  };

  const parts = [];
  let body;
  for (const { in: within, cut, add, open, hole, by, trace, snap, blur, foot, ...part } of [{ k: 'body', m: 'main', ...hand.body }, ...(hand.parts ?? [])]) {
    const spec = { in: within, cut, add, open };
    if (part.k === 'body' && !part.line) {
      const [line, ...holes] = lines(region(spec), by ?? 0.9, hole, blur);
      // `foot`: it stands flat from there.
      if (foot) for (const p of line) if (p[1] > foot - 4) p[1] = foot;
      Object.assign(part, { line, ...(holes.length && { holes }) });
    } else if ((part.k === 'plate' || part.k === 'over') && !part.line) {
      const [line, ...holes] = lines(region(spec, KINDS[trace ?? 'any']), by ?? 0.7, hole ?? (part.k === 'plate' ? 12 : 0), blur);
      Object.assign(part, { line, ...(holes.length && { holes }) });
    }
    if (part.line) part.line = poly(part.line);
    if (part.k === 'strap' && snap) {
      const s = snapped(part.p, typeof part.w === 'number' ? part.w : Math.max(...part.w));
      part.p = s.p;
      if (snap !== 'middle') part.w = s.w;
    }
    if (part.k === 'body') body ??= part;
    parts.push(part);
  }

  const mats = { main: {}, ...hand.mats };
  for (const [name, m] of Object.entries(mats)) {
    const { from, ...rest } = m;
    // Without a colour of its own: the photo's, there.
    mats[name] = { c: rest.c ?? median(photo, from ? px(typeof from[0] === 'number' && from.length === 2 ? [from[0] - 8, from[1] - 8, from[0] + 8, from[1] + 8] : from) : px(body.line)), ...rest };
  }

  const skin = filled(photo);
  const copy = () => ({ w, h, d: new Uint8ClampedArray(skin.d) });
  /** `photo: 0`: nothing of the photo is worn, the bag is built from its colours alone. */
  const bare = hand.photo === 0;
  const files = bare ? {} : { skin };
  const clean = (p, list) => {
    for (const c of list) cleaned(p, px(c.at), c.from?.map((v) => v / S));
    return p;
  };
  const draped = (hand.clean ?? []).filter((c) => c.draped);
  if (draped.length && !bare) files.under = clean(copy(), draped);
  if (hand.rear !== 0 && !bare) files.rear = clean(copy(), hand.clean ?? []);
  if (hand.tile && !bare) files.tile = levelled(files.rear ?? files.under ?? skin, hand.tile.map((v) => v / S));
  const names = { skin: `${id}.skin.webp`, under: `${id}.under.skin.webp`, rear: `${id}.rear.webp`, tile: `${id}.tile.skin.webp` };
  const bag = { size: [r1(w * S), r1(h * S)], ...Object.fromEntries(Object.keys(files).map((k) => [k, names[k]])), ...(files.tile && { tileSize: [hand.tile[2] - hand.tile[0], hand.tile[3] - hand.tile[1]], tileAt: [hand.tile[0], hand.tile[1]] }), mats, parts, ...(hand.view && { view: hand.view }) };
  return { json: { v: 1, id, category: 'bags', title, bag }, files: Object.fromEntries(Object.entries(files).map(([k, f]) => [names[k], { ...f, rear: k === 'rear' }])) };
}

/** WebP from the browser: there is no other encoder here. */
export async function encoder() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  return {
    page,
    close: () => browser.close(),
    webp: async ({ w, h, d, rear }, quality = 0.84) =>
      Buffer.from(
        await page.evaluate(
          async ([w, h, data, scale, quality]) => {
            const bytes = Uint8ClampedArray.from(atob(data), (c) => c.charCodeAt(0));
            const c = Object.assign(document.createElement('canvas'), { width: Math.round(w * scale), height: Math.round(h * scale) });
            const g = c.getContext('2d');
            g.imageSmoothingQuality = 'high';
            g.drawImage(await createImageBitmap(new ImageData(bytes, w, h)), 0, 0, c.width, c.height);
            return c.toDataURL('image/webp', quality).split(',')[1];
          },
          [w, h, Buffer.from(d.buffer, d.byteOffset, d.byteLength).toString('base64'), rear ? 0.75 : 1, quality],
        ),
        'base64',
      ),
  };
}
/* global document, ImageData, createImageBitmap */

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--passes')) {
  const list = Object.entries(await handSet()).filter(([, v]) => v.passed).map(([id, v]) => ({ id, title: v.title })).sort((a, b) => (a.id < b.id ? -1 : 1));
  writeFileSync(`${OUT}_passes.json`, `${JSON.stringify(list, null, 1)}\n`);
  console.log(`${list.length} passed`);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const photos = args.shift();
  const enc = await encoder();
  if (args[0] === '--grid') {
    const out = args[1];
    mkdirSync(out, { recursive: true });
    await enc.page.setViewportSize({ width: 1040, height: 1040 });
    for (const id of args.slice(2)) {
      const hand = (await handSet())[id];
      let src = `data:image/webp;base64,${readFileSync(`${photos}/${id}.webp`).toString('base64')}`;
      // Cropped: the ruler is on what is left, enlarged.
      if (hand?.crop) {
        const p = decode(`${photos}/${id}.webp`), k = Math.max(p.w, p.h) / 1000;
        src = `data:image/webp;base64,${(await enc.webp(cropped(p, hand.crop.map((v) => v * k), hand.only?.map(([x, y]) => [x * k, y * k])), 1)).toString('base64')}`;
      }
      const line = (i) => `<line x1="${i}" y1="0" x2="${i}" y2="1000" class="${i % 100 ? 's' : ''}"/><line y1="${i}" x1="0" y2="${i}" x2="1000" class="${i % 100 ? 's' : ''}"/>${i % 100 ? '' : `<text x="${i + 2}" y="1014">${i}</text><text x="1003" y="${i + 4}">${i}</text>`}`;
      await enc.page.setContent(`<style>body{margin:0;background:#d8dade}img{position:absolute;left:0;top:0;transform-origin:0 0}svg{position:absolute;left:0;top:0}line{stroke:#e0266f;stroke-width:1;opacity:.55}.s{opacity:.2}text{font:12px sans-serif}</style><img src="${src}"><svg width="1040" height="1040">${Array.from({ length: 51 }, (_, i) => line(i * 20)).join('')}</svg><script>{const i=document.images[0];i.decode().then(()=>{i.style.width=1000*Math.min(1,i.naturalWidth/i.naturalHeight)+'px'})}</script>`);
      await enc.page.waitForTimeout(120);
      await enc.page.screenshot({ path: `${out}/${id}.grid.png` });
      console.log(`${out}/${id}.grid.png`);
    }
  } else {
    const all = await handSet();
    const ids = Object.keys(all).filter((id) => !args.length || args.some((a) => id.includes(a)));
    if (!existsSync(`${OUT}_passes.json`)) writeFileSync(`${OUT}_passes.json`, '[]\n');
    for (const id of ids) {
      try {
        const { json, files } = fitBag(id, all[id].title, all[id], decode(`${photos}/${id}.webp`));
        const text = `${JSON.stringify(json)}\n`;
        writeFileSync(`${OUT}${id}.json`, text);
        let kb = 0;
        for (const [name, f] of Object.entries(files)) {
          const b = await enc.webp(f);
          kb += b.length / 1024;
          writeFileSync(OUT + name, b);
        }
        console.log(id, `json ${(text.length / 1024).toFixed(1)} KB, pictures ${kb.toFixed(0)} KB${text.length > 15000 ? '  TOO BIG' : ''}`);
      } catch (e) {
        console.log('FAULT', id, e.message);
        process.exitCode = 1;
      }
    }
  }
  await enc.close();
}
