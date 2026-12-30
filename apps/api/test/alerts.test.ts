import { describe, expect, it, vi } from 'vitest';
import { ALERT_EMAILS_PER_HOUR, ALERT_TEXTS_PER_CODE_PER_HOUR, ALERT_TEXTS_PER_HOUR, EMAIL_QUEUE_WAIT_MS, SendPacer, emailAlerts, resendEmailSender, resendPacers } from '../src/providers';
import type { Turns } from '../src/providers';

describe('alerts while a crowd’s sign-in emails are booked a minute ahead', () => {
  // The real sender and the real alert sink on one frozen clock: a pacer's sleep is recorded, not slept.
  const crowd = async (pace: { players: SendPacer; alerts: Turns }) => {
    const calls: string[] = [];
    const doFetch = (async (_url: unknown, init?: RequestInit) => {
      calls.push(String((JSON.parse(String(init?.body)) as { subject: string }).subject));
      return new Response('{"id":"1"}', { status: 200 });
    }) as typeof fetch;
    const sender = resendEmailSender('key', 'from@x', doFetch, 0, pace.players);
    const codes = await Promise.allSettled(Array.from({ length: 400 }, (_, i) => sender.sendLoginCode(`p${i}@x.test`, '123456', EMAIL_QUEUE_WAIT_MS)));
    const sink = emailAlerts('key', 'from@x', 'ops@x', doFetch, Date.now, { smsTo: 'sms@x', pacer: pace.alerts });
    const before = calls.length;
    const delivered = await sink.sendDelivered({ severity: 'critical', code: 'LEDGER_DRIFT', message: 'the books do not add up' });
    return { queued: codes.filter((c) => c.status === 'fulfilled').length, backlogMs: pace.players.turnInMs(), delivered, alertCalls: calls.length - before };
  };
  const frozen = 1_800_000_000_000;
  const pacer = (perSecond: number, waits: number[]) => new SendPacer(perSecond, () => frozen, async (ms) => void waits.push(ms));

  it('LEDGER_DRIFT is emailed and texted within a second: alerts have a lane of their own', async () => {
    const waits: number[] = [];
    const pace = resendPacers(8, () => frozen, async (ms) => void waits.push(ms));
    expect(pace.players.perSecond).toBe(7);
    expect(resendPacers(1).players.perSecond).toBe(0.5);
    const r = await crowd(pace);
    expect(r.queued).toBe(400);
    expect(r.backlogMs).toBeGreaterThan(50_000);
    expect(r.delivered).toBe(true);
    expect(r.alertCalls).toBe(2); // the email and its text
    // Every wait over a second is a sign-in code's; the alert's two turns are now and a second on.
    expect(waits.filter((ms) => ms <= 1000).length).toBeGreaterThanOrEqual(1);
    expect(await pace.alerts.take(2_000)).toBe(true);
  });

  it('a rush of alerts with no crowd goes out at the whole pace, and never faster than it', async () => {
    const waits: number[] = [];
    const pace = resendPacers(8, () => frozen, async (ms) => void waits.push(ms));
    // 160 alerts at once: 20 s at 8 a second, an alert's longest wait. All get a turn; past that second, none.
    const turns = await Promise.all(Array.from({ length: 160 }, () => pace.alerts.take(20_000)));
    expect(turns.every(Boolean)).toBe(true);
    let more = 0;
    while (await pace.alerts.take(20_000)) more++;
    expect(more).toBeLessThanOrEqual(8);
    // In any second, at most 8 turns: 7 on the players' lane and 1 on the alerts' own.
    const at = [0, ...waits].sort((x, y) => x - y);
    for (let s = 0; s < 21; s++) expect(at.filter((ms) => ms >= s * 1000 && ms < (s + 1) * 1000).length).toBeLessThanOrEqual(8);
  });

  it('with one pace for both, as before, the same alert never reached Resend', async () => {
    const one = pacer(8, []);
    const r = await crowd({ players: one, alerts: one });
    expect(r.queued).toBe(400);
    expect(r.delivered).toBe(false);
    expect(r.alertCalls).toBe(0);
  });
});

describe('a sign-in crowd, then routine ops emails, then critical alerts (the reviewer’s table)', () => {
  // A clock the test moves: a sleep ends when the clock reaches it, so the order of sends is the real one.
  const world = () => {
    let t = 1_800_000_000_000;
    const start = t;
    let timers: { at: number; done: () => void }[] = [];
    const flush = () => new Promise((done) => setImmediate(done));
    const sleep = (ms: number) => new Promise<void>((done) => void timers.push({ at: t + ms, done }));
    const advance = async (ms: number) => {
      const end = t + ms;
      await flush();
      for (;;) {
        const due = timers.filter((x) => x.at <= end).sort((x, y) => x.at - y.at)[0];
        if (!due) break;
        timers = timers.filter((x) => x !== due);
        t = Math.max(t, due.at);
        due.done();
        await flush();
      }
      t = end;
    };
    const sent: { at: number; to: string; subject: string }[] = [];
    const doFetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { to: string[]; subject: string };
      sent.push({ at: t - start, to: body.to[0]!, subject: body.subject });
      return new Response('{"id":"1"}', { status: 200 });
    }) as typeof fetch;
    return { now: () => t, sleep, advance, flush, sent, doFetch };
  };

  const run = async (n: number, code: 'SHIPMENT_REQUESTED' | 'WITHDRAWAL_REQUESTED', pace: (w: ReturnType<typeof world>) => { players: SendPacer; alerts: Turns }) => {
    const w = world();
    const p = pace(w);
    const sender = resendEmailSender('key', 'from@x', w.doFetch, 0, p.players);
    const sink = emailAlerts('key', 'from@x', 'ops@x', w.doFetch, w.now, { smsTo: 'sms@x', pacer: p.alerts });
    const quiet = { log: console.log, warn: console.warn, error: console.error };
    console.log = console.warn = console.error = () => {};
    try {
      for (let i = 0; i < 450; i++) void sender.sendLoginCode(`p${i}@x.test`, '123456', EMAIL_QUEUE_WAIT_MS).catch(() => {});
      await w.flush();
      // As the app sends them: nobody waits for these.
      for (let i = 0; i < n; i++) {
        void sink.send(code === 'SHIPMENT_REQUESTED' ? { severity: 'info', code, message: `Ship item ${i}` } : { severity: 'warning', code, message: `Withdrawal ${i}` });
      }
      await w.flush();
      const criticalAt = w.sent.at(-1)?.at ?? 0;
      const critical = Promise.all([
        sink.sendDelivered({ severity: 'critical', code: 'LEDGER_DRIFT', message: 'the books do not add up' }),
        sink.sendDelivered({ severity: 'critical', code: 'CHARGEBACK_OPENED', message: 'a chargeback' }),
      ]);
      await w.advance(10 * 60_000);
      const delivered = await critical;
      const of = (to: string, word: string) => w.sent.filter((x) => x.to === to && x.subject.includes(word));
      const texts = w.sent.filter((x) => x.to === 'sms@x');
      const perSecond = new Map<number, number>();
      for (const x of w.sent) perSecond.set(Math.floor(x.at / 1000), (perSecond.get(Math.floor(x.at / 1000)) ?? 0) + 1);
      return {
        delivered,
        routine: of('ops@x', code).length,
        drift: of('ops@x', 'LEDGER_DRIFT').length,
        chargeback: of('ops@x', 'CHARGEBACK_OPENED').length,
        texts: texts.length,
        // How long after it was raised the last critical email or text went out.
        criticalWithinMs: Math.max(...w.sent.filter((x) => x.to === 'sms@x' || /LEDGER_DRIFT|CHARGEBACK_OPENED/.test(x.subject)).map((x) => x.at), 0) - criticalAt,
        lastRoutineAt: Math.max(...of('ops@x', code).map((x) => x.at), 0),
        codes: w.sent.filter((x) => x.to.endsWith('@x.test')).length,
        busiestSecond: Math.max(...perSecond.values()),
      };
    } finally {
      Object.assign(console, quiet);
    }
  };
  const real = (w: ReturnType<typeof world>) => resendPacers(8, w.now, w.sleep);

  for (const code of ['SHIPMENT_REQUESTED', 'WITHDRAWAL_REQUESTED'] as const) {
    for (const n of [10, 20, 50, 100]) {
      it(`450 sign-in codes, ${n} ${code}, then LEDGER_DRIFT and CHARGEBACK_OPENED: every one is sent, the critical ones first`, async () => {
        const r = await run(n, code, real);
        expect(r.delivered).toEqual([true, true]);
        expect(r.drift).toBe(1);
        expect(r.chargeback).toBe(1);
        expect(r.texts).toBe(2);
        // Two emails and two texts on the alerts' own turn a second: out within 5 s of being raised.
        expect(r.criticalWithinMs).toBeLessThanOrEqual(5_000);
        // No routine email is dropped; in a crowd it is late (one a second) instead.
        expect(r.routine).toBe(n);
        // The sign-in crowd lost nothing to the alerts: the same codes go out as with no alerts at all.
        expect(r.codes).toBe((await run(0, code, real)).codes);
        expect(r.codes).toBeGreaterThan(400);
        expect(r.busiestSecond).toBeLessThanOrEqual(8);
      });
    }
  }

  it('100 routine emails are still going out after the critical alerts have gone', async () => {
    const r = await run(100, 'SHIPMENT_REQUESTED', real);
    expect(r.lastRoutineAt).toBeGreaterThan(60_000);
  });

  it('with alerts booked in arrival order on their own lane, as before, 21 routine emails used up every turn', async () => {
    // The lanes of the commit before: an alert books the sooner of the players' lane and a lane of its own.
    const before = (w: ReturnType<typeof world>) => {
      const players = new SendPacer(7, w.now, w.sleep);
      const own = new SendPacer(1, w.now, w.sleep);
      return { players, alerts: { take: (maxWaitMs: number) => (players.turnInMs() < own.turnInMs() ? players : own).take(maxWaitMs) } };
    };
    const r = await run(100, 'SHIPMENT_REQUESTED', before);
    expect(r.delivered).toEqual([false, false]);
    expect(r.drift + r.chargeback + r.texts).toBe(0);
    expect(r.routine).toBe(21);
  });
});

describe('Resend down for three minutes (the reviewer’s run)', () => {
  /** 450 sign-in codes, 20 SHIPMENT_REQUESTED and 20 WITHDRAWAL_REQUESTED, Resend answering 503 for `outageMs`. */
  const run = async (outageMs: number) => {
    let t = 1_800_000_000_000;
    const start = t;
    let timers: { at: number; done: () => void }[] = [];
    const flush = () => new Promise((done) => setImmediate(done));
    const sleep = (ms: number) => new Promise<void>((done) => void timers.push({ at: t + ms, done }));
    const advance = async (ms: number) => {
      const end = t + ms;
      await flush();
      for (;;) {
        const due = timers.filter((x) => x.at <= end).sort((x, y) => x.at - y.at)[0];
        if (!due) break;
        timers = timers.filter((x) => x !== due);
        t = Math.max(t, due.at);
        due.done();
        await flush();
      }
      t = end;
    };
    const delivered: string[] = [];
    const calls: number[] = [];
    const newsTries: number[] = [];
    const doFetch = (async (_url: unknown, init?: RequestInit) => {
      const { subject } = JSON.parse(String(init?.body)) as { subject: string };
      calls.push(t - start);
      if (/SHIPMENT_REQUESTED|WITHDRAWAL_REQUESTED/.test(subject)) newsTries.push(t - start);
      if (t - start < outageMs) return new Response('down', { status: 503 });
      delivered.push(subject);
      return new Response('{"id":"1"}', { status: 200 });
    }) as typeof fetch;
    const p = resendPacers(8, () => t, sleep);
    const sender = resendEmailSender('key', 'from@x', doFetch, 0, p.players);
    const sink = emailAlerts('key', 'from@x', 'ops@x', doFetch, () => t, { smsTo: 'sms@x', pacer: p.alerts, sleep });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const logs = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 450; i++) void sender.sendLoginCode(`p${i}@x.test`, '123456', EMAIL_QUEUE_WAIT_MS).catch(() => {});
    for (let i = 0; i < 20; i++) {
      void sink.send({ severity: 'info', code: 'SHIPMENT_REQUESTED', message: `Ship item ${i}` });
      void sink.send({ severity: 'warning', code: 'WITHDRAWAL_REQUESTED', message: `Withdrawal ${i}` });
    }
    await advance(outageMs);
    await advance(10 * 60_000);
    errors.mockRestore();
    logs.mockRestore();
    warns.mockRestore();
    const perSecond = new Map<number, number>();
    for (const at of calls) perSecond.set(Math.floor(at / 1000), (perSecond.get(Math.floor(at / 1000)) ?? 0) + 1);
    return {
      shipments: new Set(delivered.filter((x) => x.includes('SHIPMENT_REQUESTED'))).size,
      withdrawals: new Set(delivered.filter((x) => x.includes('WITHDRAWAL_REQUESTED'))).size,
      routineTotal: delivered.filter((x) => /SHIPMENT_REQUESTED|WITHDRAWAL_REQUESTED/.test(x)).length,
      triesInOutage: newsTries.filter((at) => at < outageMs).length,
      busiestSecond: Math.max(...perSecond.values()),
    };
  };

  it('all 40 routine ops emails are sent once Resend is back, each once, without hammering it meanwhile', async () => {
    const r = await run(180_000);
    expect(r).toMatchObject({ shipments: 20, withdrawals: 20, routineTotal: 40 });
    // 40 emails over three minutes of outage: a handful of tries, not 40 every round.
    expect(r.triesInOutage).toBeLessThanOrEqual(12);
    expect(r.busiestSecond).toBeLessThanOrEqual(8);
  });

  it('a six-second outage loses none either', async () => {
    expect(await run(6_000)).toMatchObject({ shipments: 20, withdrawals: 20, routineTotal: 40 });
  });
});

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
      // Nor is a bottle to ship: a player is waiting on it.
      await sink.send({ severity: 'info', code: 'SHIPMENT_REQUESTED', message: 'Ship it' });
      expect(subjects.at(-1)).toContain('SHIPMENT_REQUESTED');
      t += 61 * 60_000;
      await sink.send({ severity: 'critical', code: 'DEPOSIT_REVERSED', message: 'later' });
      expect(subjects.at(-1)).toContain('DEPOSIT_REVERSED');
    } finally {
      console.warn = quiet;
      console.log = log;
    }
  });

  it('never hold back a Whop refusal or a browser pay problem, and count only routine ones against the cap', async () => {
    const subjects: string[] = [];
    const doFetch = (async (_url: string, init: RequestInit) => (subjects.push(JSON.parse(String(init.body)).subject), new Response('{}'))) as typeof fetch;
    const sink = emailAlerts('key', 'from@x', 'to@x', doFetch, () => 0);
    const log = console.log;
    console.log = () => {};
    try {
      // A launch hour of money news first: it must not use up the routine alerts' room.
      for (let i = 0; i < ALERT_EMAILS_PER_HOUR + 10; i++) await sink.send({ severity: 'warning', code: 'WITHDRAWAL_REQUESTED', message: `w ${i}` });
      await sink.send({ severity: 'warning', code: 'PRICE_FEED', message: 'routine, still has room' });
      expect(subjects.at(-1)).toContain('PRICE_FEED');
      for (let i = 0; i < ALERT_EMAILS_PER_HOUR; i++) await sink.send({ severity: 'warning', code: 'PRICE_FEED', message: `item ${i}` });
      expect(subjects.at(-1)).toContain('ALERTS_SUPPRESSED');
      // Over the cap: a Whop refusal (2026-12-11 again) and a pay button failing still go out.
      await sink.send({ severity: 'warning', code: 'WHOP_REFUSED', message: 'Whop answered 400 to POST /payouts' });
      expect(subjects.at(-1)).toContain('WHOP_REFUSED');
      await sink.send({ severity: 'warning', code: 'WEB_PAY_PROBLEM', message: 'wallet art' });
      expect(subjects.at(-1)).toContain('WEB_PAY_PROBLEM');
      // Nor an ID check that leaves a player unable to withdraw.
      await sink.send({ severity: 'warning', code: 'KYC_REJECTED', message: 'Whop rejected an ID check' });
      expect(subjects.at(-1)).toContain('KYC_REJECTED');
      await sink.send({ severity: 'warning', code: 'KYC_ACTION_REQUIRED', message: 'Whop needs a document' });
      expect(subjects.at(-1)).toContain('KYC_ACTION_REQUIRED');
      // Nor a shipment canceled by an account deletion: ops must not buy or send it (F4).
      await sink.send({ severity: 'warning', code: 'SHIPMENT_CANCELLED_BY_DELETION', message: 'Shipment s1 was canceled' });
      expect(subjects.at(-1)).toContain('SHIPMENT_CANCELLED_BY_DELETION');
      // Nor Apple or Google sign-in being down, or Apple refusing our key.
      for (const code of ['SIGNIN_UNAVAILABLE', 'APPLE_CODE_NOT_EXCHANGED', 'APPLE_TOKEN_NOT_SAVED']) {
        await sink.send({ severity: 'warning', code, message: 'x' });
        expect(subjects.at(-1)).toContain(code);
      }
    } finally {
      console.log = log;
    }
  });

  it('send an alert\'s own text as the body when it has one', async () => {
    const bodies: string[] = [];
    const doFetch = (async (_url: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body)).text), new Response('{}'))) as typeof fetch;
    const sink = emailAlerts('key', 'from@x', 'to@x', doFetch, () => 0);
    const log = console.log;
    console.log = () => {};
    try {
      await sink.send({ severity: 'info', code: 'SHIPMENT_REQUESTED', message: 'Ship it', data: { shipmentId: 's' }, text: 'Buy this bottle:\nX' });
      await sink.send({ severity: 'critical', code: 'PAYOUT_STUCK', message: 'now', data: { id: 'w' } });
    } finally {
      console.log = log;
    }
    expect(bodies[0]).toBe('Buy this bottle:\nX');
    expect(bodies[1]).toContain('"id": "w"');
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
      // Refused for good: not retried, and logged with what to check.
      await sink.send({ severity: 'critical', code: 'LEDGER_DRIFT', message: 'y' });
      expect(calls).toBe(3);
      expect(errors).toEqual([expect.stringMatching(/ALERT EMAIL NOT SENT \(LEDGER_DRIFT\): Resend error 403 \(42 characters not shown\): check the API key and the sending domain/)]);
      // Resend not answering at all: tried twice, logged.
      const down = emailAlerts('key', 'from@x', 'to@x', (async () => { throw new Error('fetch failed'); }) as unknown as typeof fetch);
      await down.send({ severity: 'warning', code: 'WITHDRAWALS_NOT_PAID', message: 'z' });
      expect(errors.at(-1)).toMatch(/WITHDRAWALS_NOT_PAID.*Resend didn't answer \(Error\)/);
    } finally {
      console.error = err;
      console.log = log;
    }
  });

  it('text critical and money alerts to the phone too, short, and pause a burst with one notice', async () => {
    const sent: { to: string; subject: string; text: string }[] = [];
    let t = 5_000_000;
    const doFetch = (async (_url: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body));
      sent.push({ to: b.to[0], subject: b.subject, text: b.text });
      return new Response('{}');
    }) as typeof fetch;
    const log = console.log;
    console.log = () => {};
    try {
      const sink = emailAlerts('key', 'from@x', 'ops@x', doFetch, () => t, { smsTo: '5550001111@vtext.com' });
      const texts = () => sent.filter((m) => m.to === '5550001111@vtext.com');
      await sink.send({ severity: 'info', code: 'WITHDRAWAL_SENT', message: 'routine' });
      await sink.send({ severity: 'warning', code: 'PRICE_FEED', message: 'not money' });
      // A withdrawal asked for is news, not trouble: a busy hour of them must not use up the texts.
      await sink.send({ severity: 'warning', code: 'WITHDRAWAL_REQUESTED', message: 'w' });
      expect(texts()).toEqual([]);
      await sink.send({ severity: 'warning', code: 'WITHDRAWAL_RETURNED', message: 'x'.repeat(400) });
      await sink.send({ severity: 'critical', code: 'JOBS_FAILING', message: 'tick failing' });
      expect(texts().map((m) => m.text.slice(0, 20))).toEqual(['WITHDRAWAL_RETURNED:', 'JOBS_FAILING: tick f']);
      expect(texts().every((m) => m.text.length <= 140)).toBe(true);
      // Every one still goes to the mailbox in full.
      expect(sent.filter((m) => m.to === 'ops@x').map((m) => m.subject)).toEqual([
        expect.stringContaining('WITHDRAWAL_SENT'),
        expect.stringContaining('PRICE_FEED'),
        expect.stringContaining('WITHDRAWAL_REQUESTED'),
        expect.stringContaining('WITHDRAWAL_RETURNED'),
        expect.stringContaining('JOBS_FAILING'),
      ]);
      // One burst: three texts of it, the rest in the mailbox.
      for (let i = 0; i < ALERT_TEXTS_PER_HOUR + 5; i++) await sink.send({ severity: 'critical', code: 'LEDGER_DRIFT', message: `${i}` });
      expect(texts()).toHaveLength(2 + ALERT_TEXTS_PER_CODE_PER_HOUR);
      // More bursts fill the hour's texts; a repeat past the cap gets one "paused" text.
      for (const code of ['WITHDRAWAL_PAYOUT_ERROR', 'DEPOSIT_CREDITED_WITHOUT_WEBHOOK', 'DEPOSIT_PAID_NOT_CREDITED'])
        for (let i = 0; i < 3; i++) await sink.send({ severity: 'critical', code, message: `${i}` });
      expect(texts()).toHaveLength(ALERT_TEXTS_PER_HOUR + 1);
      expect(texts().at(-1)!.text).toContain('ALERT TEXTS PAUSED');
      // A different incident still reaches the phone.
      await sink.send({ severity: 'critical', code: 'API_ERRORS', message: 'a second incident' });
      expect(texts().at(-1)!.text).toBe('API_ERRORS: a second incident');
      t += 61 * 60_000;
      await sink.send({ severity: 'critical', code: 'DEPOSIT_REVERSED', message: 'later' });
      expect(texts().at(-1)!.text).toContain('DEPOSIT_REVERSED');
    } finally {
      console.log = log;
    }
  });

  it('failed deliveries do not consume hourly email or SMS throttle caps, and throttling is not counted as failure', async () => {
    const sent: { to: string; subject: string }[] = [];
    let fail = true;
    const t = 10_000_000;
    const doFetch = (async (_url: string, init: RequestInit) => {
      if (fail) return new Response('upstream error', { status: 500 });
      const b = JSON.parse(String(init.body));
      sent.push({ to: b.to[0], subject: b.subject });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const [origErr, origWarn] = [console.error, console.warn];
    console.error = () => {};
    console.warn = () => {};
    try {
      const sink = emailAlerts('key', 'from@x', 'ops@x', doFetch, () => t, { smsTo: '5550001111@vtext.com' });
      // Outage: 40 routine warnings fail. None may be recorded as sent in throttle state.
      for (let i = 0; i < ALERT_EMAILS_PER_HOUR; i++) {
        expect(await sink.sendDelivered({ severity: 'warning', code: 'PRICE_FEED', message: `fail ${i}` })).toBe(false);
      }
      // Outage also hits critical alerts (email + SMS): failed SMS must not burn per-code SMS cap.
      for (let i = 0; i < ALERT_TEXTS_PER_CODE_PER_HOUR; i++) {
        expect(await sink.sendDelivered({ severity: 'critical', code: 'LEDGER_DRIFT', message: `fail ${i}` })).toBe(false);
      }
      expect(sent).toEqual([]);

      // Resend recovers: all 40 routine emails still go out (not throttled by earlier failures).
      fail = false;
      for (let i = 0; i < ALERT_EMAILS_PER_HOUR; i++) {
        expect(await sink.sendDelivered({ severity: 'warning', code: 'PRICE_FEED', message: `ok ${i}` })).toBe(true);
      }
      expect(sent.filter((m) => m.to === 'ops@x')).toHaveLength(ALERT_EMAILS_PER_HOUR);

      // SMS still has full per-code budget after earlier SMS failures.
      expect(await sink.sendDelivered({ severity: 'critical', code: 'LEDGER_DRIFT', message: 'recovered' })).toBe(true);
      expect(sent.filter((m) => m.to === '5550001111@vtext.com')).toHaveLength(1);

      // Routine alert #41 hits the hourly cap (throttled): NOT counted as delivery failure!
      // If ALERTS_SUPPRESSED notice itself fails, it is retried on the next throttled alert.
      fail = true;
      expect(await sink.sendDelivered({ severity: 'warning', code: 'PRICE_FEED', message: 'throttled 1' })).toBe(true);
      fail = false;
      expect(await sink.sendDelivered({ severity: 'warning', code: 'PRICE_FEED', message: 'throttled 2' })).toBe(true);
      expect(sent.filter((m) => m.to === 'ops@x').at(-1)!.subject).toContain('ALERTS_SUPPRESSED');
      // Subsequent throttled alert returns true without sending another notice.
      const beforeCount = sent.length;
      expect(await sink.sendDelivered({ severity: 'warning', code: 'PRICE_FEED', message: 'throttled 3' })).toBe(true);
      expect(sent).toHaveLength(beforeCount);
    } finally {
      console.error = origErr;
      console.warn = origWarn;
    }
  });

  it('parallel alerts enforce the hourly email and SMS caps (never sending 200 against a cap of 40)', async () => {
    const sent: { to: string; subject: string }[] = [];
    const doFetch = (async (_url: string, init: RequestInit) => {
      await new Promise((r) => setTimeout(r, 1));
      const b = JSON.parse(String(init.body));
      sent.push({ to: b.to[0], subject: b.subject });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const [origWarn, origLog] = [console.warn, console.log];
    console.warn = () => {};
    console.log = () => {};
    try {
      const sink = emailAlerts('key', 'from@x', 'ops@x', doFetch, () => 20_000_000, { smsTo: '5550001111@vtext.com' });
      const emailResults = await Promise.all(
        Array.from({ length: 200 }, (_, i) => sink.sendDelivered({ severity: 'warning', code: 'PRICE_FEED', message: `burst ${i}` })),
      );
      expect(emailResults.every(Boolean)).toBe(true);
      const opsEmails = sent.filter((m) => m.to === 'ops@x');
      expect(opsEmails).toHaveLength(ALERT_EMAILS_PER_HOUR + 1);
      expect(opsEmails.filter((m) => m.subject.includes('ALERTS_SUPPRESSED'))).toHaveLength(1);

      sent.length = 0;
      await Promise.all(
        Array.from({ length: 20 }, (_, i) => sink.sendDelivered({ severity: 'critical', code: 'PAYOUT_STUCK', message: `sms burst ${i}` })),
      );
      expect(sent.filter((m) => m.to === '5550001111@vtext.com')).toHaveLength(ALERT_TEXTS_PER_CODE_PER_HOUR);
    } finally {
      console.warn = origWarn;
      console.log = origLog;
    }
  });
});
