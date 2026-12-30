import { describe, expect, it, vi } from 'vitest';
import { consoleAlerts, maskAlert, maskEmails, type Alert } from '../src/index';

describe('text that may hold an email', () => {
  it('emails are cut to a character and the domain, once', () => {
    const cut = maskEmails('Moved ada.l+x@mail.example.com to B@x.io; ask @ada, see @rip/web, pkg@1.2.3');
    expect(cut).toBe('Moved a***@mail.example.com to B***@x.io; ask @ada, see @rip/web, pkg@1.2.3');
    expect(maskEmails(cut)).toBe(cut);
  });

  it('whatever the address starts with, and however the @ is written', () => {
    expect(maskEmails('___@example.test, josé@exämple.de. (o\'neil@a-b.co) x@y@z.com ada%40example.test <mailto:bo@c.org...>')).toBe(
      "_***@example.test, j***@exämple.de. (o***@a-b.co) x@y***@z.com a***@example.test <mailto:b***@c.org...>",
    );
  });

  it('a long text takes about as long as its length', () => {
    const texts = ['a', 'a@', '_@a.', 'a%40', '%40', '@', 'a@b.', '-.', 'é@é'].map((s) => s.repeat(1_000_000 / s.length));
    texts.push(`a@b.${'c'.repeat(500_000)}.1`, `${'a'.repeat(500_000)}@${'.'.repeat(500_000)}`);
    const start = performance.now();
    for (const t of texts) maskEmails(t);
    // Twelve million characters: a quadratic pass over any one of them takes minutes.
    expect(performance.now() - start).toBeLessThan(10_000);
  });
});

describe('an alert on its way out', () => {
  it('has no email in full in its message, its data or their names, and nothing else changes', () => {
    const at = new Date(0);
    const alert: Alert = { severity: 'info', code: 'X', message: 'ada@x.io', text: 'ada@x.io', data: { 'ada@x.io': ['ada@x.io', 1n, null, undefined], b: { at, c: 'ada@x.io' } } };
    expect(maskAlert(alert)).toEqual({ severity: 'info', code: 'X', message: 'a***@x.io', text: 'a***@x.io', data: { 'a***@x.io': ['a***@x.io', 1n, null, undefined], b: { at, c: 'a***@x.io' } } });
  });

  it('always goes, however its data is made', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      let deep: unknown = 'ada@x.io';
      for (let i = 0; i < 7_000; i++) deep = [deep];
      const round: Record<string, unknown> = {};
      round.self = round;
      const broken = { get bad(): string { throw new Error('ada@x.io'); } };
      for (const data of [{ deep }, round, { wide: Array.from({ length: 100_000 }, () => ['ada@x.io']) }, broken]) {
        const alert: Alert = { severity: 'critical', code: 'X', message: 'm', data };
        void consoleAlerts.send(alert);
        const out = maskAlert(alert);
        expect(out).toMatchObject({ severity: 'critical', code: 'X' });
        expect(JSON.stringify(out).length).toBeLessThan(200_000);
        expect(JSON.stringify(out)).not.toContain('ada@');
      }
      expect(warn).toHaveBeenCalledTimes(4);
    } finally {
      warn.mockRestore();
    }
  });
});
