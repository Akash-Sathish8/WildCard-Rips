/** Link previews and tab titles by page (12 Dec 2026 user test, desktop-07), and each pack's own picture (W6). */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import OG_IMAGES from '../deploy/og-images.json';
import * as worker from '../deploy/worker';
import { PREVIEW_BOT, previewFor } from '../deploy/worker';

const DEFAULT_IMAGE = 'https://ripwildcard.com/og-home.jpg';

const packs = [{ slug: 'minis', name: 'Deuce', shelfLabel: 'Colognes', priceCents: '1500', description: 'Minis from the houses everyone knows.' }];
const images = { minis: '/og/minis.abc123.jpg' };
const WEB = join(__dirname, '..');

describe('the worker module', () => {
  it('exports only what the Workers runtime can start with (functions and objects)', () => {
    // workerd treats every named export as an entrypoint and refuses to start on anything else:
    // `export const DEFAULT_IMAGE = '...'` stopped the 2026-12-19 web deploy at its pre-deploy check.
    for (const [name, value] of Object.entries(worker)) {
      expect([name, typeof value === 'function' || (typeof value === 'object' && value !== null)]).toEqual([name, true]);
    }
  });
});

describe('a page link previews as itself', () => {
  it('a pack: its name, shelf, price and line, at its own address, with its own picture', () => {
    expect(previewFor('/packs/minis', packs, images)).toEqual({
      title: 'Deuce · Colognes · $15 · Wildcard',
      description: 'Minis from the houses everyone knows.',
      url: 'https://ripwildcard.com/packs/minis',
      image: 'https://ripwildcard.com/og/minis.abc123.jpg',
      imageAlt: 'Deuce pack on Wildcard',
    });
  });
  it('a pack without a picture of its own: the brand card', () => {
    expect(previewFor('/packs/minis', packs, {})).toMatchObject({ image: DEFAULT_IMAGE, imageAlt: 'Wildcard: one random item per pack' });
  });
  it("a pack's picture even when the shelf list couldn't be had", () => {
    expect(previewFor('/packs/minis', null, images)).toMatchObject({ title: 'Packs · Wildcard', image: 'https://ripwildcard.com/og/minis.abc123.jpg' });
  });
  it('a tab: its name and the brand card', () => {
    expect(previewFor('/collection', null, images)).toEqual({ title: 'Collection · Wildcard', description: null, url: 'https://ripwildcard.com/collection', image: DEFAULT_IMAGE, imageAlt: 'Wildcard: one random item per pack' });
    expect(previewFor('/profile/fairness', null, images).title).toBe('Profile · Wildcard');
  });
  it('an unknown pack or no shelf list: still its own address, the plain title, the brand card', () => {
    expect(previewFor('/packs/nope', packs, images)).toEqual({ title: 'Packs · Wildcard', description: null, url: 'https://ripwildcard.com/packs/nope', image: DEFAULT_IMAGE, imageAlt: 'Wildcard: one random item per pack' });
    expect(previewFor('/', null, images).url).toBe('https://ripwildcard.com/');
    // A slug that is a property of every object is not a pack.
    expect(previewFor('/packs/constructor', packs, images).image).toBe(DEFAULT_IMAGE);
  });
  it('knows the preview fetchers and not a phone', () => {
    expect(PREVIEW_BOT.test('Mozilla/5.0 (Macintosh) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0')).toBe(true);
    expect(PREVIEW_BOT.test('WhatsApp/2.23.20.0 A')).toBe(true);
    expect(PREVIEW_BOT.test('Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1')).toBe(false);
  });
});

describe('the pack pictures that ship', () => {
  const entries = Object.entries(OG_IMAGES as Record<string, string>);
  it('there is one per pack, and the worker uses them by default', () => {
    expect(entries.length).toBeGreaterThan(0);
    const [slug, path] = entries[0]!;
    expect(previewFor(`/packs/${slug}`, null).image).toBe(`https://ripwildcard.com${path}`);
  });
  it('every one is a JPEG in public/og, under 300 KB (WhatsApp drops bigger ones), named by its hash', () => {
    for (const [slug, path] of entries) {
      expect(path).toMatch(new RegExp(`^/og/${slug}\\.[0-9a-f]{10}\\.jpg$`));
      const file = join(WEB, 'public', path);
      expect(existsSync(file), file).toBe(true);
      expect(statSync(file).size).toBeLessThan(300_000);
      expect(readFileSync(file).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    }
  });
  it('the page has the tags the worker rewrites', () => {
    const html = readFileSync(join(WEB, 'index.html'), 'utf8');
    for (const tag of ['property="og:image"', 'property="og:image:alt"', 'name="twitter:image"']) expect(html).toContain(tag);
  });
  it('they never go stale in a cache: served immutable', () => {
    expect(readFileSync(join(WEB, 'public', '_headers'), 'utf8')).toMatch(/\/og\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/);
  });
});

describe('the home page picture', () => {
  it('ships, at the size the tags promise, small enough for WhatsApp', () => {
    const file = join(WEB, 'public/og-home.jpg');
    expect(statSync(file).size).toBeLessThan(300_000);
    expect(readFileSync(join(WEB, 'index.html'), 'utf8')).toContain(DEFAULT_IMAGE);
  });
});
