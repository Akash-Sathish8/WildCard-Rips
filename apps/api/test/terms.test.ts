/**
 * Players agree again whenever the Terms change (Robby, 2026-12-31). The app asks when
 * TERMS_VERSION moves, so changed words with the old version would reach nobody.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { TERMS_VERSION } from '../src/terms';

/** The words of each version. A change to terms.html adds a line here; never edit one that shipped. */
const WORDS: Record<string, string> = {
  '2026-12-31': 'c626de1a24bea9ad',
};

const html = readFileSync(new URL('../../web/public/terms.html', import.meta.url), 'utf8');
/** What a player reads: markup, links and spacing can change without asking anyone. */
const words = (/<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

it('changed Terms come with a new TERMS_VERSION, so everyone is asked again', () => {
  expect(words.length).toBeGreaterThan(1000);
  const hash = createHash('sha256').update(words).digest('hex').slice(0, 16);
  expect(WORDS[TERMS_VERSION], `The Terms changed: set TERMS_VERSION (apps/api/src/terms.ts) to today and add '<version>': '${hash}' to WORDS`).toBe(hash);
});

it('the page is dated the version players accept', () => {
  const [y, m, d] = TERMS_VERSION.split('-').map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d)).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
  expect(words).toContain(`Last updated ${date}`);
});
