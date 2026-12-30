import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { check, folderStore, neededFiles, pull, push } from './three-assets.mjs';

const SKIN = 'three-items-tech/tech-a.skin.webp';
const files = [SKIN, 'three-items/b.mesh.bin', 'three-stills/b.s.webp'];
let root, here, there, store;
const put = (dir, file, body) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), body);
};
const stored = () => readdirSync(join(root, 'store'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile());

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'three-assets-'));
  [here, there] = [join(root, 'here'), join(root, 'there')];
  store = folderStore(join(root, 'store'));
  files.forEach((f, i) => put(here, f, Buffer.from([i, 1, 2, 255])));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('three-assets', () => {
  it('goes to the store and comes back the same somewhere else', () => {
    const { list, added } = push(store, files, here);
    expect(added).toBe(3);
    expect(push(store, files, here).added).toBe(0);
    expect(pull(store, list, there)).toEqual({ had: 0, got: 3, problems: [] });
    for (const f of files) expect(readFileSync(join(there, f))).toEqual(readFileSync(join(here, f)));
    expect(pull(store, list, there)).toEqual({ had: 3, got: 0, problems: [] });
    expect(check(list, files, there)).toEqual([]);
  });

  it('keeps the file before when one changes, so an older list still works', () => {
    const old = push(store, files, here).list;
    put(here, SKIN, 'new skin');
    const now = push(store, files, here);
    expect(now.added).toBe(1);
    expect(stored()).toHaveLength(4);
    pull(store, now.list, there);
    expect(readFileSync(join(there, SKIN), 'utf8')).toBe('new skin');
    expect(pull(store, old, there)).toEqual({ had: 2, got: 1, problems: [] });
    expect(readFileSync(join(there, SKIN))).toEqual(Buffer.from([0, 1, 2, 255]));
  });

  it('stores nothing when a file is missing', () => {
    rmSync(join(here, SKIN));
    expect(push(store, files, here)).toMatchObject({ missing: [SKIN], added: 0, list: {} });
    expect(store.has('0'.repeat(64), SKIN)).toBe(false);
  });

  it('writes nothing that is damaged, missing in the store or not a 3D file', () => {
    const { list } = push(store, files, here);
    const [a, b] = stored();
    writeFileSync(join(a.parentPath, a.name), 'damaged');
    rmSync(join(b.parentPath, b.name));
    const { got, problems } = pull(store, { ...list, '../out.webp': list[SKIN], 'three-items/../../x.webp': list[SKIN] }, there);
    expect(got).toBe(1);
    expect(problems.map((p) => p.split(': ')[1]).sort()).toEqual(['damaged in the store', 'not a 3D file', 'not a 3D file', 'not in the store']);
    expect(readdirSync(there, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())).toHaveLength(1);
  });

  it('says what is not pushed and what is different here', () => {
    const { list } = push(store, files, here);
    put(here, SKIN, Buffer.from([9, 1, 2, 255]));
    expect(check(list, [...files, 'three-items/c.mesh.bin'], here)).toEqual(['three-items/c.mesh.bin: not in the list, push it', `${SKIN}: different here`]);
  });

  // The files themselves aren't in git, so this is all a checkout without them can tell.
  it('lists exactly the files the items need', () => {
    const list = JSON.parse(readFileSync(new URL('three-assets.json', import.meta.url), 'utf8'));
    expect(Object.keys(list).sort(), 'models changed: run three:assets push <store> and commit the list').toEqual(neededFiles());
  });
});
