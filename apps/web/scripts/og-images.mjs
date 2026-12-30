#!/usr/bin/env node
/* global document -- layOut and the image checks run in the page */
/**
 * Link-preview pictures, one per pack (launch plan W6): what iMessage, WhatsApp, Discord and X show
 * when someone pastes a pack's link. Reads the live shelf (GET /packs, /categories), draws each pack
 * as a 1200x630 card (its name in the tier's colour, its category, its three top items as the site draws
 * them: the stills of our own 3D models, never a shop's photo) in headless Chromium, and writes:
 *
 *   public/og/<slug>.<hash>.jpg     content-addressed, so a re-run changes the address and apps that
 *                                   cache previews fetch the new one (served immutable, _headers)
 *   deploy/og-images.json           slug -> path, bundled into the worker (no API call at request time)
 *
 * No price on the picture: the preview's title carries it, and a picture can't go stale on
 * `ops pack:price`. Re-run after adding a pack or changing its top items, then deploy the web app:
 *
 *   pnpm --filter @rip/web og [--api https://api.ripwildcard.com]
 */
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(WEB, 'public', 'og');
const MANIFEST = join(WEB, 'deploy', 'og-images.json');
const at = process.argv.indexOf('--api');
const API = at >= 0 ? process.argv[at + 1] : 'https://api.ripwildcard.com';
/** The live site's stills: a new model must be deployed before its pack's picture is drawn. */
const SITE = 'https://ripwildcard.com';
/** WhatsApp drops preview images much over 300 KB. */
const MAX_BYTES = 300_000;

// The tier's light (features/packs/theme.ts): For Him in the brand's colours, For Her in the vanity ones.
const LIGHT = {
  standard: { joker: '#B59AFF', minis: '#AEAEB2', starter: '#D1D1D6', core: '#E0C48E', elite: '#FFFFFF' },
  rose: { joker: '#D9B5FA', minis: '#D9C3C9', starter: '#F0A9B3', core: '#E8C48C', elite: '#F0B8B0' },
};
const TIER_NAME = { joker: 'Joker', minis: 'Deuce', starter: 'Jack', core: 'King', elite: 'Ace' };

const dataUrl = (file, type) => `data:${type};base64,${readFileSync(join(WEB, file)).toString('base64')}`;
const FONT = dataUrl('public/fonts/inter-tight-latin-500-800.woff2', 'font/woff2');
const LOGO = dataUrl('public/img/brand/lockup-compact-holo@3x.png', 'image/png');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

async function getJson(path, from = API) {
  const res = await fetch(`${from}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/**
 * Sizes and places the stills once they've loaded (runs in the page): each by its own shape, so a
 * wide LEGO box gets as much room as a tall bottle. The best item is in front, the other two tuck
 * slightly behind it; the row is scaled down to fit when it's too wide.
 */
function layOut() {
  const W = 624;
  const imgs = [...document.querySelectorAll('.items img')];
  const mid = imgs.length === 3 ? 1 : 0;
  let d = imgs.map((im, i) => {
    const r = im.naturalWidth / im.naturalHeight;
    const h = Math.min(Math.sqrt((i === mid ? 105_000 : 62_000) / r), i === mid ? 440 : 330);
    return { w: h * r, h };
  });
  const tuck = imgs.length === 3 ? 0.14 : 0;
  const width = (ds) => ds.reduce((s, x) => s + x.w, 0) - tuck * ((ds[0]?.w ?? 0) + (ds[2]?.w ?? 0)) + (imgs.length === 2 ? 24 : 0);
  if (width(d) > W) {
    const k = W / width(d);
    d = d.map((x) => ({ w: x.w * k, h: x.h * k }));
  }
  let x = (W - width(d)) / 2;
  imgs.forEach((im, i) => {
    im.style.width = `${d[i].w}px`;
    im.style.height = `${d[i].h}px`;
    im.style.left = `${x}px`;
    im.style.zIndex = i === mid ? '2' : '1';
    x += d[i].w - (i === 0 ? tuck * d[0].w : 0) - (i === 1 && imgs.length === 3 ? tuck * d[2].w : 0) + (imgs.length === 2 ? 24 : 0);
  });
}

/** As src/art/items3d.ts names it. A pack's picture shows only items with a model. */
function stillOf(item) {
  const id = item.imageUrl?.split('/').pop().split('.')[0];
  const still = id && stills[id];
  return still ? `${SITE}/assets/stills/${id}.${still.hash}${still.box ? '.b' : ''}.webp` : null;
}

function card(pack, categoryName) {
  const tier = String(pack.tier).toLowerCase();
  const light = (LIGHT[pack.palette] ?? LIGHT.standard)[tier] ?? LIGHT.standard.starter;
  const name = TIER_NAME[tier] ?? pack.name;
  const sub = pack.shelfLabel && pack.shelfLabel !== 'Vault' ? `${categoryName} · ${pack.shelfLabel}` : categoryName;
  // The best item in the middle, the next two either side.
  const [a, b, c] = pack.topItems.map(stillOf).filter(Boolean);
  if (!a) throw new Error(`${pack.slug}: none of its top items has a model on ${SITE}`);
  const items = [b, a, c].filter(Boolean);
  // Ace is the holo tier (the logo's foil); the others are lit in their tier's colour.
  const nameFill =
    tier === 'elite' && pack.palette !== 'rose'
      ? 'background: linear-gradient(100deg, #f5f5f7 0%, #7dffb4 45%, #c9ff6a 70%, #6fe3ff 100%); -webkit-background-clip: text; color: transparent;'
      : `color: ${light};`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: 'Inter Tight'; src: url(${FONT}) format('woff2'); font-weight: 100 900; }
html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #000; }
.card { position: relative; width: 1200px; height: 630px; font-family: 'Inter Tight', sans-serif; color: #fff;
  background: radial-gradient(ellipse 560px 380px at 850px 430px, ${rgba(light, 0.26)}, transparent 72%), linear-gradient(180deg, #1c1c1e 0%, #000 78%); }
.logo { position: absolute; left: 72px; top: 66px; height: 44px; }
.name { position: absolute; left: 66px; top: 196px; font-size: 156px; font-weight: 800; letter-spacing: -0.045em; line-height: 1; ${nameFill} }
.sub { position: absolute; left: 74px; top: 372px; font-size: 40px; font-weight: 600; color: #c7c7cc; letter-spacing: -0.01em; }
.cta { position: absolute; left: 74px; bottom: 66px; font-size: 26px; font-weight: 500; color: #8e8e93; }
.floor { position: absolute; left: 560px; bottom: 58px; width: 580px; height: 56px; background: radial-gradient(ellipse at center, ${rgba(light, 0.32)}, transparent 70%); }
.items { position: absolute; left: 548px; width: 624px; bottom: 84px; height: 450px; }
.items img { position: absolute; bottom: 0; filter: drop-shadow(0 26px 30px rgba(0,0,0,.65)); }
</style></head><body><div class="card">
<img class="logo" src="${LOGO}">
<div class="name">${esc(name)}</div>
<div class="sub">${esc(sub)}</div>
<div class="cta">ripwildcard.com</div>
<div class="floor"></div>
<div class="items">${items.map((src) => `<img src="${esc(src)}">`).join('')}</div>
</div></body></html>`;
}

const stills = await getJson('/three-items/_stills.json', SITE);
const { packs } = await getJson('/packs');
const { categories } = await getJson('/categories');
const categoryName = Object.fromEntries(categories.map((c) => [c.id, c.displayName ?? c.name ?? c.id]));
if (!packs?.length) throw new Error('The shelf is empty: nothing to draw');

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
const manifest = {};
try {
  for (const pack of packs) {
    // Every still must have drawn: a preview with a hole in it is worse than the generic one. A
    // picture the CDN was slow to send gets a second try (it happens on a cold edge).
    let broken = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.setContent(card(pack, categoryName[pack.categoryId] ?? pack.categoryId), { waitUntil: 'networkidle', timeout: 60_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 20_000 }).catch(() => undefined);
      broken = await page.$$eval('img', (imgs) => imgs.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src.slice(0, 120)));
      if (!broken.length) break;
    }
    if (broken.length) throw new Error(`${pack.slug}: images didn't load: ${broken.join(', ')}`);
    await page.evaluate(layOut);
    let bytes;
    for (const quality of [86, 78, 70]) {
      bytes = await page.screenshot({ type: 'jpeg', quality, clip: { x: 0, y: 0, width: 1200, height: 630 } });
      if (bytes.length <= MAX_BYTES) break;
    }
    if (bytes.length > MAX_BYTES) throw new Error(`${pack.slug}: ${bytes.length} bytes even at quality 70`);
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
    const file = `${pack.slug}.${hash}.jpg`;
    writeFileSync(join(OUT, file), bytes);
    manifest[pack.slug] = `/og/${file}`;
    console.log(`${pack.slug.padEnd(20)} ${String(Math.round(bytes.length / 1024)).padStart(4)} KB  ${file}`);
  }
} finally {
  await browser.close();
}
const keep = new Set(Object.values(manifest).map((p) => p.slice('/og/'.length)));
for (const f of readdirSync(OUT)) if (!keep.has(f)) unlinkSync(join(OUT, f));
const sorted = Object.fromEntries(Object.entries(manifest).sort(([x], [y]) => x.localeCompare(y)));
writeFileSync(MANIFEST, `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`${Object.keys(sorted).length} pictures; ${MANIFEST}`);
