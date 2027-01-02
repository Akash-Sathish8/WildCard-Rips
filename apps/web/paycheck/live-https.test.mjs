import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EDGE_HTTPS, PATHS, checkHttps } from './live-https.mjs';

// Local servers stand in for the edge: plain http that serves the page (as payout-lab and img did), or
// sends it to https; https with or without HSTS. A throwaway certificate for the https side.
let dir;
let cert;
let key;
const servers = [];
const listen = (server) => new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => {
    servers.push(server);
    resolve(server.address().port);
  });
});
const plain = (status, location) => listen(http.createServer((req, res) => {
  res.writeHead(status, location ? { location: `${location}${req.url}` } : {});
  res.end('page');
}));
const secure = (hsts) => listen(https.createServer({ cert, key }, (_req, res) => {
  res.writeHead(200, hsts ? { 'strict-transport-security': hsts } : {});
  res.end('page');
}));
const check = (httpPort, httpsPort) => checkHttps('payout-lab.ripwildcard.com', { address: '127.0.0.1', httpPort, httpsPort, timeoutMs: 3000 });

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'live-https-'));
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
    '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { encoding: 'utf8' });
  if (made.status !== 0) throw new Error(made.stderr);
  cert = readFileSync(join(dir, 'cert.pem'));
  key = readFileSync(join(dir, 'key.pem'));
});

afterAll(() => {
  for (const s of servers) s.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('edge https check', () => {
  it('flags a host that serves its page over plain http and sends no HSTS', async () => {
    const problems = await check(await plain(200), await secure(null));
    expect(problems).toEqual([
      expect.stringContaining('answers plain http with 200'),
      expect.stringContaining('sends no Strict-Transport-Security'),
    ]);
  });

  it('flags a redirect that stays on http, and a short HSTS', async () => {
    const problems = await check(await plain(301, 'http://payout-lab.ripwildcard.com'), await secure('max-age=300'));
    expect(problems).toEqual([expect.stringContaining('not https'), expect.stringContaining('max-age=300')]);
  });

  it('passes a host that sends http to https and answers with a year of HSTS', async () => {
    for (const status of [301, 308]) {
      expect(await check(await plain(status, 'https://payout-lab.ripwildcard.com'), await secure('max-age=31536000'))).toEqual([]);
    }
  });

  it("looks past the front page: a host that redirects / but serves Apple's file over http is flagged", async () => {
    const httpPort = await listen(http.createServer((req, res) => {
      if (req.url === '/') res.writeHead(301, { location: 'https://app.ripwildcard.com/' });
      else res.writeHead(200);
      res.end('file');
    }));
    const httpsPort = await secure('max-age=31536000');
    const at = (path) => checkHttps('app.ripwildcard.com', { address: '127.0.0.1', httpPort, httpsPort, path, timeoutMs: 3000 });
    expect(PATHS).toEqual(['/', '/.well-known/apple-app-site-association']);
    expect(await at('/')).toEqual([]);
    expect(await at(PATHS[1])).toEqual([
      'app.ripwildcard.com/.well-known/apple-app-site-association answers plain http with 200 instead of sending it to https',
    ]);
  });

  it('sets the zone to always use https with a year of HSTS', () => {
    expect(EDGE_HTTPS.alwaysUseHttps).toBe('on');
    expect(EDGE_HTTPS.hsts).toMatchObject({ enabled: true, max_age: 31536000 });
  });

  it('is what tools/deploy/edge-tls.sh sets on the zone', () => {
    const script = readFileSync(fileURLToPath(new URL('../../../tools/deploy/edge-tls.sh', import.meta.url)), 'utf8');
    expect(script).toMatch(/settings\/always_use_https" "\{\\"value\\":\$\(https_field \.alwaysUseHttps\)\}"/);
    expect(script).toMatch(/settings\/security_header" "\{\\"value\\":\{\\"strict_transport_security\\":\$\(https_field \.hsts\)\}\}"/);
    expect(script).toContain('live-https.mjs');
  });
});
