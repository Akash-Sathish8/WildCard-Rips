/**
 * The big merge, in one go: every accepted 3D item from all the work folders on the Studio into this checkout.
 *   node scripts/three-merge-all.mjs --dry    what would come from where, and what is missing. Changes nothing.
 *   node scripts/three-merge-all.mjs          does it, or changes nothing if any of it doesn't fit.
 * It only fills this checkout: no commit, no push, no upload, nothing written on the Studio.
 *  - Accepted: shared/ledger.py there (P minus OPEN), read again each time, less the items already here, unless they were sent back and repaired since.
 *  - Who wins when two folders have different versions: WINS below (from shared/MERGE-NOTES.md). Where the notes
 *    are silent: the version made last, helper folders only when no other has it.
 *  - Every accepted item must be shown afterwards: a mark other than "pass" becomes "pass", unless another folder has the finished one. An item that is not accepted is never marked.
 *  - Conflicts: it names them all and changes nothing. Settle each folder with three-merge.mjs --code --resolved, commit, run again.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { passedItems } from './three-items.mjs';
import { nameAll, shownCheck, stillOld } from './three-titles.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const HOST = process.env.THREE_STUDIO ?? 'studio';
const args = process.argv.slice(2);
const dry = args.includes('--dry');

/** NOTES: shared/MERGE-NOTES.md as it was when WINS was written from it. First match wins. `list`: a file of ids there. A winner that hasn't passed the item means the item waits. */
const NOTES = 'd4df6f8207d2';
/** Sent back on Dec 29: only the folder that repairs them counts, and only with a version made after that. */
const FIXES = { 'shared/letters-a.txt': 'new-a', 'shared/turn-t.txt': 'all-tech3', 'shared/turn-d.txt': 'new-d', 'shared/turn-m.txt': 'merge-cases', 'shared/parts-lego-d.txt': 'all-lego-d', 'shared/turn-a.txt': 'new-a', 'shared/turn-c.txt': 'new-c', 'shared/turn-lego-b.txt': 'new-b', 'shared/turn-lego-d.txt': 'all-lego-d', 'shared/turn-lego-f.txt': 'new-f', 'shared/fix-makeup-c.txt': 'new-c', 'shared/fix-makeup-d.txt': 'new-d', 'shared/fix-tech.txt': 'new-a', 'shared/fix-perfume.txt': 'new-a', 'shared/fix-lego-b.txt': 'new-b', 'shared/fix-lego-d.txt': 'all-lego-d' };
const WINS = [
  ...Object.entries(FIXES).map(([list, folder]) => ({ list, from: [folder] })),
  { list: 'new-f/IDS.txt', from: ['new-f'] },
  { ids: ['lego-lego-time-machine-from-back-to-the-future', 'lego-lego-santa-s-holiday-sleigh-adventure'], from: ['new-f'] },
  { ids: ['jurassic-park-jeep-wrangler', 'japanese-cherry-blossom-landscape', 'rave-cave'].map((i) => `lego-lego-${i}`), from: ['new-b'] },
  { ids: ['wallets-frye-logan-leather-billfold-wallet-cognac'], from: ['all-golf-d'] },
  { ids: ['tech-jlab-go-party-portable-speaker'], from: ['all-tech3'] },
  { ids: ['cleveland-cbz-tour-satin', 'cleveland-rtx-6-zipcore-tour-satin', 'cleveland-rtz-black-satin', 'ping-s259-chrome', 'titleist-vokey-sm10-tour-chrome'].map((i) => `golf-${i}-wedge`), from: ['new-a'] },
  { list: 'all-tech3/IDS.txt', from: ['all-tech3'] },
  { list: 'merge-cases/out/winners.json', from: ['merge-cases'] },
  { list: 'new-a/IDS.txt', from: ['new-a'] },
  { list: 'new-b/IDS.txt', from: ['new-b'] },
  { list: 'new-b/_passes.json', from: ['new-b'] },
  { list: 'new-c/IDS.txt', from: ['new-c'] },
  { list: 'new-d/IDS.txt', from: ['new-d', 'new-e'] },
  { list: 'new-e/IDS.txt', from: ['new-e'] },
  { list: 'all-cases2/BACK.txt', from: ['all-cases3'] },
  { ids: ['fries-food-truck', 'classic-beach-streetcar', 'mountain-bike-adventure-van', 'police-car-and-muscle-car-chase', 'the-lord-of-the-rings-sauron-s-helmet'].map((i) => `lego-lego-${i}`), from: ['all-lego-c'] },
  { list: 'all-lego-g/IDS.txt', from: ['all-lego-g'] },
  { list: 'all-lego-d/IDS.txt', from: ['all-lego-d'] },
  { list: 'all-lego-e/IDS.txt', from: ['all-lego-e'] },
  { ids: ['valentino-uomo-born-in-roma-extradose-parfum-100', 'valentino-donna-born-in-roma-green-stravaganza-edp-100'], from: ['all-letters4'] },
  { list: 'cx-fix/IDS.txt', from: ['cx-fix'] },
  { list: 'cx-animals/IDS.txt', from: ['cx-animals'] },
  { list: 'all-tech3/IDS-invictus.txt', from: ['all-tech3b'] },
  { ids: ['viktor-rolf-flowerbomb-extreme-intense-edp-100'], from: ['all-letters3'] },
  { ids: ['lego-lego-passenger-airplane', 'lego-lego-nike-dunk-x-lego-set'], from: ['cx-scenes-a', 'cx-scenes-b'] },
  { ids: ['evyan-white-shoulders-cologne-81'], from: ['all-letters3'] },
  { ids: ['hugo-boss-boss-bottled-elixir-parfum-100'], from: ['all-letters2'] },
  { list: 'all-letters6/IDS.txt', from: ['all-letters6'] },
  { list: 'all-letters3/IDS4.txt', from: ['all-letters3'] },
  { list: 'all-forms3/IDS.txt', from: ['all-forms3'] },
  { list: 'shared/golf-f-ids.txt', from: ['all-golf-f'] },
  { list: 'all-golf-e/IDS.txt', from: ['all-golf-e'] },
  { list: 'all-golf-d/IDS.txt', from: ['all-golf-d'] },
  { list: 'all-golf-d/IDS2.txt', from: ['all-golf-d'] },
];
/** Of folders with the same version, the first here. Also the order they merge in. */
const LEADS = ['all-tech2', 'all-tech3', 'all-golf2', 'all-golf-c', 'all-golf-d', 'all-golf-e', 'all-golf-f', 'all-cases2', 'all-cases3', 'merge-cases', 'all-tubes2', 'all-glass', 'all-forms', 'all-forms2', 'all-forms3', 'num2f', 'all-letters2', 'all-letters3', 'all-letters4', 'all-letters5', 'all-letters6', 'num2', 'all-tech3b', 'all-odd', 'all-lego', 'all-lego-b', 'all-lego-c', 'all-lego-d', 'all-lego-e', 'all-lego-g', 'cx-ships', 'cx-objects', 'cx-scenes-a', 'cx-scenes-b', 'cx-animals', 'cx-fix', 'new-a', 'new-b', 'new-c', 'new-d', 'new-e'];
/** The raw first versions, and what merge-cases put together: a lead's own work beats them however old it is. new-f holds test copies of other folders' LEGO. */
const HELPERS = ['new-f', 'all-cases4', 'all-cases5', 'all-cases6', 'all-odd', 'all-glass-b', 'all-forms-b', 'all-golf-b', 'all-cases-b', 'all-tubes-b', 'all-tech-b', 'all-letters-b', 'all-letters-c', 'all-letters-d', 'cx-cases', 'cx-forms', 'cx-golfc', 'cx-num', 'cx-tubes', 'cx-studs'];
const FOLDERS = [...new Set([...LEADS, ...HELPERS])];
/** Earlier rounds, already here, and the local model's tries, which the ledger doesn't count. */
const PAST = /^(ask-|hy-|r3|(letters|caps|color|cases|golf|tech|tubes)$)/;

const stop = (...lines) => {
  console.error(lines.join('\n'));
  process.exit(1);
};
const say = (title, list) => list.length && console.log(`\n${title} (${list.length})\n${list.map((l) => `  ${l}`).join('\n')}`);

const ASK = `
import json, os, re, hashlib, glob, io, contextlib
ask = json.loads(${JSON.stringify(JSON.stringify({ folders: FOLDERS, lists: WINS.flatMap((w) => w.list ?? []), fixes: Object.keys(FIXES) }))})
g = {}
with contextlib.redirect_stdout(io.StringIO()): exec(open('shared/ledger.py').read().split('if len(sys')[0], g)
def ids(f):
    if not os.path.exists(f): return []
    return [x['id'] if isinstance(x, dict) else x for x in json.load(open(f))]
def sha(p): return hashlib.sha256(open(p, 'rb').read()).hexdigest()
out = {}
for d in ask['folders']:
    has = set(ids(d + '/_passes.json'))
    listed = {}
    for f in sorted(glob.glob(d + '/apps/web/three-items*/_passes.json')):
        for i in ids(f): listed[i] = os.path.dirname(f)
    has |= set(listed)
    for p in glob.glob(d + '/apps/web/three-items*/*.json'):
        if '-joint/' in p: continue
        i = os.path.basename(p)[:-5]
        # Moved to another family there: the older file stays behind, and three-merge.mjs takes the listed one.
        if listed.get(i, os.path.dirname(p)) != os.path.dirname(p): continue
        if i not in has or i not in g['ok']: continue
        t = open(p).read(); here = os.path.dirname(p) + '/'
        own = sorted(set(re.findall(r'"(' + re.escape(i) + r'[\\w.-]*\\.(?:skin\\.webp|mesh\\.bin))"', t)))
        lost = [f for f in own if not os.path.exists(here + f)]
        kept = [f for f in own if f not in lost]
        said = re.search(r'"review":\\s*"([^"]*)"', t)
        out.setdefault(i, {})[d] = {'version': hashlib.sha256((re.sub(r'"review":\\s*"[^"]*",?', '', t) + ''.join(sha(here + f) for f in kept)).encode()).hexdigest(),
            'at': max(os.path.getmtime(x) for x in [p] + [here + f for f in kept]), 'lost': lost, 'review': said and said.group(1)}
dirs = sorted(d.split('/')[0] for d in glob.glob('*/apps/web/three-items'))
names = {e['image'].split('/')[-1].split('.')[0]: e['title'] for e in json.load(open('catalog.json'))}
since = {}
for l in ask['fixes']:
    for i in open(l).read().split(): since[i] = max(since.get(i, 0), os.path.getmtime(l))
print(json.dumps({'since': since, 'names': names, 'notes': sha('shared/MERGE-NOTES.md')[:12], 'dirs': dirs, 'ok': sorted(g['ok']), 'found': out, 'lists': {l: (ids(l) if l.endswith('.json') else open(l).read().split()) if os.path.exists(l) else None for l in ask['lists']}}))
`;
const { ok, found, since, lists, dirs, notes, names } = JSON.parse(execFileSync('ssh', [HOST, 'cd wildcard-3d && python3 -'], { input: ASK, encoding: 'utf8', maxBuffer: 1e9 }));
const gone = Object.entries(lists).filter(([, l]) => !l).map(([f]) => f);
if (gone.length) stop(`Not on the Studio any more: ${gone.join(', ')}. Is MERGE-NOTES.md still as WINS here says?`);

const here = new Set(passedItems().map((i) => i.id));
const from = new Map();
const [none, waiting, lost, unreviewed, judged, marked] = [[], [], [], [], [], []];
for (const id of ok.filter((i) => !here.has(i) || since[i])) {
  const all = found[id];
  if (!all) {
    none.push(id);
    continue;
  }
  const rule = WINS.find((w) => (w.ids ?? lists[w.list]).includes(id));
  let folder;
  if (rule) {
    folder = rule.from.find((f) => all[f]);
    if (!folder) {
      waiting.push(`${id}: ${rule.from.join(' or ')} should win, but only ${Object.keys(all).join(', ')} has passed it`);
      continue;
    }
    if (since[id] && stillOld(all[folder], since[id], Object.keys(all).filter((f) => f !== folder && all[f].at <= since[id]).map((f) => all[f].version))) {
      waiting.push(`${id}: reopened, and ${folder} still has the old version`);
      continue;
    }
  } else {
    const leads = Object.keys(all).filter((f) => !HELPERS.includes(f));
    const versions = new Map();
    for (const f of leads.length ? leads : Object.keys(all)) versions.set(all[f].version, [...(versions.get(all[f].version) ?? []), f]);
    // A copy may look newer than what it was copied from: a version is as old as its first folder.
    const made = (fs) => Math.min(...fs.map((f) => all[f].at));
    const best = [...versions.values()].sort((a, b) => made(b) - made(a))[0];
    folder = FOLDERS.find((f) => best.includes(f));
    if (versions.size > 1) judged.push(`${id}: ${folder}, made last of ${[...versions.values()].map((v) => v[0]).join(', ')}`);
  }
  const it = all[folder];
  if (it.lost.length) lost.push(`${id} in ${folder}: ${it.lost.join(', ')}`);
  else if (it.review && it.review !== 'pass') {
    // Its maker finished it elsewhere: this copy is an older one, and marking it would show the wrong model.
    const done = Object.keys(all).filter((f) => !all[f].review || all[f].review === 'pass');
    if (done.length) unreviewed.push(`${id}: ${folder} should win but says "${it.review}"; finished in ${done.join(', ')}`);
    else {
      marked.push(`${id} in ${folder}: "${it.review}"`);
      from.set(folder, [...(from.get(folder) ?? []), id]);
    }
  } else from.set(folder, [...(from.get(folder) ?? []), id]);
}
const steps = [...from].sort((a, b) => FOLDERS.indexOf(a[0]) - FOLDERS.indexOf(b[0]));
const coming = steps.reduce((n, [, l]) => n + l.length, 0);
console.log(`Accepted ${ok.length}. Here already ${ok.filter((i) => here.has(i)).length}. To come ${coming}, from ${steps.length} folders:`);
for (const [f, l] of steps) console.log(`  ${f}: ${l.length}`);
if (notes !== NOTES) console.log(`\nMERGE-NOTES.md HAS CHANGED since WINS here was written from it: read it, bring WINS up to date, and set NOTES to '${notes}'.`);
say('NEW FOLDERS this script does not know: nothing is taken from them until LEADS and WINS say so', dirs.filter((d) => !FOLDERS.includes(d) && !PAST.test(d)));
say('Not in the notes, so the one made last', judged);
say('Accepted, but not marked "pass": they become "pass" here', marked);
const again = steps.flatMap(([, l]) => l).filter((id) => here.has(id));
say('Already here, sent back and repaired since: the repaired version takes its place', again);
say('Already here, sent back and NOT repaired yet: shown as it was', Object.keys(since).filter((id) => here.has(id) && !again.includes(id)));
say('LEFT OUT, the copy that should win is not finished', unreviewed);
say('LEFT OUT, the folder that should win has not passed it', waiting);
say('LEFT OUT, a file is missing', lost);
say('LEFT OUT, no folder has it', none);
if (dry) process.exit(0);

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' });
if (notes !== NOTES && !args.includes('--old-notes')) stop('\nNothing was changed. (--old-notes goes on all the same.)');
if (git('status', '--porcelain').trim()) stop('\nThis checkout has changes of its own: commit them first.');
const undo = () => {
  git('reset', '-q', '--hard');
  git('clean', '-fdq', 'apps/web/src/art/three', 'apps/web/scripts/three-fit', ':(glob)apps/web/three-items*/**');
};
const bad = [];
for (const [folder, ids] of steps) {
  const r = spawnSync('node', ['--no-warnings', fileURLToPath(new URL('three-merge.mjs', import.meta.url)), `${HOST}:wildcard-3d/${folder}`, '--ids', ids.join(','), '--passed', ids.join(','), '--again', ids.filter((id) => here.has(id)).join(',')], { encoding: 'utf8', maxBuffer: 1e9 });
  console.log(`${r.status ? 'STOPPED' : 'done'}  ${folder} (${ids.length})`);
  // It goes on after a stop, so that one run names everything there is to settle.
  if (r.status) bad.push(`${folder}\n${`${r.stdout}\n${r.stderr}`.slice(Math.max(0, `${r.stdout}\n${r.stderr}`.search(/^(CONFLICTS|PROBLEMS)/m)))}`);
}
if (bad.length) {
  undo();
  stop('\nNothing was changed. To settle:', ...bad);
}
// LEGO sets scored with the deep depth picture need its mark in their mesh, again after every copy.
const web = fileURLToPath(new URL('..', import.meta.url));
for (const dir of readdirSync(web).filter((d) => d.startsWith('three-items') && readdirSync(web + d).some((f) => /^lego-.*\.mesh\.bin$/.test(f)))) {
  const r = spawnSync('node', [fileURLToPath(new URL('three-fit/lego/deep.mjs', import.meta.url)), web + dir], { encoding: 'utf8' });
  console.log(`\nDeep LEGO sets in ${dir}\n${r.stdout}`);
  if (r.status) {
    undo();
    stop('\nNothing was changed. deep.mjs stopped:', r.stderr);
  }
}
// In a new process: a family's folder may be new since this one listed them.
const listed = new Set(JSON.parse(execFileSync('node', ['--input-type=module', '-e', `import { passedItems } from ${JSON.stringify(new URL('three-items.mjs', import.meta.url).href)}; console.log(JSON.stringify(passedItems().map((i) => i.id)))`], { encoding: 'utf8', maxBuffer: 1e9 })));
const absent = steps.flatMap(([, l]) => l).filter((id) => !listed.has(id));
if (absent.length) {
  undo();
  stop(`\nNothing was changed: ${absent.length} did not arrive: ${absent.join(', ')}`);
}
// The site shows an item only if it is listed and its own mark, if it has one, is "pass".
const marks = JSON.parse(execFileSync('node', ['--input-type=module', '-e', `import { readFileSync } from 'node:fs'; import { itemFile, passedItems } from ${JSON.stringify(new URL('three-items.mjs', import.meta.url).href)}; console.log(JSON.stringify(passedItems().map(({ id }) => [id, itemFile(id + '.json')]).map(([id, f]) => [id, f ? JSON.parse(readFileSync(f, 'utf8')).review ?? 'pass' : 'no file'])))`], { encoding: 'utf8', maxBuffer: 1e9 }));
const { hidden, uncounted } = shownCheck(marks, ok);
if (hidden.length) {
  undo();
  stop(`\nNothing was changed: ${hidden.length} accepted items would not be shown:`, ...hidden.map((l) => `  ${l}`));
}
say('Shown here, but not accepted on the Studio', uncounted);
// Names: from our catalog (catalog.json on the Studio) where the maker left the id.
const { gave, nameless } = nameAll(fileURLToPath(new URL('..', import.meta.url)), names);
say('Named from our catalog', gave);
say('NO NAME in our catalog: these show their id', nameless);
console.log(`\n${listed.size} items here. Nothing is committed. Next: three:stills, types, tests, then commit.`);
