/**
 * The nightly off-D1 copy: the API's working copy (which equals D1: a commit lands locally only after
 * D1 took it) is snapshotted with SQLite's online backup (writes keep flowing), gzipped and sent to
 * the API Worker's BackupGateway, which stores it in the private R2 bucket wildcard-backups.
 * Restore: download it, gunzip, and load the tables into a fresh D1 (apps/api/src/scripts/d1-dump.ts).
 */
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Runtime } from '@rip/db';

export interface BackupResult {
  name: string;
  bytes: number;
  gzBytes: number;
  ms: number;
}

export async function backupToR2(rt: Runtime, opts: { url: string; secret: string; now: Date; fetchImpl?: typeof fetch }): Promise<BackupResult> {
  const started = Date.now();
  const file = join(tmpdir(), `wildcard-backup-${process.pid}-${started}.sqlite`);
  try {
    await rt.reader.backup(file);
    const raw = await readFile(file);
    const gz = gzipSync(raw, { level: 6 });
    const name = `${opts.now.toISOString().replace(/[:]/g, '-').slice(0, 19)}Z.sqlite.gz`;
    const res = await (opts.fetchImpl ?? fetch)(`${opts.url}/${name}`, {
      method: 'PUT',
      headers: { 'x-d1-secret': opts.secret, 'content-type': 'application/gzip', 'content-length': String(gz.length) },
      body: gz,
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`backup upload answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return { name, bytes: raw.length, gzBytes: gz.length, ms: Date.now() - started };
  } finally {
    await rm(file, { force: true });
  }
}

