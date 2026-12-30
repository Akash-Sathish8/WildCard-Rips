/* global document */
// node dims.mjs urls.txt out.jsonl : rendered product page; description, dimension/size text and color words for the model spec sheet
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
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await p.waitForTimeout(4500);
    for (const label of ['Specifications', 'Specs', 'Details', 'Product Details', 'Specs & Details', 'Tech Specs', 'Product Information', 'Description']) {
      const el = p.getByText(label, { exact: true }).first();
      try { if (await el.isVisible({ timeout: 300 })) { await el.click({ timeout: 1000 }); await p.waitForTimeout(500); } } catch { /* not on this page */ }
    }
    const r = await p.evaluate(() => {
      let desc = '';
      document.querySelectorAll('script[type="application/ld+json"]').forEach(s => { try { const j = JSON.parse(s.textContent); for (const x of (Array.isArray(j) ? j : j['@graph'] || [j])) if (!desc && x.description) desc = String(x.description); } catch { /* not on this page */ } });
      desc = desc || document.querySelector('meta[name="description"]')?.content || '';
      const t = document.body.innerText.replace(/[ \t]+/g, ' ');
      const lines = t.split('\n').map(s => s.trim()).filter(Boolean);
      const dimRe = /(dimension|size|height|width|depth|length|tall|measures|diameter|\d+(\.\d+)?\s?("|”|in\b|inch|inches|cm\b|mm\b)|\d+(\.\d+)?\s?x\s?\d)/i;
      const dims = [];
      lines.forEach((l, i) => { if (dimRe.test(l) && l.length < 220 && !/\$\d/.test(l)) dims.push(lines[i - 1] && lines[i - 1].length < 40 && !dimRe.test(lines[i - 1]) ? `${lines[i - 1]}: ${l}` : l); });
      const colorRe = /\b(black|white|red|blue|green|yellow|pink|purple|orange|gray|grey|silver|gold|brown|beige|cream|teal|navy|lavender|mint|neon|pastel|turquoise|clear|translucent|glow)\b/gi;
      const h1 = document.querySelector('h1')?.innerText?.trim() || '';
      return { h1, desc: desc.replace(/\s+/g, ' ').slice(0, 1200), dims: [...new Set(dims)].slice(0, 25), colors: [...new Set(((h1 + ' ' + desc + ' ' + t.slice(0, 6000)).match(colorRe) || []).map(c => c.toLowerCase()))] };
    });
    fs.appendFileSync(out, JSON.stringify({ url, checked: new Date().toISOString().slice(0, 19) + 'Z', ...r }) + '\n');
  } catch (e) { fs.appendFileSync(out, JSON.stringify({ url, error: String(e).slice(0, 200) }) + '\n'); }
  await p.close();
}
await b.close().catch(() => {});
process.exit(0);
