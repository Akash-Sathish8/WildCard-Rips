/* global document */
import { chromium } from '../../../node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const urls = process.argv.slice(2);
const b = await chromium.connectOverCDP('http://localhost:29229'); const ctx = b.contexts()[0];
for (const url of urls) {
  const p = await ctx.newPage();
  try {
    const r = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); await p.waitForTimeout(5000);
    const t = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
    const f = (process.env.RESEARCH_DIR ?? 'research-out') + '/terms/' + url.replace(/[^a-z0-9]+/gi, '_').slice(0, 80) + '.txt';
    fs.writeFileSync(f, `URL ${url}\nSTATUS ${r?.status()}\nCHECKED ${new Date().toISOString()}\n${t}`);
    const hits = [...t.matchAll(/[^.]{0,200}(resale|resell|reseller|commercial purpose|personal use|not for resale|third[- ]party|gift|ship to|quantit(y|ies) limit|end user|consumer)[^.]{0,200}\./gi)].map(m => m[0]).slice(0, 8);
    console.log('==', url, r?.status(), t.length, '\n  ' + hits.join('\n  '));
  } catch (e) { console.log('==', url, 'ERR', String(e).slice(0, 100)); } finally { await p.close(); }
}
await b.close().catch(() => {});
