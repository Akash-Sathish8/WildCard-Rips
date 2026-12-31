/**
 * The list of every item's 3D model as it travels in the first download (vite.config.ts writes it,
 * items3d.ts reads it). Names were most of it: 1,470 of them were 69 KB, ahead of everything on
 * screen. An item already says its model's name (its picture's address), so the list only has to
 * answer "is there one, and which still": a short key made from the name, and the still's hash. The keys
 * are in order, so each is written as how far it is from the one before.
 *
 * A category whose every item has a model (Gaming) isn't listed at all: it is the start of its names
 * and one hash for all its stills, however many there are.
 */
const STEP = 3;
const HASH = 6;
const STRIDE = STEP + HASH;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** The longest step three characters hold; a wider gap is crossed on rows without a hash. */
const FURTHEST = 64 ** STEP - 1;
const NOTHING = '-'.repeat(HASH);

/** 24 bits of a name (FNV-1a, folded). `seed`: another set of keys, when two names share one. */
export function modelKey(id: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  return (h ^ (h >>> 24)) & 0xffffff;
}

export interface ModelEntry {
  id: string;
  /** The still's hash (letters and digits, at most six). */
  hash: string;
  /** Comes in a box of its own (LEGO). */
  box?: boolean;
}

/** Every model whose name starts with `prefix`, all with the same hash; no hash: this build has none of them. */
export interface ModelFamily {
  prefix: string;
  hash: string;
}

/** `seed.models.boxedModels[.prefix=hash …]`: each model the step to its key and its hash, no two with the same key. */
export function packModels(entries: readonly ModelEntry[], families: readonly ModelFamily[] = []): string {
  const bad = entries.find((e) => !/^[A-Za-z0-9]{1,6}$/.test(e.hash));
  if (bad) throw new Error(`${bad.id}: a still's hash is one to six letters and digits, not "${bad.hash}"`);
  let seed = 0;
  while (new Set(entries.map((e) => modelKey(e.id, seed))).size !== entries.length) if (++seed > 1000) throw new Error('No seed gives every model a key of its own: is one listed twice?');
  const step = (n: number) => DIGITS[n >>> 12]! + DIGITS[(n >>> 6) & 63]! + DIGITS[n & 63]!;
  const rows = (box: boolean) => {
    let last = 0;
    let out = '';
    for (const { key, hash } of entries.filter((e) => !!e.box === box).map((e) => ({ key: modelKey(e.id, seed), hash: e.hash })).sort((a, b) => a.key - b.key)) {
      for (; key - last > FURTHEST; last += FURTHEST) out += step(FURTHEST) + NOTHING;
      out += step(key - last) + hash.padEnd(HASH, '-');
      last = key;
    }
    return out;
  };
  return [seed, rows(false), rows(true), ...families.map((f) => `${f.prefix}=${f.hash}`)].join('.');
}

/** Reads what packModels wrote: a model's still, by its name; null when there is no such model. */
export function readModels(packed: string): (id: string) => { hash: string; box: boolean } | null {
  const [seed = '0', plain = '', boxed = '', ...rest] = packed.split('.');
  const lists = [plain, boxed];
  const families = rest.map((f) => f.split('=') as [string, string]);
  /** Where each key's hash is, in the list it is in. Read once, when the first item asks. */
  let found: Map<number, { box: boolean; at: number }> | null = null;
  const read = () => {
    const all = new Map<number, { box: boolean; at: number }>();
    lists.forEach((rows, list) => {
      let key = 0;
      for (let at = 0; at < rows.length; at += STRIDE) {
        key += [...rows.slice(at, at + STEP)].reduce((n, c) => n * 64 + DIGITS.indexOf(c), 0);
        if (rows[at + STEP] !== '-') all.set(key, { box: list === 1, at: at + STEP });
      }
    });
    return all;
  };
  return (id) => {
    const family = families.find(([prefix]) => id.startsWith(prefix));
    if (family) return family[1] ? { hash: family[1], box: false } : null;
    const row = (found ??= read()).get(modelKey(id, Number(seed)));
    return row ? { hash: lists[row.box ? 1 : 0]!.slice(row.at, row.at + HASH).replace(/-+$/, ''), box: row.box } : null;
  };
}
