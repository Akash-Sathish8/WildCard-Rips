import { describe, expect, it } from 'vitest';
import { passedItems } from '../../web/scripts/three-items.mjs';
import { loadCatalogs } from '../src/catalog';
import { jokerCatalogs } from '../src/joker';
import jokerStills from '../src/joker-stills.json' with { type: 'json' };
import { buildRegistry } from '../src/registry';
import { loadPhotos, pictureOf } from '../src/stock';

describe('the picture an item is stocked with', () => {
  const photos = new Map([['a-perfume', { url: 'https://img.example.com/b/a-perfume.0123456789.webp', credit: 'Shop' }]]);

  it('is the photo listed for it', () => {
    expect(pictureOf(photos, 'fragrances', 'a-perfume', 'https://img.example.com/b')).toEqual(photos.get('a-perfume'));
  });

  it('is our own render for a gaming product, and its address names the model', () => {
    const picture = pictureOf(photos, 'gaming', 'g-logitech-910-005469', 'https://img.example.com/b/')!;
    expect(picture).toEqual({ url: 'https://img.example.com/b/gaming/g-logitech-910-005469.webp', credit: null });
    // As apps/web/src/art/items3d.ts reads it.
    expect(picture.url.split('/').pop()!.split('.')[0]).toBe('g-logitech-910-005469');
  });

  it('is none for anything else without a photo, or with nowhere to serve it from', () => {
    expect(pictureOf(photos, 'lego', 'lego-a-set', 'https://img.example.com/b')).toBeNull();
    expect(pictureOf(photos, 'gaming', 'g-logitech-910-005469', undefined)).toBeNull();
  });
});

describe('everything that can come out of a pack', () => {
  const models = new Set(passedItems().map((i) => i.id));
  const base = 'https://img.example.com/b';

  it('has a 3D model, in every pack of every category, on sale or not', async () => {
    const photos = loadPhotos(base, true);
    const catalogs = await loadCatalogs(buildRegistry({}));
    const products = catalogs.flatMap((c) => Object.values(c.pools).flat().map(({ key }) => ({ key, picture: pictureOf(photos, c.categoryId, key, base) })));
    expect(products.length).toBeGreaterThan(2000);
    // As apps/web/src/art/items3d.ts reads it: the picture's address names the model.
    expect(products.filter(({ picture }) => !models.has(picture?.url.split('/').pop()!.split('.')[0] ?? '')).map((p) => p.key)).toEqual([]);
  });

  it('has one in the Joker packs too, whose pictures are the stills themselves', async () => {
    const keys = jokerCatalogs(await loadCatalogs(buildRegistry({}))).flatMap((c) => Object.values(c.pools).flat().map((p) => p.key));
    expect(keys.length).toBeGreaterThan(30);
    expect(keys.filter((key) => !models.has(key) || !(key in jokerStills))).toEqual([]);
  });
});
