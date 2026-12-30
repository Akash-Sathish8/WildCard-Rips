/**
 * The list of every item's 3D model as it travels in the first download (vite.config.ts writes it,
 * items3d.ts reads it). Names were most of it: 1,470 of them were 69 KB, ahead of everything on
 * screen. An item already says its model's name (its picture's address), so the list only has to
 * answer "is there one, and which still": a short key made from the name, and the still's hash.
 */
const KEY = 4;
const HASH = 6;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** 24 bits of a name (FNV-1a, folded), as four characters. `seed`: another set of keys, when two names share one. */
export function modelKey(id: string, seed: number): string {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  h = (h ^ (h >>> 24)) & 0xffffff;
  return DIGITS[h >>> 18]! + DIGITS[(h >>> 12) & 63]! + DIGITS[(h >>> 6) & 63]! + DIGITS[h & 63]!;
}

export interface ModelEntry {
  id: string;
  /** The still's hash (letters and digits, at most six). */
  hash: string;
  /** Comes in a box of its own (LEGO). */
  box?: boolean;
}

/** `seed.models.boxedModels`: each model a key and its hash, no two with the same key. */
export function packModels(entries: readonly ModelEntry[]): string {
  const bad = entries.find((e) => !/^[A-Za-z0-9]{1,6}$/.test(e.hash));
  if (bad) throw new Error(`${bad.id}: a still's hash is one to six letters and digits, not "${bad.hash}"`);
  let seed = 0;
  while (new Set(entries.map((e) => modelKey(e.id, seed))).size !== entries.length) if (++seed > 1000) throw new Error('No seed gives every model a key of its own: is one listed twice?');
  const rows = (box: boolean) => entries.filter((e) => !!e.box === box).map((e) => modelKey(e.id, seed) + e.hash.padEnd(HASH, '-')).sort().join('');
  return `${seed}.${rows(false)}.${rows(true)}`;
}

const STRIDE = KEY + HASH;

function findRow(rows: string, key: string): string | null {
  let lo = 0;
  let hi = (rows.length / STRIDE) - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const at = mid * STRIDE;
    const k = rows.slice(at, at + KEY);
    if (k === key) {
      let end = at + STRIDE;
      while (end > at + KEY && rows.charCodeAt(end - 1) === 45) end--;
      return rows.slice(at + KEY, end);
    }
    if (k < key) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

/** Reads what packModels wrote: a model's still, by its name; null when there is no such model. */
export function readModels(packed: string): (id: string) => { hash: string; box: boolean } | null {
  const [rawSeed = '0', plain = '', boxed = ''] = packed.split('.');
  const seed = Number(rawSeed);
  return (id) => {
    const key = modelKey(id, seed);
    const p = findRow(plain, key);
    if (p !== null) return { hash: p, box: false };
    const b = findRow(boxed, key);
    return b !== null ? { hash: b, box: true } : null;
  };
}
