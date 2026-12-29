/* global window */
import { readFileSync, writeFileSync } from 'node:fs';
import { quantile } from '../lib/image.mjs';
import { withStage } from './webgl.mjs';

const jobs = JSON.parse(readFileSync('../../out/decisions.json')).filter(s => s.review === 'pass');
const results = [];
await withStage(async (page, gpu) => {
  for (const job of jobs) {
    const part = job.kind === 'jar' ? 'cap' : 'enamel';
    await page.evaluate(async id => {
      const { stage } = window.batch;
      const { generatorFor } = await import('/src/art/three/generators/cases/index.ts');
      const item = await (await window.fetch('/three-items-cases/' + id + '.json')).json();
      stage.show(generatorFor(item));
      stage.resize();
      stage.face(0, 0);
    }, job.id);
    const idle = () => page.waitForFunction(() => window.batch.stage.state().idle);
    await idle();
    const xy = await page.evaluate(name => window.batch.stage.where(name), part);
    await page.touchscreen.tap(...xy);
    await idle();
    const opened = await page.evaluate(() => window.batch.stage.state());
    if (!opened.open) throw Error('Tap failed for ' + job.title);
    await page.waitForTimeout(180);
    const sleeping = await page.evaluate(n => window.batch.stage.frames === n, opened.frames);
    if (!sleeping) throw Error('Still drawing at rest for ' + job.title);
    const tapCover = async () => {
      const location = await page.evaluate(name => window.batch.stage.where(name), part);
      await page.touchscreen.tap(...location);
      await idle();
      return page.evaluate(() => window.batch.stage.state());
    };
    const stop = job.kind === 'jar' ? opened : await tapCover();
    if (stop.travel !== 1) throw Error('Stop unreachable for ' + job.title);
    const closed = await tapCover();
    if (closed.travel !== 0) throw Error('Did not close ' + job.title);
    await tapCover();
    const { frames, deviceMs } = await page.evaluate(async () => {
      const { stage } = window.batch;
      const gl = stage.renderer.getContext();
      stage.renderer.setPixelRatio(1);
      stage.renderer.setSize(390, 780, false);
      const pixel = new Uint8Array(4);
      const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const queries = [];
      const samples = [];
      for (let i = 0; i < 11; i++) {
        const query = timer && i >= 3 ? gl.createQuery() : null;
        if (query) {
          queries.push(query);
          gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        }
        const start = performance.now();
        stage.face(-i * .04, .13);
        stage.item.sync();
        stage.place();
        stage.draw();
        const submitted = performance.now();
        if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
        gl.readPixels(195, 390, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        if (i >= 3) samples.push([submitted - start, performance.now() - start]);
      }
      // Chrome only exposes query results after an event loop turn.
      const deviceMs = [];
      if (timer) {
        for (let i = 0; i < 10 && !queries.every(q => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)); i++)
          await new Promise(resolve => window.setTimeout(resolve, 10));
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT))
          for (const q of queries)
            if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) deviceMs.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        for (const q of queries) gl.deleteQuery(q);
      }
      return { frames: samples, deviceMs };
    });
    results.push({ id: job.id, gpu, opened, stop, closed, sleeping, frames, deviceMs });
    console.log(job.n, sleeping, opened.travel);
  }
});
writeFileSync('../../out/timings.json', JSON.stringify(results, null, 2));
for (const i of [0, 1]) console.log(i ? 'complete' : 'submit', ...[.5, .9].map(q => quantile(results.flatMap(r => r.frames.map(f => f[i])), q)));

const device = results.flatMap(r => r.deviceMs);
console.log('WebGL timer', device.length ? quantile(device, .5) : 'unavailable');
