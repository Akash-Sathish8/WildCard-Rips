import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fragranceName, fragranceNames, fragranceTitle, parseFragranceCatalog, type FragranceCatalogItem } from '../src';

const catalogJson = JSON.parse(readFileSync(new URL('../../../../docs/fragrance-catalog.json', import.meta.url), 'utf8')) as {
  pools: Record<string, FragranceCatalogItem[]>;
};
const products = [...new Map(Object.values(catalogJson.pools).flatMap((p) => p.map((c) => [c.key, c] as const))).values()];

describe('how a fragrance is named on screen', () => {
  it('says the house once', () => {
    expect(fragranceNames('Coach', 'Coach')).toEqual({ brand: null, name: 'Coach', label: 'Coach' });
    expect(fragranceNames('Jessica McClintock', 'Jessica Mcclintock')).toEqual({ brand: null, name: 'Jessica McClintock', label: 'Jessica McClintock' });
    expect(fragranceNames('Hugo Boss', 'Boss Bottled')).toEqual({ brand: 'Hugo Boss', name: 'Boss Bottled', label: 'Hugo Boss Bottled' });
    expect(fragranceNames('Giorgio Armani', 'Armani Code').label).toBe('Giorgio Armani Code');
    expect(fragranceNames('Carolina Herrera', 'Herrera').label).toBe('Carolina Herrera');
    expect(fragranceNames('Giorgio Armani', 'Emporio Armani Stronger With You')).toEqual({
      brand: 'Emporio Armani',
      name: 'Stronger With You',
      label: 'Emporio Armani Stronger With You',
    });
    expect(fragranceNames('Creed', 'Aventus')).toEqual({ brand: 'Creed', name: 'Aventus', label: 'Creed Aventus' });
    // A name that repeats itself is the real name: said in full (Akash, 13 Dec 2026).
    expect(fragranceNames('Juicy Couture', 'Couture Couture By').label).toBe('Juicy Couture Couture Couture');
  });

  it("cleans what the feed leaves in a name, and leaves names that hold the house's word", () => {
    expect(fragranceName('Yves Saint Laurent', "La Nuit De L'Homme Yves Saint Laurent Le Parfum")).toBe("La Nuit de L'Homme Le Parfum");
    expect(fragranceName('Yves Saint Laurent', 'Mon Paris Intensement Ysl  ')).toBe('Mon Paris Intensement');
    expect(fragranceName('BDK Parfums', 'Bdk Gris Charnel')).toBe('Gris Charnel');
    expect(fragranceName('Ariana Grande', 'Sweet Like Candy By')).toBe('Sweet Like Candy');
    expect(fragranceName('Donna Karan', 'Dkny Be Delicious')).toBe('DKNY Be Delicious');
    expect(fragranceName('Tom Ford', 'Eau De Soleil Blanc')).toBe('Eau de Soleil Blanc');
    expect(fragranceName('Burberry', 'My Burberry Black')).toBe('My Burberry Black');
    expect(fragranceName('Dior', 'Miss Dior Blooming Bouquet')).toBe('Miss Dior Blooming Bouquet');
    expect(fragranceName('Tommy Hilfiger', 'Tommy Girl')).toBe('Tommy Girl');
    expect(fragranceName('Dior', "J'adore")).toBe("J'adore");
  });

  it('a title does not repeat the concentration the name already ends in', () => {
    const item = (over: Partial<FragranceCatalogItem>): FragranceCatalogItem =>
      ({ brand: 'Rabanne', name: 'Phantom Parfum', conc: 'parfum', ml: 100, condition: 'sealed', family: 'woody', key: 'k', guide: 100, units: 1, ...over }) as FragranceCatalogItem;
    expect(fragranceTitle(item({}))).toBe('Rabanne Phantom Parfum 100 ml');
    expect(fragranceTitle(item({ brand: 'Elie Saab', name: 'Le Parfum', conc: 'edp', ml: 90 }))).toBe('Elie Saab Le Parfum EDP 90 ml');
    expect(fragranceTitle(item({ brand: 'Coach', name: 'Coach', conc: 'edp', ml: 10 }))).toBe('Coach EDP 10 ml');
  });

  // Names whose own wording repeats a word: checked by hand, they are the fragrance's name.
  const REAL_REPEATS = [/\bI Love Love\b/, /\bBora Bora\b/, /\bLou Lou\b/, /\bAnais Anais\b/, /\bCouture Couture\b/];

  it('no title in the catalog says a word twice in a row', () => {
    const doubled = products
      .map((c) => fragranceTitle(c))
      .filter((t) => /\b([\p{L}\p{N}#&']+) \1\b/iu.test(t) && !REAL_REPEATS.some((r) => r.test(t)));
    expect(doubled).toEqual([]);
  });

  it('every product still has its own title, and none is cut to nothing', () => {
    expect(() => parseFragranceCatalog(catalogJson)).not.toThrow();
    const titles = new Map<string, string>();
    for (const c of products) {
      const t = fragranceTitle(c);
      expect(t.length, c.key).toBeGreaterThan(8);
      expect(titles.get(t) ?? c.key, `"${t}"`).toBe(c.key);
      titles.set(t, c.key);
      const shown = fragranceNames(c.brand, c.name);
      expect(shown.name.trim(), c.key).not.toBe('');
      expect(shown.label, c.key).not.toMatch(/\s{2,}|^\s|\s$/);
    }
  });
});
