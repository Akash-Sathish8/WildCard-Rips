/**
 * Run once on a fresh build, before uploading. Publish only this build's files, then add
 * the previous page's missing files. A rollback restores its own list along with the page.
 * The 3D stills already have their own list. Maps and precompressed copies aren't needed
 * by a page (deploy/worker.ts falls back to the original when there's no .br).
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const MANIFEST = '/build-assets.json';
const STILLS = '/three-items/_stills.json';
const FILE = /^\/assets\/[\w-]+(?:\.[\w-]+)*-[\w-]{8}\.(js|css|png|webp)$/;
const STILL = /^\/assets\/stills\/[\w-]+\.[a-zA-Z0-9]{1,6}(?:\.[sb])?\.webp$/;
const TYPES = {
  '.js': ['application/javascript', 'text/javascript'],
  '.css': ['text/css'],
  '.png': ['image/png'],
  '.webp': ['image/webp'],
  '.json': ['application/json'],
  '': ['text/html'],
};
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Before the first list: index.html (including early.js's data attributes), Vite's
// dependency lists, relative imports, worker URLs and stylesheets.
function references(text) {
  return [...text.matchAll(/(?:^|["'`(\s])(?:\/?assets\/|\.\/)([\w.-]+\.(?:js|css|png|webp))(?=["'`)\s])/g)]
    .map((m) => '/assets/' + m[1]).filter((path) => FILE.test(path));
}

function stillPaths(index) {
  return Object.entries(index).flatMap(([id, { hash, box }]) => {
    if (!/^[\w-]+$/.test(id) || typeof hash !== 'string' || !/^[a-zA-Z0-9]{1,6}$/.test(hash)) throw new Error(`Invalid still: ${id}`);
    return ['', '.s', ...(box ? ['.b'] : [])].map((suffix) => `/assets/stills/${id}.${hash}${suffix}.webp`);
  });
}

export function writeManifest(dist) {
  const own = {};
  for (const file of readdirSync(join(dist, 'assets'))) {
    if (file === 'stills' || /\.(br|map)$/.test(file)) continue;
    const path = '/assets/' + file;
    if (!FILE.test(path)) throw new Error(`Unexpected build asset: ${path}`);
    own[path] = hash(readFileSync(join(dist, path)));
  }
  // Exclusive creation also prevents a second run from listing carried files as ours.
  writeFileSync(join(dist, MANIFEST), JSON.stringify(own), { flag: 'wx' });
  return own;
}

export async function carryOver(dist, site, get = fetch) {
  const own = writeManifest(dist);
  const read = async (path) => {
    let res, bytes;
    for (let attempt = 1; ; attempt++) {
      const url = new URL(path, site);
      url.searchParams.set('deploy', String(Date.now()));
      try {
        res = await get(url.href, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000) });
        if (res.status !== 200) {
          await res.body?.cancel();
          if (path === MANIFEST && res.status === 404) return null;
          throw new Error(`HTTP ${res.status}`);
        }
        bytes = Buffer.from(await res.arrayBuffer());
        break;
      } catch (error) {
        if (attempt === 3) throw new Error(`${path}: ${error.message} after 3 attempts`);
        await wait(250 * attempt);
      }
    }
    const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const ext = extname(path);
    if (!TYPES[ext].includes(type)) throw new Error(`${path}: unexpected content type ${type}`);
    if (!bytes.length || bytes.length > 25 * 1024 * 1024 ||
        (ext === '.webp' && (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP')) ||
        (ext === '.png' && !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) ||
        (['.js', '.css'].includes(ext) && /^\s*</.test(bytes.toString()))) throw new Error(`${path}: invalid body`);
    return bytes;
  };

  const [page, manifest, stills] = await Promise.all([read('/'), read(MANIFEST), read(STILLS)]);
  const entry = references(page.toString());
  if (!entry.some((path) => path.endsWith('.js'))) throw new Error('No scripts on the live page');
  const listed = manifest && JSON.parse(manifest.toString());
  if (manifest && (!listed || entry.some((path) => !Object.hasOwn(listed, path)))) throw new Error('Live page and asset list disagree');
  if (listed) {
    for (const [path, digest] of Object.entries(listed)) {
      if (!FILE.test(path) || !/^[0-9a-f]{64}$/.test(digest)) throw new Error(`Invalid asset listing: ${path}`);
    }
  }

  const seen = new Set();
  const pending = [];
  function add(path) {
    if (seen.has(path)) return;
    seen.add(path);
    pending.push(path);
  }
  (listed ? Object.keys(listed) : entry).forEach(add);
  stillPaths(JSON.parse(stills.toString())).forEach(add);
  let count = readdirSync(dist, { recursive: true }).length;
  let added = 0;
  const copy = async (path) => {
    if (!FILE.test(path) && !STILL.test(path)) throw new Error(`Invalid asset: ${path}`);
    const file = join(dist, path);
    const follow = !listed && /\.(js|css)$/.test(path);
    if (existsSync(file)) {
      if (listed?.[path] && listed[path] !== own[path]) console.warn(`WARNING: ${path} has different bytes on the live site. Keeping the new file.`);
      if (follow) references(readFileSync(file, 'utf8')).forEach(add);
      return;
    }
    if (++count > 20_000) throw new Error('Too many files for Workers Static Assets on Free');
    const bytes = await read(path);
    if (listed?.[path] && hash(bytes) !== listed[path]) throw new Error(`${path}: wrong digest`);
    if (follow) references(bytes.toString()).forEach(add);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes, { flag: 'wx' });
    added++;
  };
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (pending.length) await copy(pending.pop());
  }));
  return added;
}

if (import.meta.main) {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  if (process.env.SKIP_KEEP_PREVIOUS === '1') {
    const warning = 'WARNING: SKIP_KEEP_PREVIOUS=1. Previous assets will be missing. Open tabs may stop working until reloaded.';
    console.warn(warning);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**${warning}**\n\n`);
    writeManifest(dist);
  } else {
    try {
      const added = await carryOver(dist, 'https://ripwildcard.com/');
      console.log(`Kept ${added} files for the previous live page.`);
    } catch (error) {
      console.error(`Refusing to deploy: could not keep the previous web assets. ${error.message}`);
      console.error('Only if the live site is blocking its own repair, use SKIP_KEEP_PREVIOUS=1 or select Skip keeping previous assets in Release.');
      process.exit(1);
    }
  }
}
