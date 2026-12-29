/* global window */
import { writeFileSync } from 'node:fs';
import { out } from './io.mjs';

/** Include stage shadow passes. Measure both submission and frame completion.
 * Read back one pixel so the software GPU cannot queue up unbounded work. */
export async function bench(page, jobs) {
  const results = [];
  for (const j of jobs) {
    const measure = await page.evaluate(async (id) => {
      const { stage } = window.batch;
      const { generatorFor } = await import('/src/art/three/generators/tubes/index.ts');
      stage.show(generatorFor(await (await window.fetch('/three-items/' + id + '.json')).json()));
      stage.face(-.32, .18);
      stage.renderer.setPixelRatio(1);
      stage.renderer.setSize(390, 780, false);
      const gl = stage.renderer.getContext();
      const gpu = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
      const pixel = new Uint8Array(4);
      const samples = [];
      const item = stage.item;
      for (let i = 0; i < 10; i++) {
        const start = performance.now();
        item.group.rotation.y = i * .025;
        item.sync();
        stage.draw();
        const submitted = performance.now();
        gl.readPixels(195, 390, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        if (i >= 2)
          samples.push([submitted - start, performance.now() - start]);
      }
      stage.face(0,0);
      item.group.rotation.y=0;
      item.sync();
      return { gpu, samples, initial: item.state() };
    }, j.id);
    if (process.env.THREE_CHROME_GPU === '1' && /SwiftShader|llvmpipe|software/i.test(measure.gpu))
      throw Error('Hardware acceleration unavailable on ' + measure.gpu);
    await page.waitForFunction(() => window.batch.stage.state().idle);
    const frames = await page.evaluate(() => window.batch.stage.frames);
    await page.waitForTimeout(180);
    const idle = await page.evaluate(n => window.batch.stage.frames === n, frames);
    const clicks = [];
    async function tap(base = false) {
      const point = await page.evaluate(base => {
        const {stage} = window.batch;
        const cap = stage.where('cap');
        if(!base && cap) return cap;
        const item = stage.item;
        const position = item.group.position.clone().set(0, item.frame.height * (base ? .2 : .8), 0);
        return stage.client(item.group.localToWorld(position));
      }, base);
      await page.mouse.click(...point);
      await page.waitForFunction(() => window.batch.stage.state().idle);
      clicks.push(await page.evaluate(() => window.batch.stage.item.state()));
    }
    await tap();
    if (measure.initial.open) await tap();
    if (measure.initial.twist) await tap(true);
    results.push({ id: j.id, ...measure, idle, clicks });
    console.log(j.i, idle, clicks.map(s => [s.open, s.twist]));
  }
  const file = process.env.THREE_CHROME_GPU === '1' ? 'bench-gpu.json' : 'bench.json';
  writeFileSync(out + file, JSON.stringify(results, null, 2));
}
