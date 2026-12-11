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
      t += 61 * 60_000;
      await sink.send({ severity: 'critical', code: 'DEPOSIT_REVERSED', message: 'later' });
      expect(subjects.at(-1)).toContain('DEPOSIT_REVERSED');
    } finally {
      console.warn = quiet;
      console.log = log;
    }
  });
});
