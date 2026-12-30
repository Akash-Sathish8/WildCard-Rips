import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { carryOver } from '../scripts/deploy-assets.mjs';

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const site = 'https://live.example/';
const entry = '/assets/index-1234abcd.js';
const lazy = '/assets/Screen-old_1234.js';
const sheet = '/assets/Screen-1234abcd.css';
const worker = '/assets/maps.worker-12345678.js';
const manifest = '/build-assets.json';
const stills = '/three-items/_stills.json';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const response = (body: string, type = 'application/json', status = 200) => new Response(body, { status, headers: { 'content-type': type } });
const script = (body: string) => response(body, 'text/javascript; charset=utf-8');

function build(files: Record<string, string>) {
  const dist = mkdtempSync(join(tmpdir(), 'deploy-assets-'));
  dirs.push(dist);
  mkdirSync(join(dist, 'assets'));
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dist, path), text);
  return dist;
}

function live(files: Record<string, Response>, src = entry) {
  const routes: Record<string, Response> = {
    '/': response(`<script src="${src}"></script>`, 'text/html'),
    [stills]: response('{}'),
    ...files,
  };
  return async (url: string, init?: RequestInit) => {
    expect(init?.redirect).toBe('error');
    expect(init?.cache).toBe('no-store');
    expect(new URL(url).origin).toBe(new URL(site).origin);
    const path = new URL(url).pathname;
    if (!routes[path]) throw new Error(`Unexpected request: ${path}`);
    return routes[path];
  };
}

it("keeps only the previous build, never overwrites a shared file or lists carried files as this build's", async () => {
  const a = { [entry]: hash('shared'), [lazy]: hash('old') };
  const b = build({ [entry]: 'shared', [worker]: 'worker', [entry + '.br']: 'compressed', [entry + '.map']: 'map' });
  expect(await carryOver(b, site, live({ [manifest]: response(JSON.stringify(a)), [lazy]: script('old') }))).toBe(1);
  expect(readFileSync(join(b, entry), 'utf8')).toBe('shared');
  expect(readFileSync(join(b, lazy), 'utf8')).toBe('old');
  const list = readFileSync(join(b, manifest), 'utf8');
  expect(JSON.parse(list)).toEqual({ [entry]: hash('shared'), [worker]: hash('worker') });
  await expect(carryOver(b, site, live({}))).rejects.toThrow('EEXIST');
  const c = build({ [entry]: 'shared' });
  await carryOver(c, site, live({ [manifest]: response(list), [worker]: script('worker') }));
  expect(existsSync(join(c, worker))).toBe(true);
  expect(existsSync(join(c, lazy))).toBe(false);
});

it('walks a page without a list through shared and nested imports, Vite preload lists, worker URLs and cycles', async () => {
  const dist = build({ [entry]: 'import("./Screen-old_1234.js")' });
  const get = live({
    [manifest]: response('missing', 'text/html', 404),
    [lazy]: script(`const deps=["${sheet.slice(1)}"]; import("./index-1234abcd.js"); new URL(\`${worker}\`,import.meta.url)`),
    [sheet]: response('body {}', 'text/css'),
    [worker]: script('worker'),
    [stills]: response('{"cup":{"hash":"abc"}}'),
    '/assets/stills/cup.abc.webp': response('RIFF0000WEBPdata', 'image/webp'),
    '/assets/stills/cup.abc.s.webp': response('RIFF0000WEBPsmall', 'image/webp'),
  });
  expect(await carryOver(dist, site, get)).toBe(5);
  expect(readFileSync(join(dist, worker), 'utf8')).toBe('worker');
  expect(readFileSync(join(dist, sheet), 'utf8')).toBe('body {}');
  expect(JSON.parse(readFileSync(join(dist, manifest), 'utf8'))).toEqual({ [entry]: hash('import("./Screen-old_1234.js")') });
});

it.each(['/outside-a1234567.js', '/assets/../file-a1234567.js', '/assets/script.js', '/assets/script-12345678.js?x', '/assets/script-12345678.js.br', '//elsewhere/index-12345678.js'])('rejects an unexpected name %s', async (path) => {
  const list = { [entry]: hash('entry'), [path]: hash('bad') };
  await expect(carryOver(build({}), site, live({ [manifest]: response(JSON.stringify(list)) }))).rejects.toThrow('Invalid asset listing');
});

it.each([
  [404, 'text/javascript', 'gone'],
  [200, 'text/html', '<html>'],
  [200, 'text/javascript', ' \n<!doctype html>'],
  [200, 'text/css', 'script'],
  [200, 'text/javascript', 'different'],
  [200, 'text/javascript', ''],
] as const)('stops before saving an invalid script (%s %s %s)', async (status, type, text) => {
  const dist = build({});
  const get = live({ [manifest]: response(JSON.stringify({ [entry]: hash('script') })), [entry]: response(text, type, status) });
  await expect(carryOver(dist, site, get)).rejects.toThrow(entry);
  expect(existsSync(join(dist, entry))).toBe(false);
});

it('refuses a manifest from a different page or HTML in place of the list', async () => {
  await expect(carryOver(build({}), site, live({ [manifest]: response('{}') }))).rejects.toThrow('disagree');
  await expect(carryOver(build({}), site, live({ [manifest]: response('<html>', 'text/html') }))).rejects.toThrow('text/html');
});

it('discovers nested chunks even after all the other downloads have finished', async () => {
  const dist = build({});
  const get = live({
    [manifest]: response('missing', 'text/html', 404),
    [entry]: script('import("./Screen-old_1234.js")'),
    [lazy]: script('import("./maps.worker-12345678.js")'),
    [worker]: script('worker'),
  });
  expect(await carryOver(dist, site, get)).toBe(3);
  expect(readFileSync(join(dist, worker), 'utf8')).toBe('worker');
});

it('rejects HTML labeled as a still and paths outside the stills directory', async () => {
  const dist = build({ [entry]: 'shared' });
  const path = '/assets/stills/cup.abc.s.webp';
  const routes = {
    [manifest]: response(JSON.stringify({ [entry]: hash('shared') })),
    [stills]: response('{"cup":{"hash":"abc"}}'),
    [path]: response('<html>', 'image/webp'),
    '/assets/stills/cup.abc.webp': response('RIFF0000WEBPdata', 'image/webp'),
  };
  await expect(carryOver(dist, site, live(routes))).rejects.toThrow('invalid body');
  expect(existsSync(join(dist, path))).toBe(false);
  const bad = live({ [manifest]: response('missing', 'text/html', 404), [stills]: response('{"../cup":{"hash":"abc"}}') });
  await expect(carryOver(build({}), site, bad)).rejects.toThrow('Invalid still');
});

it('retries a dropped connection and an unavailable file, checking the bytes it finally gets', async () => {
  const dist = build({});
  const get = live({ [manifest]: response(JSON.stringify({ [entry]: hash('entry') })), [entry]: script('entry') });
  let attempts = 0;
  await carryOver(dist, site, async (url, init) => {
    if (new URL(url).pathname === entry) {
      attempts++;
      if (attempts === 1) throw new Error('connection reset');
      if (attempts === 2) return response('unavailable', 'text/plain', 503);
    }
    return get(url, init);
  });
  expect(attempts).toBe(3);
  expect(readFileSync(join(dist, entry), 'utf8')).toBe('entry');
});

it('warns on the same name with different bytes and keeps the new file', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const dist = build({ [entry]: 'new' });
  await carryOver(dist, site, live({ [manifest]: response(JSON.stringify({ [entry]: hash('old') })) }));
  expect(warn).toHaveBeenCalledWith(expect.stringContaining(entry));
  expect(readFileSync(join(dist, entry), 'utf8')).toBe('new');
});

it('refuses a new asset type even when preparing only the manifest', async () => {
  await expect(carryOver(build({ '/assets/other-11223344.woff2': 'font' }), site, live({}))).rejects.toThrow('Unexpected build asset');
});

it.each(['0', '1'])('reports a broken site or an explicit emergency override and always lists the new build (skip=%s)', (skip) => {
  const root = mkdtempSync(join(tmpdir(), 'overlap-cli-'));
  dirs.push(root);
  const script = join(root, 'scripts/deploy-assets.mjs');
  mkdirSync(join(root, 'scripts'));
  copyFileSync(new URL('../scripts/deploy-assets.mjs', import.meta.url), script);
  mkdirSync(join(root, 'dist/assets'), { recursive: true });
  writeFileSync(join(root, 'dist', entry), 'new');
  const stub = 'globalThis.fetch = async () => { console.log("requested"); return new Response(null, { status: 503 }); };';
  const summary = join(root, 'summary.md');
  const result = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(stub), script], {
    env: { SKIP_KEEP_PREVIOUS: skip, GITHUB_STEP_SUMMARY: summary }, encoding: 'utf8',
  });
  expect(result.status).toBe(skip === '1' ? 0 : 1);
  expect(result.stderr).toContain('SKIP_KEEP_PREVIOUS=1');
  expect(result.stderr).toContain(skip === '1' ? 'WARNING' : 'Refusing to deploy');
  if (skip === '1') {
    expect(result.stdout).toBe('');
    expect(readFileSync(summary, 'utf8')).toMatch(/WARNING: SKIP_KEEP_PREVIOUS=1.*Open tabs/);
  } else {
    expect(existsSync(summary)).toBe(false);
    expect(result.stderr).toContain('HTTP 503 after 3 attempts');
  }
  expect(JSON.parse(readFileSync(join(root, 'dist', manifest), 'utf8'))).toEqual({ [entry]: hash('new') });
});
