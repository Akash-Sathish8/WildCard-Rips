import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The database is Postgres. SQLite-only SQL (from the D1 months) would only fail at runtime, so
// the source is checked for it here.
const root = join(import.meta.dirname, '../../..');
const dirs = ['packages/core/src', 'packages/db/src', 'apps/api/src'];
const banned: Array<[RegExp, string]> = [
  [/\bjson_(extract|each|group_array|group_object|array_length|object|set|insert|remove|patch|valid|quote)\(/i, 'SQLite JSON functions'],
  [/\b(unixepoch|strftime|julianday|datetime|randomblob|group_concat|ifnull|instr|printf|total)\(/i, 'SQLite functions'],
  [/\bINSERT OR (IGNORE|REPLACE)\b/i, 'INSERT OR … (use ON CONFLICT)'],
  [/\browid\b|\bPRAGMA\b|sqlite_master|sqlite_sequence/i, 'SQLite internals'],
  [/'\$\.[\w"]/, "SQLite JSON paths ('$.x')"],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('no SQLite-only SQL in the source', () => {
  it.each(dirs)('%s', (dir) => {
    const hits: string[] = [];
    // The D1 importer reads the old SQLite copy: SQLite SQL on purpose.
    for (const f of files(join(root, dir)).filter((f) => !/import-d1|scripts\/sqlite/.test(f))) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
          for (const [re, why] of banned) if (re.test(line)) hits.push(`${f.slice(root.length + 1)}:${i + 1} ${why}: ${line.trim().slice(0, 120)}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
