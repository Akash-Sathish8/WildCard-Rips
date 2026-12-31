/* global document, Image */
// From apps/web: node scripts/three-fit/golf/gear.mjs <cutouts> <catalog.json> [indices...]
// The 56 cutouts in this batch, in filename order. Measurements are in their original pixels.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { contours } from '../lib/trace.mjs';
import { simplify } from '../../../src/art/ar/contour.ts';
import { alphaMask, decode, encodePng, warp } from '../lib/image.mjs';

process.env.PATH += ':' + new URL('.', import.meta.url).pathname;
const [folder, catalog, ...only] = process.argv.slice(2);
const titles = Object.fromEntries(JSON.parse(readFileSync(catalog)).map(({ id, title }) => [id, title]));
const ids = readdirSync(folder)
  .filter((x) => /^golf-.*\.webp$/.test(x))
  .sort()
  .map((x) => x.slice(0, -5));
if (ids.length !== 56 || !ids[55].includes('t350')) throw Error('Expected 56 golf cutouts');
const target = 'three-items-golf/';
const photo = (i) => decode(folder + '/' + ids[i] + '.webp');
const guess = (value) => ({ value, confidence: 0.6, by: 'script' });
function kit(img, pieces, angles = [0, 0]) {
  const { w, h } = img;
  return {
    img,
    angles,
    model: { shape: 'kit', kit: { camera: { eye: [0, 0, 50], q: [0, 0, 0, 1], f: 50 * h, size: [w, h], c: [w / 2, h / 2] }, pieces } },
  };
}

function bleed(img, rounds = 8) {
  const { w, h, d } = img;
  for (let i = 0; i < rounds; i++) {
    const src = d.slice();
    for (let j = 0; j < w * h; j++)
      if (src[j * 4 + 3] < 128) {
        for (const p of [j - w, j + w, j - 1, j + 1])
          if (src[p * 4 + 3] >= 128) {
            d.set(src.subarray(4 * p, 4 * p + 4), 4 * j);
            break;
          }
      }
  }
  return img;
}

function dozen(i, img) {
  const sr = i < 34,
    tm = i === 40,
    dash = i === 49;
  const template = sr ? 'srixon-q-star-tour-6' : tm ? 'taylormade-tp5-stripe' : 'titleist-pro-v1-2025-enhanced-alignment';
  const spec = JSON.parse(readFileSync(target + 'golf-' + template + '-golf-balls.json')).model.dozen;
  const { ball, sleeve, marks } = spec;
  delete ball.ring;
  delete ball.bare;
  ball.at = [-2, 4.6, 8];
  if (i >= 48) ball.number = '#bc161c';
  if (sr || i >= 48) {
    delete marks[sleeve.foot];
    sleeve.foot = sleeve.top;
    sleeve.footWide = 21;
  }
  const base = { 31: '#161616', 32: '#979798', 33: '#c3c2c3', 40: '#092745', 46: '#111113', 48: '#ececee', 49: '#c2c2c4' }[i];
  Object.assign(sleeve, {
    color: base,
    ink: [32, 33, 48, 49].includes(i) ? '#17171a' : '#ffffff',
    trim: sr ? '#deae47' : tm ? '#68b1d4' : i === 46 ? '#cc6a1a' : '#b51022',
  });
  // The near fold, far end and top and bottom of each panel.
  const [fold, end, a, b, c, d] = sr
    ? [55, 636, 4, 560, 84, 524]
    : tm
      ? [582, 3, 3, 519, 43, 429]
      : dash
        ? [68, 637, 4, 482, 34, 465]
        : [61, 637, 4, 471, 23, 454];
  const seam = tm ? 720 : 180;
  const skin = warp(img, 900, 540, (x, y) => {
    const u = tm ? seam - x : x - seam;
    const f = Math.abs(u) / (u < 0 ? 180 : 720);
    const [xx, top, low] = u < 0 ? [tm ? 636 : 4, tm ? 12 : sr ? 49 : 16, tm ? 450 : sr ? 519 : img.h - 12] : [end, c, d];
    const v = y / 540;
    return [fold + (xx - fold) * f, (a + (top - a) * f) * (1 - v) + (b + (low - b) * f) * v];
  });
  const yaw = tm ? 0.32 : sr ? -0.33 : -0.26;
  return {
    img: bleed(skin),
    angles: [0.025, -yaw],
    model: {
      shape: 'carton',
      base,
      dozen: spec,
      atlas: [900, 540, seam],
      camera: { yaw, width: 4 / 3, depth: 1 / 3 },
      heightCm: guess(14),
      depthCm: guess(4.67),
      back: guess(base),
      inside: guess('Four windowed sleeves'),
    },
  };
}

function display(i, img) {
  const brid = i <= 6,
    tm = i === 41;
  // Restore the missing lower print of the black carton from the matching blue edition.
  if (i === 4 || i === 5) {
    const black = photo(4),
      blue = photo(6);
    for (let y = 0; y < img.h; y++)
      for (let x = 0; x < 640; x++) {
        const k = (y * 640 + x) * 4;
        if (i === 5 && (x < 505 || y > 105)) img.d.set(black.d.subarray(k, k + 4), k);
        if ((y > 280 && x > 220) || img.d[k + 3] < 128) {
          const l = blue.d[k] * 0.58 + blue.d[k + 1] * 0.42;
          const value = x > 365 && x < 530 && y > 339 && y < 389 ? 18 : l;
          img.d.set([value, value + 2, value + 4, 255], k);
        }
      }
  }
  const color = brid
    ? ['#a60919', '#005731', '#21272d', '#21272d', '#0b2993'][i - 2]
    : tm
      ? '#343437'
      : i === 9
        ? '#b48027'
        : i === 10
          ? '#242424'
          : '#890a0e';
  const [fold, end, top, bottom, high, low] = brid
    ? [219, 637, 4, 412, 61, 409]
    : tm
      ? [591, 96, 4, 442, 37, 370]
      : [584, 33, 4, 485, 34, 449];
  const copy = img.d.slice();
  // Fill behind the loose balls with adjacent carton ink.
  const right = brid ? 234 : tm ? 136 : 134;
  for (let y = brid ? 305 : tm ? 265 : 373; y < img.h; y++)
    for (let x = 0; x < right; x++) {
      const p = 4 * (y * 640 + x),
        q = 4 * (y * 640 + right + 3);
      img.d.set(copy.subarray(q, q + 4), p);
    }
  const picture = warp(img, 900, 540, (x, y) => {
    const u = x < 720 ? x / 720 : (x - 720) / 180;
    const v = y / 540;
    const f = x < 720 ? (brid ? u : 1 - u) : u;
    const [xx, a, b] = x < 720 ? [end, high, low] : [brid ? 161 : 637, brid ? 28 : 15, brid ? 390 : tm ? 387 : 463];
    return [fold + (xx - fold) * f, (top + (a - top) * f) * (1 - v) + (bottom + (b - bottom) * f) * v];
  });
  const skin = bleed(warp(picture, 900, 708, (x, y) => [x, Math.min(539, y)]));
  const pieces = [
    {
      t: 'box',
      size: [1.33, 1, 0.32],
      color,
      faces: { pz: [0, 0, 720, 540], px: [720, 0, 900, 540], nx: [720, 0, 900, 540] },
      rough: 0.48,
    },
  ];
  const balls = brid
    ? [
        [65, 383, 63],
        [168, 382, 65],
      ]
    : tm
      ? [[66, 336, 65]]
      : [[65, 443, 62]];
  for (const [j, [cx, cy, r]] of balls.entries()) {
    const x = brid ? -0.84 + j * 0.28 : -0.664,
      z = brid ? 0.163 + j * 0.163 : 0.318;
    const rect = [j * 160, 546, j * 160 + 154, 700];
    for (let b = 0; b < 154; b++)
      for (let a = 0; a < 154; a++) {
        const k = 4 * (Math.round(cy + ((b - 77) * r) / 77) * 640 + Math.round(cx + ((a - 77) * r) / 77));
        const p = 4 * ((546 + b) * 900 + rect[0] + a);
        const pale = brid ? [163, 163, 172, 255] : [225, 225, 225, 255];
        skin.d.set(Math.hypot(a - 77, b - 77) > 75 || copy[k + 3] < 128 || (!j && brid && a > 125) ? pale : copy.subarray(k, k + 4), p);
      }
    pieces.push({
      t: 'ball',
      r: 0.155,
      at: [x, tm ? -0.23 : -0.35, z],
      color: brid ? '#babac4' : '#ededed',
      dimples: 336,
      rough: 0.37,
      photo: {
        rect,
        crop: [450 + (x - 0.155) * 708, 354 + (tm ? 0.075 : 0.195) * 708, 450 + (x + 0.155) * 708, 354 + (tm ? 0.385 : 0.505) * 708],
      },
    });
  }
  return kit(skin, pieces, [0.025, brid ? 0.25 : -0.32]);
}

function balls(i, img) {
  if (i === 47) {
    // Three radial cuts meet at the centre. Each material continues up the cut faces.
    const open = [
      [
        [0.92, -0.18, 0.35, 0],
        [-0.25, 0.81, 0.53, 0],
        [-0.41, -0.55, 0.73, 0],
      ],
    ];
    const shade = open[0].map((plane, n) => [...plane, [0.34, 0.06, 0.2][n], 0.14]);
    img = { w: 512, h: 512, d: new Uint8Array(512 * 512 * 4) };
    return kit(img, [
      { t: 'shell', open, shade, r: 0.389, inner: 0, color: '#147bc3', edge: '#168ed3' },
      { t: 'shell', open, shade, r: 0.444, inner: 0.389, color: '#093e74', edge: '#094674' },
      {
        t: 'shell',
        r: 0.49,
        inner: 0.444,
        dimples: 360,
        fine: 63,
        rough: 0.29,
        metal: 0.15,
        open,
        shade: [
          [0, 1, 0, -1, 0.35, 0.61],
          [0, 0, 1, 0, 0.11, 0.37],
        ],
        color: '#e3e4e8',
        edge: '#f8f8ff',
        photo: { crop: [0, 0, 512, 512], rect: [0, 0, 512, 512] },
      },
    ]);
  }
  return kit(
    img,
    [-1, 0, 1].map((j) => ({
      t: 'ball',
      r: 0.49,
      dimples: 336,
      color: '#f1f4fa',
      at: [j * 0.92, 0, j ? -0.4 : 0],
      photo: { rect: [0, 0, 295, 295], crop: [j * 0.92 * 295, 0, (1 + j * 0.92) * 295, 295] },
    })),
  );
}

const turn = (a) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
const tilt = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
function outline(mask, w, h, tolerance = 2) {
  return simplify(contours(mask, w, h).sort((a, b) => b.length - a.length)[0], tolerance);
}

// Heel centre, shoulder, hosel radius, shaft lean, ferrule and the stamped number.
const necks = {
  11: [347, 276, 34, 0, 455, []],
  20: [472, 225, 36, 0.04, 373, [151, 225, 14, 30]],
  21: [463, 224, 35, 0.04, 366, [111, 185, 13, 29]],
  22: [489, 226, 39, 0.048, 381, [140, 214, 9, 24]],
  24: [485, 145, 36, 0.3, 342, [131, 206, 3, 12]],
  25: [485, 145, 36, 0.3, 342, [131, 206, 3, 12]],
  26: [435, 166, 34, 0.3, 353, [131, 198, 1, 9]],
  27: [473, 172, 36, 0.3, 359, [123, 193, 1, 9]],
  34: [479, 272, 36, 0, 459, [95, 150, 6, 28]],
  35: [470, 259, 34, 0, 454, [102, 156, 5, 28]],
  36: [464, 266, 35, 0, 445, [164, 215, 11, 37]],
  51: [327, 253, 30, 0, 411, [140, 183, 3, 25]],
  52: [348, 277, 32, 0.02, 429, [156, 197, 6, 28]],
  53: [315, 248, 29, 0.02, 398, [134, 179, 3, 25]],
  54: [339, 267, 31, 0.02, 422, [153, 197, 5, 28]],
  55: [337, 248, 30, 0.02, 404, [134, 179, 3, 27]],
};

function irons(i, img) {
  const [x, y, r, slope, stop, number] = necks[i];
  const { w, h } = img,
    mask = alphaMask(img),
    scale = 0.9 / (x + r);
  const black = [21, 52, 54].includes(i),
    graphite = [24, 55].includes(i);
  if (i === 21) {
    // The cutout loses the dark toe. Continue the rolled edge up to the sole.
    for (let j = 40; j <= 165; j++)
      for (let k = Math.round(0.0028 * (j - 165) ** 2); k < 118; k++) {
        const p = j * w + k;
        if (!mask[p]) {
          const edge = k - 0.0028 * (j - 165) ** 2;
          const light = Math.round(11 + 41 * Math.exp(-(((edge - 14) / 22) ** 2)) + (j - 40) * 0.055);
          img.d.set([light, light, light + 3, 255], p * 4);
        }
        mask[p] = 1;
      }
  }
  for (let j = y; j < h; j++) for (let k = Math.floor(x - r * 1.25); k < w; k++) mask[j * w + k] = 0;
  const points = outline(mask, w, h, 3.4);
  const last = Math.max(...points.map((p) => p[1]));
  const right = Math.max(...points.map((p) => p[0]));
  const path = points.flatMap(([u, v]) => [(u - x) * scale, (y - v) * scale]).map((n) => +n.toFixed(4));
  const steel = black ? '#363639' : '#babcc1',
    rubber = '#19191c';
  const pieces = [];
  for (let n = 0; n < 6; n++) {
    // Fan the other heads behind the seven iron. End the shafts just below the ferrules.
    const fan = -0.113 * n;
    const v = n && number.length ? Math.ceil(last) + 662 : 0;
    const at = [0.063 * n, 0.019 * n, -n * 0.18],
      lean = Math.atan(slope) + fan,
      q = turn(lean);
    const along = (d) => [at[0] + d * Math.sin(lean), at[1] - d * Math.cos(lean), at[2]];
    const radius = r * scale;
    pieces.push({
      t: 'plate',
      path: [path],
      q: turn(fan),
      at,
      color: steel,
      deep: 0.116,
      r: 0.022,
      bend: [
        [-0.25, -0.027, 0.015],
        [0.12, -0.021, 0.01],
        [0.34, 0.057, 0],
        [0.65, 0.082, -0.025],
      ],
      faces: { pz: [0, v, right, v + last], nz: [0, 650, w, 650 + last] },
      rough: 0.36,
    });
    const make = (a, pts, color, metal = 0) =>
      pieces.push({ t: 'lathe', at: along(a), q, pts, color, metal, rough: metal ? 0.27 : 0.64, seg: 24 });
    make(
      0,
      [
        [0, -0.245],
        [radius, -0.245],
        [radius, -0.003],
        [radius * 0.94, 0.012],
        [radius * 0.72, 0.028],
        [0, 0.038],
      ],
      steel,
      0.72,
    );
    // Put the stamped hosel on its own strip, straightening the slanted shafts.
    pieces.at(-1).faces = { pz: [8, 350, 92, 578] };
    make(
      0.245,
      [
        [0, -0.117],
        [0.045, -0.117],
        [radius * 0.94, -0.025],
        [radius, 0],
        [0, 0],
      ],
      rubber,
    );
    make(
      0.36,
      [
        [0, -0.093],
        [0.041, -0.093],
        [0.044, -0.09],
        [0.044, 0],
        [0, 0],
      ],
      graphite || i === 52 || i === 54 ? '#37373d' : '#979ca5',
      graphite ? 0.22 : 0.82,
    );
  }
  const skin = warp(bleed(img), w, Math.ceil(last) * (number.length ? 2 : 1) + 668, (a, b) => {
    if (a > 1 && a < 100 && b > 340 && b < 589) {
      const v = y + Math.max(0, (b - 380) / 198) * (stop - y);
      return [x + (v - y) * slope + ((a - 50) * r) / 44, v];
    }
    return [a, Math.min(b, 639)];
  });
  // Horizontal score lines and a satin finish on the striking face.
  for (let v = 650; v < 654 + last; v++)
    for (let u = 0; u < w; u++) {
      const k = (v * w + u) * 4;
      const groove = u > w * 0.23 && u < w * 0.91 && (v - 650) % Math.round(last / 15) < 3;
      const light = Math.round((black ? 55 : 181) + 27 * Math.sin((u / w) * 5 + v / 130) - (groove ? 83 : 0));
      skin.d.set([light, light + 1, light + 3, 255], k);
    }
  // Keep the stamped seven on the front club only. Blend it out of the other soles.
  if (number.length) {
    const [left, end, top, low] = number;
    const offset = (Math.ceil(last) + 662) * w * 4;
    skin.d.copyWithin(offset, 0, (Math.ceil(last) + 5) * w * 4);
    for (let u = left; u < end; u++) {
      let start = top;
      while (start < low && !mask[start * w + u]) start++;
      for (let v = start; v <= low; v++) {
        const f = (v - start + 1) / (low - start + 2);
        for (let c = 0; c < 3; c++) {
          const k = u * 4 + c;
          skin.d[offset + v * 4 * w + k] = (1 - f) * skin.d[(start - 1) * w * 4 + k] + f * skin.d[(low + 1) * w * 4 + k];
        }
      }
    }
  }
  return kit(skin, pieces, [0.015, -0.025]);
}

function interpolate(line, y) {
  const k = line.findIndex(([b]) => b >= y);
  if (k <= 0) return line[k === 0 ? 0 : line.length - 1][1];
  const [[a, x], [b, z]] = line.slice(k - 1, k + 1);
  return x + ((z - x) * (y - a)) / (b - a);
}

// Join two padded surfaces at their shared silhouette. Sample the same grid on
// both sides so the fingers can curve without opening a seam along their edges.
function leather(mask, w, h, cx, cy, i) {
  const step = 8,
    vertices = [],
    faces = [],
    byPoint = new Map();
  const at = (x, y) => x >= 0 && x < w && y >= 0 && y < h && mask[Math.round(y) * w + Math.round(x)];
  const distance = Float32Array.from(mask, (v) => (v ? 100 : 0));
  for (const dir of [1, -1])
    for (let j = 0; j < w * h; j++) {
      const p = dir === 1 ? j : w * h - 1 - j;
      const get = (q) => distance[q] ?? 0;
      distance[p] = Math.min(
        distance[p],
        1 + get(p - dir),
        1 + get(p - dir * w),
        1.414 + get(p - dir * (w - 1)),
        1.414 + get(p - dir * (w + 1)),
      );
    }
  function vertex(x, y, sign, edge) {
    const k = [x, y, edge ? 0 : sign].join();
    if (byPoint.has(k)) return byPoint.get(k);
    const radius = 32,
      d = edge ? 0 : Math.min(radius, distance[y * w + x]);
    const finger = i === 0 || i === 37 ? 1 - y / h : y / h;
    const curl = [38, 39, 44, 45, 37].includes(i) ? 1 : 0.22;
    const z =
      sign * Math.sqrt(d * (2 * radius - d)) * (0.84 + 0.22 * Math.sin(finger * Math.PI)) -
      curl * 85 * Math.max(0, (finger - 0.59) / 0.41) ** 2 +
      6 * Math.cos(x / 48) * Math.sin(finger * Math.PI);
    const index = vertices.length / 3;
    vertices.push(...[(x - cx) / h, (cy - y) / h, z / h].map((v) => Math.round(v * 24000)));
    byPoint.set(k, index);
    return index;
  }
  for (let y = -step; y < h; y += step)
    for (let x = -step; x < w; x += step) {
      const corners = [
        [x, y],
        [x, y + step],
        [x + step, y + step],
        [x + step, y],
      ];
      const inside = corners.map(([u, v]) => (at(u, v) ? 1 : 0));
      if (!inside.some(Boolean)) continue;
      const loop = [];
      for (let j = 0; j < 4; j++) {
        const [u, v] = corners[j],
          next = (j + 1) % 4;
        if (inside[j]) loop.push([u, v, false]);
        if (inside[j] !== inside[next]) {
          // Both cells sharing this edge must choose the same crossing, even across a narrow seam.
          const [a, b] = corners[inside[j] ? j : next];
          const [c, d] = corners[inside[j] ? next : j];
          const dx = (c - a) / step,
            dy = (d - b) / step;
          let t = 1;
          while (t < step && at(a + dx * t, b + dy * t)) t++;
          loop.push([a + dx * (t - 0.5), b + dy * (t - 0.5), true]);
        }
      }
      for (const sign of [1, -1]) {
        const indices = loop.map(([u, v, e]) => vertex(u, v, sign, e));
        if (sign < 0) indices.reverse();
        for (let k = 1; k + 1 < indices.length; k++) faces.push(indices[0], indices[k], indices[k + 1]);
      }
    }
  const bytes = Buffer.concat([Buffer.from(new Int16Array(vertices).buffer), Buffer.from(new Uint16Array(faces).buffer)]);
  const file = ids[i] + '.mesh.bin';
  writeFileSync(target + file, bytes);
  return { file, body: { t: 'mesh', unit: 1 / 24000, part: [0, vertices.length / 3, faces.length / 3], crease: 1.45 } };
}

function glove(i, img) {
  if (i === 16) img = photo(15);
  const { w, h, d } = img;
  const mask = alphaMask(img);
  const pair = i === 0 ? d.slice() : null;
  // Isolate the nearer glove in each pair. Remove the round hang tag.
  const edge = {
    0: [
      [0, 284],
      [200, 262],
      [229, 256],
      [286, 266],
      [312, 287],
      [339, 309],
      [370, 320],
      [385, 309],
      [446, 238],
      [510, 231],
    ],
    12: [
      [0, 128],
      [179, 169],
      [226, 155],
      [263, 149],
      [330, 148],
      [401, 159],
      [416, 185],
      [424, 222],
      [489, 228],
    ],
    23: [
      [0, 260],
      [48, 259],
      [52, 219],
      [60, 151],
      [88, 153],
      [154, 141],
      [219, 115],
      [286, 98],
      [394, 81],
      [454, 84],
      [467, 95],
      [472, 124],
      [510, 129],
      [558, 146],
    ],
    37: [
      [0, 369],
      [315, 315],
      [356, 301],
      [400, 277],
      [463, 235],
      [505, 212],
      [540, 209],
    ],
  }[i];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (edge && (i === 0 || i === 37 ? x > interpolate(edge, y) : x < interpolate(edge, y))) mask[p] = 0;
      if (i === 23 && y < 49) mask[p] = 0;
      if (i === 23 && y >= 53 && y < 109 && x > 206 && x < 261 && !mask[p]) {
        mask[p] = 1;
        d.set([216, 220, 223, 255], p * 4);
      }
      if (pair && y >= 230 && y <= 447 && x > 222) {
        // Copy the unobscured opposite thumb across the overlap, including the black piping.
        const lo = interpolate(
          [
            [230, 390],
            [247, 356],
            [276, 309],
            [311, 268],
            [326, 249],
            [447, 222],
          ],
          y,
        );
        const hi = interpolate(
          [
            [230, 390],
            [235, 399],
            [246, 405],
            [257, 404],
            [278, 388],
            [309, 364],
            [347, 323],
            [404, 272],
            [447, 234],
          ],
          y,
        );
        const edge = interpolate(
          [
            [230, 256],
            [277, 267],
            [308, 270],
            [343, 273],
            [387, 261],
            [447, 229],
          ],
          y,
        );
        if (x <= edge) {
          mask[p] = 1;
          if (x > 222 && y < 338) {
            const mix = Math.min(1, (x - 222) / 11, (338 - y) / 24, (y - 229) / 5);
            const seam = 252 + (y - 230) * 0.14 - x;
            const stitch = Math.abs(seam) <= 1 || (Math.abs(seam - 5) < 0.9 && y % 5 < 3);
            const a = 223 - 0.58 * (x - 232) - (stitch ? 24 : 0);
            for (let c = 0; c < 3; c++) d[p * 4 + c] = (1 - mix) * d[p * 4 + c] + mix * (a + c * 2);
            d[p * 4 + 3] = 255;
          }
        } else mask[p] = 0;
        if (x >= lo && x <= hi) {
          mask[p] = 1;
          const k = (y * w + 639 - x) * 4;
          if (pair[k + 3] > 180) d.set(pair.subarray(k, k + 4), p * 4);
          else d.set([198, 202, 205, 255], p * 4);
        }
      }
      if (i === 37 && y > 337 && y < 478 && x > 245 && d[p * 4 + 2] > d[p * 4] + 18) d.set([230, 229, 227, 255], p * 4);
      if (!mask[p]) d[p * 4 + 3] = 0;
    }
  // Narrow gaps at bent fingers.
  const splits = {
    23: [
      [180, 397, 187],
      [227, 381, 231],
      [273, 342, 273],
    ],
    37: [
      [128, 229, 171],
      [203, 225, 266],
      [261, 244, 333],
    ],
    38: [
      [48, 431, 43],
      [123, 433, 125],
      [193, 420, 198],
      [246, 388, 262],
    ],
    39: [
      [47, 440, 46],
      [124, 424, 130],
      [188, 428, 202],
      [247, 398, 266],
    ],
    44: [
      [175, 412, 158],
      [248, 409, 220],
      [308, 398, 269],
    ],
    45: [
      [179, 432, 170],
      [251, 414, 229],
      [305, 410, 282],
    ],
  };
  for (const [x, y, x1] of splits[i] ?? []) {
    const end = i === 37 ? 0 : h;
    for (let j = Math.min(y, end); j < Math.max(y, end); j++) {
      const u = Math.round(x + ((x1 - x) * (j - y)) / (end - y));
      mask.fill(0, j * w + u - 4, j * w + u + 4);
    }
  }
  const points = outline(mask, w, h, 1.9);
  const X = points.map((p) => p[0]),
    Y = points.map((p) => p[1]);
  const l = Math.min(...X),
    r = Math.max(...X),
    top = Math.min(...Y),
    b = Math.max(...Y);
  const { file, body } = leather(mask, w, h, (l + r) / 2, (top + b) / 2, i);
  const twin = [13, 16, 23, 37].includes(i),
    spread = i === 16 ? 0.226 : 0.108;
  const pieces = (twin ? [-1, 1] : [0]).map((j) => ({
    ...body,
    rough: 0.73,
    color: i === 13 ? '#1a191b' : '#e6e5e4',
    photo: {
      rect: [l, top, r, b],
      crop: [
        (w - r + l) / 2 + j * spread * h,
        (h - b + top) / 2 + j * 0.04 * h,
        (w + r - l) / 2 + j * spread * h,
        (h + b - top) / 2 + j * 0.04 * h,
      ],
      face: 0.08,
    },
    at: [j * spread, -j * 0.04, j * 0.072],
    rear: [0, h + 4, w, h * 2 + 4],
  }));
  if (i === 13) {
    delete pieces[0].photo;
    delete pieces[0].rear;
    pieces[0].q = [0, 1, 0, 0];
    pieces[0].faces = { nz: [0, h + 4, w, h * 2 + 4], pz: [l, top, r, b] };
  }
  const skin = warp(bleed(img), w, h * 2 + 4, (a, b) => [a, Math.min(h - 1, b)]);
  const result = kit(skin, pieces, [0.035, -0.075]);
  result.model.kit.file = file;
  Object.assign(result.model.kit.camera, { c: [w / 2, h / 2], f: 50 * h });
  return result;
}

function equipment(i, img) {
  const { w, h } = img;
  const rect = [0, 0, w, h],
    print = { rect, crop: rect, face: 0.05 };
  const pieces = [];
  const metal = '#75777a',
    dark = '#202024';
  const cylinder = (at, pts, color, photo, q = tilt(Math.PI / 2), rough = 0.52) =>
    pieces.push({ t: 'lathe', at, pts, color, photo, q, rough });
  const disc = (x, y, z, r, d, color, photo) =>
    cylinder(
      [x, y, z],
      [
        [0, -d],
        [r - 0.002, -d],
        [r, -d + 0.001],
        [r, -0.002],
        [r - 0.002, 0],
        [0, 0],
      ],
      color,
      photo,
    );
  const box = (at, size, r, color, photo, q) => pieces.push({ t: 'box', size, r, at, color, photo, q, coarse: !photo });
  const pins = (pts, r, color) => pieces.push({ t: 'tube', pts, r, color });
  const path = (loop) => loop.map((p) => simplify(p, 1.6).flatMap(([x, y]) => [(x - w / 2) / h, 0.5 - y / h]));
  if ([1, 18, 19].includes(i)) {
    const shapes = contours(alphaMask(img), w, h, 25).sort((a, b) => b.length - a.length);
    const deep = i === 1 ? 0.049 : 0.028;
    if (i !== 1) shapes[0] = shapes[0].map(([x, y]) => [y > 395 ? x : w / 2 + (x - w / 2) * 0.76, Math.max(y, 46)]);
    pieces.push({
      t: 'plate',
      path: path(shapes.slice(0, i === 1 ? 2 : 1)),
      color: i === 1 ? dark : metal,
      photo: print,
      deep,
      r: 0.004,
      coarse: true,
      bend: [
        [-0.5, -deep * 0.41, deep * 0.41],
        [-0.175, -deep * 0.32, deep * 0.32],
        [-0.094, 0, 0],
        [0.51, 0, 0],
      ],
    });
    const cy = i === 1 ? 0.134 : i === 18 ? 0.313 : 0.345;
    const r = i === 1 ? 0.104 : 0.11;
    disc(0.004, cy, (i === 1 ? deep / 2 : 0.032) + 0.009, r, 0.011, metal, print);
    if (i !== 1) {
      const handle = alphaMask(img);
      handle.fill(0, w * (i === 18 ? 391 : 398));
      pieces.push({
        t: 'plate',
        path: path([outline(handle, w, h)]),
        deep: 0.064,
        r: 0.007,
        coarse: true,
        photo: print,
        color: i === 18 ? '#eeece3' : '#1c224b',
      });
      for (const x of [-0.078, 0.078]) disc(x, -0.038, -0.031, 0.013, 0.004, metal);
    }
    return kit(bleed(img), pieces, [0.023, 0.085]);
  }
  if (i === 42) {
    const circle = Array.from({ length: 96 }, (_, j) => [0.5 * Math.cos((Math.PI * j) / 48), 0.5 * Math.sin((Math.PI * j) / 48)]).flat();
    pieces.push({ t: 'plate', path: [circle], color: '#e2dfde', deep: 0.084, r: 0.01, coarse: true, faces: { pz: rect, nz: rect } });
    disc(0, 0, 0.047, 0.378, 0.007, '#088ac4', print);
    return kit(bleed(img), pieces, [0.13, -0.25]);
  }
  if (i === 17) {
    pieces.push({
      t: 'plate',
      path: path([outline(alphaMask(img), w, h)]),
      deep: 0.416,
      r: 0.029,
      color: '#343537',
      photo: print,
      coarse: true,
    });
    for (const y of [-0.226, 0.254])
      for (const x of [-0.143, 0.143]) {
        disc(x, y, 0.214, 0.047, 0.014, dark, print);
        disc(x, y, 0.22, 0.027, 0.012, '#11151b', print);
      }
    box([0, -0.058, -0.211], [0.385, 0.539, 0.026], 0.012, dark);
    box([0, 0.344, -0.213], [0.395, 0.197, 0.035], 0.015, dark);
    for (let j = 0; j < 8; j++) box([0, 0.279 + j * 0.018, -0.231], [0.31, 0.009, 0.008], 0.003, '#4d5051');
    for (const x of [-0.211, 0.211]) for (const y of [-0.39, 0.38]) disc(x, y, -0.206, 0.011, 0.007, metal);
    box([0, -0.409, -0.209], [0.176, 0.059, 0.025], 0.012, '#131416');
    box([0, -0.409, -0.222], [0.055, 0.017, 0.009], 0.004, metal);
    return kit(bleed(img), pieces, [0.018, -0.1]);
  }
  if (i === 28) {
    cylinder(
      [0, -0.039, 0],
      [
        [0, -0.135],
        [0.34, -0.135],
        [0.38, -0.125],
        [0.401, -0.1],
        [0.409, -0.052],
        [0.409, 0.032],
        [0.399, 0.062],
        [0.376, 0.091],
        [0.324, 0.114],
        [0.25, 0.126],
        [0.16, 0.138],
        [0, 0.144],
      ],
      dark,
      print,
    );
    disc(0, -0.039, -0.13, 0.304, 0.017, '#111113');
    disc(0, -0.039, -0.145, 0.244, 0.009, '#2b2b2e');
    pins(
      [
        [-0.031, 0.352, 0],
        [-0.023, 0.411, 0],
        [0, 0.443, 0],
        [0.023, 0.411, 0],
        [0.031, 0.352, 0],
      ],
      0.016,
      dark,
    );
    for (const x of [-0.273, 0.273]) disc(x, -0.039, -0.133, 0.01, 0.006, metal);
    return kit(bleed(img), pieces, [0.04, -0.07]);
  }
  if (i === 29) {
    const navy = '#0c1e3b';
    for (let y = 435; y < 512; y++) for (let x = 0; x < 24; x++) img.d.set([13, 29, 55, 255], (y * w + x) * 4);
    const pts = [
      [0.142, -0.498],
      [0.175, -0.491],
      [0.198, -0.472],
      [0.207, -0.427],
      [0.209, -0.35],
      [0.187, -0.219],
      [0.16, -0.12],
      [0.149, -0.078],
      [0.155, -0.049],
      [0.148, -0.017],
      [0.157, 0.013],
      [0.167, 0.074],
      [0.201, 0.168],
      [0.219, 0.252],
      [0.219, 0.333],
      [0.206, 0.39],
      [0.187, 0.429],
      [0.151, 0.467],
      [0.106, 0.488],
      [0.061, 0.497],
      [0, 0.5],
    ];
    cylinder([0, 0, 0], pts, navy, print, turn(0), 0.74);
    cylinder(
      [0, 0, 0],
      [
        [0, -0.287],
        [0.144, -0.297],
        [0.152, -0.438],
        [0.142, -0.498],
      ],
      '#060e19',
      null,
      turn(0),
    );
    cylinder(
      [0, 0, 0],
      [
        [0.2, -0.446],
        [0.21, -0.418],
        [0.21, -0.409],
        [0.205, -0.406],
      ],
      navy,
      print,
      turn(0),
    );
    return kit(bleed(img, 24), pieces, [0.05, -0.045]);
  }
  if (i === 50) {
    const q = turn(-1.46);
    const pts = [
      [0.118, -0.955],
      [0.17, -0.946],
      [0.204, -0.887],
      [0.215, -0.837],
      [0.215, -0.755],
      [0.22, -0.706],
      [0.221, 0.696],
      [0.215, 0.735],
      [0.223, 0.778],
      [0.224, 0.86],
      [0.204, 0.927],
      [0.158, 0.957],
      [0.124, 0.957],
      [0.128, 0.901],
      [0.134, -0.91],
      [0.118, -0.955],
    ];
    cylinder([0, 0, 0], pts.slice(0, 13), '#161517', print, q, 0.86);
    cylinder([0, 0, 0], pts.slice(12), '#111013', null, q, 0.9);
    for (const x of [-0.81, 0.81])
      cylinder(
        [x, x * 0.111, 0],
        [
          [0.214, -0.065],
          [0.225, -0.058],
          [0.226, 0.051],
          [0.216, 0.062],
        ],
        '#100f12',
        print,
        q,
      );
    for (const piece of pieces) piece.pts = piece.pts.map(([r, y]) => [r * 1.82, y]);
    print.crop = [-33, 14, w + 28, h - 14];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) if (x < 94 || x > 570 || img.d[(y * w + x) * 4 + 3] < 230) img.d.set([20, 18, 21, 255], (y * w + x) * 4);
    return kit(bleed(img), pieces, [-0.02, 0.27]);
  }
  // Rounded square speaker in the photographed pose, with a separate bumper at each end.
  const q = [0.228, -0.262, -0.064, 0.9356];
  print.crop = [-5, 2, w + 5, 638];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (img.d[k + 3] < 230) img.d.set([20, 20, 22, 255], k);
    }
  box([0, 0, 0], [0.376, 0.862, 0.368], 0.072, '#19191b', print, q);
  for (const side of [-1, 1]) box([0, 0.373 * side, 0.195 * side], [0.396, 0.109, 0.388], 0.043, dark, print, q);
  pins(
    [
      [-0.148, 0.258, 0.208],
      [-0.161, 0.183, 0.193],
      [-0.167, 0.05, 0.12],
      [-0.17, -0.075, 0.073],
    ],
    0.009,
    '#d34311',
  );
  return kit(bleed(img, 28), pieces);
}

function fit(i, img) {
  if ([0, 12, 13, 14, 15, 16, 23, 37, 38, 39, 44, 45].includes(i)) return glove(i, img);
  if (necks[i]) return irons(i, img);
  if ((i >= 2 && i <= 10) || i === 41) return display(i, img);
  if ([31, 32, 33, 40, 46, 48, 49].includes(i)) return dozen(i, img);
  if (i === 43 || i === 47) return balls(i, img);
  return equipment(i, img);
}

const browser = await chromium.launch();
const page = await browser.newPage();
try {
  for (const [i, id] of ids.entries()) {
    if (only.length && !only.includes(String(i))) continue;
    const source = photo(i);
    const fitted = fit(i, source);
    if (!fitted) continue;
    const { img, angles, model } = fitted;
    const file = id + '.skin.webp';
    const data = await page.evaluate(
      async ([png, index]) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + png;
        await image.decode();
        const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
        const g = c.getContext('2d');
        g.drawImage(image, 0, 0);
        if ([0, 12, 13, 14, 15, 16, 23, 37, 38, 39, 44, 45].includes(index)) {
          const h = (c.height - 4) / 2,
            w = c.width;
          g.translate(0, h + 4);
          if (index === 0 || index === 37) {
            g.translate(w, h);
            g.rotate(Math.PI);
          }
          const dark = index === 13;
          const grad = g.createLinearGradient(0, 0, w, 0);
          for (const [t, a] of [
            [0, 201],
            [0.25, 229],
            [0.6, 241],
            [1, 212],
          ]) {
            const v = dark ? a - 193 : a;
            grad.addColorStop(t, 'rgb(' + v + ',' + v + ',' + (v + 1) + ')');
          }
          g.fillStyle = grad;
          g.fillRect(0, 0, w, h);
          g.lineWidth = 2;
          g.strokeStyle = dark ? '#101015' : '#c6c4c0';
          for (const y of [0.073, 0.09, 0.125, 0.147, 0.535, 0.55, 0.731, 0.743, 0.843, 0.855]) {
            g.beginPath();
            g.moveTo(0, h * y);
            g.quadraticCurveTo(w * 0.5, h * y + 19, w, h * y);
            g.stroke();
          }
          g.setLineDash([4, 3]);
          for (const t of [0.51, 0.759, 0.867]) {
            g.beginPath();
            g.moveTo(0, h * t);
            g.quadraticCurveTo(w * 0.5, h * t + 19, w, h * t);
            g.stroke();
          }
          g.beginPath();
          g.moveTo(w * 0.76, h * 0.28);
          g.bezierCurveTo(w * 0.45, h * 0.37, w * 0.59, h * 0.56, w * 0.77, h * 0.63);
          g.stroke();
        }
        if (index === 47) {
          g.fillStyle = '#e3e4e8';
          g.fillRect(0, 0, 512, 512);
          g.translate(121, 390);
          g.rotate(0.79);
          g.fillStyle = '#1b1e29';
          g.font = 'bold 16px Arial';
          g.textAlign = 'center';
          g.fillText('PRO V1 RCT', 0, 5);
          for (const x of [-103, 52]) g.fillRect(x, -2, 51, 4);
        }
        if (index === 4 || index === 5) {
          g.textAlign = 'center';
          g.fillStyle = 'white';
          g.font = 'italic bold 14px Arial';
          g.fillText('TOUR B', 360, 453);
          g.font = 'italic 900 52px Arial';
          g.fillText('X', 360, 495);
          if (index === 5) {
            g.fillStyle = '#b71623';
            g.fillRect(0, 28, 207, 52);
            g.fillStyle = 'white';
            g.font = 'italic bold 21px Arial';
            g.fillText('TIGER WOODS', 104, 61);
          }
        }
        return c.toDataURL('image/webp', 0.93).split(',')[1];
      },
      [encodePng(img).toString('base64'), i],
    );
    const item = {
      v: 1,
      id,
      title: titles[id],
      category: 'golf',
      flags: [],
      view: { box: [0, 0, source.w, source.h] },
      camera: { angles },
      skin: { file, width: img.w, height: img.h, projection: model.atlas ? 'unfolded' : 'front' },
      model,
    };
    const text = JSON.stringify(item, (_, v) => (typeof v === 'number' ? +v.toFixed(v === 1 / 24000 ? 10 : 6) : v));
    if (text.length > 15000) throw Error(id + ' too large');
    writeFileSync(target + file, Buffer.from(data, 'base64'));
    writeFileSync(target + id + '.json', text);
  }
} finally {
  await browser.close();
}
