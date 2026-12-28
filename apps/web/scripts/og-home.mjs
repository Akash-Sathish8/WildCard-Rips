#!/usr/bin/env node
/* global document -- runs in the page */
/**
 * The home page's link picture (public/og-home.jpg): what a creator's link to ripwildcard.com shows in
 * a message. What it is in one line, beside the items from the Fragrances Ace picture (og-images.mjs),
 * so it needs no API. Re-run after that picture changes; give the file a new name if apps should drop
 * the copy they have cached.
 *
 *   node scripts/og-home.mjs
 */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const pictures = JSON.parse(readFileSync(join(WEB, 'deploy/og-images.json'), 'utf8'));
const dataUrl = (file, type) => `data:${type};base64,${readFileSync(join(WEB, file)).toString('base64')}`;
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: 'Inter Tight'; src: url(${dataUrl('public/fonts/inter-tight-latin-wght-normal.woff2', 'font/woff2')}) format('woff2'); font-weight: 100 900; }
body { margin: 0; width: 1200px; height: 630px; overflow: hidden; position: relative; background: #000; color: #fff; font-family: 'Inter Tight', sans-serif; }
.items { position: absolute; inset: 0; background: url(${dataUrl(`public${pictures['niche-reserve']}`, 'image/jpeg')}); }
/* The Ace's own words are covered; its light fades in from here. */
.cover { position: absolute; inset: 0 auto 0 0; width: 800px; background: linear-gradient(90deg, #000 440px, transparent); }
img { position: absolute; left: 72px; top: 66px; height: 60px; }
h1 { position: absolute; left: 70px; top: 214px; margin: 0; font-size: 72px; font-weight: 700; line-height: 1.04; letter-spacing: -0.035em; }
p { position: absolute; left: 74px; bottom: 66px; margin: 0; font-size: 28px; font-weight: 500; color: #a1a1a6; }
</style><div class="items"></div><div class="cover"></div>
<img src="${dataUrl('public/img/brand/lockup-compact-holo@3x.png', 'image/png')}">
<h1>One random<br>item per pack.</h1><p>ripwildcard.com</p>`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(join(WEB, 'public/og-home.jpg'), await page.screenshot({ type: 'jpeg', quality: 88 }));
} finally {
  await browser.close();
}
