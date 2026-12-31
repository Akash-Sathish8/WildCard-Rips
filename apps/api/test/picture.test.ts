import { describe, expect, it } from 'vitest';
import { pictureOf } from '../src/stock';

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
