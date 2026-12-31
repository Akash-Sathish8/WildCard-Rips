/** Costs people enter by hand, because nothing else records them. Kept in the dashboard's own database. */
import { easternDay } from './model';
import { BadRange, checkRange } from './queries';
import type { ServingDb } from './serving';

export const COST_KINDS = { prize: 'Prize bought', shipping: 'Shipping', creator: 'Creator pay', other: 'Other' } as const;
export type CostKind = keyof typeof COST_KINDS;

/** Said back to the person who typed it. */
export class BadCost extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MOST_CENTS = 10_000_000;

/** Saves one or more costs together. The page names each one, so sending it twice saves it once. */
export async function addCosts(db: ServingDb, body: unknown, who: string, now: Date): Promise<void> {
  const list = Array.isArray(body) ? (body as Record<string, unknown>[]) : [];
  if (!list.length || list.length > 10) throw new BadCost('Nothing to save');
  const rows = [];
  for (const c of list) {
    const { id, day, kind, cents, shipment_id: shipment = null, note = null } = c ?? {};
    if (typeof id !== 'string' || !UUID.test(id)) throw new BadCost('Reload the page and try again');
    if (typeof kind !== 'string' || !Object.hasOwn(COST_KINDS, kind)) throw new BadCost('Pick what it was for');
    if (typeof cents !== 'number' || !Number.isInteger(cents) || cents < 0 || cents > MOST_CENTS || (cents === 0 && !shipment)) throw new BadCost('Enter an amount up to $100,000');
    if (typeof day !== 'string' || day > easternDay(now.getTime())) throw new BadCost('Pick a day, today or earlier');
    try {
      checkRange({ from: day, to: day });
    } catch (err) {
      throw err instanceof BadRange ? new BadCost('Pick a day, today or earlier') : err;
    }
    if (note !== null && (typeof note !== 'string' || note.length > 200)) throw new BadCost('Keep the note under 200 characters');
    if (shipment !== null) {
      if (typeof shipment !== 'string' || (kind !== 'prize' && kind !== 'shipping')) throw new BadCost('Reload the page and try again');
      if (!(await db.all(`SELECT 1 FROM shipments WHERE shipment_id = ?`, [shipment])).length) throw new BadCost('That parcel isn’t here');
      if ((await db.all(`SELECT 1 FROM costs WHERE shipment_id = ? AND kind = ? AND removed_at IS NULL AND id <> ?`, [shipment, kind, id])).length) throw new BadCost('That parcel already has this cost');
    }
    rows.push([id, day, kind, cents, shipment as string | null, note as string | null, who, now.toISOString()]);
  }
  await db.batch(rows.map((params) => ({ sql: `INSERT INTO costs (id, day, kind, cents, shipment_id, note, who, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`, params })));
}

/** Takes a cost out of the numbers. Who and when stay on record. */
export async function removeCost(db: ServingDb, id: unknown, who: string, now: Date): Promise<void> {
  if (typeof id !== 'string' || !UUID.test(id)) throw new BadCost('Reload the page and try again');
  await db.batch([{ sql: `UPDATE costs SET removed_by = ?, removed_at = ? WHERE id = ? AND removed_at IS NULL`, params: [who, now.toISOString(), id] }]);
}
