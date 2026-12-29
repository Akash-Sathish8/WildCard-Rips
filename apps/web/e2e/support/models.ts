/** Gives the run's items the 3D models a test needs (its own catalog has models for some, by address). */
import type { Page } from '@playwright/test';
import { passedItems } from '../../scripts/three-items.mjs';
import { API_PORT } from '../env';

const passed = passedItems();
/** `pick`: the model for an item, by its category. Default: its own by name, else none. */
export type Pick = (item: { title: string; categoryId: string }) => string | null;
export const byName: Pick = (item) => passed.find((p) => p.title === item.title)?.id ?? null;
const given = new Map<string, string>();
/** A model for every item: its own by name, else one of the others', a different one for each. */
export const everyItem: Pick = (item) => {
  if (!given.has(item.title)) given.set(item.title, byName(item) ?? passed[given.size % passed.length]!.id);
  return given.get(item.title)!;
};
export const only = (id: string): Pick => () => id;
// The release manifest carries only id and title. Use known recipes without external skins for CI.
const fixtures: Record<string, string> = {
  bottle: 'nishane-wulong-cha-extrait-15',
  'round bottle': 'byredo-mojave-ghost-edp-12',
  'card holder': 'wallets-christian-louboutin-canopy-leather-card-holder-black',
  'folding wallet': 'wallets-ferragamo-classic-leather-bifold-wallet-nero',
  'money clip': 'wallets-tom-ford-t-line-soft-grain-leather-money-clip-wallet-black',
  palette: 'makeup-mac-connect-in-colour-eyeshadow-palette-embedded-in-burgundy',
};
export const aModel = (kind: string) => {
  const item = passed.find((p) => p.id === fixtures[kind]);
  if (!item) throw new Error(`Missing 3D fixture for ${kind}`);
  return item.id;
};
export const aSet = () => passed.find((p) => p.id.startsWith('lego-'))?.id;

/** Whether the page asked for the still of the item with this address. */
export const askedStill = (asked: Iterable<string>, imageUrl: string) => {
  const id = imageUrl.split('/').pop()!.split('.')[0]!;
  return [...asked].some((u) => u.includes(`/assets/stills/${id}.`));
};
/** Every still, for page.route. */
export const STILLS = '**/assets/stills/**';

/** The address an item's model is named by. */
export const address = (id: string) => `https://img.example/bottles/dev/${id}.0123456789.webp`;

export async function giveModels(page: Page, pick: Pick = everyItem): Promise<void> {
  const walk = (v: unknown): void => {
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if ('imageUrl' in o && typeof o.title === 'string') {
      const id = pick(o as { title: string; categoryId: string });
      o.imageUrl = id && address(id);
    }
    Object.values(o).forEach(walk);
  };
  await page.route(
    (url) => url.port === String(API_PORT) && /^\/(packs|pulls|vault|shipments|me|u|users)\b/.test(url.pathname),
    async (route) => {
      const res = await route.fetch().catch(() => null);
      if (!res) return;
      const body = res.headers()['content-type']?.includes('json') ? await res.json() : null;
      if (!body) return route.fulfill({ response: res });
      walk(body);
      await route.fulfill({ response: res, json: body });
    },
  );
}
