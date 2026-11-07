import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { DomainError } from './errors';
import { stableStringify } from './json';

export interface IdempotencyScope {
  /** "user:<uuid>" or "system". */
  principal: string;
  /** Operation name, e.g. "packs.purchase". */
  scope: string;
  key: string;
  /** The logical request. A replay with a different request is rejected. */
  request: unknown;
}

const KEY_RE = /^[A-Za-z0-9_:.-]{8,128}$/;

export function assertIdempotencyKey(key: string): void {
  if (!KEY_RE.test(key)) {
    throw new DomainError('VALIDATION', 'Idempotency key must be 8-128 chars of [A-Za-z0-9_:.-]');
  }
}

/**
 * Claim an idempotency key inside `tx`, run `fn`, and store its JSON result.
 *
 * Concurrency: the INSERT ... ON CONFLICT DO NOTHING blocks while another
 * transaction holds an uncommitted claim on the same key. If that transaction
 * commits we return its stored result; if it rolls back, we take the claim.
 * Failures (thrown errors) roll back the claim, so a retry re-executes.
 */
export async function withIdempotency<T>(
  tx: Tx,
  scope: IdempotencyScope,
  fn: () => Promise<T>,
): Promise<{ result: T; replayed: boolean }> {
  assertIdempotencyKey(scope.key);
  const requestHash = createHash('sha256').update(stableStringify(scope.request)).digest('hex');

  const claimed = await tx
    .insert(schema.idempotencyKeys)
    .values({
      principal: scope.principal,
      scope: scope.scope,
      key: scope.key,
      requestHash,
      responseStatus: 0,
      responseBody: {},
    })
    .onConflictDoNothing()
    .returning({ id: schema.idempotencyKeys.id });

  if (claimed.length === 0) {
    const [existing] = await tx
      .select()
      .from(schema.idempotencyKeys)
      .where(
        and(
          eq(schema.idempotencyKeys.principal, scope.principal),
          eq(schema.idempotencyKeys.scope, scope.scope),
          eq(schema.idempotencyKeys.key, scope.key),
        ),
      );
    if (!existing) throw new Error('idempotency row vanished after conflict');
    if (existing.requestHash !== requestHash) {
      throw new DomainError('IDEMPOTENCY_CONFLICT', 'This idempotency key was already used for a different request');
    }
    return { result: existing.responseBody as T, replayed: true };
  }

  const result = await fn();
  await tx
    .update(schema.idempotencyKeys)
    .set({ responseStatus: 200, responseBody: result as unknown })
    .where(eq(schema.idempotencyKeys.id, claimed[0]!.id));
  return { result, replayed: false };
}
