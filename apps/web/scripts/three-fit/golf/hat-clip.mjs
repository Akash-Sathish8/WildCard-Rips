/* global document, Path2D */
// Team Effort T0234317. Run from apps/web with node scripts/three-fit/golf/hat-clip.mjs.
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const id = 'golf-team-effort-kansas-city-chiefs-hat-clip-ball-marker';
const title = 'Team Effort Kansas City Chiefs Hat Clip & Ball Marker';
const pieces = [];
const nickel = '#aaa998';
const clip = [-0.252, -0.268, 0];
const t = 0.265;
const near = (d, z) => [clip[0] - Math.sin(t) * d, clip[1] + Math.cos(t) * d, z];
function disc(at, pts, color, metal, rect, angle = 0) {
  const s = Math.sin(angle / 2) * Math.SQRT1_2,
    c = Math.cos(angle / 2) * Math.SQRT1_2;
  pieces.push({ t: 'lathe', at, q: [c, s, s, c], pts, color, metal, rough: 0.28, seg: 96, faces: rect && { py: rect } });
}

// Rolled rims enclosing two slightly domed enamel faces.
for (const [i, at] of [
  [0, [-0.165, 0.3, 0.025]],
  [1, [0.258, 0.061, 0.052]],
]) {
  disc(
    at,
    [
      [0, -0.014],
      [0.185, -0.014],
      [0.193, -0.012],
      [0.196, -0.008],
      [0.196, 0.01],
      [0.193, 0.014],
      [0.189, 0.014],
      [0.189, 0.01],
      [0, 0.01],
    ],
    '#cbc7ba',
    0.84,
  );
  disc(
    at,
    [
      [0, 0.009],
      [0.19, 0.009],
      [0.19, 0.012],
      [0.185, 0.016],
      [0.16, 0.018],
      [0.11, 0.019],
      [0, 0.02],
    ],
    i ? '#c90018' : '#ffba00',
    0.07,
    [512 * i, 0, 512 * i + 512, 512],
  );
}
// The sprung tongue wraps around the back of the magnet holder.
pieces.push({
  t: 'band',
  at: clip,
  q: [0, 0, Math.sin(t / 2), Math.cos(t / 2)],
  color: nickel,
  metal: 0.76,
  rough: 0.32,
  deep: 0.019,
  line: [
    [0.14, -0.018],
    [0.238, -0.018],
    [0.254, -0.024],
    [0.26, -0.044],
    [0.259, -0.068],
    [0.244, -0.082],
    [0.15, -0.084],
    [-0.035, -0.048],
    [-0.104, -0.045],
    [-0.178, -0.081],
    [-0.207, -0.082],
    [-0.215, -0.082],
  ],
  w: [0.078, 0.083, 0.083, 0.083, 0.083, 0.083, 0.084, 0.084, 0.085, 0.085, 0.078, 0.057],
});
disc(
  clip,
  [
    [0, -0.018],
    [0.192, -0.018],
    [0.199, -0.015],
    [0.202, -0.008],
    [0.202, 0.019],
    [0.199, 0.024],
    [0.194, 0.026],
    [0.19, 0.025],
    [0.188, 0.021],
    [0.188, 0.014],
    [0, 0.014],
  ],
  nickel,
  0.78,
);
disc(
  clip,
  [
    [0, 0.013],
    [0.186, 0.013],
    [0.186, 0.016],
    [0.183, 0.019],
    [0, 0.019],
  ],
  nickel,
  0.34,
  [0, 512, 512, 1024],
  t,
);
disc(
  near(-0.096, 0.02),
  [
    [0, -0.002],
    [0.057, -0.002],
    [0.057, 0.001],
    [0.054, 0.004],
    [0.052, 0.004],
    [0.052, 0.002],
    [0, 0.002],
  ],
  '#cbc7be',
  0.8,
);
disc(
  near(-0.096, 0.022),
  [
    [0, -0.001],
    [0.052, -0.001],
    [0.052, 0.002],
    [0.051, 0.003],
    [0, 0.003],
  ],
  '#625f57',
  0.77,
);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const data = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 });
    const g = canvas.getContext('2d');
    g.lineJoin = 'round';
    const arrow = new Path2D(
      'M72 191 Q68 175 88 185 L105 179 L122 184 Q138 187 124 152 Q111 124 137 132 L179 132 L197 140 L229 141 L267 154 L286 155 L317 170 L335 173 L365 191 L384 196 L400 213 L422 224 L433 237 L457 255 L445 269 L410 287 L398 302 L369 313 L346 329 L324 334 L310 343 L267 356 L246 366 L222 369 L203 376 L163 376 L125 380 Q116 378 123 354 L131 329 Q136 317 116 322 L99 321 L74 327 L75 298 Q60 264 74 232 Q81 219 72 191Z',
    );
    const k = new Path2D(
      'M158 191 H210 V203 H202 V232 L257 200 V190 H306 V202 H286 L266 216 L300 258 H310 V273 H257 V260 H265 L237 236 L202 254 V261 H211 V274 H158 V262 H166 V203 H158Z',
    );
    const c = new Path2D(
      'M226 257 C239 217 301 207 345 225 L349 219 H366 V257 H350 C333 226 268 228 258 260 C252 299 329 311 350 275 H367 C349 331 209 338 226 257Z',
    );
    for (const i of [0, 1]) {
      g.save();
      g.translate(i * 512, 0);
      const enamel = g.createRadialGradient(221, 169, 65, 256, 256, 258);
      enamel.addColorStop(0, i ? '#df0927' : '#ffc20b');
      enamel.addColorStop(0.91, i ? '#cb0018' : '#ffb800');
      enamel.addColorStop(1, i ? '#9e0011' : '#ee9800');
      g.fillStyle = enamel;
      g.fillRect(0, 0, 512, 512);
      g.lineWidth = 22;
      g.strokeStyle = '#e1d8c9';
      g.stroke(arrow);
      g.lineWidth = 11;
      g.strokeStyle = '#181316';
      g.fillStyle = '#f1f0ed';
      g.fill(arrow);
      g.stroke(arrow);
      g.lineWidth = 8;
      g.fillStyle = '#c60024';
      for (const shape of [c, k]) {
        g.stroke(shape);
        g.fill(shape);
      }
      g.restore();
    }
    g.translate(256, 768);
    const satin = g.createLinearGradient(-156, -205, 156, 205);
    satin.addColorStop(0, '#b8b7a7');
    satin.addColorStop(0.64, '#969586');
    satin.addColorStop(1, '#b3b2a5');
    g.fillStyle = satin;
    g.fillRect(-256, -256, 512, 512);
    g.font = 'bold 22px Arial';
    g.textAlign = 'center';
    g.letterSpacing = '5px';
    const stamp = new Path2D(
      'M-90 -160 Q-57 -153 -28 -118 L-31 -110 Q-58 -142 -90 -132Z M-20 -70 Q-22 -152 95 -91 C45 -108 7 -103 -20 -70Z M-92 -70 Q-44 -56 10 -82 Q4 -15 -92 -70Z M24 -61 L90 -34 L85 -51Z M48 -75 L87 -59 L86 -71Z',
    );
    for (const [dy, color] of [
      [-2, '#e8e6d8'],
      [2, '#403f39'],
      [0, '#77766b'],
    ]) {
      g.save();
      g.translate(0, dy);
      g.fillStyle = color;
      g.fill(stamp);
      g.scale(1.4, 1);
      g.fillText('TEAM EFFORT®', 0, 7);
      g.restore();
    }
    return canvas.toDataURL('image/webp', 0.96).split(',')[1];
  });
  const item = {
    v: 1,
    id,
    title,
    category: 'golf',
    flags: [],
    view: { box: [0, 0, 800, 800] },
    camera: { angles: [0.105, -0.135] },
    skin: { file: id + '.skin.webp', width: 1024, height: 1024, projection: 'front' },
    model: { shape: 'kit', kit: { camera: { eye: [0, 0, 50], q: [0, 0, 0, 1], f: 51200, size: [1024, 1024], c: [512, 512] }, pieces } },
  };
  writeFileSync('three-items-golf/' + item.skin.file, Buffer.from(data, 'base64'));
  writeFileSync(
    'three-items-golf/' + id + '.json',
    JSON.stringify(item, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v)),
  );
} finally {
  await browser.close();
}
