/**
 * The pack box on the first screen (index.html), drawn by the box's own code while the app is still
 * on its way: a few kilobytes instead of the whole app. public/early.js adds this script. The photo
 * and the type it loads are the ones the page's own box then finds in memory, so when the page takes
 * over the same box is in the same place.
 */
import type { CategoryManifest, PackSummary } from '../api/types';
import { frontOf, stillOf } from '../art/items3d';
import { blitPackFace, drawPackFace, PACK_ASPECT, packArtReady, packFaceKey, renderCachedPackFace } from '../art/drawPack';
import { cachesFace } from '../art/faceCache';
import { loadImage } from '../art/images';
import { packTheme } from '../art/packTheme';
import { prepare } from '../art/paths';
import { endIntro } from './intro';
import { alpha, packColors } from '../features/packs/theme';
import { cents, formatMoney } from '../lib/money';
import { shelfGroups, shelfKey, shelvesFor } from '../lib/shelves';

type Catalog = { packs: PackSummary[]; categories: CategoryManifest[] };

/** What the shelf opens on when nobody picked anything: the packs of its first tab, in order. */
export function firstShelf({ packs, categories }: Catalog): PackSummary[] {
  const tab = shelfGroups(shelvesFor(categories, packs)).filter((g) => g.id !== 'vault')[0]?.tabs[0];
  return tab ? packs.filter((p) => shelfKey(p) === tab.key) : [];
}

/** Everything a box's picture shows: one drawn into the page (scripts/early-boxes.mjs) is right only while this is the same. */
export const boxKey = (p: PackSummary): string => [p.slug, p.name, p.tier, p.palette ?? '', p.status === 'paused' ? 'paused' : '', stillOf(frontOf(p.topItems)) ?? ''].join('|');

/** The pack this address opens on: the linked one, or a first visit's first. null: only the page knows. */
export function firstPack(catalog: Catalog, path: string, search: string, stored: (key: string) => string | null): PackSummary | null {
  const slug = /^\/packs\/([^/]+)\/?$/.exec(path)?.[1];
  if (slug) return catalog.packs.find((p) => encodeURIComponent(p.slug) === slug) ?? null;
  // A shelf picked before, or linked to, is the page's to find (unless opening the root `/`).
  if (/[?&](shelf|audience)=/.test(search) || (path !== '/' && (stored('packs.shelf') || stored('packs.audience') || stored('packs.focus')))) return null;
  return firstShelf(catalog)[0] ?? null;
}

/** Whether the boxes in the page are today's. One that isn't goes; without the first, so do all of them. */
function boxesHold(catalog: Catalog): boolean {
  const root = document.documentElement;
  if (root.dataset.boxes === undefined) return false;
  const shelf = firstShelf(catalog);
  const boxes = [...document.querySelectorAll<HTMLElement>('.early-box')];
  const right = boxes.map((b, i) => !!shelf[i] && b.dataset.key === boxKey(shelf[i]));
  if (right[0]) {
    boxes.forEach((b, i) => (b.hidden = !right[i]));
    return true;
  }
  for (const k of ['boxes', 'earlyTap']) delete root.dataset[k];
  endIntro();
  return false;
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
  const drawn = !!catalog && document.documentElement.dataset.early !== 'pack' && boxesHold(catalog);
  // For Her's page is blush, not this dark: left to the page.
  if (!pack || pack.palette === 'rose') return;
  const kind = document.documentElement.dataset.early;
  const holder = document.querySelector<HTMLElement>(kind === 'pack' ? '.early-hero' : '.early-first');
  const canvas = holder?.querySelector('canvas');
  if (!holder || !canvas) return;
  const url = stillOf(frontOf(pack.topItems));
  const photo = url ? loadImage(url) : null;
  if (drawn) {
    // Its picture is up already: the live price, and the page's own box finds its photo and type in memory.
    const price = document.querySelector('#early [data-fill="first-price"]');
    if (price) price.textContent = formatMoney(cents(pack.priceCents));
    await packArtReady();
    return;
  }
  await packArtReady();
  const draw = (hero: HTMLImageElement | null) => {
    // Once the real page has taken over, don't paint onto the hidden early canvas.
    if (document.documentElement.dataset.early !== kind) return;
    const w = canvas.clientWidth;
    if (w <= 0) return;
    const h = w / PACK_ASPECT;
    const theme = packTheme(pack.tier, pack.palette);
    const windowed = !!url;
    if (cachesFace(w)) {
      const key = packFaceKey(theme, pack.name, hero, true, windowed, w, h);
      const face = renderCachedPackFace(key, theme, pack.name, hero, true, windowed, w, h);
      if (!face || !blitPackFace(canvas, face, w, h)) return;
    } else {
      const ctx = prepare(canvas, w, h);
      if (!ctx) return;
      drawPackFace(ctx, w, h, { theme, name: pack.name, hero, window: windowed });
    }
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
