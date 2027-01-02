/**
 * Turns a staging build's page and headers into staging's own: the staging API in place of
 * production's, Whop's sandbox addresses in place of its live ones, and out of search engines.
 * public/_headers stays production's.
 *   node scripts/staging-site.mjs dist-staging
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentSecurityPolicy } from '@whop/elements';

const LIVE_API = 'https://api.ripwildcard.com';
export const STAGING_API = 'https://api-staging.ripwildcard.com';
const toStaging = (text) => text.replaceAll(LIVE_API, STAGING_API);

/** public/_headers for staging. */
export function stagingHeaders(text) {
  const live = contentSecurityPolicy({ environment: 'production', bankConnections: true }).directives;
  const sandbox = contentSecurityPolicy({ environment: 'sandbox', bankConnections: true }).directives;
  let found = 0;
  const out = toStaging(text).replace(/^( *)Content-Security-Policy: (.*)$/gm, (_, indent, policy) => {
    found++;
    const directives = policy.split(';').map((d) => {
      const [name, ...sources] = d.trim().split(/\s+/);
      const only = new Set((live[name] ?? []).filter((s) => !(sandbox[name] ?? []).includes(s)));
      return [name, ...new Set([...sources.filter((s) => !only.has(s)), ...(sandbox[name] ?? [])])].join(' ');
    });
    return `${indent}Content-Security-Policy: ${directives.join('; ')}\n${indent}X-Robots-Tag: noindex, nofollow`;
  });
  if (found !== 1) throw new Error(`_headers: one Content-Security-Policy expected, not ${found}`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? '');
  if (!dir.endsWith('/dist-staging')) throw new Error('staging-site.mjs dist-staging (never the production build)');
  for (const [file, change] of [['_headers', stagingHeaders], ['index.html', toStaging]]) {
    const path = join(dir, file);
    const text = change(readFileSync(path, 'utf8'));
    if (!text.includes(STAGING_API) || text.includes(LIVE_API)) throw new Error(`${file} doesn't point at the staging API`);
    writeFileSync(path, text);
  }
}
