import { describe, expect, it } from 'vitest';
import { connectsLocally } from '../src/env';
import { testTarget } from '../src/scripts/test-target';

const SOAK = 'https://wildcard-api-soak.example.workers.dev';

describe('where the load scripts may send traffic', () => {
  it.each([
    ['http://127.0.0.1:4000', 'http://127.0.0.1:4000'],
    ['http://127.0.0.1:4000/', 'http://127.0.0.1:4000'],
    ['http://LOCALHOST:4000', 'http://localhost:4000'],
    ['http://[::1]:4000', 'http://[::1]:4000'],
    [SOAK, SOAK],
    [`${SOAK}/`, SOAK],
    [`${SOAK}:443`, SOAK],
    ['HTTPS://Wildcard-API-Soak.Example.Workers.Dev', SOAK],
  ])('allows %s', (raw, origin) => {
    expect(testTarget('SOAK_URL', raw)).toBe(origin);
  });

  it.each([
    undefined,
    '',
    'not a url',
    'api.ripwildcard.com',
    'https://api.ripwildcard.com',
    'https://API.ripwildcard.com',
    'HTTPS://API.RIPWILDCARD.COM',
    'https://api.ripwildcard.com.',
    'https://API.RipWildcard.com.:443/',
    'https://api.ripwildcard.com:443',
    'https://api.ripwildcard.com:8443',
    'https://user:pass@api.ripwildcard.com',
    'https://localhost@api.ripwildcard.com',
    'https://localhost:4000@API.ripwildcard.com',
    'https://api%2Eripwildcard.com',
    'https://ripwildcard.com',
    'https://www.ripwildcard.com',
    'https://example.com',
    'http://localhost.example.com:4000',
    'http://127.0.0.1.example.com:4000',
    'http://user:pass@127.0.0.1:4000',
    'http://localhost.:4000',
    'http://10.0.0.5:4000',
    'ftp://localhost:4000',
    'http://localhost:4000/v1',
    'http://localhost:4000?x=1',
    'https://wildcard-api.example.workers.dev',
    'https://wildcard-api-soak.example.workers.dev.',
    'https://wildcard-api-soak.example.workers.dev:8443',
    'https://wildcard-api-soak.example.workers.dev.example.com',
    'https://wildcard-api-soak.a.b.workers.dev',
    'https://user@wildcard-api-soak.example.workers.dev',
    'http://wildcard-api-soak.example.workers.dev',
  ])('refuses %s', (raw) => {
    expect(() => testTarget('SOAK_URL', raw)).toThrow('SOAK_URL must be this machine or the test deployment');
  });

  it('with the stand-ins, only this machine', () => {
    expect(testTarget('SOAK_URL', 'http://127.0.0.1:4000', { localOnly: true })).toBe('http://127.0.0.1:4000');
    for (const raw of [SOAK, 'https://API.ripwildcard.com', 'http://user@localhost:4011', 'http://localhost.:4011']) {
      expect(() => testTarget('LOAD_FAKES_URL', raw, { localOnly: true })).toThrow('LOAD_FAKES_URL must be on this machine');
    }
  });

  it("the stand-ins' database is on this machine, read as the driver reads it", () => {
    for (const url of ['postgres://localhost:5432/rip_load', 'postgresql://me:pw@127.0.0.1/rip_load', 'postgres://me@localhost:55432/rip_load?sslmode=disable']) expect(connectsLocally(url)).toBe(true);
    for (const url of ['postgres://db.example.com/rip', 'postgres://localhost:5432@db.example.com/rip', 'postgres://localhost/rip?host=db.example.com', 'postgres://localhost.example.com/rip', '']) expect(connectsLocally(url)).toBe(false);
  });
});
