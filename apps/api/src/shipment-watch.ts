/**
 * Shipments nobody has sent yet. Fulfilment is by hand: ops get one email when a player asks, and
 * before 2026-12-17 nothing after it, so a missed email was a parcel nobody ever bought. Past a day
 * unshipped, ops hear about it, and again daily until it ships or is canceled.
 */
import { and, asc, eq, lte } from 'drizzle-orm';
import { schema } from '@rip/db';
import { itemCard, type CoreContext } from '@rip/core';
import { remindersDue, sendReminderAlert } from './reminders';

export const UNAVAILABLE_ITEM = 'If no store can ship it, get Akash’s approval and tell the player first. Refund shipping with ops ship:cancel <id> <reason>, then credit full reveal value with ops pull:buyout <shipment id> <reason>.';

const DAY_MS = 24 * 60 * 60_000;
/** Listed in one email; the rest are counted (ops ship:list has them all). */
const LISTED = 20;
const keyFor = (shipmentId: string) => `shipment_waiting:${shipmentId}`;

/** Tell ops about shipments requested over a day ago and not sent. Returns how many are waiting. */
export async function watchShipments(ctx: CoreContext, log: { error: (obj: object, msg: string) => void }): Promise<number> {
  const now = ctx.now();
  const waiting = await ctx.db
    .select({ id: schema.shipments.id, createdAt: schema.shipments.createdAt, item: schema.items, holdAt: schema.users.paymentsHoldAt, blockedAt: schema.users.blockedAt })
    .from(schema.shipments)
    .innerJoin(schema.items, eq(schema.items.id, schema.shipments.itemId))
    .innerJoin(schema.users, eq(schema.users.id, schema.shipments.userId))
    .where(and(eq(schema.shipments.status, 'requested'), lte(schema.shipments.createdAt, new Date(now.getTime() - DAY_MS))))
    .orderBy(asc(schema.shipments.createdAt));
  const told = await remindersDue(
    ctx.db,
    waiting.map((s) => keyFor(s.id)),
    now,
    DAY_MS,
    (err) => log.error({ err }, 'could not read the shipment reminders; telling ops anyway'),
  );
  if (!told.length) return waiting.length;
  const lines = waiting.slice(0, LISTED).map((s) => {
    const days = Math.floor((now.getTime() - s.createdAt.getTime()) / DAY_MS);
    return `${itemCard(ctx, s.item).display.fullLabel} (${days} ${days === 1 ? 'day' : 'days'}${s.holdAt || s.blockedAt ? ', account on hold' : ''})\n  ${s.id}`;
  });
  if (waiting.length > LISTED) lines.push(`and ${waiting.length - LISTED} more`);
  const message = waiting.length === 1 ? `A shipment has waited over a day: ${itemCard(ctx, waiting[0]!.item).display.fullLabel}` : `${waiting.length} shipments have waited over a day`;
  await sendReminderAlert(ctx.db, ctx.alerts, told, now, {
    severity: 'warning',
    code: 'SHIPMENTS_WAITING',
    message,
    data: { shipmentIds: waiting.map((s) => s.id) },
    text: [`${message}.`, '', ...lines, '', 'Addresses: ops ship:list', 'When one ships: ops ship:mark <id> <carrier> <tracking number>', UNAVAILABLE_ITEM].join('\n'),
  });
  return waiting.length;
}
