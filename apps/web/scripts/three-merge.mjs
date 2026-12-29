/**
 * Brings accepted 3D items from a work folder (a checkout, here or on another Mac) into this one: their
 * JSON, their skins and meshes, and what the folder changed in the shared generators. Reads the folder,
 * never writes to it. Changes nothing here unless everything fits, and commits nothing.
 *   node scripts/three-merge.mjs studio:wildcard-3d/all-tech2 [--ids a,b | --ids-from _passes.json] [--not a,b] [--code] [--tools] [--passed a,b] [--again a,b] [--dry] [--resolved dir]
 * Which items: the ones its three-items*\/_passes.json has and ours doesn't, or those named (--ids-from: a
 * file in the folder with a list of ids, or of { id }); they must be in its _passes.json either way.
 *  - One whose own JSON says "review": anything but "pass" stays there: its generator would build nothing.
 *  - An item that had passed where the folder branched off (the hand-tuned ones) is never overwritten.
 *  - Generators: a three-way merge. Conflicts go to a scratch folder with the usual markers: edit them there
 *    and run again with --resolved <that folder>.
 *  - Shapes written into an item's JSON as base64 (all-odd's mesh.parts) move to its <id>.mesh.bin: no meshes in git.
 *  - Skins (*.skin.webp) and meshes (*.mesh.bin) are copied only if git ignores them here.
 * --passed a,b: accepted whatever their own "review" says; it becomes "pass" here.
 * --again a,b: repaired there after it was sent back: it takes the place of ours, hand-tuned or not.
 * --code: the generators only, no items: settles a conflict ahead of the items.
 * --tools: the fitting scripts too (scripts/three-fit), not only its schemas.
 * scripts/three-fit/merged.json remembers what was merged, so a folder can be merged again later.
 * Then: pnpm --filter @rip/web three:stills (says which other items look different), types, tests.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownFiles } from './three-items.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const MEMORY = 'apps/web/scripts/three-fit/merged.json';
const args = process.argv.slice(2);
const flag = (name) => args.includes(name) && !!args.splice(args.indexOf(name), 1);
const value = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : undefined);
const [dry, tools, codeOnly] = [flag('--dry'), flag('--tools'), flag('--code')];
const [ids, idsFrom, not, resolved, passed, again] = ['--ids', '--ids-from', '--not', '--resolved', '--passed', '--again'].map(value);
const [from] = args;
const stop = (...lines) => {
  console.error(lines.join('\n'));
  process.exit(1);
};
if (!from || args.length > 1) stop('Which folder? node scripts/three-merge.mjs studio:wildcard-3d/all-tech2');
const [, host, folder] = /^(?:([\w.-]+):)?(.+)$/.exec(from);
const name = basename(folder);

const git = (a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'pipe'] });
const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`;
/** Runs in the folder. No git locks: someone may be working there. */
const there = (command, { input, encoding = 'utf8' } = {}) => {
  const line = `cd ${quote(folder)} && export GIT_OPTIONAL_LOCKS=0 && ${command}`;
  return execFileSync(host ? 'ssh' : 'sh', host ? [host, line] : ['-c', line], { input, encoding: encoding ?? undefined, maxBuffer: 1e9, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'inherit'] });
};
const lines = (s) => s.split('\n').filter(Boolean);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const here = (path) => (existsSync(ROOT + path) ? readFileSync(ROOT + path, 'utf8') : null);
const put = (dir, path, body) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), body);
};

// What the folder has.
const base = there('git rev-parse HEAD').trim();
if (spawnSync('git', ['cat-file', '-e', `${base}^{commit}`], { cwd: ROOT }).status) stop(`${name} is on ${base.slice(0, 8)}, which isn't here: fetch it first.`);
if (spawnSync('git', ['merge-base', '--is-ancestor', base, 'HEAD'], { cwd: ROOT }).status) stop(`${name} is on ${base.slice(0, 8)}, which this branch doesn't have.`);
const touched = lines(there('git diff --name-only HEAD -- apps/web && git ls-files -o --exclude-standard apps/web'));
const CODE = /\.(ts|js|mjs|json)$/;
const isCode = (p) => CODE.test(p) && (p.startsWith('apps/web/src/art/three/') || (p.startsWith('apps/web/scripts/three-fit/') && p !== MEMORY && (tools || /\/three-fit\/schema[\w-]*\.ts$/.test(p))));
const code = touched.filter(isCode);
const passFiles = lines(there('ls -d apps/web/three-items*/_passes.json'));
/** Some keep their list at the top of the folder instead; the item is still in its family's folder. */
const TOP = '_passes.json';
const topList = lines(there(`ls ${TOP} 2>/dev/null || true`));
const whereAll = topList.length ? lines(there("find apps/web/three-items* -maxdepth 1 -name '*.json' ! -name _passes.json ! -path '*-joint/*'")) : [];

const scratch = mkdtempSync(join(tmpdir(), `three-merge-${name}-`));
/** Only conflicts to settle stay behind: a run over every folder would fill the disk. */
process.on('exit', () => {
  for (const f of readdirSync(scratch)) if (f !== 'conflicts') rmSync(join(scratch, f), { recursive: true });
  if (!existsSync(join(scratch, 'conflicts'))) rmSync(scratch, { recursive: true });
});
/** Copies files over, and makes sure nobody was writing them meanwhile. */
const fetchFiles = (paths) => {
  if (!paths.length) return;
  const input = paths.join('\n');
  const tar = there('tar -cf - -T -', { input, encoding: null });
  execFileSync('tar', ['-xf', '-', '-C', scratch], { input: tar });
  const now = lines(there('while IFS= read -r f; do shasum -a 256 "$f"; done', { input: `${input}\n` }));
  now.forEach((l, i) => l.slice(0, 64) === sha(readFileSync(join(scratch, paths[i]))) || stop(`${paths[i]} changed while it was read: run again.`));
};
fetchFiles([...code, ...passFiles, ...topList, ...(idsFrom ? [idsFrom] : [])]);

// Which items.
/** A list may hold bare ids; its item says the rest. */
const readPasses = (text) => (text ? JSON.parse(text) : []).map((e) => (typeof e === 'string' ? { id: e } : e));
const atBase = (path) => {
  const r = spawnSync('git', ['show', `${base}:${path}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
  return r.status ? null : r.stdout;
};
const theirs = new Map(passFiles.flatMap((f) => readPasses(readFileSync(join(scratch, f), 'utf8')).map((entry) => [entry.id, { entry, dir: dirname(f) }])));
const placed = new Map(whereAll.map((p) => [basename(p, '.json'), dirname(p)]));
for (const entry of topList.flatMap((f) => readPasses(readFileSync(join(scratch, f), 'utf8'))))
  if (!theirs.has(entry.id) && placed.has(entry.id)) theirs.set(entry.id, { entry, dir: placed.get(entry.id) });
const ourDirs = readdirSync(`${ROOT}apps/web`).filter((d) => /^three-items/.test(d)).map((d) => `apps/web/${d}`);
const ours = new Map(ourDirs.flatMap((d) => readPasses(here(`${d}/_passes.json`)).map((entry) => [entry.id, d])));
const tuned = new Set([...new Set([...passFiles, ...ourDirs.map((d) => `${d}/_passes.json`)])].flatMap((f) => readPasses(atBase(f)).map((e) => e.id)));
const accepted = new Set((passed ?? '').split(',').filter(Boolean));
const repaired = new Set((again ?? '').split(',').filter(Boolean));
const skip = new Set((not ?? '').split(',').filter(Boolean));
const asked = codeOnly ? [] : ids ? ids.split(',') : idsFrom ? JSON.parse(readFileSync(join(scratch, idsFrom), 'utf8')).map((e) => e.id ?? e) : [...theirs.keys()].filter((id) => !ours.has(id));
const wanted = asked.filter((id) => !skip.has(id));
const report = { refused: [], added: [], updated: [], same: [] };
const problems = [];
const items = [];
/** In the list, but its own JSON says otherwise, and then its generator builds nothing. */
const unsure = [];
for (const id of wanted) {
  if (tuned.has(id) && !repaired.has(id)) report.refused.push(id);
  else if (!theirs.has(id)) problems.push(`${id}: not in ${name}'s _passes.json`);
  else if (!/^[\w-]+$/.test(id)) problems.push(`${id}: not a name for a file`);
  else if (ours.has(id) && ours.get(id) !== theirs.get(id).dir) problems.push(`${id}: here it is in ${ours.get(id)}, there in ${theirs.get(id).dir}`);
  else items.push({ id, ...theirs.get(id) });
}
fetchFiles(items.map(({ id, dir }) => `${dir}/${id}.json`));
/** Any base64 shape to its own file, read back by loadParts in generators/mesh.ts. Files made here, by path. */
const made = new Map();
const unpacked = ({ id, dir }, json) => {
  const item = JSON.parse(json);
  if (typeof item.mesh?.parts?.[0]?.p !== 'string') return json;
  const all = [];
  for (const part of item.mesh.parts)
    for (const key of ['p', 'i', 'u', 'c']) {
      if (typeof part[key] !== 'string') continue;
      const b = Buffer.from(part[key], 'base64');
      all.push(b, Buffer.alloc(b.length % 2));
      part[key] = b.length;
    }
  item.mesh.bin = `${id}.mesh.bin`;
  made.set(`${dir}/${item.mesh.bin}`, Buffer.concat(all));
  return JSON.stringify(item);
};
for (const i of items) i.json = unpacked(i, readFileSync(join(scratch, i.dir, `${i.id}.json`), 'utf8'));
for (const i of [...items]) {
  const own = JSON.parse(i.json);
  const { review } = own;
  if (review === undefined || review === 'pass') continue;
  if (accepted.has(i.id)) {
    i.json = JSON.stringify({ ...own, review: 'pass' });
    continue;
  }
  unsure.push(`${i.id}: "review": "${review}"`);
  items.splice(items.indexOf(i), 1);
}
const own = items.flatMap(({ id, dir, json }) => {
  if (/data:|base64/.test(json)) problems.push(`${id}: a picture inside its JSON`);
  return ownFiles(id, json).map((f) => `${dir}/${f}`);
});
const theirOwn = own.filter((f) => !made.has(f));
const missing = theirOwn.length ? lines(there('while IFS= read -r f; do [ -f "$f" ] || echo "$f"; done', { input: `${theirOwn.join('\n')}\n` })) : [];
for (const f of missing) problems.push(`${f}: named by its item, not there`);
fetchFiles(theirOwn.filter((f) => !missing.includes(f)));
for (const [f, body] of made) put(scratch, f, body);
const kept = own.length ? spawnSync('git', ['check-ignore', '--no-index', '--stdin'], { cwd: ROOT, input: own.join('\n'), encoding: 'utf8' }).stdout.split('\n') : [];
for (const f of own) if (!kept.includes(f)) problems.push(`${f}: git doesn't ignore it here`);

// The generators, three ways.
const memory = JSON.parse(here(MEMORY) ?? '{}');
const before = memory[name] ?? {};
const seen = {};
const blob = (hash) => {
  const r = spawnSync('git', ['cat-file', 'blob', hash], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
  return r.status ? null : r.stdout;
};
/** Every version of a generator merged before, from any folder. A folder copied from another began at one of those. */
const merged = {};
for (const text of [here(MEMORY), ...lines(git(['log', '--format=%H', '--', MEMORY])).map((c) => git(['show', `${c}:${MEMORY}`]))])
  for (const list of Object.values(JSON.parse(text ?? '{}'))) for (const [path, hash] of Object.entries(list)) (merged[path] ??= new Set()).add(hash);
/** What the folder's version came from: the merged one, or the branch's, that it differs least from. Lines
 * it lacks count ten times: a sibling that went further isn't where it began, and would read as deletions. */
const nearest = (path, body) => {
  const theirsNow = new Map();
  for (const l of body.split('\n')) theirsNow.set(l, (theirsNow.get(l) ?? 0) + 1);
  const apart = (text) => {
    const left = new Map(theirsNow);
    let n = 0;
    for (const l of text.split('\n')) {
      if (left.get(l)) left.set(l, left.get(l) - 1);
      else n += 10;
    }
    for (const v of left.values()) n += v;
    return n;
  };
  const all = [atBase(path), ...[...(merged[path] ?? [])].map(blob)].filter((t) => t !== null);
  return all.map((t) => [apart(t), t]).sort((a, b) => a[0] - b[0])[0]?.[1] ?? null;
};
const writes = [];
const conflicts = [];
for (const path of code) {
  const body = readFileSync(join(scratch, path), 'utf8');
  seen[path] = git(['hash-object', '-w', '--no-filters', '--', join(scratch, path)]).trim();
  const mine = here(path);
  if (mine === body || merged[path]?.has(seen[path])) continue;
  if (resolved && existsSync(join(resolved, path))) {
    const settled = readFileSync(join(resolved, path), 'utf8');
    const of = join(resolved, `${path}.from`);
    if (existsSync(of) && readFileSync(of, 'utf8') !== seen[path]) problems.push(`${path}: changed there since that conflict was settled: settle it again`);
    else if (/^(<{7}|>{7}) /m.test(settled)) conflicts.push(path);
    else writes.push([path, settled, 'settled by hand']);
    continue;
  }
  const old = (before[path] && blob(before[path])) ?? nearest(path, body);
  if (old === body) continue;
  if (mine === null && old === null) {
    writes.push([path, body, 'new']);
    continue;
  }
  put(scratch, `.three/ours`, mine ?? '');
  put(scratch, `.three/old`, old ?? '');
  const r = spawnSync('git', ['merge-file', '-p', '-L', 'ours', '-L', 'before', '-L', name, '.three/ours', '.three/old', path], { cwd: scratch, encoding: 'utf8', maxBuffer: 1e9 });
  if (r.status === 0) writes.push([path, r.stdout, mine === old ? 'changed' : 'merged']);
  else {
    conflicts.push(path);
    put(join(scratch, 'conflicts'), path, r.stdout);
    put(join(scratch, 'conflicts'), `${path}.from`, seen[path]);
  }
}
const gone = touched.filter((p) => isCode(p) && !code.includes(p));

// Items and the lists they are in.
const passes = new Map();
for (const { id, dir, entry: listed, json } of items) {
  const { title, kind, category } = JSON.parse(json);
  const entry = { id, title, ...(kind && { kind }), category, ...listed };
  const path = `${dir}/${id}.json`;
  report[!ours.has(id) ? 'added' : here(path) === json ? 'same' : 'updated'].push(id);
  writes.push([path, json, 'item']);
  if (!passes.has(dir)) passes.set(dir, readPasses(here(`${dir}/_passes.json`)));
  const list = passes.get(dir);
  const at = list.findIndex((e) => e.id === id);
  if (at < 0) list.push(entry);
  else list[at] = entry;
}
/** An item that changed family: its older, unpassed file in another folder here would be the one the app finds. */
const left = items.flatMap(({ id, dir }) => ourDirs.filter((d) => d !== dir && existsSync(`${ROOT}${d}/${id}.json`)).map((d) => `${d}/${id}.json`));
const row = (e) => `{${Object.entries(e).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')}}`;
for (const [dir, list] of passes) writes.push([`${dir}/_passes.json`, `[\n${list.map(row).join(',\n')}\n]\n`, 'list']);

const say = (title, list) => list.length && console.log(`${title} (${list.length})\n${list.map((l) => `  ${l}`).join('\n')}`);
console.log(`${name}, from ${base.slice(0, 8)}`);
say('New items', report.added);
say('Items updated', report.updated);
say('Items already here', report.same);
say('KEPT OURS, hand-tuned', report.refused);
say('NOT TAKEN, in _passes.json but not passed in its own JSON', unsure);
say('Older file in another family, removed', left);
say('Skins and meshes', own);
say('Generators', writes.filter((w) => !['item', 'list'].includes(w[2])).map(([p, , how]) => `${how}: ${p}`));
say('Left alone (not generators; --tools for the fitting scripts)', touched.filter((p) => !isCode(p) && !/\/three-items/.test(p)));
say('Deleted there, still here', gone);
say('CONFLICTS', conflicts);
say('PROBLEMS', problems);
if (conflicts.length) stop(`Settle them in ${join(scratch, 'conflicts')} and run again with --resolved ${join(scratch, 'conflicts')}`);
if (problems.length) stop('Nothing was changed.');
if (dry) process.exit(0);
for (const [path, body] of writes) put(ROOT, path, body);
for (const f of left) {
  rmSync(ROOT + f);
  const scores = `${dirname(f)}/_scores.json`, old = here(scores);
  // One item, one line: its line goes, the rest stays as written.
  if (old) put(ROOT, scores, old.split('\n').filter((l) => !l.includes(`"${basename(f, '.json')}"`)).join('\n').replace(/,(\s*\])/, '$1'));
}
for (const f of own) copyFileSync(join(scratch, f), ROOT + f);
memory[name] = { ...before, ...seen };
put(ROOT, MEMORY, `${JSON.stringify(memory, null, 1)}\n`);
console.log('Done. Nothing is committed. Next: three:stills, types, tests.');
