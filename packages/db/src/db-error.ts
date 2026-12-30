/**
 * A database error as the rest of the code, the logs and the alerts see it. Every word of it is
 * ours or names part of the schema; nothing the server or the driver wrote is copied, since either
 * may repeat a value.
 */

const WORDS: Record<string, string> = {
  '22001': 'value too long',
  '22003': 'number out of range',
  '22007': 'invalid date or time',
  '22008': 'date or time out of range',
  '22012': 'division by zero',
  '22P02': 'value of the wrong type',
  '23502': 'missing value',
  '23503': 'foreign key violation',
  '23505': 'duplicate value',
  '23514': 'check violation',
  '25P02': 'transaction already failed',
  '40001': 'serialization failure',
  '40P01': 'deadlock',
  '42601': 'syntax error',
  '42703': 'no such column',
  '42804': 'mismatched types',
  '42883': 'no such function or operator',
  '42P01': 'no such table',
  '53300': 'too many connections',
  '55P03': 'lock timeout',
  '57014': 'statement timed out or was cancelled',
  '57P01': 'database shutting down',
  P0001: "refused by one of the database's own functions",
};

export class DbError extends Error {
  declare readonly code?: string;
  declare readonly constraint_name?: string;
  declare readonly table_name?: string;
  declare readonly column_name?: string;
  /** The statement, with `$1` where a parameter goes and `?` for anything written into it. */
  declare readonly query?: string;
}
DbError.prototype.name = 'DbError';

/**
 * The tokens of a statement. Kept: quoted names, words, `$1`. The rest is a value or a comment: a
 * dollar-quoted string, a string, a number. After `E'` or a block comment (their ends take more
 * than this to find), or a quote that never closes, everything counts as one value.
 */
const TOKENS = /("(?:[^"]|"")*"|(?![eE]')[a-zA-Z_\u0080-\uffff][\w$\u0080-\uffff]*|\$\d+)|\$((?:[a-zA-Z_\u0080-\uffff][\w\u0080-\uffff]*)?)\$[^]*?(?:\$\2\$|$)|[eE]'[^]*|\/\*[^]*|"[^]*|'(?:[^']|'')*(?:'|$)|--[^\n\r]*|\d[\w.]*/g;

export const withoutLiterals = (text: string): string => text.replace(TOKENS, (_, kept?: string) => kept ?? '?');

/** `err`, whatever it is, as a DbError. Its stack is this call's: our code that asked, not the driver reading the answer. */
export function toDbError(err: unknown, statement?: string, depth = 0): DbError {
  const from = (err ?? {}) as Record<string, unknown>;
  const name = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const code = typeof from.code === 'string' && /^\w{2,40}$/.test(from.code) ? from.code : undefined;
  const fields = {
    code,
    constraint_name: name(from.constraint_name),
    table_name: name(from.table_name),
    column_name: name(from.column_name),
    query: statement === undefined ? undefined : withoutLiterals(statement),
  };
  const at = Number(from.position); // Counted in the statement as sent; moved to match the one shown.
  const said = [
    code && Object.hasOwn(WORDS, code) ? `${WORDS[code]} (${code})` : `database error ${code ?? (err instanceof TypeError ? 'TypeError' : err instanceof RangeError ? 'RangeError' : 'without a code')}`,
    fields.constraint_name && `constraint ${fields.constraint_name}`,
    fields.table_name && `table ${fields.table_name}`,
    fields.column_name && `column ${fields.column_name}`,
    statement !== undefined && at > 0 && `at character ${withoutLiterals(statement.slice(0, at - 1)).length + 1}`,
  ].filter(Boolean).join(', ');
  const out = new DbError(fields.query ? `${said}: ${fields.query}` : said, from.cause instanceof Error && depth < 5 ? { cause: toDbError(from.cause, undefined, depth + 1) } : undefined);
  return Object.assign(out, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)));
}
