/* global document */
// node gs3.mjs urls.txt out.jsonl : GameStop rendered page, New condition evidence from the condition cards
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
    const pid = (url.match(/\/(\d+)\.html/) || [])[1];
    const u = pid ? `${url.split('?')[0]}?dwvar_${pid}_condition=New` : url;
    await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await p.waitForTimeout(6500);
    const r = await p.evaluate(() => {
      const t = document.body.innerText.replace(/\s+/g, ' ');
      const h1 = document.querySelector('h1')?.innerText?.trim() || '';
      const cards = [...document.querySelectorAll('.condition-attribute-card')].map(c => ({
        value: c.getAttribute('data-attr-value'), cls: c.className.replace(/\s+/g, ' ').trim(),
        price: c.querySelector('.condition-price')?.innerText?.trim() || null,
        strike: [...c.querySelectorAll('.strike-through, del, s, [class*="list-price"]:not([class*="no-list-price"])')].map(e => e.innerText.trim()).filter(Boolean).join(' ') }));
      const selCond = document.querySelector('.condition-attribute .attribute-value')?.innerText?.trim() || null;
      const upc = document.body.textContent.replace(/\s+/g, ' ').match(/UPC (\d{11,14})/)?.[1] ?? null;
      const i = Math.max(0, t.indexOf(h1));
      const main = t.slice(i, i + 1500);
      const dl = (main.match(/Delivery:.{0,160}/) || [''])[0];
      const atc = [...document.querySelectorAll('button.add-to-cart')].map(x => `${x.innerText.trim()}${x.disabled ? ' (disabled)' : ''}`)[0] || null;
      return { name: h1, selCond, cards, upc, delivery: dl, atc, offTag: /\d+% off|Clearance|Sale Price|Was \$/i.test(main.slice(0, 400)),
        blocked: /captcha|access denied|verify you are human/i.test(t.slice(0, 2000)), seen: main.slice(0, 420) };
    });
    fs.appendFileSync(out, JSON.stringify({ url, rendered: u, checked: new Date().toISOString().slice(0, 19) + 'Z', ...r }) + '\n');
  } catch (e) { fs.appendFileSync(out, JSON.stringify({ url, error: String(e).slice(0, 200) }) + '\n'); }
  finally { await p.close(); }
  await new Promise(r => setTimeout(r, 1500));
}
await b.close().catch(() => {});
