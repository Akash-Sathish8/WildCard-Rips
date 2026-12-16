import { describe, expect, it } from 'vitest';
import { alertInBackground, type Alert } from '../src/context';

describe('an alert sent from a player request', () => {
  it('is started at once and never waited on, and a failing or throwing sink never reaches the caller', async () => {
    const sent: Alert[] = [];
    let release!: () => void;
    const slow = { send: (a: Alert) => new Promise<void>((r) => { sent.push(a); release = r; }) };
    alertInBackground(slow, { severity: 'critical', code: 'PACK_PAUSED', message: 'm' });
    expect(sent.map((a) => a.code)).toEqual(['PACK_PAUSED']); // started, still waiting on the email
    release();
    expect(() => alertInBackground({ send: () => { throw new Error('boom'); } }, { severity: 'warning', code: 'X', message: 'm' })).not.toThrow();
    alertInBackground({ send: () => Promise.reject(new Error('resend down')) }, { severity: 'warning', code: 'Y', message: 'm' });
    await new Promise((r) => setTimeout(r, 0));
  });
});
