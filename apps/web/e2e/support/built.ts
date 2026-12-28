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
import { API_PORT, DEV_REGION, WEB_URL } from '../env';

const webDir = resolve(fileURLToPath(import.meta.url), '../../..');
const TYPES: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const TEXT = new Set(['.js', '.css', '.html', '.svg', '.webmanifest']);

const listen = (server: Server) => new Promise<number>((done) => server.listen(0, 'localhost', () => done((server.address() as AddressInfo).port)));

export interface BuiltSite {
  url: string;
  close(): void;
}

export async function serveBuilt(tag: string): Promise<BuiltSite> {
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
    env: { ...process.env, NODE_ENV: 'production', VITE_API_BASE_URL: `http://localhost:${apiPort}`, VITE_DEV_REGION: DEV_REGION, VITE_GOOGLE_CLIENT_ID: '', VITE_MAPKIT_TOKEN: '' },
  });
  if (build.status !== 0) throw new Error(`the build failed:\n${build.stdout}${build.stderr}`);

  const ready = new Map<string, { body: Buffer; headers: Record<string, string> }>();
  const web = createServer((q, r) => {
    const path = decodeURIComponent((q.url ?? '/').split('?')[0]!);
    let file = resolve(outDir, `.${path}`);
    if (!file.startsWith(outDir) || !existsSync(file) || statSync(file).isDirectory()) file = resolve(outDir, 'index.html');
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
 * The whole browser: also what draws the page (painting, blurs, putting layers together), on threads of
 * its own. The system counts it in steps of 10 ms, hence the longer yardstick.
 */
export async function browserProcessor(browser: Browser, page: Page): Promise<Processor> {
  const cdp = await browser.newBrowserCDPSession();
  return against(page, async () => ((await cdp.send('SystemInfo.getProcessInfo')).processInfo as { cpuTime: number }[]).reduce((s, p) => s + p.cpuTime, 0) * 1000, 10);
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
  cdp.on('Network.requestWillBeSent', (e) => e.request.url.startsWith('http') && open.add(e.requestId));
  cdp.on('Network.loadingFinished', (e) => {
    bytes += e.encodedDataLength;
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
