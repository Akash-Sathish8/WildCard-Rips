/**
 * A JSON body sent one byte per chunk and never finished must not hold much more memory than its
 * size. Fastify 5.12.8 kept one Buffer per chunk (~196 bytes of heap per byte sent), so a few
 * hundred held 64 KiB posts from anyone on the internet could fill the container (GHSA-5jx6-q7gq-p2vm).
 */
import { randomBytes } from 'node:crypto';
import { connect, type Socket } from 'node:net';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestDb } from '@rip/db/testing';
import type { CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;

const handle = createTestDb();
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send() {} },
  now: () => new Date(),
};

const CONNECTIONS = 8;
const BYTES_EACH = 48 * 1024; // under the 64 KiB body limit

let app: FastifyInstance;
let port: number;
const serverSockets: Socket[] = [];

beforeAll(async () => {
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: false,
    logger: false,
  });
  app.server.on('connection', (s: Socket) => void serverSockets.push(s));
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as { port: number }).port;
});

afterAll(async () => {
  await app.close();
});

function heapAfterGc(): number {
  gc();
  gc();
  return process.memoryUsage().heapUsed;
}

async function until(done: () => boolean) {
  const start = Date.now();
  while (!done()) {
    if (Date.now() - start > 20_000) throw new Error('timed out waiting for the server to read the bodies');
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('request bodies', () => {
  it('holds a body sent one byte per chunk in memory close to its size', async () => {
    const head = [
      'POST /client/problems HTTP/1.1',
      `Host: 127.0.0.1:${port}`,
      'Content-Type: application/json',
      'Transfer-Encoding: chunked',
      'X-Dev-Region: US-NC',
      '', '',
    ].join('\r\n');
    const json = `{"kind":"scan","x":"${'a'.repeat(BYTES_EACH)}`.slice(0, BYTES_EACH);
    // Every byte its own chunk, and no terminating zero-length chunk: the body never ends.
    const body = Array.from(json, (c) => `1\r\n${c}\r\n`).join('');
    const request = Buffer.from(head + body);

    const before = heapAfterGc();
    const clients: Socket[] = [];
    try {
      for (let i = 0; i < CONNECTIONS; i++) {
        const client = connect(port, '127.0.0.1');
        client.on('error', () => {});
        await new Promise<void>((r) => client.once('connect', () => r()));
        client.write(request);
        clients.push(client);
      }
      await until(() => serverSockets.length >= CONNECTIONS && serverSockets.reduce((n, s) => n + s.bytesRead, 0) >= CONNECTIONS * request.length);
      await new Promise((r) => setTimeout(r, 100));
      const grew = heapAfterGc() - before;
      const sent = CONNECTIONS * BYTES_EACH;
      // 5.12.8 held ~196x; a fixed Fastify holds about the bytes themselves.
      expect(grew / sent).toBeLessThan(20);
    } finally {
      for (const c of clients) c.destroy();
    }
  });
});
