/** Link previews and tab titles by page (12 Dec 2026 user test, desktop-07). */
import { describe, expect, it } from 'vitest';
import { PREVIEW_BOT, previewFor } from '../deploy/worker';

const packs = [{ slug: 'minis', name: 'Deuce', shelfLabel: 'For Him', priceCents: '1500', description: 'Minis from the houses everyone knows.' }];

describe('a page link previews as itself', () => {
  it('a pack: its name, shelf, price and line, at its own address', () => {
    expect(previewFor('/packs/minis', packs)).toEqual({ title: 'Deuce · For Him · $15 · Wildcard', description: 'Minis from the houses everyone knows.', url: 'https://ripwildcard.com/packs/minis' });
  });
  it('a tab: its name', () => {
    expect(previewFor('/collection', null)).toEqual({ title: 'Collection · Wildcard', description: null, url: 'https://ripwildcard.com/collection' });
    expect(previewFor('/profile/fairness', null).title).toBe('Profile · Wildcard');
  });
  it('an unknown pack or no shelf list: still its own address, the plain title', () => {
    expect(previewFor('/packs/nope', packs)).toEqual({ title: 'Packs · Wildcard', description: null, url: 'https://ripwildcard.com/packs/nope' });
    expect(previewFor('/', null).url).toBe('https://ripwildcard.com/');
  });
  it('knows the preview fetchers and not a phone', () => {
    expect(PREVIEW_BOT.test('Mozilla/5.0 (Macintosh) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0')).toBe(true);
    expect(PREVIEW_BOT.test('WhatsApp/2.23.20.0 A')).toBe(true);
    expect(PREVIEW_BOT.test('Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1')).toBe(false);
  });
});
