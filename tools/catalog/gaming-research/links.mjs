/* global document */
// node links.mjs pattern url... : print unique anchor hrefs matching pattern (rendered, scrolled)
import { chromium } from '../../../node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core/index.mjs';
const [pat, ...urls] = process.argv.slice(2); const re = new RegExp(pat);
const b = await chromium.connectOverCDP('http://localhost:29229'); const ctx = b.contexts()[0]; const all = new Set();
for (const url of urls) { const p = await ctx.newPage();
  try { await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); await p.waitForTimeout(5000);
    for (let i = 0; i < 8; i++) { await p.mouse.wheel(0, 4000); await p.waitForTimeout(900); }
    (await p.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.href))).filter(h => re.test(h)).forEach(h => all.add(h.split('#')[0]));
  } catch (e) { console.error(url, String(e).slice(0, 100)); } finally { await p.close(); } }
console.log([...all].join('\n')); await b.close().catch(() => {});
