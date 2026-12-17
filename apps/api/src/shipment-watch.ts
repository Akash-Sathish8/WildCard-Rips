/**
 * Shipments nobody has sent yet. Fulfilment is by hand: ops get one email when a player asks, and
 * before 2026-12-17 nothing after it, so a missed email was a parcel nobody ever bought. Past a day
 * unshipped, ops hear about it, and again daily until it ships or is canceled.
 */
import { and, asc, eq, lte } from 'drizzle-orm';
import { schema } from '@rip/db';
import type { CoreContext } from '@rip/core';
import { forgetReminders, reminderDue } from './reminders';

const DAY_MS = 24 * 60 * 60_000;
/** Listed in one email; the rest are counted (ops ship:list has them all). */
const LISTED = 20;
const keyFor = (shipmentId: string) => `shipment_waiting:${shipmentId}`;

/** Tell ops about shipments requested over a day ago and not sent. Returns how many are waiting. */
export async function watchShipments(ctx: CoreContext, log: { error: (obj: object, msg: string) => void }): Promise<number> {
  const now = ctx.now();
  const waiting = await ctx.db
    .select({ id: schema.shipments.id, createdAt: schema.shipments.createdAt, title: schema.items.title, holdAt: schema.users.paymentsHoldAt, blockedAt: schema.users.blockedAt })
    .from(schema.shipments)
    .innerJoin(schema.items, eq(schema.items.id, schema.shipments.itemId))
    .innerJoin(schema.users, eq(schema.users.id, schema.shipments.userId))
    .where(and(eq(schema.shipments.status, 'requested'), lte(schema.shipments.createdAt, new Date(now.getTime() - DAY_MS))))
    .orderBy(asc(schema.shipments.createdAt));
  const told: string[] = [];
  for (const s of waiting) {
    const key = keyFor(s.id);
    if (await reminderDue(ctx.db, key, now, DAY_MS, (err) => log.error({ err, shipmentId: s.id }, 'could not read the shipment reminder; telling ops anyway'))) told.push(key);
  }
  if (!told.length) return waiting.length;
  const lines = waiting.slice(0, LISTED).map((s) => {
    const days = Math.floor((now.getTime() - s.createdAt.getTime()) / DAY_MS);
    return `${s.title} (${days} ${days === 1 ? 'day' : 'days'}${s.holdAt || s.blockedAt ? ', account on hold' : ''})\n  ${s.id}`;
  });
  if (waiting.length > LISTED) lines.push(`and ${waiting.length - LISTED} more`);
  const message = waiting.length === 1 ? `A shipment has waited over a day: ${waiting[0]!.title}` : `${waiting.length} shipments have waited over a day`;
  try {
    await ctx.alerts.send({
      severity: 'warning',
      code: 'SHIPMENTS_WAITING',
      message,
      data: { shipmentIds: waiting.map((s) => s.id) },
      text: [`${message}.`, '', ...lines, '', 'Addresses: ops ship:list', 'When one ships: ops ship:mark <id> <carrier> <tracking number>', "Can't be bought: ops ship:cancel <id> <reason>"].join('\n'),
    });
  } catch (err) {
    // Not sent: due again on the next tick, not in a day.
    await forgetReminders(ctx.db, told, now).catch(() => undefined);
    throw err;
  }
  return waiting.length;
}
