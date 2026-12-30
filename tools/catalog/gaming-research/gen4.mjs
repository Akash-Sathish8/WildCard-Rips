/* global document, NodeFilter */
// node gen4.mjs urls.txt out.jsonl : gen3 plus the price markup by the title, gallery image addresses and a screenshot of the top of the page;  gen2 plus a screenshot of the main product photo, look/box text, condition, SKU/UPC; stops the store on 403/429/challenge
import { chromium } from '/home/ubuntu/repos/WildCard-Rips/node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
const [list, out] = process.argv.slice(2);
const DELAY = Number(process.env.DELAY || 12000);
const imgDir = path.join(path.dirname(out), 'img');
const urls = fs.readFileSync(list, 'utf8').split('\n').map(s => s.trim().replace(/&amp;/g, '&')).filter(Boolean);
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).url) : []);
const b = await chromium.connectOverCDP('http://localhost:29229');
const ctx = b.contexts()[0];
let n = done.size;
for (const url of urls) {
  if (done.has(url)) continue;
  const started = Date.now();
  const p = await ctx.newPage();
  await p.setViewportSize({ width: 1280, height: 1000 });
  let stop = false;
  try {
    const resp = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await p.waitForTimeout(6000);
    const status = resp?.status();
    const title = await p.title();
    if (status === 403 || status === 429 || /just a moment|verifying your connection|attention required|access denied|too many requests/i.test(title)) {
      fs.appendFileSync(out, JSON.stringify({ url, status, title, STOP: true, checked: new Date().toISOString().slice(0, 19) + 'Z' }) + '\n');
      stop = true;
    } else {
      const r = await p.evaluate(() => {
        const lds = [];
        document.querySelectorAll('script[type="application/ld+json"]').forEach(s => { try { const j = JSON.parse(s.textContent); (Array.isArray(j) ? j : j['@graph'] || [j]).forEach(x => lds.push(x)); } catch { /* none */ } });
        const prod = lds.find(x => [].concat(x['@type']).some(k => k === 'Product' || k === 'ProductGroup'));
        let o = prod?.offers; if (Array.isArray(o)) o = o[0]; if (o?.offers) o = [].concat(o.offers)[0];
        const t = document.body.innerText.replace(/\s+/g, ' ');
        const h1 = document.querySelector('h1')?.innerText?.trim() || '';
        const i = Math.max(0, t.indexOf(h1)); const main = t.slice(i, i + 1500);
        const strikeEls = [...document.querySelectorAll('del, s, [class*="strike"], [class*="was-price"], [class*="compare"], [class*="original-price"], [class*="regular-price"], [class*="list-price"], [class*="price--compare"], [class*="rrp"], [class*="msrp"]')]
          .filter(e => e.offsetParent !== null && /\$\s?\d/.test(e.innerText || '')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).slice(0, 4);
        const imgs = [...document.querySelectorAll('img')].map(im => { const b = im.getBoundingClientRect(); return { im, a: b.width * b.height, b }; })
          .filter(x => x.b.top < 1100 && x.b.width > 150 && x.b.height > 150).sort((a, b) => b.a - a.a);
        if (imgs[0]) imgs[0].im.setAttribute('data-main-photo', '1');
        const box = (t.match(/(what'?s in the box|in the box|box contents|package contents|includes?:|package includes)[^.]{0,260}/i) || [''])[0];
        const brand = typeof prod?.brand === 'string' ? prod.brand : prod?.brand?.name || null;
        return { h1, ldName: prod?.name ?? null, ldBrand: brand, sku: prod?.sku ?? prod?.mpn ?? null, gtin: prod?.gtin13 ?? prod?.gtin12 ?? prod?.gtin ?? prod?.gtin14 ?? null,
          ldPrice: o?.price ?? o?.lowPrice ?? null, ldAvail: o?.availability ?? null, ldCond: o?.itemCondition ?? null, strike: strikeEls,
          prices: [...main.matchAll(/\$\s?([\d,]+\.\d{2})/g)].map(m => m[1]).slice(0, 6),
          offText: (main.slice(0, 700).match(/\d+% off|save \$[\d.]+|was \$[\d.,]+|\bsale\b|msrp|regular price/gi) || []).slice(0, 4),
          stockText: (main.match(/(sold out|out of stock|currently unavailable|notify me|coming soon|pre-?order|back-?order|add to cart|in stock|buy now|usually ships[^.]{0,30})/gi) || []).slice(0, 6),
          skuText: (t.match(/\b(SKU|UPC|Model|Part)(?: Number| #|#)?:\s*[\w\-[\]./]{3,40}/gi) || []).slice(0, 4),
          condText: (t.match(/condition:?\s*(brand )?(new|used|pre-?owned|refurbished|open box)[^ ]*/gi) || []).slice(0, 2),
          brandText: (t.match(/\b(brand|manufacturer|publisher|developer|made by):?\s+[A-Z][\w&.' -]{1,30}/g) || []).slice(0, 3),
          ogImage: document.querySelector('meta[property="og:image"]')?.content || null,
          desc: (document.querySelector('meta[name="description"]')?.content || '').slice(0, 300), box: box.slice(0, 280),
          priceHtml: (() => {
          const h = document.querySelector('h1');
          const top = h ? h.getBoundingClientRect().top : 0;
          const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          const hits = [];
          for (let t = w.nextNode(); t; t = w.nextNode()) {
            const e = t.parentElement;
            if (!e || !/^\s*\$\s?[\d,]+\.\d{2}\s*$/.test(t.textContent || '') || e.offsetParent === null) continue;
            if (e.closest('nav, header, footer, table, tr, td, [class*="related"], [class*="recommend"], [class*="upsell"], [class*="carousel"]')) continue;
            hits.push({ e, d: Math.abs(e.getBoundingClientRect().top - top) });
          }
          return hits.sort((x, y) => x.d - y.d).slice(0, 3)
            .map((x) => (x.e.parentElement?.parentElement || x.e).outerHTML.replace(/\s+/g, ' ').slice(0, 700));
        })(),
        gallery: [...new Set([...document.querySelectorAll('img')].filter(im => { const b = im.getBoundingClientRect(); return b.top < 1400 && b.width >= 50 && b.height >= 50; }).map(im => im.currentSrc || im.src))].slice(0, 12),
          ownFlags: { instock: (document.documentElement.innerHTML.match(/"instock"\s*:\s*(true|false)/i) || [])[1] ?? null, purchasable: (document.documentElement.innerHTML.match(/"purchasable"\s*:\s*(true|false)/i) || [])[1] ?? null },
          preorder: (main.match(/expected release date is[^.]{0,40}|pre-order delayed shipping/i) || [null])[0],
          backorder: (main.match(/item\(s\) are backordered\.?\s*Expected in stock[^.]{0,40}/i) || [null])[0],
          blocked: /captcha|access denied|verify you are human|are you a robot/i.test(t.slice(0, 3000)), seen: main.slice(0, 600) };
      });
      let img = null;
      try { n += 1; img = path.join(imgDir, `${path.basename(out, '.jsonl')}-${String(n).padStart(3, '0')}.jpg`); const el = await p.$('img[data-main-photo]'); if (el) await el.screenshot({ path: img, type: 'jpeg', quality: 70, timeout: 8000 }); else img = null; } catch { img = null; }
      try { await p.screenshot({ path: img ? img.replace(/\.jpg$/, '-page.jpg') : path.join(imgDir, `${path.basename(out, '.jsonl')}-${n}-page.jpg`), type: 'jpeg', quality: 60 }); } catch { /* none */ }
      fs.appendFileSync(out, JSON.stringify({ url, status, checked: new Date().toISOString().slice(0, 19) + 'Z', img, ...r }) + '\n');
      if (r.blocked) stop = true;
    }
  } catch (e) { fs.appendFileSync(out, JSON.stringify({ url, error: String(e).slice(0, 200) }) + '\n'); }
  finally { await p.close(); }
  if (stop) { console.log('STOPPED at', url); break; }
  const wait = DELAY - (Date.now() - started);
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
}
await b.close().catch(() => {});
