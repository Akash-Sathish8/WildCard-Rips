/**
 * One word for one idea on every screen (12 Dec 2026 user test, new-player-12, iphone-07): the
 * player's bottles are their "collection", and paying the difference to open a pack is "Add funds
 * and rip". Older variants are banned from what the app shows (strings and JSX text; comments are
 * free to mention them).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../src');
const BANNED: [RegExp, string][] = [
  [/Deposit and rip/i, 'Add funds and rip'],
  [/Pay and rip/i, 'Add funds and rip'],
  [/\bin your vault\b/i, 'In your collection'],
  [/\b(Rip Pack|View Pack|Rip Another|Sell Back|Ship It|Add Funds)\b/, 'sentence case'],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'preview' ? [] : files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** The file without its comments: what the screens can show. */
const shown = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('the app says one thing one way', () => {
  for (const [banned, instead] of BANNED) {
    it(`never shows ${banned.source} (use ${instead})`, () => {
      const hits = files(SRC).flatMap((f) =>
        shown(readFileSync(f, 'utf8'))
          .split('\n')
          .filter((line) => banned.test(line))
          .map((line) => `${f.slice(SRC.length + 1)}: ${line.trim()}`),
      );
      expect(hits).toEqual([]);
    });
  }
});
