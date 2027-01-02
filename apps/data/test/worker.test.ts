import Database from 'better-sqlite3';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey } from 'jose';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { sample } from '@rip/data/sample';
import type { Raw } from '@rip/data/source';
import { handle, tick, type D1, type Env, type Stand } from '../worker/index';

vi.mock('cloudflare:workers', () => ({ WorkerEntrypoint: class { constructor(protected env: unknown) {} } }));
const { Visits } = await import('../worker/main');

/** The real Worker, with stand-ins for Cloudflare's database, Access's keys and the main database. */
const TEAM = 'team.cloudflareaccess.com';
const AUD = 'aud-tag';
const NOW = Date.parse('2026-12-20T18:00:00Z');

/** D1's interface over an in-memory SQLite database. */
function fakeD1(): D1 {
  const db = new Database(':memory:');
  const statement = (sql: string, values: unknown[] = []) => ({
    sql, values,
    bind: (...v: unknown[]) => {
      if (v.length > 100) throw new Error('D1 takes 100 bound values');
      for (const x of v) if (typeof x === 'string' && x.length > 2_000_000) throw new Error('D1 takes 2 MB in one value');
      return statement(sql, v);
    },
    all: async <T>() => ({ results: db.prepare(sql).all(...(values as never[])) as T[] }),
  });
  return {
    prepare: (sql) => {
      if (sql.length > 100_000) throw new Error('D1 takes 100 KB of SQL');
      return statement(sql);
    },
    batch: async (statements) => db.transaction(() => {
      for (const s of statements as unknown as { sql: string; values: unknown[] }[]) db.prepare(s.sql).run(...(s.values as never[]));
    })(),
  };
}

let keys: JWTVerifyGetKey;
let sign: (claims: Record<string, unknown>, o?: { aud?: string; iss?: string; exp?: string }) => Promise<string>;
beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }] });
  sign = (claims, o = {}) =>
    new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(o.iss ?? `https://${TEAM}`).setAudience(o.aud ?? AUD).setIssuedAt().setExpirationTime(o.exp ?? '5m').sign(privateKey);
});

const newEnv = (): Env => ({
  ASSETS: { fetch: async (r) => (new URL(r.url).pathname === '/assets/app.js' ? new Response('js', { headers: { 'content-type': 'text/javascript' } }) : new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })) },
  DATA: fakeD1(), ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ALLOWED_EMAILS: 'one@example.com, Two@example.com',
});
const raw = (): Raw => sample({ now: NOW, days: 30 });
const stand = (over: Stand = {}): Stand => ({ keys, read: async () => raw(), now: () => NOW, ...over });
const visit = async (env: Env, path: string, init: RequestInit = {}, over: Stand = {}) =>
  handle(new Request(`https://data.ripwildcard.com${path}`, { ...init, headers: { 'cf-access-jwt-assertion': await sign({ email: 'one@example.com' }), ...(init.headers ?? {}) } }), env, stand(over));

describe('who gets in', () => {
  it('only someone Access signed in who is also on the list', async () => {
    const env = newEnv();
    const as = async (token: string | null, path = '/api/status') => (await handle(new Request(`https://data.ripwildcard.com${path}`, { headers: token ? { 'cf-access-jwt-assertion': token } : {} }), env, stand())).status;
    expect(await as(await sign({ email: 'one@example.com' }))).toBe(200);
    expect(await as(await sign({ email: 'TWO@example.com' }))).toBe(200);
    const bad = [
      null, 'not-a-token', await sign({ email: 'three@example.com' }), await sign({}), await sign({ email: 'one@example.com' }, { aud: 'other' }),
      await sign({ email: 'one@example.com' }, { iss: 'https://evil.cloudflareaccess.com' }), await sign({ email: 'one@example.com' }, { exp: '-1m' }),
    ];
    for (const token of bad) for (const path of ['/', '/money', '/api/status', '/api/csv/players', '/assets/app.js']) expect(await as(token, path)).toBe(403);
  });

  it('nobody, when the list or Access is not set up', async () => {
    for (const missing of ['ALLOWED_EMAILS', 'ACCESS_AUD', 'ACCESS_TEAM_DOMAIN'] as const) expect((await visit({ ...newEnv(), [missing]: '' }, '/')).status).toBe(403);
  });

  it('the page comes with its security headers, and a missing script is a 404', async () => {
    const page = await visit(newEnv(), '/money');
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(page.headers.get('x-robots-tag')).toContain('noindex');
    expect(page.headers.get('cache-control')).toBe('private, no-cache');
    expect((await visit(newEnv(), '/assets/app.js')).headers.get('cache-control')).toContain('immutable');
    expect((await visit(newEnv(), '/assets/gone.js')).status).toBe(404);
  });
});

describe('the numbers', () => {
  it('arrive with the first refresh and answer every page', async () => {
    const env = newEnv();
    expect(await (await visit(env, '/api/status')).json()).toBeNull();
    expect((await visit(env, '/api/overview')).status).toBe(409);
    await tick(env, stand());
    expect(await (await visit(env, '/api/status')).json()).toMatchObject({ asOf: '2026-12-20', source: 'live', error: null });
    for (const path of ['overview', 'money', 'packs', 'packs?category=gaming', 'players', 'growth', 'operations', 'data']) expect((await visit(env, `/api/${path}`)).status, path).toBe(200);
    const key = raw().players[0]!.player_key;
    expect((await visit(env, `/api/players/${key}`)).status).toBe(200);
    expect((await visit(env, '/api/players/p_0')).status).toBe(404);
    for (const path of ['/api/nope', '/api/csv/nope', '/api/csv/constructor']) expect((await visit(env, path)).status, path).toBe(404);
    for (const range of ['from=2026-12-02&to=2026-12-01', 'from=2026-02-31&to=2026-12-01', "from=2026-12-01'&to=2026-12-02"]) expect((await visit(env, `/api/overview?${range}`)).status, range).toBe(400);
  });

  it('can be refreshed from the page, but not by another site', async () => {
    const env = newEnv();
    expect((await visit(env, '/api/refresh', { method: 'POST' })).status).toBe(405);
    expect((await visit(env, '/api/refresh', { headers: { 'x-wildcard': '1' } })).status).toBe(405);
    expect(await (await visit(env, '/api/refresh', { method: 'POST', headers: { 'x-wildcard': '1' } })).json()).toEqual({ result: 'updated' });
  });

  it('download as CSV, and each download is on record', async () => {
    const env = newEnv();
    await tick(env, stand());
    const csv = await visit(env, '/api/csv/rips?from=2026-12-01&to=2026-12-20');
    expect(csv.headers.get('content-disposition')).toContain('wildcard-rips-2026-12-20.csv');
    const rows = (await csv.text()).trim().split('\r\n').length - 1;
    expect(rows).toBeGreaterThan(10);
    expect(((await (await visit(env, '/api/data')).json()) as { downloads: unknown[] }).downloads).toEqual([{ at: new Date(NOW).toISOString(), who: 'one@example.com', dataset: 'rips', rows }]);
  });

  it('stay up when a refresh fails, and nothing about the failure leaks to the reader', async () => {
    const env = newEnv();
    await tick(env, stand());
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const down = { read: async () => { throw new Error('postgres://user:secret@host refused'); } };
    await expect(tick(env, stand(down))).rejects.toThrow('refused');
    const res = await visit(env, '/api/refresh', { method: 'POST', headers: { 'x-wildcard': '1' } }, down);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret');
    expect(await (await visit(env, '/api/status')).text()).not.toContain('secret');
    expect((await visit(env, '/api/overview')).status).toBe(200);
    log.mockRestore();
  });
});

describe('costs', () => {
  const cost = { id: '00000000-0000-4000-8000-000000000001', day: '2026-12-20', kind: 'creator', cents: 5000 };
  const send = (env: Env, path: string, body: string, headers: Record<string, string> = { 'x-wildcard': '1' }) => visit(env, path, { method: 'POST', headers, body });
  const profit = async (env: Env) => (await (await visit(env, '/api/profit')).json()) as { costs: { who: string }[] };

  it('are saved under the name of the person signed in, and only from this page', async () => {
    const env = newEnv();
    await tick(env, stand());
    expect((await send(env, '/api/costs', JSON.stringify([cost]), {})).status).toBe(405);
    expect((await handle(new Request('https://data.ripwildcard.com/api/costs', { method: 'POST', headers: { 'x-wildcard': '1' }, body: JSON.stringify([cost]) }), env, stand())).status).toBe(403);
    for (const body of ['', '{', 'null', JSON.stringify([{ ...cost, who: 'x', cents: -1 }]), `[${' '.repeat(10_001)}]`]) expect((await send(env, '/api/costs', body)).status, body.slice(0, 20)).toBe(400);
    expect((await profit(env)).costs).toEqual([]);
    expect((await send(env, '/api/costs', JSON.stringify([{ ...cost, who: 'someone@else.com' }]))).status).toBe(200);
    expect((await profit(env)).costs).toEqual([expect.objectContaining({ who: 'one@example.com' })]);
    expect((await send(env, '/api/costs/remove', JSON.stringify({ id: cost.id }))).status).toBe(200);
    expect((await profit(env)).costs).toEqual([]);
  });
});

describe('visits from the player site', () => {
  it('are counted through the one method it can call', async () => {
    const env = { ...newEnv(), PLAYER_KEY_SECRET: 'k' };
    await tick(env, stand());
    const site = new (Visits as unknown as new (env: Env) => InstanceType<typeof Visits>)(env);
    await site.count({ path: '/', referrer: null, creator: null, device: 'mobile', country: 'US', ip: '203.0.113.9', agent: 'Safari' });
    const { results } = await env.DATA.prepare('SELECT source, people FROM visits').bind().all();
    expect(results).toEqual([{ source: 'direct', people: 1 }]);
    const bare = new (Visits as unknown as new (env: Env) => InstanceType<typeof Visits>)(newEnv());
    await expect(bare.count({ path: '/', referrer: null, creator: null, device: 'mobile', country: 'US', ip: '1', agent: '' })).rejects.toThrow('PLAYER_KEY_SECRET');
  });
});

describe('/health', () => {
  const health = (env: Env, now: number) => handle(new Request('https://data-job.ripwildcard.com/health'), env, stand({ now: () => now }));
  it('is public, says only ok or stale, and goes stale when refreshes stop', async () => {
    const env = newEnv();
    expect((await health(env, NOW)).status).toBe(503);
    await tick(env, stand());
    const ok = await health(env, NOW + 20 * 60_000);
    expect([ok.status, await ok.text()]).toEqual([200, 'ok']);
    expect((await health(env, NOW + 36 * 60_000)).status).toBe(503);
  });
});

describe('https', () => {
  it('sends every plain http request to https before answering it', async () => {
    const env = newEnv();
    await tick(env, stand());
    for (const [method, path] of [['GET', '/health'], ['HEAD', '/health'], ['POST', '/health'], ['GET', '/'], ['GET', '/api/summary?x=1']] as const) {
      for (const host of ['data-job.ripwildcard.com', 'data.ripwildcard.com']) {
        const res = await handle(new Request(`http://${host}${path}`, { method }), env, stand({ now: () => NOW }));
        expect([method, host, path, res.status, res.headers.get('location')]).toEqual([method, host, path, 308, `https://${host}${path}`]);
      }
    }
  });

  it('tells browsers to keep using https on every answer', async () => {
    const env = newEnv();
    await tick(env, stand());
    const answers = [
      await handle(new Request('https://data-job.ripwildcard.com/health'), env, stand({ now: () => NOW })),
      await handle(new Request('https://data-job.ripwildcard.com/'), env, stand({ now: () => NOW })),
      await handle(new Request('https://data.ripwildcard.com/api/summary'), env, stand({ now: () => NOW })),
      await visit(env, '/api/status'),
      await visit(env, '/api/overview'),
      await visit(env, '/'),
    ];
    for (const res of answers) expect(res.headers.get('strict-transport-security')).toBe('max-age=31536000; includeSubDomains');
  });
});
