import { spawn, type ChildProcess } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { cheapPhone, serveBuilt, type BuiltSite } from './support/built';
let site: BuiltSite;
test.describe.configure({ mode: 'default' });
test.beforeAll(async () => { site = await serveBuilt('zz'); });
test.afterAll(() => site?.close());
const HOG: Record<string, string> = {
  quiet: '',
  scalar: 'let s=0;for(let i=0;;i++)s+=Math.sqrt(i)',
  memory: 'const a=Buffer.alloc(96e6,1),b=Buffer.alloc(96e6);for(;;)a.copy(b)',
  thrash: 'const a=new Uint32Array(5e7);let i=1;for(;;){i=(i*1103515245+12345)>>>0;a[i%5e7]+=i}',
};
const sqrt = () => { let s = 0; for (let i = 0; i < 3e8; i++) s += Math.sqrt(i); return s; };
/** 60 frames of 2D painting, two layers put together. */
const paint = ([N, GL]: [number, boolean]) => new Promise<void>((done) => {
  document.documentElement.style.background = '#000';
  const layers = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = 780; c.height = 1688; c.style.cssText = 'position:fixed;inset:0;width:390px;height:844px;will-change:transform'; document.documentElement.append(c); return c; });
  const soft = document.createElement('canvas'); soft.width = soft.height = 256;
  const sx = soft.getContext('2d')!; const g = sx.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, '#fff'); g.addColorStop(1, '#fff0'); sx.fillStyle = g; sx.fillRect(0, 0, 256, 256);
  const glc = document.createElement('canvas'); glc.width = 390; glc.height = 844; glc.style.cssText = 'position:fixed;inset:0;width:390px;height:844px;mix-blend-mode:screen'; if (GL) { document.documentElement.append(glc); layers.push(glc); }
  const gl = glc.getContext('webgl2')!; const pr = gl.createProgram()!;
  for (const [t, src] of [[gl.VERTEX_SHADER, `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`], [gl.FRAGMENT_SHADER, `#version 300 es
precision highp float; uniform float t; out vec4 c; void main(){ vec2 u = gl_FragCoord.xy/390.; float v = 0.; for (int i=0;i<3;i++){ v += sin(u.x*float(i+3)+t)*cos(u.y*float(i+5)-t); u = u*1.3 + v*.05; } c = vec4(vec3(v*.1),.5); }`]] as const) { const sh = gl.createShader(t)!; gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(pr, sh); }
  gl.linkProgram(pr); gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = gl.getUniformLocation(pr, 't');
  let n = 0;
  const tick = () => {
    if (n++ >= N) { layers.forEach((c) => c.remove()); return done(); }
    if (GL) gl.uniform1f(at, n / 20), gl.drawArrays(gl.TRIANGLES, 0, 3);
    layers.slice(0, 2).forEach((c, k) => {
      const x = c.getContext('2d')!; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, 780, 1688);
      if (k === 0) { const r = x.createRadialGradient(390, 700, 0, 390, 700, 700); r.addColorStop(0, '#465'); r.addColorStop(1, '#0000'); x.fillStyle = r; x.fillRect(0, 300, 780, 800); }
      x.globalCompositeOperation = 'lighter'; x.globalAlpha = 0.3;
      for (let i = 0; i < 6; i++) x.drawImage(soft, 100 + 40 * i + n, 400 + 60 * i, 300, 300);
      x.globalAlpha = 1; c.style.transform = `translateY(${n % 3}px)`;
    });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
for (const load of (process.env.LOADS ?? 'quiet,scalar,memory').split(',')) for (const go of [1, 2]) test(`${load} ${go}`, async ({ page, context, browser }) => {
  const hogs: ChildProcess[] = HOG[load] ? Array.from({ length: Number(process.env.HOGS ?? 4) }).map(() => spawn(process.execPath, ['-e', HOG[load]!], { stdio: 'ignore' })) : [];
  try {
    const cdp0 = await browser.newBrowserCDPSession();
    const total = async () => { const out = { gpu: 0, page: 0, rest: 0 }; for (const p of (await cdp0.send('SystemInfo.getProcessInfo')).processInfo as { type: string; cpuTime: number }[]) out[p.type === 'GPU' ? 'gpu' : p.type === 'renderer' ? 'page' : 'rest'] += p.cpuTime * 1000; return out; };
    const cost = async (f: () => Promise<unknown>) => { const a = await total(); await f(); const b = await total(); return { gpu: b.gpu - a.gpu, page: b.page - a.page, all: b.gpu + b.page + b.rest - a.gpu - a.page - a.rest }; };
    const user = createUser({ tag: 'zzf' }); await deposit(user, 100); await signIn(context, user);
    await page.addInitScript(() => { const w = window as any; w.frames = 0; const t = () => { w.frames++; requestAnimationFrame(t); }; requestAnimationFrame(t); });
    const cdp = await cheapPhone(page, { cpu: 1, network: false });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    const yard = async () => { await page.goto(`${site.url}/favicon.svg`).catch(() => {}); await page.goto('about:blank'); const s = await cost(() => page.evaluate(sqrt)); await page.evaluate(paint, [15, true] as [number, boolean]); const p = await cost(() => page.evaluate(paint, [60, false] as [number, boolean])); const q = await cost(() => page.evaluate(paint, [60, true] as [number, boolean])); return { s: s.all, p: p.all / 60, q: q.all / 60, qg: q.gpu / 60 }; };
    const y0 = await yard();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.goto(`${site.url}/packs/daily-wear`);
    const offer = page.getByRole('button', { name: /^Sell back \$/ });
    await page.getByRole('button', { name: 'Rip pack', exact: true }).click(); await expect(offer).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: /^Keep/ }).click();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    let frames = 0; const from = Date.now();
    const o = await cost(async () => { await page.evaluate(() => ((window as any).frames = 0)); await page.getByRole('button', { name: /^Rip another ·/ }).click(); await expect(offer).toBeVisible({ timeout: 60_000 }); frames = await page.evaluate(() => (window as any).frames); });
    const fps = frames / ((Date.now() - from) / 1000);
    const y1 = await yard();
    const f = o.all / frames;
    const mean = (k: 'p' | 'q') => (y0[k] + y1[k]) / 2;
    console.log(`MEASURE ${process.env.HEAVY ?? 'as-is'} ${load} fps ${fps.toFixed(0)} frame ${f.toFixed(1)} gpu ${(o.gpu / frames).toFixed(1)} | sqrt ${y0.s.toFixed(0)} ${y1.s.toFixed(0)} old ${((f * 500) / Math.min(y0.s, y1.s)).toFixed(1)} | A ${y0.p.toFixed(1)} ${y1.p.toFixed(1)} ratio ${(f / mean('p')).toFixed(2)} | B ${y0.q.toFixed(1)} ${y1.q.toFixed(1)} gpu ${y1.qg.toFixed(1)} ratio ${(f / mean('q')).toFixed(2)}`);
  } finally { hogs.forEach((h) => h.kill()); }
});
