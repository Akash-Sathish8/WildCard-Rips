import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EDGE_TLS, HOSTS, checkHost } from './live-tls.mjs';

// Local TLS servers stand in for the edge: one set like the zone was (TLS 1.0 up, RSA key transport
// allowed), one set to EDGE_TLS. A throwaway RSA certificate so RSA key transport is possible at all.
let dir;
let cert;
let key;
const servers = [];

function serve(options) {
  return new Promise((resolve) => {
    const server = tls.createServer({ cert, key, ...options }, (socket) => socket.end());
    server.on('tlsClientError', () => {});
    server.listen(0, '127.0.0.1', () => {
      servers.push(server);
      resolve(server.address().port);
    });
  });
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'live-tls-'));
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

describe('edge TLS check', () => {
  it('flags TLS 1.0, TLS 1.1 and RSA key transport on an edge that allows them', async () => {
    const port = await serve({ minVersion: 'TLSv1', ciphers: 'ALL:@SECLEVEL=0' });
    const problems = await checkHost('127.0.0.1', { port, timeoutMs: 3000 });
    expect(problems).toEqual([
      expect.stringContaining('accepts TLS 1.0'),
      expect.stringContaining('accepts TLS 1.1'),
      expect.stringContaining('accepts TLS 1.2 with RSA key transport'),
    ]);
  });

  it('sets only RSA key transport apart as a known gap: TLS 1.0 and 1.1 still fail', async () => {
    const port = await serve({ minVersion: 'TLSv1', ciphers: 'ALL:@SECLEVEL=0' });
    const gaps = [];
    const problems = await checkHost('127.0.0.1', { port, timeoutMs: 3000, gaps });
    expect(problems).toEqual([expect.stringContaining('accepts TLS 1.0'), expect.stringContaining('accepts TLS 1.1')]);
    expect(gaps).toEqual([expect.stringContaining('accepts TLS 1.2 with RSA key transport')]);
  });

  it('passes an edge set to EDGE_TLS', async () => {
    const port = await serve({ minVersion: `TLSv${EDGE_TLS.minTlsVersion}`, ciphers: EDGE_TLS.ciphers.join(':') });
    expect(await checkHost('127.0.0.1', { port, timeoutMs: 3000 })).toEqual([]);
  });

  it('flags an edge that lost TLS 1.3 or ECDHE', async () => {
    const port = await serve({ minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', ciphers: 'AES128-GCM-SHA256' });
    const problems = await checkHost('127.0.0.1', { port, timeoutMs: 3000 });
    expect(problems).toContainEqual(expect.stringContaining('refuses TLS 1.2 with ECDHE'));
    expect(problems).toContainEqual(expect.stringContaining('refuses TLS 1.3'));
  });

  it('sets the zone to TLS 1.2 or higher with forward-secret AEAD ciphers only', () => {
    expect(Number(EDGE_TLS.minTlsVersion)).toBeGreaterThanOrEqual(1.2);
    expect(EDGE_TLS.ciphers.length).toBeGreaterThan(0);
    for (const c of EDGE_TLS.ciphers) expect(c).toMatch(/^ECDHE-(ECDSA|RSA)-(AES(128|256)-GCM-SHA(256|384)|CHACHA20-POLY1305)$/);
  });

  it('checks every host the finding covered', () => {
    for (const h of ['ripwildcard.com', 'www', 'app', 'api', 'data', 'data-job', 'payout-lab', 'staging', 'img']) {
      expect(HOSTS).toContain(h.includes('.') ? h : `${h}.ripwildcard.com`);
    }
  });
});
