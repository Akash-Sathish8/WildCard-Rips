/**
 * The files the 3D items need that git doesn't keep: skins, meshes and stills. They live in a store, each
 * under the hash of its bytes; git keeps the list of names, hashes and sizes (scripts/three-assets.json).
 *   node scripts/three-assets.mjs push <store>    after three:stills: puts what is new in the store and writes the list
 *   node scripts/three-assets.mjs pull <store>    gets what is missing or different here, and checks every byte
 *   node scripts/three-assets.mjs check           no store: says whether what is here is what the list says
 * The store is a folder. Nothing in it is ever changed or deleted, so an older commit can still be built.
 *
 * NOT DECIDED, NOT BUILT: a private R2 bucket as the store. Only `get`, `has` and `put` below would change.
 * tools/deploy/web.sh would then get these two lines before `pnpm --filter @rip/web build`:
 *   node "$ROOT/apps/web/scripts/three-assets.mjs" pull <store> || { echo "Refusing to deploy: 3D files missing (above)." >&2; exit 1; }
 *   pnpm --filter @rip/web three:coverage <live catalog.json> || { echo "Refusing to deploy: items without a 3D model (above)." >&2; exit 1; }
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { comesBoxed, itemFile, ownFiles, passedItems } from './three-items.mjs';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const LIST = fileURLToPath(new URL('three-assets.json', import.meta.url));

const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex');
/** Whole or not at all: a stopped copy leaves no half file under the right name. */
const write = (file, bytes) => {
  mkdirSync(dirname(file), { recursive: true });
  const part = `${file}.${randomUUID()}.part`;
  try {
    writeFileSync(part, bytes);
    renameSync(part, file);
  } finally {
    rmSync(part, { force: true });
  }
};

export function folderStore(root) {
  const at = (hash, name) => join(root, hash.slice(0, 2), hash + extname(name));
  return {
    has: (hash, name) => existsSync(at(hash, name)),
    get: (hash, name) => (existsSync(at(hash, name)) ? readFileSync(at(hash, name)) : null),
    put: (hash, name, bytes) => write(at(hash, name), bytes),
  };
}

/** Every file the passed items need, from apps/web. */
export function neededFiles() {
  return passedItems()
    .flatMap(({ id }) => {
      const stills = ['', '.s', ...(comesBoxed(id) ? ['.b'] : [])].map((s) => `three-stills/${id}${s}.webp`);
      const folder = basename(dirname(itemFile(`${id}.json`)));
      return [...ownFiles(id).map((f) => `${folder}/${f}`), ...stills];
    })
    .concat('three-stills/_index.json')
    .sort();
}

/** A name in the list that isn't one of ours is never written. */
const OURS = /^three-(?:items(?:-\w+)*|stills)\/[\w-]+(?:\.\w+)*\.(?:webp|bin|json)$/;

/** @returns {{ list: Record<string, [hash: string, bytes: number]>, missing: string[], added: number, bytes: number }} */
export function push(store, files, web = WEB) {
  const missing = files.filter((f) => !existsSync(join(web, f)));
  const list = {};
  let [added, bytes] = [0, 0];
  if (missing.length) return { list, missing, added, bytes };
  for (const f of files) {
    const body = readFileSync(join(web, f));
    const hash = hashOf(body);
    list[f] = [hash, body.length];
    if (store.has(hash, f)) continue;
    store.put(hash, f, body);
    const back = store.get(hash, f);
    if (!back || hashOf(back) !== hash) throw new Error(`${f}: the store gave back something else`);
    added++;
    bytes += body.length;
  }
  return { list, missing, added, bytes };
}

/** Same file here as in the list? The size first: it settles most differences without reading. */
const same = (file, [hash, bytes]) => existsSync(file) && statSync(file).size === bytes && hashOf(readFileSync(file)) === hash;

export function pull(store, list, web = WEB) {
  const problems = [];
  let [had, got] = [0, 0];
  for (const [f, entry] of Object.entries(list)) {
    if (!OURS.test(f)) problems.push(`${f}: not a 3D file`);
    else if (same(join(web, f), entry)) had++;
    else {
      const body = store.get(entry[0], f);
      if (!body) problems.push(`${f}: not in the store`);
      else if (hashOf(body) !== entry[0]) problems.push(`${f}: damaged in the store`);
      else {
        write(join(web, f), body);
        got++;
      }
    }
  }
  return { had, got, problems };
}

/** What the list, the items and the files here disagree on. */
export function check(list, files, web = WEB) {
  return [
    ...files.filter((f) => !(f in list)).map((f) => `${f}: not in the list, push it`),
    ...Object.entries(list).filter(([f, e]) => !same(join(web, f), e)).map(([f]) => `${f}: ${existsSync(join(web, f)) ? 'different here' : 'not here'}`),
  ];
}

const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
const fail = (title, lines) => {
  console.error([title, ...lines.slice(0, 40).map((l) => `  ${l}`), ...(lines.length > 40 ? [`  and ${lines.length - 40} more`] : [])].join('\n'));
  process.exit(1);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, where] = process.argv.slice(2);
  const usage = 'three-assets.mjs push <folder> | pull <folder> | check';
  if (!['push', 'pull', 'check'].includes(what) || (what === 'check') === !!where) fail(usage, []);
  if (/^[\w+.-]+:/.test(where ?? '')) fail('Only a folder here can be the store for now.', [usage]);
  const store = where && folderStore(resolve(process.env.INIT_CWD ?? '.', where));
  const saved = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : {};
  if (what === 'push') {
    const { list, missing, added, bytes } = push(store, neededFiles());
    if (missing.length) fail(`${missing.length} files are not here; nothing was stored:`, missing);
    write(LIST, `{\n${Object.entries(list).map(([f, e]) => `${JSON.stringify(f)}: ${JSON.stringify(e)}`).join(',\n')}\n}\n`);
    console.log(`${added} new files stored, ${mb(bytes)}. The list has ${Object.keys(list).length}, ${mb(Object.values(list).reduce((n, [, b]) => n + b, 0))}. Commit scripts/three-assets.json.`);
  } else {
    if (!Object.keys(saved).length) fail('scripts/three-assets.json is empty: push first.', []);
    if (what === 'pull') {
      const { had, got, problems } = pull(store, saved);
      if (problems.length) fail(`${problems.length} files could not be had:`, problems);
      console.log(`${got} files fetched, ${had} already here.`);
    }
    const wrong = check(saved, neededFiles());
    if (wrong.length) fail(`${wrong.length} differences:`, wrong);
    console.log(`All ${Object.keys(saved).length} files are here and right.`);
  }
}
