/** Alert reminders kept in Postgres (src/reminders.ts): a restart or a second container never repeats one early. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { firstSeenAt, forgetReminders, reminderDue } from '../src/reminders';

const handle = createTestDb();
afterAll(() => handle.close());
beforeEach(() => truncateAll());

const HOUR = 60 * 60_000;
const t0 = new Date('2026-12-16T12:00:00.000Z');
const at = (hours: number) => new Date(t0.getTime() + hours * HOUR);
const errors: unknown[] = [];
const due = (hours: number, db = handle.db) => reminderDue(db, 'withdrawal_late:w1', at(hours), 24 * HOUR, (e) => errors.push(e));

describe('reminderDue', () => {
  it('is due once, then not again until the interval has passed', async () => {
    expect(await due(0)).toBe(true);
    expect(await due(1)).toBe(false);
    expect(await due(23.9)).toBe(false);
    expect(await due(24)).toBe(true);
    expect(await due(25)).toBe(false);
  });

  it('two containers asking at once: only one sends', async () => {
    const answers = await Promise.all([due(0), due(0), due(0)]);
    expect(answers.filter(Boolean)).toHaveLength(1);
  });

  it('forgotten (the payout arrived, or the email failed): due again at once; a newer claim is kept', async () => {
    expect(await due(0)).toBe(true);
    await forgetReminders(handle.db, ['withdrawal_late:w1']);
    expect(await due(1)).toBe(true);
    await forgetReminders(handle.db, ['withdrawal_late:w1'], at(0)); // not the claim made at 1h
    expect(await due(2)).toBe(false);
  });

  it('when the database can\'t answer, it is due (sent twice beats never sent) and the error is reported', async () => {
    errors.length = 0;
    const broken = { insert: () => { throw new Error('db down'); } } as unknown as typeof handle.db;
    expect(await due(0, broken)).toBe(true);
    expect(errors).toHaveLength(1);
  });
});

describe('firstSeenAt', () => {
  it('keeps when something was first seen across restarts, until forgotten', async () => {
    const since = (hours: number) => firstSeenAt(handle.db, 'withdrawal_payout_failing_since:w1', at(hours), (e) => errors.push(e));
    expect(await since(0)).toEqual(at(0));
    // Asked again later (another container, or after a restart): still when it started.
    expect(await since(2)).toEqual(at(0));
    await forgetReminders(handle.db, ['withdrawal_payout_failing_since:w1']);
    expect(await since(3)).toEqual(at(3));
  });
});
