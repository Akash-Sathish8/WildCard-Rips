import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { itemLabel, keepUnits } from '../src/lib/itemLabel';

const display = { detail: null, highlight: null, scale: 1, heightCm: null, aspect: null, art: { kind: 'bottle', hints: {} } };

describe('an item on one line', () => {
  it("uses the API's label", () => {
    expect(itemLabel({ title: 'Hugo Boss Bottled EDT 100 ml', display: { ...display, brand: 'Hugo Boss', name: 'Boss Bottled', label: 'Hugo Boss Bottled' } })).toBe('Hugo Boss Bottled');
    expect(itemLabel({ title: 'Coach EDP 10 ml', display: { ...display, brand: null, name: 'Coach', label: 'Coach' } })).toBe('Coach');
  });

  it('still reads an answer from before the label', () => {
    expect(itemLabel({ title: 'Creed Aventus EDP 100 ml', display: { ...display, brand: 'Creed', name: 'Aventus' } })).toBe('Creed Aventus');
    expect(itemLabel({ title: 'A set', display: { ...display, brand: null, name: '' } })).toBe('A set');
  });

  it('no screen joins brand and name itself', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(entry.name) && !path.endsWith('lib/itemLabel.ts')) {
          const text = readFileSync(path, 'utf8');
          if (/\$\{[^}]*\bbrand\b[^}]*\}\s+\$\{[^}]*\bname\b[^}]*\}/i.test(text) || /\[[^\]]*display\.brand,[^\]]*display\.name[^\]]*\]/.test(text)) offenders.push(path);
        }
      }
    };
    walk(join(__dirname, '../src'));
    expect(offenders).toEqual([]);
  });
});

describe('keepUnits', () => {
  it('every full title drawn on a screen goes through it', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith('.tsx') && />\s*\{[\w.]*item\.title\}\s*</.test(readFileSync(path, 'utf8'))) offenders.push(path);
      }
    };
    walk(join(__dirname, '../src'));
    expect(offenders).toEqual([]);
  });
  const NB = '\u00a0';
  it('keeps a size with its unit', () => {
    expect(keepUnits('Eau de Parfum · 100 ml')).toBe(`Eau de Parfum · 100${NB}ml`);
    expect(keepUnits('Parfum · 3.4 fl oz · Tester')).toBe(`Parfum · 3.4${NB}fl${NB}oz · Tester`);
    expect(keepUnits('Right-handed · 34 in')).toBe(`Right-handed · 34${NB}in`);
    expect(keepUnits('256 GB')).toBe(`256${NB}GB`);
    expect(keepUnits('41 mm · Steel')).toBe(`41${NB}mm · Steel`);
  });
  it('leaves words alone', () => {
    expect(keepUnits('Eau de Toilette')).toBe('Eau de Toilette');
    expect(keepUnits('2 in pool')).toBe('2 in pool');
    expect(keepUnits('10 milan')).toBe('10 milan');
  });
});
