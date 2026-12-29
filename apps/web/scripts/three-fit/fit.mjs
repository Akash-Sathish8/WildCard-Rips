/**
 * Product photos to small 3D descriptions, one JSON each in apps/web/three-items (types in schema.ts).
 *   node --experimental-strip-types scripts/three-fit/fit.mjs [--sample 24] [id …]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isMainThread, parentPort } from 'node:worker_threads';
import { decode } from './lib/image.mjs';
import { HERE, listItems, OUT, shuffle } from './lib/items.mjs';
import { fitPerfume } from './lib/perfume.mjs';
import { pool } from './lib/pool.mjs';
import { apply, findView, PAD } from './lib/view.mjs';
import { fitWallet } from './lib/wallet.mjs';

/** A vision model's view of what a front photo cannot measure. It overrules the script but stays marked as a guess. */
function withAnswers(item, said) {
  if (!said) return item;
  const take = (mine, value) => (mine.value === value ? { ...mine, confidence: said.sure ? 0.9 : 0.7, by: 'script and model' } : { value, confidence: said.sure ? 0.75 : 0.5, by: 'model', script: mine.value });
  if (item.footprint) {
    item.footprint = take(item.footprint, said.footprint);
    if (said.disputed) item.footprint.confidence = Math.min(item.footprint.confidence, 0.45);
    item.glass.clear = take(item.glass.clear, said.clear);
    const cap = item.parts.find((p) => p.kind === 'cap');
    if (cap) cap.material = take(cap.material, said.cap);
  } else {
    const w = item.wallet;
    if (w.type.by === 'script' || w.type.value === said.type) w.type = { ...take(w.type, said.type), confidence: Math.max(w.type.confidence, 0.7) };
    w.fold = take(w.fold, said.fold);
    w.texture = take(w.texture, said.texture);
    if (said.open) item.flags.push('shown open');
  }
  if (said.angled) item.flags.push('angled photo');
  // Only good for the drawing it was given: a new trace needs a new look.
  if (said.read && said.read.of === artSize(item)) item.read = { name: said.read.name, stray: said.read.stray, by: 'model' };
  return item;
}

const artSize = (item) => item.art.reduce((n, p) => n + p.path.length, 0);

function fitOne({ id, photo, title, category, heightCm, facts, named, said }) {
  const img = decode(photo);
  const flat = category === 'wallets';
  const { view, flags } = findView(img, flat);
  const seen = apply(img, view, PAD);
  const got = flat ? fitWallet(seen, title, named) : fitPerfume(seen);
  const item = withAnswers({ v: 1, id, category, title, brand: facts.Brand ?? null, heightCm, view, flags, ...got }, said);
  if (item.symmetry < 0.93 && !flat) item.flags.push('lopsided');
  // At most 15 KB an item: the smaller parts give up their colours by height first.
  for (const kind of ['collar', 'base', 'cap', 'body', 'leather']) if (JSON.stringify(item).length > 15000) for (const p of item.parts) if (p.kind === kind) delete p.fill.levels;
  return JSON.stringify(item);
}

if (!isMainThread)
  parentPort.on('message', (job) => {
    try {
      const text = fitOne(job);
      writeFileSync(`${OUT}${job.id}.json`, text);
      parentPort.postMessage({ id: job.id, bytes: text.length });
    } catch (e) {
      parentPort.postMessage({ id: job.id, error: String(e.stack).slice(0, 300) });
    }
  });
else {
  const t = Date.now();
  const args = process.argv.slice(2);
  let items = await listItems();
  if (args[0] === '--sample') {
    const n = Number(args[1]);
    const w = Math.round(n / 4);
    items = [...shuffle(items.filter((i) => i.category !== 'wallets')).slice(0, n - w), ...shuffle(items.filter((i) => i.category === 'wallets')).slice(0, w)];
  } else if (args.length) items = items.filter((i) => args.includes(i.id));
  const names = `${homedir()}/Documents/WildCard/3d/shapes-2026-12-28.json`;
  const TYPES = { 'bifold wallet': 'bifold', 'card holder': 'card holder', 'money clip': 'money clip', 'long or zip wallet': 'long or zip', 'document holder': 'document holder' };
  const named = new Map(existsSync(names) ? JSON.parse(readFileSync(names, 'utf8')).map((s) => [s.title, TYPES[s.shape]]) : []);
  const answers = existsSync(`${HERE}model-answers.json`) ? JSON.parse(readFileSync(`${HERE}model-answers.json`, 'utf8')) : {};
  // The same scent in another full size is nearly always the same bottle: when the model says otherwise, nobody knows.
  const lines = new Map();
  for (const [id, a] of Object.entries(answers)) {
    const [, name, ml] = /^(.*)-(\d+)$/.exec(id) ?? [];
    if (a.footprint && Number(ml) >= 30) lines.set(name, [...(lines.get(name) ?? []), a]);
  }
  for (const same of lines.values()) if (new Set(same.map((a) => a.footprint)).size > 1) for (const a of same) a.disputed = true;
  mkdirSync(OUT, { recursive: true });
  const done = await pool(new URL(import.meta.url), items.map((i) => ({ ...i, named: named.get(i.title), said: answers[i.id] })));
  const bad = done.filter((d) => d.error);
  const bytes = done.filter((d) => d.bytes).map((d) => d.bytes);
  console.log(`${bytes.length} fitted, ${bad.length} failed, ${(bytes.reduce((a, b) => a + b, 0) / 1e6).toFixed(2)} MB, biggest ${Math.max(...bytes)} B, ${((Date.now() - t) / 1000).toFixed(1)} s`);
  for (const b of bad.slice(0, 5)) console.log(b.id, b.error);
}
