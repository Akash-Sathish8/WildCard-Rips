import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../src/', import.meta.url);
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' });
const read = (f: string) => readFileSync(new URL(f, SRC), 'utf8');

/** "Joker", never "JOKER": names and labels show as written (31 Dec 2026). Only the logo is in capitals. */
describe('nothing on the site is set in all caps', () => {
  it('no style turns text into capitals', () => {
    const caps = sources.filter((f) => /\.(css|tsx?)$/.test(f) && /text-transform:\s*uppercase|textTransform:\s*['"]uppercase|small-caps/.test(read(f)));
    expect(caps).toEqual([]);
  });

  it('no drawing or component puts a name in capitals', () => {
    const caps = sources.filter((f) => /\.tsx?$/.test(f) && !f.includes('three/generators') && /\b(name|brand|badge|label|title)\b[^\n;]{0,12}\.toUpperCase\(\)/.test(read(f)));
    expect(caps).toEqual([]);
  });
});
