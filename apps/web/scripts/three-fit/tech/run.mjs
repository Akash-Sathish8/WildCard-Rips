// From apps/web: node scripts/three-fit/tech/run.mjs [title or id substring ...]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { listItems } from '../lib/items.mjs';
import { solve, perspective } from './pose.mjs';
import { alphaMask, resize, decode } from '../lib/image.mjs';
import { apply, PAD } from '../lib/view.mjs';
import { compare } from '../lib/compare.mjs';
import { risks, verdict } from '../lib/verdict.mjs';
import { review } from './review.mjs';
import { fitTech, foreground } from '../lib/tech.mjs';

process.env.PATH += ':' + new URL('.', import.meta.url).pathname;
if (!process.env.THREE_CATALOG) throw Error('Set THREE_CATALOG to the local file');
readFileSync(process.env.THREE_CATALOG);
const roundThree = process.argv.includes('--round3');
const bench = process.argv.includes('--bench') || roundThree;
const args = process.argv.slice(2).filter(a => a !== '--bench' && a !== '--round3');
const reviewFamilies = /ipad|homepod|beats-pill|smart-glasses|headphones|magic-mouse|magic-trackpad|fitbit|watch-ultra|blink-|lg-indoor/;
if (roundThree && args.length) throw Error('Use --round3 alone to refresh the reviewed set');
const list = (await listItems(['tech'])).filter(i => roundThree ? reviewFamilies.test(i.id) : !args.length || args.some(s => i.id.includes(s)));
const out = '../../out';
const dir = 'three-items-tech';
const previous = roundThree ? JSON.parse(readFileSync(out + '/_scores.json', 'utf8')) : [];
if (roundThree) {
  const accepted = new Set(JSON.parse(readFileSync(out + '/passes-round2.json', 'utf8')).map(i => i.id));
  if (previous.length !== 66 || accepted.size !== 21 || list.length !== 21 || list.some(i => accepted.has(i.id))) throw Error('Unexpected catalog or overlap with accepted items');
}
for (const d of [dir, out + '/side', out + '/open']) mkdirSync(d, { recursive: true });
// The Vite adapter adds only family dispatch and the fitted viewpoint.
// Keep batch mask generation, faults, compare, risks and verdict intact.
const server = await createServer({
  configFile: false, publicDir: false, cacheDir: out + '/vite',
  server: { host: '127.0.0.1', port: Number(process.env.WEB_PORT), strictPort: true, hmr: false, watch: null },
  plugins: [{
    name: 'tech-batch', enforce: 'pre', transform(src, id) {
      if (id.endsWith('/generators/batch.ts')) return src.replace("from './index'", "from './tech/index'").replace('const w = Math.max(40', 'let w = Math.max(40').replace('lens.updateMatrixWorld();', `
        lens.updateMatrixWorld();
        if(alone && globalThis.poseCamera?.distance) w=globalThis.perspective(item.group,lens,globalThis.poseCamera);
        else if(!alone)lens.fov=.8;
      `).replace('const a = snap(0, 0, true);', `
        globalThis.poseCamera=item.camera; lens.fov=.8;
        if(item.camera) globalThis.angles = globalThis.solve(stage.item.group,item.camera,globalThis.target);
        const a = snap(0, 0, true);
        if(item.camera) stage.item.group.rotation.set(0,0,0);
      `) + '\nexport { THREE };';
    }
  }]
});
await server.listen();
let browser;
try {
  browser = await chromium.launch(process.env.TECH_GPU ? { channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--disable-software-rasterizer'] } : { args: ['--single-process', '--no-zygote', '--disable-gpu', '--use-angle=swiftshader'] });
} catch (error) { await server.close(); throw error; }
const results = [];
const url = server.resolvedUrls.local[0];
const save = (path, obj) => writeFileSync(path, JSON.stringify(obj));
try {
  const page = await browser.newPage({ viewport: { width: 400, height: 800 } });
  page.on('pageerror', e => console.error(e));
  page.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0, 500)); });
  await page.route('**/blank.html', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
  let candidate;
  await page.route('**/three-items/*.json', r => r.fulfill({ json: candidate }));
  await page.goto(url + 'blank.html');
  await page.evaluate(async () => {
    globalThis.batch = await import('/src/art/three/generators/batch.ts');
    globalThis.three = globalThis.batch.THREE;
  });
  const gpu = await page.evaluate(() => {
    const gl = globalThis.batch.stage.renderer.getContext();
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
  console.log(gpu);
  if (process.env.TECH_GPU && /swiftshader|software|llvmpipe/i.test(gpu)) throw Error('Hardware renderer required');
  await page.evaluate('globalThis.perspective = ' + perspective.toString());
  await page.evaluate('globalThis.solve = ' + solve.toString());
  for (const item of list) {
    const { id, title } = item;
    const source = decode(item.photo);
    const original = foreground(item, source);
    const fit = fitTech(item, original);
    const file = dir + '/' + id + '.json';
    if (Buffer.byteLength(JSON.stringify(fit)) > 14900) throw Error(id + ' over budget');
    candidate = fit;
    const line = { id, title, gpu, selection: fit.selection, kind: fit.kind, verdict: 'photo', reason: fit.photo };
    if (fit.model) {
      if (fit.camera) {
        const target = apply(original, fit.view);
        const reduced = resize(target, Math.round(128 * target.w / target.h), 128);
        await page.evaluate(m => { globalThis.target = m; }, { w: reduced.w, h: reduced.h, d: Array.from(alphaMask(reduced)) });
      }
      const { front, side, open, ...data } = await page.evaluate(review, { id, bench });
      if (fit.camera) fit.camera.angles = line.angles = await page.evaluate(() => globalThis.angles);
      if (!front) throw Error(JSON.stringify(data));
      for (const [f, b64] of [[id + '.png', front], ['side/' + id + '.webp', side], ['open/' + id + '.webp', open]]) writeFileSync(out + '/' + f, Buffer.from(b64, 'base64'));
      const score = compare(apply(original, fit.view, PAD), decode(out + '/' + id + '.png'));
      const risk = [...risks(fit, score, true), ...data.faults];
      Object.assign(line, data, score, { risk, verdict: verdict(score, risk) });
      if (line.verdict !== 'pass') {
        const failures = [...risk];
        if (score.outline < 0.97) failures.push('outline');
        if (score.color > 9) failures.push('colour');
        if (score.label !== null && score.label < 0.65) failures.push('marks');
        fit.photo = line.reason = failures.join(', ') || line.verdict;
      }
      console.log(id, line.verdict, score.outline, score.color, score.label, score.missed, risk, line.frameMs ?? "");
    }
    if (Buffer.byteLength(JSON.stringify(fit)) > 15000) throw Error(id + ' final JSON over budget');
    save(file, fit);
    results.push(line);
  }
  await page.evaluate(() => globalThis.batch.stage.dispose());
  if (roundThree) {
    const updates = new Map(results.map(r => [r.id, r]));
    results.splice(0, results.length, ...previous.map(row => updates.get(row.id) ?? row));
  }
  save(out + (args.length ? '/trial.json' : '/_scores.json'), results);
  if (!args.length) save(out + '/_passes.json', results.filter(r => r.verdict === 'pass').map(({ id, title, kind }) => ({ id, title, kind, category: 'tech' })));
  console.log(results.filter(r => r.verdict === 'pass').length, 'passes of', results.length);
} finally { await browser.close(); await server.close(); }
