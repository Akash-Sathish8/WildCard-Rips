#!/usr/bin/env node
/**
 * After a deploy: the live site must serve exactly the security headers this checkout has in
 * public/_headers (the ones the pay check passed under). Run by tools/deploy/web.sh.
 *
 *   node paycheck/live-headers.mjs [url]
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] ?? 'https://ripwildcard.com/';
const NAMES = ['content-security-policy', 'permissions-policy'];
const want = {};
let inAll = false;
for (const line of readFileSync(fileURLToPath(new URL('../public/_headers', import.meta.url)), 'utf8').split('\n')) {
  if (/^\S/.test(line)) inAll = line.trim() === '/*';
  else if (inAll && line.includes(':')) want[line.slice(0, line.indexOf(':')).trim().toLowerCase()] = line.slice(line.indexOf(':') + 1).trim();
}
const norm = (v) => (v ?? '').replace(/\s+/g, ' ').trim();

let wrong = [];
// A new version takes a few seconds to reach every edge.
for (let attempt = 0; attempt < 20; attempt++) {
  const res = await fetch(`${url}?headers-check=${Date.now()}`, { redirect: 'manual', cache: 'no-store' }).catch(() => null);
  wrong = res ? NAMES.filter((n) => norm(res.headers.get(n)) !== norm(want[n])) : ['(no answer)'];
  if (!wrong.length) break;
  await new Promise((r) => setTimeout(r, 3000));
}
if (wrong.length) {
  console.error(`${url} is NOT serving this checkout's ${wrong.join(' and ')} (public/_headers). What players get is not what the pay check passed.`);
  process.exit(1);
}
console.log(`${url} serves this checkout's security headers.`);
