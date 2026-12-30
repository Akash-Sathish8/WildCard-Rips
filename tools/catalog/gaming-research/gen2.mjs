/* global document */
// node gen2.mjs urls.txt out.jsonl : rendered product page; JSON-LD offer, strike-through / list prices, stock, seen text
import { chromium } from '../../../node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const [list, out] = process.argv.slice(2);
const urls = fs.readFileSync(list, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).url) : []);
const b = await chromium.connectOverCDP('http://localhost:29229');
const ctx = b.contexts()[0];
for (const url of urls) {
  if (done.has(url)) continue;
  const p = await ctx.newPage();
  try {
    const resp = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await p.waitForTimeout(5500);
    const r = await p.evaluate(() => {
      const lds = [];
      document.querySelectorAll('script[type="application/ld+json"]').forEach(s => { try { const j = JSON.parse(s.textContent); (Array.isArray(j) ? j : j['@graph'] || [j]).forEach(x => lds.push(x)); } catch { /* not on this page */ } });
      const prod = lds.find(x => [].concat(x['@type']).some(k => k === 'Product' || k === 'ProductGroup'));
      let o = prod?.offers; if (Array.isArray(o)) o = o[0]; if (o?.offers) o = [].concat(o.offers)[0];
      const spec = [].concat(o?.priceSpecification || []).map(s => `${s.priceType || ''}:${s.price}`).join(' ');
      const t = document.body.innerText.replace(/\s+/g, ' ');
      const h1 = document.querySelector('h1')?.innerText?.trim() || '';
      const i = Math.max(0, t.indexOf(h1)); const main = t.slice(i, i + 1500);
      const strikeEls = [...document.querySelectorAll('del, s, [class*="strike"], [class*="was-price"], [class*="compare"], [class*="original-price"], [class*="regular-price"], [class*="list-price"], [class*="price--compare"]')]
        .filter(e => e.offsetParent !== null && /\$\s?\d/.test(e.innerText || '')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).slice(0, 4);
      return { h1, ldName: prod?.name ?? null, sku: prod?.sku ?? prod?.mpn ?? null, gtin: prod?.gtin13 ?? prod?.gtin12 ?? prod?.gtin ?? prod?.gtin14 ?? null,
        ldPrice: o?.price ?? o?.lowPrice ?? null, ldAvail: o?.availability ?? null, ldSpec: spec || null, strike: strikeEls,
        prices: [...main.matchAll(/\$\s?([\d,]+\.\d{2})/g)].map(m => m[1]).slice(0, 6),
        offText: (main.slice(0, 600).match(/\d+% off|save \$[\d.]+|was \$[\d.,]+|sale/gi) || []).slice(0, 3),
        stockText: (main.match(/(sold out|out of stock|currently unavailable|notify me|coming soon|pre-?order|add to cart|in stock|buy now)/gi) || []).slice(0, 6),
        blocked: /captcha|access denied|verify you are human|are you a robot/i.test(t.slice(0, 3000)), seen: main.slice(0, 420) };
    });
    fs.appendFileSync(out, JSON.stringify({ url, status: resp?.status(), checked: new Date().toISOString().slice(0, 19) + 'Z', ...r }) + '\n');
  } catch (e) { fs.appendFileSync(out, JSON.stringify({ url, error: String(e).slice(0, 200) }) + '\n'); }
  finally { await p.close(); }
  await new Promise(r => setTimeout(r, 1500));
}
await b.close().catch(() => {});
