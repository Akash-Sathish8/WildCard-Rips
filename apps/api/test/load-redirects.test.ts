import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** The load scripts and the stand-ins stay where they were pointed: a redirect fails the request. */
const script = (name: string) => fileURLToPath(new URL(`../src/scripts/${name}.ts`, import.meta.url));
const listen = (server: Server) => new Promise<string>((done) => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

let elsewhere = '';
let asked: string[] = [];
let followed: string[] = [];
const target = createServer((req, res) => {
  followed.push(req.url ?? '');
  res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
});
const redirecting = createServer((req, res) => {
  asked.push(req.url ?? '');
  res.writeHead(307, { location: `${elsewhere}${req.url}` }).end();
});
let base = '';

beforeAll(async () => {
  elsewhere = await listen(target);
  base = await listen(redirecting);
});
beforeEach(() => {
  asked = [];
  followed = [];
});
afterAll(() => {
  target.close();
  redirecting.close();
});

const run = (name: string, args: string[], env: Record<string, string>) =>
  new Promise<void>((done) => {
    spawn(process.execPath, ['--import', 'tsx', script(name), ...args], { env: { ...process.env, SOAK_URL: base, OPS_SECRET: 'test-ops-secret', ...env }, stdio: 'ignore' }).on('exit', () => done());
  });

describe('redirects', () => {
  it('soak.ts follows none', async () => {
    await run('soak', ['0', '1'], {});
    expect(asked).toEqual(expect.arrayContaining(['/auth/email/start', '/ops/run']));
    expect(followed).toEqual([]);
  }, 60_000);

  it('load.ts follows none', async () => {
    await run('load', ['0', '1', '1', '0', '0'], { LOAD_FAKES_URL: base });
    expect(asked).toEqual(expect.arrayContaining(['/stats', '/ops/run']));
    expect(followed).toEqual([]);
  }, 60_000);

  it('ops.ts follows none', async () => {
    await run('ops', ['launch'], { OPS_URL: base, OPS_ACTOR_EMAIL: 'admin@rip.local' });
    expect(asked).toEqual(['/ops/run']);
    expect(followed).toEqual([]);
  }, 60_000);

  it('every request in both goes through fetchDirect', () => {
    for (const name of ['load', 'soak']) expect(readFileSync(script(name), 'utf8')).not.toMatch(/(?<![\w.])fetch\(/);
  });

  it("the stand-ins' webhook and calls to this machine follow none", async () => {
    const real = globalThis.fetch;
    const before = { ...process.env };
    // A free port for the control server, so it can't meet a load test's own.
    const spare = createServer();
    const control = await listen(spare);
    await new Promise((done) => spare.close(done));
    Object.assign(process.env, { API_HOST: '127.0.0.1', API_PORT: new URL(base).port, LOAD_FAKES_PORT: new URL(control).port, DATABASE_URL: 'postgres://localhost:5432/none', WHOP_API_KEY: 'k', WHOP_WEBHOOK_SECRET: 's' });
    try {
      await import('../src/scripts/load-fakes');
      const made = await fetch('https://api.whop.com/api/v1/checkout_configurations', {
        method: 'POST',
        headers: { authorization: 'Bearer k', 'api-version-date': '2026-12-04', 'idempotency-key': 'one', 'content-type': 'application/json' },
        body: JSON.stringify({ account_id: 'biz_test', mode: 'payment', redirect_url: 'http://localhost/back', metadata: { deposit_id: 'd' }, variant: { initial_price: 5, currency: 'usd' } }),
      });
      const { id } = (await made.json()) as { id: string };
      expect(id).toBeTruthy();
      const paid = await real(`${control}/pay`, { method: 'POST', body: JSON.stringify({ checkoutId: id }) });
      expect(paid.ok).toBe(false);
      expect(asked).toEqual(expect.arrayContaining(['/webhooks/whop']));
      await expect(fetch(`${base}/anything`)).rejects.toThrow();
      expect(asked).toContain('/anything');
      expect(followed).toEqual([]);
    } finally {
      globalThis.fetch = real;
      process.env = before;
    }
  }, 30_000);
});
