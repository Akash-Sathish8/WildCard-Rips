/** Staging's site (STAGING.md): its headers, its API, and nothing of production's. */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { contentSecurityPolicy } from '@whop/elements';
import worker from '../deploy/worker';
import { STAGING_API, stagingHeaders } from '../scripts/staging-site.mjs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const live = read('../public/_headers');

describe('staging', () => {
  it("allows its own API and Whop's sandbox, not production's", () => {
    const out = stagingHeaders(live);
    const csp = new Map(/Content-Security-Policy: (.*)/.exec(out)![1]!.split(';').map((d): [string, string[]] => {
      const [name, ...sources] = d.trim().split(' ');
      return [name!, sources];
    }));
    for (const [directive, sources] of Object.entries(contentSecurityPolicy({ environment: 'sandbox', bankConnections: true }).directives)) {
      expect(csp.get(directive)).toEqual(expect.arrayContaining([...sources]));
    }
    expect(csp.get('connect-src')).toContain(STAGING_API);
    for (const gone of ['https://api.ripwildcard.com', 'https://api.whop.com', 'https://production.plaid.com']) expect(csp.get('connect-src')).not.toContain(gone);
    // Sources Whop's tables leave out stay (headers.test.ts).
    expect(csp.get('frame-src')).toContain('https://pay.google.com');
    expect(csp.get('img-src')).toContain('https://content.whop.com');
    expect(out).toContain('X-Robots-Tag: noindex');
    expect(live).not.toMatch(/staging|sandbox|noindex/);
  });

  it('has its own Worker, address and build, and counts no visits', () => {
    const config = JSON.parse(read('../deploy/wrangler.jsonc').replace(/^\s*\/\/.*$/gm, ''));
    const { staging } = config.env;
    expect(staging).toMatchObject({ name: 'wildcard-app-staging', vars: { API_ORIGIN: STAGING_API }, routes: [{ pattern: 'staging.ripwildcard.com' }] });
    expect(staging.assets.directory).not.toBe(config.assets.directory);
    expect(staging).not.toHaveProperty('services');
    expect(config).not.toHaveProperty('vars');
  });

  it.each([[STAGING_API, { API_ORIGIN: STAGING_API }], ['https://api.ripwildcard.com', {}]])("a link preview asks %s for the shelf", async (api, vars) => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ packs: [] }));
    try {
      const page = new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });
      await worker.fetch(new Request('https://staging.ripwildcard.com/packs/minis', { headers: { 'user-agent': 'Slackbot' } }), { ASSETS: { fetch: async () => page }, ...vars } as never);
      expect(fetched.mock.calls.map(([url]) => url)).toEqual([`${api}/packs`]);
    } finally {
      fetched.mockRestore();
    }
  });
});
