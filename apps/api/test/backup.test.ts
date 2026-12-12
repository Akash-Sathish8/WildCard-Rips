import { writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { openLocal, schema } from '@rip/db';
import { testDbFile } from '@rip/db/testing';
import { backupToR2 } from '../src/backup';

describe('nightly backup', () => {
  it('sends a gzipped, complete copy of the database to the backup gateway', async () => {
    const h = openLocal({ file: testDbFile() });
    await h.db.insert(schema.users).values({ email: 'backup@test.local' });
    const sent: Array<{ url: string; headers: Record<string, string>; body: Buffer }> = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), headers: init!.headers as Record<string, string>, body: Buffer.from(init!.body as Uint8Array) });
      return Response.json({ ok: true });
    }) as typeof fetch;
    const r = await backupToR2(h.runtime, { url: 'http://backup.internal', secret: 's'.repeat(40), now: new Date('2026-12-12T08:00:00Z'), fetchImpl: fake });
    expect(r.name).toBe('2026-12-12T08-00-00Z.sqlite.gz');
    expect(sent[0]!.url).toBe('http://backup.internal/2026-12-12T08-00-00Z.sqlite.gz');
    expect(sent[0]!.headers['x-d1-secret']).toBe('s'.repeat(40));
    const file = testDbFile();
    writeFileSync(file, gunzipSync(sent[0]!.body));
    const copy = new Database(file, { readonly: true });
    expect(copy.prepare('SELECT email FROM users').pluck().all()).toEqual(['backup@test.local']);
    expect(copy.prepare(`SELECT count(*) FROM ledger_accounts`).pluck().get()).toBeGreaterThan(0);
    copy.close();
    await h.close();
  });
});
