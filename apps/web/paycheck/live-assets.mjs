#!/usr/bin/env node
/**
 * Before sign-in, the live page must load this build's entry scripts. Every uploaded script
 * and stylesheet must answer 200, including those kept for older pages. Run by tools/deploy/web.sh.
 *
 * Why: twice (2026-12-16, 709a8d1 and d4f9407) the first browser of a sign-in check found no
 * "Sign in" button on a fresh deploy and every browser after it was fine, with no page error.
 * A page that asks for scripts an edge doesn't have yet is blank for players too. This waits for
 * the new version to be served everywhere it is asked for, and fails (the deploy rolls back) if
 * it never is.
 *
 *   node paycheck/live-assets.mjs [url]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const url = new URL(process.argv[2] ?? 'https://ripwildcard.com/');
const dist = fileURLToPath(new URL('../dist/', import.meta.url));

/** The /assets/ files a page's HTML loads. */
export function pageAssets(html) {
  return [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]).sort();
}

const entry = pageAssets(readFileSync(`${dist}index.html`, 'utf8'));
const all = readdirSync(`${dist}assets`).filter((f) => /\.(js|css)$/.test(f)).map((f) => `/assets/${f}`);
if (entry.length === 0) {
  console.error(`${dist}index.html loads no /assets/ scripts: is this a build?`);
  process.exit(1);
}

const status = (path) =>
  fetch(new URL(`${path}?assets-check=${Date.now()}`, url), { cache: 'no-store', redirect: 'manual' })
    .then(async (r) => {
      await r.body?.cancel();
      return r.status;
    })
    .catch(() => 0);

let problems = [];
// A new version takes a few seconds to reach every edge.
for (let attempt = 0; attempt < 30; attempt++) {
  problems = [];
  const page = await fetch(`${url}?assets-check=${Date.now()}`, { cache: 'no-store' }).catch(() => null);
  const live = page && page.ok ? pageAssets(await page.text()) : null;
  if (!live) problems.push(`${url} did not answer 200`);
  else if (live.join() !== entry.join()) problems.push(`${url} still loads another build's scripts (${live.find((a) => !entry.includes(a)) ?? live[0]})`);
  else {
    const codes = await Promise.all(all.map(async (a) => [a, await status(a)]));
    for (const [a, code] of codes) if (code !== 200) problems.push(`${a} answered ${code || 'nothing'}`);
  }
  if (problems.length === 0) break;
  await new Promise((r) => setTimeout(r, 3000));
}
if (problems.length) {
  console.error(`${url} is not serving the new page and all uploaded scripts and stylesheets after 90 s:\n  - ${problems.slice(0, 8).join('\n  - ')}`);
  process.exit(1);
}
console.log(`${url} serves the new page and all ${all.length} uploaded scripts and stylesheets, including any kept for older pages.`);
