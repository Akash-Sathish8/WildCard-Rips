import { schema } from '@rip/db';
import type { Actor, DbOrTx } from './context';
import { toJsonSafe } from './json';

export interface AuditEntry {
  actor: Actor;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

/** Append to the audit log. Call inside the same transaction as the change it records. */
export async function writeAudit(db: DbOrTx, entry: AuditEntry): Promise<void> {
  await db.insert(schema.auditLog).values({
    actorUserId: entry.actor.type === 'system' ? null : entry.actor.userId,
    actorType: entry.actor.type === 'system' ? `system:${entry.actor.name}` : entry.actor.type,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    before: entry.before === undefined ? null : toJsonSafe(entry.before),
    after: entry.after === undefined ? null : toJsonSafe(entry.after),
    reason: entry.reason ?? null,
  });
}
