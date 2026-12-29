/* global window */
import { bench } from './bench.mjs';
import { createServer } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { browser, out, read } from './io.mjs';
import { PHOTOS } from '../lib/items.mjs';
import { apply, PAD } from '../lib/view.mjs';
import { compare } from '../lib/compare.mjs';
import { risks, verdict } from '../lib/verdict.mjs';
const jobs = JSON.parse(readFileSync(out + 'jobs.json'));
const built = jobs.filter(j => j.build);
// The shared registry and assets belong to another worker. Route only the development
// batch's import here. Its camera, masks, fault checks and score functions run unchanged.
const server = await createServer({ configFile: false, server: { port: +process.env.WEB_PORT, strictPort: true, host: '127.0.0.1', hmr: false, watch: null },
  optimizeDeps: { include: ['three', 'cannon-es'] },
  plugins: [{ name: 'tube-preview', enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/generators/batch.ts'))
          return code.replace("from './index'", "from './tubes/index'");
      },
      configureServer(s) {
        s.middlewares.use('/three-items/', (req, res, next) => {
          const id = req.url.slice(1, -5);
          if (!built.some(j => j.id === id))
            return next();
          res.setHeader('Content-Type', 'application/json');
          res.end(readFileSync(out + id + '.json'));
        });
        s.middlewares.use('/blank.html', (_req, res) => res.setHeader('Content-Type', 'text/html').end('<!doctype html>'));
      }
    }]
});
let b;
try {
  b = await browser();
  await server.listen();
  const p = await b.newPage({ viewport: { width: 390, height: 780 } });
  p.on('pageerror', e => console.error(e));
  p.on('console', m => { if (m.type() === 'error')
    console.error(m.text().slice(0, 650)); });
  await p.goto('http://127.0.0.1:' + process.env.WEB_PORT + '/blank.html');
  await p.evaluate(async () => {
    const batch = window.batch = await import('/src/art/three/generators/batch.ts');
    // The development batch requests an open shot via its first action. Simulate real
    // taps for that shot without exposing any controls on the product itself.
    const show = batch.stage.show.bind(batch.stage);
    batch.stage.show = make => show(host => {
      const item = make(host);
      item.actions = () => [{ id: 'tap' }];
      item.act = () => {
        const tap = name => item.grab({ object: item.group.getObjectByName(name) })?.end(true);
        if (item.state().open) tap(item.group.getObjectByName('cap') ? 'cap' : 'body');
        else { tap('cap'); tap('body'); }
      };
      return item;
    });
  });
  if (process.argv[2] === '--bench') {
    const ids = process.argv.slice(3).map(Number);
    await bench(p, built.filter(j => ids.includes(j.i)));
  }
  else {
    for (const j of built) {
      if(process.argv[2]==='--open' && !JSON.parse(readFileSync(out+j.id+'.json')).open) continue;
      const got = await p.evaluate(id => window.batch.render(id), j.id);
      const { front, side, open, ...stats } = got;
      if (!front)
        throw Error(JSON.stringify(got));
      for (const [file, buf] of [['.png', front], ['-side.webp', side], ['-open.webp', open]])
        writeFileSync(out + j.id + file, Buffer.from(buf, 'base64'));
      const item = JSON.parse(readFileSync(out + j.id + '.json'));
      const s = compare(apply(read(PHOTOS + j.id + '.webp'), item.view, PAD), read(out + j.id + '.png'));
      const risk = risks(item, s, true);
      Object.assign(j, stats, s, { risk, verdict: verdict(s, risk) });
      console.log(j.i, j.kind, j.verdict, j.outline, j.color, j.label, risk.join(','), j.faults.join(','), j.triangles);
    }
    writeFileSync(out + '_scores.json', JSON.stringify(jobs, null, 2));
    console.log(built.filter(j => j.verdict === 'pass' && !j.faults.length).length, 'of', built.length);
  }
}
finally {
  await b?.close();
  await server.close();
}
