/* global window, document, Image */
/**
 * Checks the 3D items (src/art/three) against their photos, headless, on a running dev server.
 *   node scripts/three-check.mjs outline <item> <photo.webp> [url]   prints how much of the two outlines overlaps
 *   node scripts/three-check.mjs sheet <item> <out.jpg> [url]        front, three-quarter, back, and open or spraying
 * Items: bottle, wallet, bag. The outlines are fitted by size and place only (no stretching).
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [mode, item, file, url = 'http://localhost:5290/3d'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1.5 });
page.on('pageerror', (e) => console.log('ERROR', e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ERR_|Failed to load|GPU stall/.test(m.text()) && console.log(m.text().slice(0, 600)));
await page.goto(url);
await page.waitForFunction(() => window.__three?.item);
await page.getByRole('group', { name: 'Item' }).getByRole('button', { name: item, exact: false }).click();
await page.waitForTimeout(900);

if (mode === 'outline') {
  const photo = `data:image/webp;base64,${readFileSync(file).toString('base64')}`;
  const r = await page.evaluate(async (photo) => {
    const load = async (src) => {
      const i = new Image();
      i.src = src;
      await i.decode();
      return i;
    };
    const P = await load(photo);
    const M = await load(window.__three.outline(P.naturalHeight));
    const pad = 20;
    const W = Math.max(P.width, M.width) + pad * 2;
    const H = P.height + pad * 2;
    const mask = (img, s, dx, dy, ch) => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');
      g.drawImage(img, (W - img.width * s) / 2 + dx, (H - img.height * s) / 2 + dy, img.width * s, img.height * s);
      const d = g.getImageData(0, 0, W, H).data;
      return Uint8Array.from({ length: W * H }, (_, i) => (d[i * 4 + ch] > 127 ? 1 : 0));
    };
    const a = mask(P, 1, 0, 0, 3);
    let best = [0];
    for (let s = 0.96; s <= 1.041; s += 0.01)
      for (let dx = -8; dx <= 8; dx += 2)
        for (let dy = -8; dy <= 8; dy += 2) {
          const b = mask(M, s, dx, dy, 0);
          let both = 0;
          let any = 0;
          for (let i = 0; i < a.length; i++) {
            both += a[i] & b[i];
            any += a[i] | b[i];
          }
          if (both / any > best[0]) best = [both / any, s, dx, dy];
        }
    return { overlap: best, model: [M.width, M.height], photo: [P.width, P.height] };
  }, photo);
  console.log(item, `overlap ${(r.overlap[0] * 100).toFixed(1)}%`, 'scale/dx/dy', r.overlap.slice(1).map((n) => +n.toFixed(2)).join(' '), 'model', r.model.join('x'), 'photo', r.photo.join('x'));
} else {
  const shots = [];
  const shot = async (yaw, pitch, before, wait = 700) => {
    await page.evaluate(([y, p]) => window.__three.face(y, p), [yaw, pitch]);
    await before?.();
    await page.waitForTimeout(wait);
    shots.push((await page.screenshot({ clip: { x: 0, y: 60, width: 390, height: 540 } })).toString('base64'));
  };
  const act = (id, down = true) => page.evaluate(([i, d]) => window.__three.act(i, d), [id, down]);
  await shot(0, 0.05);
  await shot(-0.7, 0.3);
  if (item === 'bottle') {
    await act('cap');
    await page.waitForTimeout(1600);
    await shot(0, 0.12, () => act('spray'), 650);
    await act('spray', false);
    await page.waitForTimeout(2500);
    await shot(-0.5, -0.5);
  } else {
    await shot(Math.PI + 0.35, 0.2);
    await act('open');
    await shot(item === 'bag' ? -0.35 : 0, item === 'bag' ? 0.8 : 0.15, undefined, 1800);
  }
  await page.setViewportSize({ width: 1560, height: 540 });
  await page.setContent(`<body style="margin:0;display:flex">${shots.map((s) => `<img style="width:390px;height:540px" src="data:image/png;base64,${s}">`).join('')}`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
  console.log('sheet', file);
}
await browser.close();
