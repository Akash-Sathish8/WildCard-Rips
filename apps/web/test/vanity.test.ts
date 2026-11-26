import { describe, expect, it } from 'vitest';
import type { ItemCard } from '../src/api/types';
import { featuredBottles } from '../src/features/packs/Vanity';
import { kitGlow } from '../src/features/vault/metrics';

const bottle = (brand: string, name: string, detail = '100 ml'): ItemCard =>
  ({ id: `${brand}-${name}-${detail}`, display: { brand, name, detail } }) as unknown as ItemCard;
const pack = (id: string, price: number, topItems: ItemCard[]) => ({ id, priceCents: String(price), topItems });

describe('featuredBottles', () => {
  const honour = bottle('Amouage', 'Honour');
  const delina = bottle('Parfums de Marly', 'Delina');
  const silk = bottle('Creed', 'Queen of Silk');

  it('lets the cheaper pack keep its top bottle and gives a pricier one its next', () => {
    // Listed out of price order: the shelf is walked cheapest first.
    const picks = featuredBottles([pack('ace', 25_000, [honour, delina]), pack('king', 10_000, [honour, silk])]);
    expect(picks.get('king')).toBe(honour);
    expect(picks.get('ace')).toBe(delina);
  });

  it('counts another size of the same perfume as the same bottle', () => {
    const mini = bottle('AMOUAGE', 'honour', '8 ml');
    const picks = featuredBottles([pack('deuce', 1_500, [mini]), pack('jack', 2_500, [honour, silk])]);
    expect(picks.get('deuce')).toBe(mini);
    expect(picks.get('jack')).toBe(silk);
  });

  it('falls back to the top bottle when every one is taken', () => {
    const picks = featuredBottles([pack('jack', 2_500, [delina]), pack('king', 10_000, [honour, delina]), pack('ace', 25_000, [delina, honour]), pack('empty', 30_000, [])]);
    expect(picks.get('jack')).toBe(delina);
    expect(picks.get('king')).toBe(honour);
    // Delina and Honour are both taken by cheaper packs: Ace leads with its own top bottle.
    expect(picks.get('ace')).toBe(delina);
    expect(picks.get('empty')).toBeNull();
  });
});

describe('the stage light', () => {
  it('is the kit’s mint and volt, or for a For Her pack rose and champagne', () => {
    const hex = (c: number[]) => '#' + c.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
    expect([0, 2, 3, 4].map((r) => hex(kitGlow(r)))).toEqual(['#7CFFC4', '#7CFFC4', '#E9FF8A', '#E9FF8A']);
    expect([0, 2, 3, 4].map((r) => hex(kitGlow(r, 'vanity')))).toEqual(['#F2B8C0', '#F2B8C0', '#F6D7B0', '#F6D7B0']);
  });
});
