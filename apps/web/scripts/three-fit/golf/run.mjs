/* global window */
import { withCamera } from './camera.mjs';
import { launch } from "./browser.mjs";
import { createServer } from 'vite';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pool } from '../lib/pool.mjs';
import { isMainThread, parentPort } from 'node:worker_threads';
import { compare } from '../lib/compare.mjs';
import { decode } from '../lib/image.mjs';
import { PHOTOS } from '../lib/items.mjs';
import { apply, PAD } from '../lib/view.mjs';
import { risks, verdict } from '../lib/verdict.mjs';

const out = '../../out/';
const dir = 'three-items-golf/';
process.env.PATH += ':' + new URL('.', import.meta.url).pathname;
if (!isMainThread) {
  parentPort.on('message', ({ item, report }) => {
    const { id, kind, title } = item;
    const row = { id, kind, title, verdict: 'photo', risk: item.flags };
    if (report?.front) {
      const photo = apply(decode(PHOTOS + id + '.webp'), item.view, PAD);
      const score = compare(photo, decode(out + id + '.png'));
      const risk = risks(item, score, true).concat(report.faults);
      Object.assign(row, score, { risk, verdict: verdict(score, risk), ms: report.ms, frame: report.frame, triangles: report.triangles });
    } else if (report) row.risk = report.faults;
    parentPort.postMessage(row);
  });
} else {
  const items = readdirSync(dir).filter(f => f.startsWith('golf-') && f.endsWith('.json')).map(f => JSON.parse(readFileSync(dir + f)));
  const candidates = items.filter(i => i.model && !i.flags.length && (!process.argv.includes("--eligible") || i.symmetry >= 0.95));
  const indices = process.argv.slice(2).filter(arg => !arg.startsWith('--')).map(Number);
  const ids = candidates.filter(i => !indices.length || indices.includes(items.indexOf(i))).map(i => i.id);
  if (!existsSync(process.env.THREE_CATALOG)) throw Error('Set THREE_CATALOG');
  mkdirSync(out + 'side', { recursive: true });
  mkdirSync(out + 'open', { recursive: true });
  const port = Number(process.env.WEB_PORT);
  const server = await createServer({
    configFile: false, cacheDir: '../../out/vite', server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
    plugins: [{
      name: 'golf-batch', enforce: 'pre',
      transform(code, id) {
        // Reuse the shared batch checks without changing the app registry or item directory.
        if (id.endsWith('/generators/batch.ts')) return withCamera(code);
      }
    }]
  });
  const browser = await launch();
  try {
    await server.listen();
    const page = await browser.newPage({ viewport: { width: 400, height: 800 } });
    page.on('pageerror', e => console.error(e));
    page.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0, 500)); });
    await page.goto('http://127.0.0.1:' + port + '/scripts/three-fit/golf/blank.html' + (process.argv.includes('--timing') ? '?timing' : ''));
    await page.evaluate(async () => { window.batch = await import('/src/art/three/generators/batch.ts'); });
    const reports = new Map();
    for (const id of ids) {
      const { front, side, other, open, ...rest } = await page.evaluate(async id => {
        const { render, stage } = window.batch;
        const r = await render(id);
        if (r.front && new URLSearchParams(window.location.search).has('timing')) {
          const first = stage.item.actions()[0];
          if (first) stage.item.act(first.id, true);
          stage.resize();
          const draw = i => { stage.face(i * 0.03, 0.1); stage.item.sync(); stage.place(); stage.draw(); };
          const gl = stage.renderer.getContext();
          const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
          for (let i = 0; i < 4; i++) draw(i);
          sync();
          const start = performance.now();
          for (let i = 0; i < 16; i++) draw(i);
          sync();
          r.frame = (performance.now() - start) / 16;
        }
        return r;
      }, id);
      if (front) for (const [file, data] of [[id + '.png', front], ['side/' + id + '.webp', side], ['side/' + id + '-other.webp', other], ['open/' + id + '.webp', open]]) writeFileSync(out + file, Buffer.from(data, 'base64'));
      reports.set(id, { ...rest, front: !!front });
      console.log(id, rest.faults, rest.frame ?? '');
    }
    await page.evaluate(() => window.batch.stage.dispose());
    const scores = await pool(new URL(import.meta.url), items.map(item => ({ item, report: reports.get(item.id) })));
    writeFileSync(out + 'scores.json', JSON.stringify(scores, null, 2));
    console.table(scores.filter(s => reports.has(s.id)).map(({ id, outline, color, label, missed, verdict, risk }) => ({ id, outline, color, label, missed, verdict, risk: risk.join(',') })));
    console.log(scores.filter(s => s.verdict === 'pass').length, 'pass');
  } finally { await browser.close(); await server.close(); }
}
