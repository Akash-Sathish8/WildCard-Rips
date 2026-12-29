/**
 * The pack box on the first screen (index.html), drawn by the box's own code while the app is still
 * on its way: a few kilobytes instead of the whole app. public/early.js adds this script. The photo
 * and the type it loads are the ones the page's own box then finds in memory, so when the page takes
 * over the same box is in the same place.
 */
import type { CategoryManifest, PackSummary } from '../api/types';
import { frontOf, stillOf } from '../art/items3d';
import { drawPackFace, PACK_ASPECT, packArtReady } from '../art/drawPack';
import { loadImage } from '../art/images';
import { packTheme } from '../art/packTheme';
import { prepare } from '../art/paths';
import { alpha, packColors } from '../features/packs/theme';
import { cents, formatMoney } from '../lib/money';
import { shelfGroups, shelfKey, shelvesFor } from '../lib/shelves';

type Catalog = { packs: PackSummary[]; categories: CategoryManifest[] };

/** The pack this address opens on: the linked one, or a first visit's first. null: only the page knows. */
export function firstPack({ packs, categories }: Catalog, path: string, search: string, stored: (key: string) => string | null): PackSummary | null {
  const slug = /^\/packs\/([^/]+)\/?$/.exec(path)?.[1];
  if (slug) return packs.find((p) => encodeURIComponent(p.slug) === slug) ?? null;
  // A shelf picked before, or linked to, is the page's to find (unless opening the root `/`).
  if (search || (path !== '/' && (stored('packs.shelf') || stored('packs.audience') || stored('packs.focus')))) return null;
  const tab = shelfGroups(shelvesFor(categories, packs)).filter((g) => g.id !== 'vault')[0]?.tabs[0];
  return (tab && packs.find((p) => shelfKey(p) === tab.key)) ?? null;
}

const stored = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key) ?? localStorage.getItem(key);
  } catch {
    return null;
  }
};

async function run(): Promise<void> {
  const catalog = (await window.__early?.packs) as Catalog | null | undefined;
  const pack = catalog && firstPack(catalog, location.pathname, location.search, stored);
  // For Her's page is blush, not this dark: left to the page.
  if (!pack || pack.palette === 'rose') return;
  const kind = document.documentElement.dataset.early;
  const holder = document.querySelector<HTMLElement>(kind === 'pack' ? '.early-hero' : '.early-first');
  const canvas = holder?.querySelector('canvas');
  if (!holder || !canvas) return;
  const url = stillOf(frontOf(pack.topItems));
  const photo = url ? loadImage(url) : null;
  await packArtReady();
  const draw = (hero: HTMLImageElement | null) => {
    const w = canvas.clientWidth;
    const ctx = w > 0 ? prepare(canvas, w, w / PACK_ASPECT) : null;
    if (!ctx) return;
    drawPackFace(ctx, w, w / PACK_ASPECT, { theme: packTheme(pack.tier, pack.palette), name: pack.name, hero, window: !!url });
    if (kind === 'pack') {
      const c = packColors(pack.tier, pack.palette);
      holder.style.background = `radial-gradient(circle 260px at 50% 50%, ${alpha(c.light, 0.3)}, ${alpha(c.base, 0.1)}, ${alpha(c.base, 0)}), linear-gradient(${c.panelTop}, ${c.panelBottom})`;
    }
    holder.dataset.drawn = '';
    if (kind === 'shelf') {
      const name = document.querySelector('#early [data-fill="first-name"]');
      const price = document.querySelector('#early [data-fill="first-price"]');
      if (name) name.textContent = pack.name;
      if (price) price.textContent = formatMoney(cents(pack.priceCents));
    }
  };
  draw(null);
  const hero = await photo;
  if (hero) draw(hero);
}

// The page draws its own box whatever happens here.
if (typeof document !== 'undefined') void run().catch(() => {});
