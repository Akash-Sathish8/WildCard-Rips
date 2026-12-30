/**
 * A database error as the rest of the code, the logs and the alerts see it: what failed and where,
 * never the values involved. The driver's own error repeats them in several places (its message,
 * `detail`, `where`, `parameters`, `args`), so this copies the fields worth having into a new one.
 */
import postgres from 'postgres';

/** Names and codes only. */
const KEPT = ['code', 'severity', 'schema_name', 'table_name', 'column_name', 'data_type_name', 'constraint_name', 'routine', 'errno', 'address', 'port'] as const;

/** SQLSTATE classes whose messages quote only names (tables, constraints), never a value. */
const NAMES_ONLY = new Set(['08', '23', '25', '40', '42', '53', '55', '57']);

export class DbError extends Error {
  declare readonly code?: string;
  declare readonly constraint_name?: string;
  declare readonly table_name?: string;
  declare readonly column_name?: string;
  /** The statement, with `$1` where a value goes. */
  declare readonly query?: string;
}
DbError.prototype.name = 'DbError';

/** Whether the driver made this error (it marks every error of a statement), not our own code. */
export function fromDriver(err: unknown): err is Error {
  return err instanceof postgres.PostgresError || (err instanceof Error && 'parameters' in err && 'args' in err);
}

function messageOf(err: Error, code: string | undefined): string {
  if (err instanceof postgres.PostgresError) {
    if (code && NAMES_ONLY.has(code.slice(0, 2))) return err.message;
    return err.message.replace(/".*"/s, '"?"').replace(/: .*$/s, ': ?');
  }
  // The driver's own: a connection's address is worth reading; anything else may quote a value.
  return 'address' in err ? err.message : `the database driver failed (${code ?? err.name})`;
}

/** The same failure without its values. Its stack is this call's: our code that asked, not the driver reading the answer. */
export function withoutValues(err: Error, depth = 0): DbError {
  const from = err as unknown as Record<string, unknown>;
  const code = typeof from.code === 'string' ? from.code : undefined;
  const out = new DbError(messageOf(err, code), err.cause instanceof Error && depth < 5 ? { cause: withoutValues(err.cause, depth + 1) } : undefined);
  for (const key of KEPT) if (from[key] !== undefined) Object.assign(out, { [key]: from[key] });
  if (typeof from.query === 'string') Object.assign(out, { query: from.query });
  return out;
}
