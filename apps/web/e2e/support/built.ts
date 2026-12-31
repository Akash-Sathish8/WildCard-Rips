/**
 * The site as it ships, for the speed budgets (budget.spec.ts): the production bundle, compressed as
 * Cloudflare compresses it, with the API beside it on its own port. The dev server the other tests use
 * sends hundreds of small unminified files, which says nothing about a phone's first load.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import type { Browser, CDPSession, Page } from '@playwright/test';
import { writeManifest } from '../../scripts/deploy-assets.mjs';
import { API_PORT, DEV_REGION, WEB_URL } from '../env';

const webDir = resolve(fileURLToPath(import.meta.url), '../../..');
const TYPES: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const TEXT = new Set(['.js', '.css', '.html', '.svg', '.webmanifest']);

const listen = (server: Server) => new Promise<number>((done) => server.listen(0, 'localhost', () => done((server.address() as AddressInfo).port)));

export interface BuiltSite {
  url: string;
  close(): void;
}

/** `boxes`: the first packs to have inside the page (scripts/early-boxes.mjs --out); none if left out. */
export async function serveBuilt(tag: string, boxes = ''): Promise<BuiltSite> {
  let site = '';
  // The API, compressed as in production. It only knows the test site's address, so it is told that one,
  // and where the player is, which Cloudflare says in production.
  const api = createServer((q, r) => {
    const headers = { ...q.headers, host: `localhost:${API_PORT}`, 'x-dev-region': DEV_REGION, ...(q.headers.origin ? { origin: WEB_URL } : {}) };
    delete headers['accept-encoding'];
    const out = request({ host: '127.0.0.1', port: API_PORT, path: q.url, method: q.method, headers }, (a) => {
      const chunks: Buffer[] = [];
      a.on('data', (c: Buffer) => chunks.push(c));
      a.on('end', () => {
        let body = Buffer.concat(chunks);
        const h = { ...a.headers };
        delete h['content-length'];
        delete h['transfer-encoding'];
        if (h['access-control-allow-origin']) h['access-control-allow-origin'] = site;
        if (body.length > 500) {
          body = gzipSync(body);
          h['content-encoding'] = 'gzip';
        }
        r.writeHead(a.statusCode ?? 500, h);
        r.end(body);
      });
    });
    out.on('error', () => r.destroy());
    q.pipe(out);
  });
  const apiPort = await listen(api);

  const outDir = resolve(webDir, `test-results/built-${tag}`);
  const build = spawnSync('pnpm', ['exec', 'vite', 'build', '--mode', 'e2e', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: webDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'production', EARLY_BOXES: boxes, VITE_API_BASE_URL: `http://localhost:${apiPort}`, VITE_DEV_REGION: DEV_REGION, VITE_GOOGLE_CLIENT_ID: '', VITE_MAPKIT_TOKEN: '' },
  });
  if (build.status !== 0) throw new Error(`the build failed:\n${build.stdout}${build.stderr}`);

  // Fail CI if Vite emits a new asset type the next deploy cannot keep.
  writeManifest(outDir);

  const ready = new Map<string, { body: Buffer; headers: Record<string, string> }>();
  const web = createServer((q, r) => {
    const path = decodeURIComponent((q.url ?? '/').split('?')[0]!);
    let file = resolve(outDir, `.${path}`);
    if (!file.startsWith(outDir) || !existsSync(file) || statSync(file).isDirectory()) {
      // As the site's worker (deploy/worker.ts): a file that isn't there is a 404, not the page. A machine
      // without the items' stills would otherwise count the whole page again for each one.
      if (path.startsWith('/assets/')) {
        r.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
        r.end('Not found');
        return;
      }
      file = resolve(outDir, 'index.html');
    }
    let hit = ready.get(file);
    if (!hit) {
      const ext = extname(file);
      const raw = readFileSync(file);
      const headers: Record<string, string> = { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': 'public, max-age=3600' };
      if (TEXT.has(ext)) headers['content-encoding'] = 'br';
      hit = { body: TEXT.has(ext) ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : raw, headers };
      ready.set(file, hit);
    }
    r.writeHead(200, hit.headers);
    r.end(hit.body);
  });
  site = `http://localhost:${await listen(web)}`;
  return {
    url: site,
    close() {
      web.close();
      web.closeAllConnections();
      api.close();
      api.closeAllConnections();
      rmSync(outDir, { recursive: true, force: true });
    },
  };
}

/** A fixed piece of work, and how long the machine the budgets were set on takes over one round of it. */
const YARDSTICK_MS = 50;
const yardstick = (rounds: number) => {
  let s = 0;
  for (let i = 0; i < 3e7 * rounds; i++) s += Math.sqrt(i);
  return s;
};

/**
 * What work costs, not how long it took: processor time, which stops while another program has the
 * processor, in ms on the machine the budgets were set on (measured against the yardstick, run now, so a
 * slower machine counts the same).
 */
export type Processor = () => Promise<number>;

async function against(page: Page, total: () => Promise<number>, rounds: number): Promise<Processor> {
  let yard = Infinity;
  for (let i = 0; i < 3; i++) {
    const from = await total();
    await page.evaluate(yardstick, rounds);
    yard = Math.min(yard, (await total()) - from);
  }
  return async () => (await total()) * ((YARDSTICK_MS * rounds) / yard);
}

/** The page's own thread (code and layout), since the page it is on opened. */
async function pageProcessor(page: Page, cdp: CDPSession): Promise<Processor> {
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  return against(page, async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration')!.value * 1000, 2);
}

/**
 * Processor time of the whole browser so far, ms: also what draws the page (painting, shaders, putting layers
 * together), in processes of its own. The system counts it in steps of 10 ms. As it is, not against the
 * yardstick: that is arithmetic, and what drawing costs beside it differs by half from one machine to the next.
 */
export async function browserProcessor(browser: Browser): Promise<() => Promise<number>> {
  const cdp = await browser.newBrowserCDPSession();
  return async () => ((await cdp.send('SystemInfo.getProcessInfo')).processInfo as { cpuTime: number }[]).reduce((s, p) => s + p.cpuTime, 0) * 1000;
}

/**
 * `frames` of a fixed drawing the size of a phone's screen, made the way the opening is: two canvases of soft
 * light and a shader over them. None of the site's code, so only the machine changes what it costs.
 */
const fixedDrawing = (frames: number) =>
  new Promise<void>((done) => {
    const root = document.documentElement;
    root.style.background = '#000';
    const layer = (scale: number) => {
      const c = document.createElement('canvas');
      c.width = 390 * scale;
      c.height = 844 * scale;
      c.style.cssText = 'position:fixed;inset:0;width:390px;height:844px;will-change:transform';
      root.append(c);
      return c;
    };
    const flat = [layer(2), layer(2)];
    const lit = layer(1);
    lit.style.mixBlendMode = 'screen';

    const soft = document.createElement('canvas');
    soft.width = soft.height = 256;
    const s = soft.getContext('2d')!;
    const glow = s.createRadialGradient(128, 128, 0, 128, 128, 128);
    glow.addColorStop(0, '#fff');
    glow.addColorStop(1, '#fff0');
    s.fillStyle = glow;
    s.fillRect(0, 0, 256, 256);

    const gl = lit.getContext('webgl2')!;
    const program = gl.createProgram()!;
    const shader = (type: number, source: string) => {
      const it = gl.createShader(type)!;
      gl.shaderSource(it, `#version 300 es\nprecision highp float;\n${source}`);
      gl.compileShader(it);
      gl.attachShader(program, it);
    };
    shader(gl.VERTEX_SHADER, 'in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }');
    shader(
      gl.FRAGMENT_SHADER,
      `uniform float t; out vec4 c;
      void main() {
        vec2 u = gl_FragCoord.xy / 390.0;
        float v = 0.0;
        for (int i = 0; i < 3; i++) { v += sin(u.x * float(i + 3) + t) * cos(u.y * float(i + 5) - t); u = u * 1.3 + v * 0.05; }
        c = vec4(vec3(v * 0.1), 0.5);
      }`,
    );
    gl.bindAttribLocation(program, 0, 'p');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('the fixed drawing has no shader');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const time = gl.getUniformLocation(program, 't');

    let n = 0;
    const frame = () => {
      if (n++ >= frames) {
        for (const c of [...flat, lit]) c.remove();
        done();
        return;
      }
      gl.uniform1f(time, n / 20);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      for (const [k, c] of flat.entries()) {
        const x = c.getContext('2d')!;
        x.globalCompositeOperation = 'source-over';
        x.clearRect(0, 0, c.width, c.height);
        if (k === 0) {
          const wash = x.createRadialGradient(390, 700, 0, 390, 700, 700);
          wash.addColorStop(0, '#465');
          wash.addColorStop(1, '#0000');
          x.fillStyle = wash;
          x.fillRect(0, 300, 780, 800);
        }
        x.globalCompositeOperation = 'lighter';
        x.globalAlpha = 0.3;
        for (let i = 0; i < 6; i++) x.drawImage(soft, 100 + 40 * i + n, 400 + 60 * i, 300, 300);
        x.globalAlpha = 1;
        c.style.transform = `translateY(${n % 3}px)`;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });

/** What one frame of the fixed drawing costs this machine now, ms of processor (`spent`, browserProcessor). Leaves the page blank. */
export async function fixedFrame(page: Page, spent: () => Promise<number>): Promise<number> {
  await page.goto('about:blank');
  // The first few also start the drawing up.
  await page.evaluate(fixedDrawing, 15);
  const from = await spent();
  await page.evaluate(fixedDrawing, 60);
  return ((await spent()) - from) / 60;
}

export interface FirstVisit {
  /** Round trips one after another before it could be tapped: what each answer had to ask for next. */
  trips: number;
  /** Compressed, up to then. */
  kb: number;
  /** Of the page's own thread, up to then (Processor). */
  cpuMs: number;
}

/**
 * Opens an address with every request held until the page has nothing left to do without the answers,
 * then lets them all go at once, and again, until `ready`. What it finds is the page's own: it is the
 * same on a machine ten times slower.
 */
export async function firstVisit(page: Page, cdp: CDPSession, url: string, ready: () => Promise<boolean>): Promise<FirstVisit> {
  await page.goto(new URL('/favicon.svg', url).href);
  const cpu = await pageProcessor(page, cdp);
  let bytes = 0;
  let held: string[] = [];
  const open = new Set<string>();
  // Items' pictures aren't counted: they are only on a machine that has drawn them, and elsewhere the gift box stands in.
  const pictures = new Set<string>();
  cdp.on('Network.requestWillBeSent', (e) => {
    if (e.request.url.startsWith('http')) open.add(e.requestId);
    if (/\/assets\/(stills\/|gift-)/.test(e.request.url)) pictures.add(e.requestId);
  });
  cdp.on('Network.loadingFinished', (e) => {
    if (!pictures.has(e.requestId)) bytes += e.encodedDataLength;
    open.delete(e.requestId);
  });
  cdp.on('Network.loadingFailed', (e) => open.delete(e.requestId));
  cdp.on('Fetch.requestPaused', (e) => held.push(e.requestId));
  await cdp.send('Fetch.enable');
  // Not requestIdleCallback: it never comes while the page's scripts are held.
  const idle = () => page.evaluate(() => new Promise<void>((r) => setTimeout(r))).catch(() => {});
  const visit = page.goto(url, { waitUntil: 'commit' });
  let trips = 0;
  let waits = 0;
  try {
    for (;;) {
      // Every answer is in and the page has done all it can with them.
      let quiet = 0;
      while (quiet < 3) {
        const before = held.length;
        await new Promise((r) => setTimeout(r, 100));
        if (trips > 0) await idle();
        quiet = held.length === before && open.size === held.length ? quiet + 1 : 0;
      }
      if (trips > 0 && (await ready())) return { trips, kb: Math.round(bytes / 1024), cpuMs: Math.round(await cpu()) };
      if (held.length === 0) {
        // Waiting on a clock of its own (an entrance, a delay), not on an answer.
        if (++waits > 100) throw new Error('nothing left to load, and still not ready');
        continue;
      }
      trips++;
      const go = held;
      held = [];
      await Promise.all(go.map((requestId) => cdp.send('Fetch.continueRequest', { requestId }).catch(() => {})));
      if (trips === 1) await visit;
    }
  } finally {
    // The rest of the visit goes as it likes.
    await cdp.send('Fetch.disable');
  }
}

/** A cheap Android phone on a slow 4G line: a processor four times slower, 1.6 Mbps, 150 ms each way there and back. */
export async function cheapPhone(page: Page, opts: { cpu?: number; network?: boolean } = {}): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  if (opts.network !== false) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 7.5e5 / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: opts.cpu ?? 4 });
  return cdp;
}
