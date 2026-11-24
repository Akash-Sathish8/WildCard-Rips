import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The database is SQLite (local copy + D1). Postgres-only SQL would only fail at runtime, so the
// source is checked for it here.
const root = join(import.meta.dirname, '../../..');
const dirs = ['packages/core/src', 'packages/db/src', 'apps/api/src'];
const banned: Array<[RegExp, string]> = [
  [/FOR UPDATE/i, 'row locks (transactions run one at a time)'],
  [/::(int|text|uuid|bigint|timestamptz|date|numeric|jsonb)\b/, 'Postgres casts'],
  [/(?<![\w.])now\(\)/, 'now() (pass the time, or NOW_MS)'],
  [/\bGREATEST\(|\bLEAST\(/, 'GREATEST/LEAST (SQLite: MAX/MIN with several arguments)'],
  [/\bILIKE\b/, 'ILIKE'],
  [/\bjsonb_/, 'jsonb functions'],
  [/pg_advisory|pg_trigger_depth|hashtext\(/, 'Postgres functions'],
  [/\.execute\(/, 'db.execute (use rawAll/rawRun from @rip/db)'],
  [/selectDistinctOn|DISTINCT ON/, 'DISTINCT ON'],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('no Postgres-only SQL in the source', () => {
  it.each(dirs)('%s', (dir) => {
    const hits: string[] = [];
    // import-pg-backup.ts reads the old Postgres backup: Postgres SQL on purpose.
    for (const f of files(join(root, dir)).filter((f) => !f.endsWith('import-pg-backup.ts'))) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
          // SQL lives in template literals; a JS function called now() elsewhere is fine.
          for (const [re, why] of banned) if (re.test(line) && (!why.startsWith('now()') || line.includes('`'))) hits.push(`${f.slice(root.length + 1)}:${i + 1} ${why}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
