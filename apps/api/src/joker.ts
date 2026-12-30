/** Joker is stocked explicitly as drafts, separately from the standard catalog. */
import { parseFragranceCatalog } from '@rip/category-fragrances';
import { parseRetailCatalog } from '@rip/category-retail';
import type { CategoryCatalog } from '@rip/core';

import { loadCosts } from './stock';
import { chooseJokerTerms, freightCents, jokerRows } from './joker-economics';

function pack(slug: string, shelf: string, classicShape = 'centered') {
  return { slug, pool: slug, name: 'Joker', tier: 'joker', shelf, audience: shelf, price: 5, ev: 86, classicShape, description: '' };
}

// FragranceNet lists these in ounces or simply as a vial on card. Never infer a whole ml.
const vialSizes: Record<string, string> = {
  '305012': 'vial', '480453': 'vial', '527218': 'vial', '511766': 'vial',
  '162503': 'vial on card', '326820': 'vial on card',
  '177131': 'vial on card', '356766': 'vial on card',
  '289840': '0.04 oz vial', '364129': '0.06 oz vial', '505682': '0.04 oz vial',
  '355285': '0.05 oz vial', '437509': '0.02 oz vial', '289860': '0.04 oz vial',
  '364831': '0.05 oz vial', '466727': '0.02 oz vial', '466729': '0.02 oz vial',
  '355284': '0.05 oz vial',
};

function vial(sku: string, brand: string, name: string, family: string, gender: string, guideCents: number, conc = 'edt') {
  return { key: 'vial-' + sku, sku, brand, name, family, gender, guideCents, ml: null, vialSize: vialSizes[sku], conc, condition: 'sealed', vial: true, units: 1 };
}

const golf = {
  '1178078': ['Callaway', 'Supersoft 2025 Green', 'Golf ball', '1 ball', 249],
  '1178080': ['Callaway', 'Supersoft 2025 Orange', 'Golf ball', '1 ball', 249],
  '1178081': ['Callaway', 'Supersoft 2025 Red', 'Golf ball', '1 ball', 249],
  '1178082': ['Callaway', 'Supersoft 2025 Pink', 'Golf ball', '1 ball', 249],
  '2000000058167': ['TaylorMade', 'Tour Response Stripe Orange', 'Golf ball', '1 ball', 399],
  '2000000058168': ['TaylorMade', 'Tour Response Stripe Yellow', 'Golf ball', '1 ball', 399],
  '2000000058169': ['TaylorMade', 'Tour Response Stripe Blue', 'Golf ball', '1 ball', 399],
  '1090944': ['Club Champ', 'Gift Tin', 'Golf accessories', null, 499],
  '2000000035362': ['Hi-Ball', 'Solid Tees 6-Pack', 'Tees', '2¾″', 699],
  '2000000035363': ['Hi-Ball', 'Solid Step Tees 6-Pack', 'Tees', '2¾″', 699],
} as const;

export function jokerProducts(base: CategoryCatalog[]): CategoryCatalog[] {
  const fragrance = parseFragranceCatalog({
    version: 2,
    // Centering these pools clusters draws at $4.99, one cent below the price.
    packs: [pack('joker', 'him', 'standard'), pack('her-joker', 'her', 'standard')],
    pools: {
      joker: [
        vial('511766', 'Diesel', 'Only The Brave', 'woody', 'men', 599, 'edp'),
        vial('162503', 'Juicy Couture', 'Dirty English', 'woody', 'men', 199),
        vial('177131', 'Guy Laroche', 'Drakkar Noir', 'aromatic', 'men', 199),
        vial('289840', 'Dolce & Gabbana', 'Pour Homme', 'aromatic', 'men', 399),
        vial('364129', 'Jimmy Choo', 'Man', 'woody', 'men', 499),
        vial('505682', 'Prada', 'Luna Rossa Ocean', 'woody', 'men', 699, 'parfum'),
        vial('355285', 'Dolce & Gabbana', 'The One', 'amber', 'men', 699, 'edp'),
        vial('437509', 'Dolce & Gabbana', 'The One Gold Intense', 'woody', 'men', 499, 'edp'),
      ],
      'her-joker': [
        vial('305012', 'Dior', 'Miss Dior Blooming Bouquet', 'floral', 'women', 549),
        vial('480453', 'Carolina Herrera', '212 Heroes', 'floral', 'women', 599, 'edp'),
        vial('527218', 'Cacharel', 'Amor Amor', 'floral', 'women', 599, 'edp'),
        vial('326820', 'Lolita Lempicka', 'Mon Premier', 'floral', 'women', 299, 'edp'),
        vial('356766', 'Elizabeth and James', 'Nirvana Bourbon', 'woody', 'women', 199, 'edp'),
        vial('289860', 'Aquolina', 'Pink Sugar', 'gourmand', 'women', 399),
        vial('364831', 'Dolce & Gabbana', 'Dolce Garden', 'floral', 'women', 399, 'edp'),
        vial('466727', 'Dolce & Gabbana', 'Dolce Lily', 'floral', 'women', 399),
        vial('466729', 'Dolce & Gabbana', 'Dolce Rose', 'floral', 'women', 399),
        // Use the advertised 0.33 oz price instead of the base catalog's $35.97 estimate.
        { key: 'elizabeth-arden-white-tea-edt-10', sku: '509599', brand: 'Elizabeth Arden', name: 'White Tea', ml: 10, conc: 'edt', family: 'citrus', gender: 'women', condition: 'sealed', guideCents: 1199, units: 1 },
        vial('355284', 'Dolce & Gabbana', 'Light Blue', 'citrus', 'women', 499),
      ],
    },
  });
  for (const pool of Object.values(fragrance.pools)) {
    for (const sample of pool) sample.costCents = sample.valueCents;
  }
  const equipment = parseRetailCatalog({
    version: 1, category: 'golf', packs: [pack('golf-joker', 'vault', 'standard')],
    products: Object.fromEntries(Object.entries(golf).map(([retailerSku, [brand, product, type, spec, valueCents]]) => [`golf-${retailerSku}`, {
      retailerSku, brand, product, type, spec, valueCents, costCents: valueCents, retailer: 'pgatss', units: 1, aspectMilli: null, tint: null,
    }])),
    pools: { 'golf-joker': Object.keys(golf).map((sku) => 'golf-' + sku) },
  });

  // Share exact existing catalog definitions, never the higher tier's inventory or weights.
  function include(catalog: CategoryCatalog, pool: string, from: string, keys: string[]) {
    const source = base.find((c) => c.categoryId === catalog.categoryId)?.pools[from];
    for (const key of keys) {
      const item = source?.find((i) => i.key === key);
      if (!item) throw new Error(`Missing Joker product ${key} in ${from}`);
      catalog.pools[pool]!.push({ ...item, units: 1 });
    }
  }
  include(fragrance, 'joker', 'minis', ['michael-kors-pour-homme-edp-5', 'hugo-boss-boss-6-edt-5', 'calvin-klein-everyone-edt-10']);
  include(fragrance, 'her-joker', 'her-minis', ['lattafa-yara-parfum-10', 'billie-eilish-no-2-edp-10']);

  include(equipment, 'golf-joker', 'golf-deuce', ['golf-titleist-trufeel-2026-golf-balls', 'golf-titleist-scotty-cameron-pivot-repair-tool']);
  return [fragrance, equipment];
}

export function jokerCatalogs(base: CategoryCatalog[]): CategoryCatalog[] {
  const catalogs = jokerProducts(base);
  const costs = loadCosts();
  for (const catalog of catalogs) {
    for (const spec of catalog.packs) {
      const rows = jokerRows(catalog.pools[spec.pool]!, costs, freightCents[catalog.categoryId]!);
      Object.assign(spec, chooseJokerTerms(rows));
    }
  }
  return catalogs;
}
