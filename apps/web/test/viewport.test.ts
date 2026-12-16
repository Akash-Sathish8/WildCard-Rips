import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sheetScale } from '../src/design/viewport';

const src = join(__dirname, '../src');
const cssFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? cssFiles(path) : name.endsWith('.css') ? [path] : [];
  });

describe('the medium sheet scale', () => {
  it('is (W - 16) / W: 8pt in from both sides', () => {
    expect(sheetScale(402)).toBeCloseTo(386 / 402, 6);
    expect(sheetScale(390)).toBeCloseTo(374 / 390, 6);
    expect(sheetScale(320)).toBeCloseTo(304 / 320, 6);
  });

  it('is always a sane positive scale', () => {
    for (const w of [0, 8, 16, 17, 100, 320, 767, 5000, Number.NaN]) {
      const s = sheetScale(w);
      expect(s).toBeGreaterThanOrEqual(0.9);
      expect(s).toBeLessThanOrEqual(1);
    }
  });

  it('never comes from CSS trig (Safari 26.5 made tan(atan2()) negative and the sheet had no height)', () => {
    for (const file of cssFiles(src)) {
      // Comments may name the functions; declarations may not use them.
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(code, file).not.toMatch(/\b(atan2|atan|tan|sin|cos|asin|acos)\(/);
    }
  });
});

describe('the bottom of the screen', () => {
  it('a large sheet’s last control clears the home indicator: Whop’s checkout too', () => {
    const wallet = readFileSync(join(src, 'features/wallet/wallet.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.deposit-checkout\s*\{([^}]*)\}/.exec(wallet)?.[1] ?? '';
    expect(rule).toMatch(/padding-bottom:\s*max\(16px,\s*var\(--safe-bottom\)\)/);
  });
});
