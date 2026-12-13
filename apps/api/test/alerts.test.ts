import { describe, expect, it } from 'vitest';
import { ALERT_EMAILS_PER_HOUR, emailAlerts } from '../src/providers';

describe('Alert emails', () => {
  it('stop after the hourly cap with one notice, then resume an hour later', async () => {
    const subjects: string[] = [];
    let t = 1_000_000;
    const doFetch = (async (_url: string, init: RequestInit) => {
      subjects.push(JSON.parse(String(init.body)).subject);
      return new Response('{}');
    }) as typeof fetch;
    const sink = emailAlerts('key', 'from@x', 'to@x', doFetch, () => t);
    const quiet = console.warn;
    const log = console.log;
    console.log = () => {};
    try {
      for (let i = 0; i < ALERT_EMAILS_PER_HOUR + 30; i++) await sink.send({ severity: 'warning', code: 'PRICE_FEED', message: `item ${i}` });
      expect(subjects).toHaveLength(ALERT_EMAILS_PER_HOUR + 1);
      expect(subjects.at(-1)).toContain('ALERTS_SUPPRESSED');
      // A critical alert is never held back by the routine burst.
      await sink.send({ severity: 'critical', code: 'PAYOUT_STUCK', message: 'now' });
      expect(subjects.at(-1)).toContain('PAYOUT_STUCK');
      // Neither is a money warning: a withdrawal nobody paid still reaches ops in the burst.
      await sink.send({ severity: 'warning', code: 'WITHDRAWALS_NOT_PAID', message: 'unpaid' });
      expect(subjects.at(-1)).toContain('WITHDRAWALS_NOT_PAID');
      await sink.send({ severity: 'info', code: 'WITHDRAWAL_SENT', message: 'routine' });
      expect(subjects.at(-1)).toContain('WITHDRAWALS_NOT_PAID');
      t += 61 * 60_000;
      await sink.send({ severity: 'critical', code: 'DEPOSIT_REVERSED', message: 'later' });
      expect(subjects.at(-1)).toContain('DEPOSIT_REVERSED');
    } finally {
      console.warn = quiet;
      console.log = log;
    }
  });

  it('retry once when Resend fails, and say so in the log when it still does', async () => {
    const answers = [new Response('{"message":"rate limited"}', { status: 429 }), new Response('{}', { status: 200 })];
    let calls = 0;
    const doFetch = (async () => (calls++, answers.shift() ?? new Response('{"message":"The ripwildcard.com domain is not verified"}', { status: 403 }))) as unknown as typeof fetch;
    const errors: string[] = [];
    const [err, log] = [console.error, console.log];
    console.error = (m: string) => void errors.push(m);
    console.log = () => {};
    try {
      const sink = emailAlerts('key', 'from@x', 'to@x', doFetch);
      await sink.send({ severity: 'critical', code: 'LEDGER_DRIFT', message: 'x' });
      expect(calls).toBe(2);
      expect(errors).toEqual([]);
      // Refused for good: not retried, and logged with Resend's words.
      await sink.send({ severity: 'critical', code: 'LEDGER_DRIFT', message: 'y' });
      expect(calls).toBe(3);
      expect(errors).toEqual([expect.stringMatching(/ALERT EMAIL NOT SENT \(LEDGER_DRIFT\): Resend 403: .*not verified/)]);
      // Resend not answering at all: tried twice, logged.
      const down = emailAlerts('key', 'from@x', 'to@x', (async () => { throw new Error('fetch failed'); }) as unknown as typeof fetch);
      await down.send({ severity: 'warning', code: 'WITHDRAWALS_NOT_PAID', message: 'z' });
      expect(errors.at(-1)).toMatch(/WITHDRAWALS_NOT_PAID.*fetch failed/);
    } finally {
      console.error = err;
      console.log = log;
    }
  });
});
