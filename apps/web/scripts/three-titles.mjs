import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

/** An item without a real title (none, or only its id) gets its name from our own catalog. Never a made-up one. */

/** Its title is missing, or is its id, with or without the category in front. */
export const unnamed = (id, title) => !title?.trim() || title === id || (!/\s/.test(title) && id.endsWith(`-${title}`));

/**
 * @param {{ id: string, json: string, entry: { id: string, title?: string } }} item its file as written, and its row in _passes.json
 * @param {Record<string, string>} names id to title, from the catalog
 * @returns {{ json: string, title: string } | null | undefined} null: it has a name. undefined: the catalog has none for it.
 */
export function named({ id, json, entry }, names) {
  const own = JSON.parse(json).title;
  if (!unnamed(id, own) && !unnamed(id, entry.title)) return null;
  const title = unnamed(id, own) ? names[id]?.trim() : own;
  if (!title || unnamed(id, title)) return undefined;
  if (own === title) return { json, title };
  // The rest of the file stays as its maker wrote it.
  const at = own === undefined ? -1 : json.search(/"title"\s*:/);
  const put = at < 0 ? json.replace('{', () => `{"title":${JSON.stringify(title)},`) : json.slice(0, at) + json.slice(at).replace(/("title"\s*:\s*)(null|"(?:[^"\\]|\\.)*")/, (_, k) => k + JSON.stringify(title));
  if (JSON.parse(put).title !== title) throw new Error(`${id}: its title could not be set`);
  return { json: put, title };
}

/** Every listed item in the three-items folders under `web/`: its file and its row, both. */
export function nameAll(web, names) {
  const [gave, nameless] = [[], []];
  for (const dir of readdirSync(web).filter((d) => /^three-items/.test(d) && existsSync(`${web}${d}/_passes.json`))) {
    const file = `${web}${dir}/_passes.json`;
    const titles = new Map();
    const text = readFileSync(file, 'utf8');
    for (const entry of JSON.parse(text)) {
      const at = `${web}${dir}/${entry.id}.json`;
      const got = named({ id: entry.id, json: readFileSync(at, 'utf8'), entry }, names);
      if (got === undefined) nameless.push(entry.id);
      if (!got) continue;
      writeFileSync(at, got.json);
      titles.set(entry.id, got.title);
      gave.push(`${entry.id}: ${got.title}`);
    }
    if (!titles.size) continue;
    // One item, one line (three-merge.mjs writes it so): only the renamed lines change.
    const lines = text.split('\n').map((line) => {
      const row = /\{.*\}/.exec(line)?.[0];
      const title = row && titles.get(JSON.parse(row).id);
      if (!title) return line;
      const { id, title: _, ...rest } = JSON.parse(row);
      return line.replace(row, () => `{${Object.entries({ id, title, ...rest }).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')}}`);
    });
    writeFileSync(file, lines.join('\n'));
  }
  return { gave, nameless };
}

/** A reopened item's copy that is still the faulty one: last touched before it was sent back, or the same as a copy
 * kept from before. `old`: versions known from before in other folders. */
export const stillOld = ({ at, version }, since, old) => at <= since || old.includes(version);

/**
 * What the site would do with each item here.
 * @param {[string, string][]} marks id and its own `review`
 * @param {string[]} ok every id accepted on the Studio
 * @returns {{ hidden: string[], uncounted: string[] }} accepted but not shown, and shown but not accepted
 */
export function shownCheck(marks, ok) {
  const accepted = new Set(ok);
  return {
    hidden: marks.filter(([id, mark]) => accepted.has(id) && mark !== 'pass').map(([id, mark]) => `${id}: "${mark}"`),
    uncounted: marks.filter(([id, mark]) => !accepted.has(id) && mark === 'pass').map(([id]) => id),
  };
}
