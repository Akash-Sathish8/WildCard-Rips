/**
 * Does D1 hold exactly what the local copy holds? Every business table is read in primary-key order
 * on both sides (D1 through the gateway) and compared by row count and a SHA-256 of its rows, with
 * writes paused so nothing commits in between. Run daily (the API's tick) and by `ops db:verify`.
 */
import { createHash } from 'node:crypto';
import { pageSizeFor, quoteIdent, rowJsonSql, tables } from './ddl';
import type { D1Transport } from './replication';
import type { Runtime } from './runtime';

export interface VerifyReport {
  ok: boolean;
  tables: number;
  rows: number;
  mismatches: Array<{ table: string; localRows: number; d1Rows: number }>;
  ms: number;
}


export async function verifyAgainstD1(rt: Runtime, transport: D1Transport): Promise<VerifyReport> {
  const started = Date.now();
  return rt.exclusive(async () => {
    const mismatches: VerifyReport['mismatches'] = [];
    let rows = 0;
    const ts = tables();
    for (const t of ts) {
      const select = `SELECT ${rowJsonSql(t)} AS j FROM ${quoteIdent(t.name)} ORDER BY ${t.pk.map(quoteIdent).join(', ')}`;
      const pageSize = await pageSizeFor(transport.query.bind(transport), t);
      const local = createHash('sha256');
      let localRows = 0;
      for (const j of rt.writer.prepare(select).pluck().iterate() as Iterable<string>) {
        local.update(j).update('\n');
        localRows++;
      }
      const remote = createHash('sha256');
      let d1Rows = 0;
      for (let offset = 0; ; offset += pageSize) {
        const page = await transport.query<{ j: string }>(`${select} LIMIT ${pageSize} OFFSET ${offset}`);
        for (const r of page) remote.update(r.j).update('\n');
        d1Rows += page.length;
        if (page.length < pageSize) break;
      }
      rows += localRows;
      if (localRows !== d1Rows || local.digest('hex') !== remote.digest('hex')) mismatches.push({ table: t.name, localRows, d1Rows });
    }
    return { ok: mismatches.length === 0, tables: ts.length, rows, mismatches, ms: Date.now() - started };
  });
}
