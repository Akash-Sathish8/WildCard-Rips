import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { borrow } from '../scripts/three-borrow.mjs';

const items = [
  { id: 'cup', folder: 'three-items', own: ['cup.skin.webp'] },
  { id: 'set', folder: 'three-items-lego', own: [] },
  { id: 'half', folder: 'three-items', own: [] },
  { id: 'new', folder: 'three-items', own: ['new.skin.webp'] },
];
const live: Record<string, string> = {
  '/three-items/_stills.json': JSON.stringify({ cup: { hash: 'aaa' }, set: { hash: 'bbb', box: true }, half: { hash: 'ccc' }, gone: { hash: 'ddd' } }),
  '/three-items/cup.skin.webp': 'skin',
  '/assets/stills/cup.aaa.webp': 'cup',
  '/assets/stills/cup.aaa.s.webp': 'small cup',
  '/assets/stills/set.bbb.webp': 'set',
  '/assets/stills/set.bbb.s.webp': 'small set',
  '/assets/stills/set.bbb.b.webp': 'boxed set',
  '/assets/stills/half.ccc.webp': 'half',
};
const site = (files: Record<string, string>) => async (url: string) => {
  const body = files[url.replace('https://live', '')];
  return new Response(body ?? 'Not found', { status: body === undefined ? 404 : 200 });
};
const folder = () => mkdtempSync(join(tmpdir(), 'borrow-'));

it('copies what is live and leaves out an item that is new or missing a still', async () => {
  const web = folder();
  expect(await borrow('https://live', items, web, site(live))).toEqual({ got: 7, without: 2 });
  expect(JSON.parse(readFileSync(join(web, 'three-stills/_index.json'), 'utf8'))).toEqual({ cup: { hash: 'aaa' }, set: { hash: 'bbb', box: true } });
  expect(readFileSync(join(web, 'three-items/cup.skin.webp'), 'utf8')).toBe('skin');
  expect(readFileSync(join(web, 'three-stills/set.b.webp'), 'utf8')).toBe('boxed set');
  expect(existsSync(join(web, 'three-items/new.skin.webp'))).toBe(false);
});

it('does nothing while the live site has no list', async () => {
  const web = folder();
  expect(await borrow('https://live', items, web, site({}))).toEqual({ got: 0, without: 4 });
  expect(existsSync(join(web, 'three-stills'))).toBe(false);
});

it('fails when the live site keeps failing, instead of calling the pictures missing', async () => {
  await expect(borrow('https://live', items, folder(), async () => new Response('<h1>Down</h1>', { status: 503, headers: { 'content-type': 'text/html' } }))).rejects.toThrow('503');
});

it("doesn't take the site's own page for a picture", async () => {
  const web = folder();
  const page = async (url: string) => (url.endsWith('.webp') ? new Response('<html>', { headers: { 'content-type': 'text/html' } }) : site(live)(url));
  expect(await borrow('https://live', items, web, page)).toEqual({ got: 0, without: 4 });
});
