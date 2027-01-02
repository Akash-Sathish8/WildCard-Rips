/**
 * What ops read about a player (alert emails and texts, the API's log, the words a player is told to
 * write to support with) names them by id. A made-up account with values found nowhere else goes
 * through every money and account step, some of them failing, and none of those values may appear.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, inArray, sql } from 'drizzle-orm';
import { inTransaction, rawAll, rawRun, schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, createPack, ensureSystemAccounts, intakeItem, reverseDeposit, setKycStatus, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { createJobStepRunner } from '../src/jobs';
import { dbWhopKycStore, manualKyc, whopKyc } from '../src/kyc';
import { manualPayouts, type PayoutsProvider } from '../src/payouts';
import { emailAlerts, fakePayments, headerGeoProvider, resendEmailSender } from '../src/providers';
import { dbPayoutMethodStore, whopErrorAlerts, whopPayments, whopPayouts, type WhopConfig } from '../src/whop';
import { opsRunner } from '../src/ops/run';
import { buildRegistry } from '../src/registry';
import type { Env } from '../src/env';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const SYSTEM = { type: 'system', name: 'test' } as const;
const REGION = { 'x-dev-region': 'US-NC' };

/** Values that mean this one person, and appear nowhere else in the code or the catalog. */
const PERSON = {
  email: 'zephyrine.quillfeather@synthetic.test',
  password: 'marmalade-lighthouse-77',
  firstName: 'Zephyrine',
  lastName: 'Quillfeather',
  dateOfBirth: '1987-11-23',
  line1: '4471 Gossamer Hollow Rd',
  line2: 'Unit 93B',
  city: 'Tanglewick',
  accountNumber: '604418827193',
  routingNumber: '011000015',
};
const MOVED_TO = 'orsolya.vantongeren@synthetic.test';
const secrets: Record<string, string> = { ...PERSON, movedTo: MOVED_TO };

/** Everything that left: each alert email and text, and each line of the log and the console. */
const mail: string[] = [];
const subjects: string[] = [];
const lines: string[] = [];
const everything = () => [...mail, ...lines].join('\n');

function expectNothingPersonal(text: string) {
  const found = Object.entries(secrets).filter(([, value]) => new RegExp(`(?<![\\w-])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text));
  expect(found.map(([name]) => name)).toEqual([]);
}

const alerts = emailAlerts('key', 'from@x', 'ops@x', (async (_url: unknown, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as { subject: string; text: string };
  subjects.push(body.subject);
  mail.push(`${body.subject}\n${body.text}`);
  return new Response('{"id":"1"}', { status: 200 });
}) as typeof fetch, Date.now, { smsTo: 'sms@x' });

const ctx: CoreContext = { db: handle.db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts, now: () => new Date() };

/** Banks as Whop keeps them, and a payout service that is down. */
const banked = new Set<string>();
const payouts: PayoutsProvider = {
  name: 'whop',
  auto: true,
  async payoutAccount(userId) {
    return banked.has(userId) ? { token: 'potk_synthetic', label: 'Test Bank ••7193' } : null;
  },
  async saveBank({ userId }) {
    banked.add(userId);
    return { account: (await this.payoutAccount(userId))!, changedAt: null };
  },
  async quote({ amount }) {
    return { amountCents: amount, feeCents: 250n, receiveCents: amount - 250n };
  },
  async sendPayout() {
    throw new Error('Whop error 503');
  },
};

let app: FastifyInstance;
const OPS_SECRET = randomUUID();
/** What the made-up ops command `fail` does. */
let failNow: () => Promise<unknown> = async () => {};
let token = '';
let packId = '';
const spies: { mockRestore(): void }[] = [];

const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  app.inject({ method, url, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...REGION, 'idempotency-key': `k-${randomUUID()}` }, ...(payload ? { payload } : {}) });

/** The person signs in (the first time, signs up). Each test does, so each runs on its own. */
async function signIn() {
  const start = await call('POST', '/auth/email/start', { email: PERSON.email, password: PERSON.password });
  secrets.code = start.json().devCode;
  const verify = await call('POST', '/auth/email/verify', { email: PERSON.email, code: secrets.code, password: PERSON.password });
  expect(verify.statusCode).toBe(200);
  token = secrets.session = verify.json().token;
}

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  const ids: string[] = [];
  for (const [i, guide] of [1500, 1800, 2000, 2200, 2400, 3000].entries()) {
    const { item } = await intakeItem(ctx, SYSTEM, {
      categoryId: 'fragrances',
      title: `Test House Scent ${i}`,
      attributes: { brand: 'Test House', name: `Scent ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: String(guide) },
      costBasisCents: BigInt(guide) / 2n,
    });
    ids.push(item.id);
  }
  const pack = await createPack(ctx, SYSTEM, { slug: 'data-test', name: 'Data Test', categoryId: 'fragrances', tier: 'starter', priceCents: 2500n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
  await addToPool(ctx, SYSTEM, pack.id, ids.map((itemId) => ({ itemId, weight: 1 })));
  await activatePack(ctx, SYSTEM, pack.id);
  packId = pack.id;

  const keep = (...parts: unknown[]) => void lines.push(parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' '));
  for (const level of ['log', 'warn', 'error'] as const) spies.push(vi.spyOn(console, level).mockImplementation(keep));
  spies.push(vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => (lines.push(String(chunk)), true)));
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    payouts,
    withdrawalsEnabled: true,
    // Resend takes the codes and refuses the security emails.
    email: { name: 'test', async sendLoginCode() {}, async sendNotice() { throw new Error('Resend 500: try again'); } },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    ops: { secret: OPS_SECRET, actor: 'admin@ops.test', run: opsRunner({ NODE_ENV: 'test' } as Env, ctx, undefined, { actor: 'admin@ops.test', makeCommands: () => ({ fail: async () => void (await failNow()) }) }) },
    logger: true,
    logLevel: 'info',
  });
});
afterAll(async () => {
  for (const s of spies) s.mockRestore();
  await app.close();
  await handle.close();
});
beforeEach(async () => {
  // Each test's person is new: the last one's account is somebody else's now, and its codes are gone.
  await handle.db.delete(schema.emailLoginCodes);
  await handle.db
    .update(schema.users)
    .set({ email: sql`${schema.users.id}::text || '@past.test'`, whopAccountId: null, kycReference: null })
    .where(inArray(schema.users.email, [PERSON.email, MOVED_TO]));
  mail.length = subjects.length = lines.length = 0;
  token = '';
});

describe('alerts, logs and support text about one player', () => {
  it('name the player by id: no email, name, address, bank, password, code or session', async () => {
    await signIn();
    expect((await call('PUT', '/me/eligibility', { region: 'NC', acceptTerms: true })).statusCode).toBe(200);
    expect((await call('PUT', '/me/profile', { legalFirstName: PERSON.firstName, legalLastName: PERSON.lastName, dateOfBirth: PERSON.dateOfBirth })).statusCode).toBe(200);
    const address = { line1: PERSON.line1, line2: PERSON.line2, city: PERSON.city, region: 'NC', postalCode: '27514', recipientName: `${PERSON.firstName} ${PERSON.lastName}` };
    expect((await call('PUT', '/me/address', address)).statusCode).toBe(200);
    // Moved: the security email about it doesn't send, so ops are told to reach the player.
    expect((await call('PUT', '/me/address', { ...address, line2: null })).statusCode).toBe(200);
    const userId: string = (await call('GET', '/me')).json().user.id;

    const deposit = await call('POST', '/wallet/deposit', { amountCents: '20000' });
    expect(deposit.statusCode).toBe(200);
    const pull = await call('POST', `/packs/${packId}/purchase`, {});
    expect(pull.statusCode).toBe(200);
    expect((await call('POST', `/pulls/${pull.json().pull.id}/ship`, {})).statusCode).toBe(200);

    await setKycStatus(ctx, userId, 'verified', 'test');
    await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, userId));
    expect((await call('PUT', '/me/payout-account/bank', { routingNumber: PERSON.routingNumber, accountNumber: PERSON.accountNumber, accountType: 'checking' })).statusCode).toBe(200);
    expect((await call('POST', '/wallet/withdrawals', { amountCents: '2000' })).json().withdrawal.status).toBe('requested');

    await reverseDeposit(ctx, SYSTEM, deposit.json().deposit.id, 'refund', { eventKey: 'rf_synthetic' });
    const held = await call('POST', '/wallet/withdrawals', { amountCents: '1000' });
    expect(held.json().error.code).toBe('PAYMENTS_HOLD');

    // What was said, so an empty mailbox can't pass this.
    await vi.waitFor(() => {
      for (const code of ['SECURITY_NOTICE_NOT_SENT', 'SHIPMENT_REQUESTED', 'WITHDRAWAL_REQUESTED', 'WITHDRAWAL_PAYOUT_ERROR', 'DEPOSIT_REVERSED']) expect(subjects.join('\n')).toContain(code);
    });
    expect(everything()).toContain(userId);
    expect(lines.join('\n')).toContain('/wallet/withdrawals');
    expectNothingPersonal(everything());
    // The player's own words to support: the refusal, and the email it opens when payouts are by hand.
    expectNothingPersonal(held.body);
    expectNothingPersonal(decodeURIComponent((await manualPayouts({ supportEmail: 'support@test.local' }).payoutAccountLinkUrl!(userId))));
  });

  it('a query the database refuses is logged without the values it was given', async () => {
    await signIn();
    await rawRun(handle.db, sql`ALTER TABLE addresses ADD CONSTRAINT refuse_all CHECK (false) NOT VALID`);
    await rawRun(handle.db, sql`ALTER TABLE email_login_codes ADD CONSTRAINT refuse_all CHECK (false) NOT VALID`);
    try {
      const saved = await call('PUT', '/me/address', { line1: PERSON.line1, line2: PERSON.line2, city: PERSON.city, region: 'NC', postalCode: '27514' });
      expect(saved.statusCode).toBe(500);
      const start = await call('POST', '/auth/email/start', { email: PERSON.email, password: PERSON.password });
      expect(start.statusCode).toBe(500);
      expectNothingPersonal(saved.body + start.body);
    } finally {
      await rawRun(handle.db, sql`ALTER TABLE addresses DROP CONSTRAINT refuse_all`);
      await rawRun(handle.db, sql`ALTER TABLE email_login_codes DROP CONSTRAINT refuse_all`);
    }
    // Still says which statement failed and why.
    expect(everything()).toMatch(/insert into .*addresses/);
    expect(everything()).toMatch(/insert into .*email_login_codes/);
    expect(everything()).toContain('refuse_all');
    expectNothingPersonal(everything());
  });

  /** Ways a statement fails with this person's values in it, and what must still be said about each. */
  const email = PERSON.email;
  const failing: Record<string, { run: () => Promise<unknown>; says: string }> = {
    'a unique value, through Drizzle': { run: () => handle.db.insert(schema.users).values({ email }), says: 'duplicate value (23505), constraint users_email' },
    'a unique value, in raw SQL': { run: () => rawAll(handle.db, sql`INSERT INTO users (email) VALUES (${email})`), says: 'INSERT INTO users (email) VALUES ($1)' },
    'a unique value, at COMMIT': { run: () => inTransaction(handle.db, () => rawRun(handle.db, sql`INSERT INTO late_unique VALUES (${email}), (${email})`)), says: 'constraint late_email, table late_unique' },
    'a value of the wrong type': { run: () => handle.db.execute(sql`SELECT ${email}::text::int`), says: 'value of the wrong type (22P02)' },
    'a name that does not exist': { run: () => rawAll(handle.db, sql`SELECT current_setting(${email})`), says: 'database error 42704' },
    "a function's own error": { run: () => rawRun(handle.db, sql.raw(`DO $$ BEGIN RAISE EXCEPTION 'not ${email}' USING ERRCODE = 'check_violation'; END $$`)), says: 'check violation (23514)' },
    'a value written into the statement': { run: () => handle.db.execute(sql`SELECT ${email}::text::int`.inlineParams()), says: 'SELECT ?::text::int' },
    'a date that is not one': { run: () => handle.db.execute(sql`SELECT ${email}, ${new Date(Number.NaN)}`), says: 'database error RangeError: SELECT $1, $2' },
    'a bigint inside JSON': { run: () => rawAll(handle.db, sql`SELECT ${{ email, cents: 5n }}`), says: 'database error TypeError: SELECT $1' },
  };
  for (const [name, { run, says }] of Object.entries(failing)) {
    it(`a statement that fails keeps its values out of the log, the job alert and the ops answer: ${name}`, async () => {
      await handle.db.insert(schema.users).values({ email }).onConflictDoNothing(); // A row to fail on.
      await rawRun(handle.db, sql`CREATE TABLE late_unique (email text CONSTRAINT late_email UNIQUE DEFERRABLE INITIALLY DEFERRED)`);
      lines.length = 0;
      try {
        const err: unknown = await run().then(() => null, (e: unknown) => e);
        expect(err).toBeInstanceOf(Error);
        app.log.error(err);
        app.log.error({ err }, 'failed');
        expect(lines.join('\n')).toContain(says);
        for (const text of [inspect(err, { depth: 20, showHidden: true }), JSON.stringify(err)]) expectNothingPersonal(text);

        const step = createJobStepRunner(ctx.alerts, app.log);
        for (let i = 0; i < 3; i++) await step('test job', run);
        expect(subjects.join('\n')).toContain('JOBS_FAILING');
        expect(mail.join('\n')).toContain(says);

        failNow = run;
        const ops = await app.inject({ method: 'POST', url: '/ops/run', headers: { 'x-ops-secret': OPS_SECRET }, payload: { command: 'fail', args: [] } });
        expect(ops.json()).toMatchObject({ ok: false, error: expect.stringContaining(says) });
        expectNothingPersonal(ops.body);
      } finally {
        await rawRun(handle.db, sql`DROP TABLE late_unique`);
      }
      expectNothingPersonal(everything());
    });
  }
});

describe('alerts about who a player is, or what a provider answered', () => {
  const ADMIN = 'privacy-admin@rip.local';
  const run = async (command: string, ...args: string[]) => {
    const r = await opsRunner({ NODE_ENV: 'test' } as Env, ctx, undefined, { actor: ADMIN })(command, args, {});
    expect(r, r.error).toMatchObject({ ok: true });
    return r.output;
  };
  const toldOf = (...codes: string[]) =>
    vi.waitFor(() => {
      for (const code of codes) expect(subjects.join('\n')).toContain(code);
    });

  /** Signed in, onboarded, with every detail on file and a verified ID. */
  async function onboarded() {
    await signIn();
    const done = [
      await call('PUT', '/me/eligibility', { region: 'NC', acceptTerms: true }),
      await call('PUT', '/me/profile', { legalFirstName: PERSON.firstName, legalLastName: PERSON.lastName, dateOfBirth: PERSON.dateOfBirth }),
      await call('PUT', '/me/address', { line1: PERSON.line1, line2: PERSON.line2, city: PERSON.city, region: 'NC', postalCode: '27514' }),
      await call('GET', '/me'),
    ];
    for (const r of done) expect(r.statusCode, r.body).toBe(200);
    return done.at(-1)!.json().user.id as string;
  }

  /** An API on Whop and Resend, both refusing everything (0: the connection fails) and repeating back what they were sent. */
  async function onRefusingProviders(status: number) {
    const drop = (sent: unknown): never => {
      throw Object.assign(new TypeError(`fetch failed: ${String(sent)}`, { cause: Object.assign(new Error(`invalid body ${String(sent)}`), { code: 'ECONNRESET', sent }) }), { sent });
    };
    const whop: WhopConfig = {
      env: 'sandbox',
      apiKey: (secrets.whopKey = 'whop_key_synthetic_51'),
      accountId: 'biz_ours',
      returnUrls: { app: 'a://r', web: 'https://w/r' },
      onError: whopErrorAlerts(ctx.alerts),
      fetch: (async (url: string, init: RequestInit) => {
        // Listing the bank methods works, so the bank details themselves are sent.
        if (url.includes('/payouts/supported_methods')) {
          const required_fields = [{ id: 'fld_a', type: 'routing_number', required: true }, { id: 'fld_b', type: 'account_number', required: true }, { id: 'fld_c', type: 'account_type', required: true }];
          return Response.json({ data: [{ id: 'spm_ach', category: 'bank_deposit', rail: 'ach', required_fields }] });
        }
        if (status === 0) return drop(init.body);
        const sent = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        const words = (v: unknown): string => (v && typeof v === 'object' ? Object.values(v).map(words).join(', ') : String(v));
        return Response.json({ sent, error: { type: 'bad_request', code: words(sent), param: words(sent), message: `Not accepted: ${words(sent)}`, [words(sent)]: sent } }, { status });
      }) as typeof fetch,
    };
    const resend = resendEmailSender('key', 'from@x', (async (_url: unknown, init: RequestInit) => {
      const m = JSON.parse(String(init.body)) as { to: string[]; subject: string };
      const unsent = /^\d{6,}/.exec(m.subject)?.[0];
      if (unsent) secrets.unsentCode = unsent;
      return status === 0 ? drop(init.body) : Response.json({ name: m.to[0], message: `Not sent to ${m.to[0]}`, error: String(init.body), errors: [m] }, { status: 422 });
    }) as typeof fetch, 0);
    return buildApp({
      ctx,
      geo: headerGeoProvider,
      payments: whopPayments(whop),
      payouts: whopPayouts(whop, dbPayoutMethodStore(ctx)),
      kyc: whopKyc(whop, dbWhopKycStore(ctx), { alerts: ctx.alerts }),
      withdrawalsEnabled: true,
      email: resend,
      identity: (await testIdentity()).verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: true,
      logger: true,
      logLevel: 'info',
    });
  }

  beforeAll(async () => {
    await handle.db.insert(schema.users).values({ email: ADMIN, role: 'admin' });
  });

  for (const status of [400, 500, 0]) {
    it(`Whop and Resend repeating what we sent them (${status}): none of it is in the alerts or the log`, async () => {
      const userId = await onboarded();
      const refusing = await onRefusingProviders(status);
      const ask = (method: 'POST' | 'PUT', url: string, payload: object = {}) =>
        refusing.inject({ method, url, headers: { authorization: `Bearer ${token}`, ...REGION, 'idempotency-key': `k-${randomUUID()}` }, payload });
      try {
        await setKycStatus(ctx, userId, 'pending', 'test', { manual: true });
        await handle.db.update(schema.users).set({ whopAccountId: null, kycReference: null }).where(eq(schema.users.id, userId));
        // The sub-account (email, name), then the check itself (name, birthday, address).
        expect((await ask('POST', '/me/identity/session')).statusCode).toBeGreaterThanOrEqual(400);
        await handle.db.update(schema.users).set({ whopAccountId: 'biz_player' }).where(eq(schema.users.id, userId));
        expect((await ask('POST', '/me/identity/session')).statusCode).toBeGreaterThanOrEqual(400);

        // The wallet's quote (name, address), then the charge (those, the email and the card's token).
        expect((await ask('POST', '/wallet/deposit/quote', { amountCents: '1000' })).statusCode).toBeGreaterThanOrEqual(400);
        secrets.cardToken = 'ctok_Synthetic4471Zq';
        const [dep] = await handle.db.insert(schema.deposits).values({ userId, provider: 'whop', amountCents: 1000n, idempotencyKey: randomUUID() }).returning();
        const quoteId = 'quote_1';
        const sig = createHmac('sha256', 'x'.repeat(48)).update(`wallet-quote:${quoteId}:1000:${userId}`).digest('base64url');
        expect((await ask('POST', `/wallet/deposits/${dep!.id}/apple-pay`, { quoteId: `${quoteId}~1000~${sig}`, confirmationToken: secrets.cardToken })).json().error.code).toMatch(/^PAYMENT_/);

        // The bank.
        await setKycStatus(ctx, userId, 'verified', 'test');
        expect((await ask('PUT', '/me/payout-account/bank', { routingNumber: PERSON.routingNumber, accountNumber: PERSON.accountNumber, accountType: 'checking' })).statusCode).toBeGreaterThanOrEqual(400);

        // A sign-in code Resend won't send: its subject starts with the code.
        const start = await ask('POST', '/auth/email/start', { email: PERSON.email, password: PERSON.password });
        expect(start.json().error.code).toBe('EMAIL_UNAVAILABLE');
        // And a security email.
        await handle.db.update(schema.sessions).set({ createdAt: new Date() }).where(eq(schema.sessions.userId, userId));
        expect((await ask('PUT', '/me/address', { line1: PERSON.line1, city: PERSON.city, region: 'NC', postalCode: '27514' })).statusCode).toBe(200);
      } finally {
        await refusing.close();
      }
      await toldOf(status === 400 ? 'WHOP_REFUSED' : status === 500 ? 'WHOP_ERROR' : 'WHOP_NO_ANSWER', 'EMAIL_UNAVAILABLE', 'SECURITY_NOTICE_NOT_SENT');
      // Each call that failed, how, and that something was left out.
      const said = mail.join('\n');
      for (const path of ['/accounts', '/verifications', '/payment_quotes', '/payments', '/payouts/methods']) {
        expect(said).toContain(status === 0 ? `did not answer POST ${path} (TypeError, ECONNRESET)` : `Whop answered ${status} to POST ${path}: Whop error ${status} (a code we don't list, bad_request, `);
      }
      expect(said).toMatch(status === 0 ? /Resend didn't answer \(TypeError, ECONNRESET\)/ : /Resend error 422 \(a code we don't list, \d+ characters not shown\)/);
      expect(secrets.unsentCode).toBeDefined();
      expectNothingPersonal(everything());
    });
  }

  it('ID checks name the player by an id the ops commands take', async () => {
    const userId = await onboarded();
    const info = { userId, email: PERSON.email, firstName: PERSON.firstName, lastName: PERSON.lastName, dateOfBirth: PERSON.dateOfBirth, address: { line1: PERSON.line1, city: PERSON.city, region: 'NC', postalCode: '27514', country: 'US' } };
    await manualKyc({ alerts: ctx.alerts }).start(info);
    for (const status of ['action_required', 'rejected']) {
      const id = `idpf_${status.slice(0, 3)}1`;
      const whop: WhopConfig = { env: 'sandbox', apiKey: 'k', accountId: 'biz_ours', returnUrls: { app: 'a://r', web: 'https://w/r' }, fetch: (async () => Response.json({ id, status })) as typeof fetch };
      await handle.db.update(schema.users).set({ kycReference: id }).where(eq(schema.users.id, userId));
      await whopKyc(whop, dbWhopKycStore(ctx), { alerts: ctx.alerts }).refresh!(userId);
    }
    await toldOf('KYC_REVIEW_REQUESTED', 'KYC_ACTION_REQUIRED', 'KYC_REJECTED');
    for (const m of mail) expect(m).toContain(userId);
    expectNothingPersonal(everything());

    // The command the alert gives, as given, finds them.
    const command = /`ops (user:identity [^`]+)`/.exec(mail.join('\n'))![1]!.split(' ');
    expect(await run(command[0]!, ...command.slice(1))).toContain(PERSON.email);
    await expect(run('user:identity', randomUUID())).rejects.toThrow(/No user/);
  });

  it('what ops can print: bank details and secrets in none of it, who the player is only where it is needed, and after closing nowhere', async () => {
    const userId = await onboarded();
    expect((await call('PUT', '/me/address', { line1: PERSON.line1, line2: PERSON.line2, city: PERSON.city, region: 'NC', postalCode: '27514', recipientName: `${PERSON.firstName} ${PERSON.lastName}` })).statusCode).toBe(200);
    expect((await call('POST', '/wallet/deposit', { amountCents: '5000' })).statusCode).toBe(200);
    const pull = await call('POST', `/packs/${packId}/purchase`, {});
    const shipped = await call('POST', `/pulls/${pull.json().pull.id}/ship`, {});
    const shipmentId: string = shipped.json().shipment.id;
    await setKycStatus(ctx, userId, 'verified', 'test');
    await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, userId));
    expect((await call('PUT', '/me/payout-account/bank', { routingNumber: PERSON.routingNumber, accountNumber: PERSON.accountNumber, accountType: 'checking' })).statusCode).toBe(200);
    const asked = await call('POST', '/wallet/withdrawals', { amountCents: '1000' });
    const withdrawalId: string = asked.json().withdrawal.id;

    // Reports for the team name nobody.
    for (const args of [['launch'], ['launch', '--json'], ['launch', '--pending-deposits'], ['stats'], ['reports']]) expectNothingPersonal(await run(args[0]!, ...args.slice(1)));
    // Who to pay, where to send and who someone is: the person, never their bank, password, code or session.
    const { accountNumber, routingNumber, password, code, session } = secrets;
    const working = async () => [await run('wd:list', 'all'), await run('ship:list', 'all'), await run('user:identity', userId)];
    const [paying, sending, identity] = await working();
    expect(paying).toContain(PERSON.email);
    expect(paying).toContain('••7193');
    expect(sending).toContain(PERSON.line1);
    expect(identity).toContain(PERSON.dateOfBirth);
    for (const secret of [accountNumber, routingNumber, password, code, session]) expect([paying, sending, identity].join('\n')).not.toContain(secret!);

    // Closed by the player, with the withdrawal arrived and the parcel still waiting.
    await handle.db.update(schema.withdrawals).set({ payoutClaimedUntil: null }).where(eq(schema.withdrawals.id, withdrawalId)); // the send that failed is over
    await run('wd:pay', withdrawalId, 'by-hand-1');
    await handle.db.update(schema.withdrawals).set({ payoutArrivedAt: new Date() }).where(eq(schema.withdrawals.id, withdrawalId));
    const { balanceCents, items } = (await call('GET', '/me/deletion')).json();
    const closed = await app.inject({ method: 'DELETE', url: '/me', headers: { authorization: `Bearer ${token}`, ...REGION }, payload: { expectedBalanceCents: balanceCents, expectedItems: items } });
    expect(closed.statusCode, closed.body).toBe(200);
    await toldOf('SHIPMENT_CANCELLED_BY_DELETION');
    expectNothingPersonal(everything());
    // Its own rows, still there, with nobody's name on them (other tests' parcels are listed too).
    const [paid, parcels] = [await run('wd:list', 'all'), (await run('ship:list', 'all')).split('\n')];
    const at = parcels.findIndex((l) => l.startsWith(shipmentId));
    const rows = [paid.split('\n').find((l) => l.startsWith(withdrawalId)), parcels[at], parcels[at + 1]].join('\n');
    expect(rows).toContain(`deleted+${userId}@deleted.invalid`);
    expectNothingPersonal(rows);
    await expect(run('user:identity', userId)).rejects.toThrow(/No user/);
  });

  it('wrong codes, a moved account, a report and a browser problem: no email in full', async () => {
    const userId = await onboarded();
    // Fifteen wrong guesses earlier today, then five more.
    const earlier = new Date(Date.now() - 3 * 60 * 60_000);
    await handle.db.delete(schema.emailLoginCodes);
    await handle.db.insert(schema.emailLoginCodes).values({ email: PERSON.email, codeHash: '0'.repeat(64), purpose: 'login', attempts: 15, createdAt: earlier, expiresAt: earlier });
    const code: string = (await call('POST', '/auth/email/start', { email: PERSON.email, password: PERSON.password })).json().devCode;
    const wrong = code.replace(/./g, (d) => String((Number(d) + 1) % 10));
    for (let n = 0; n < 5; n++) expect((await call('POST', '/auth/email/verify', { email: PERSON.email, code: wrong })).statusCode).toBe(401);
    await call('POST', '/client/problems', { kind: 'pay', step: 'wallet_sheet', message: `no card for ${PERSON.email}`, page: '/wallet' });

    const [reported] = await handle.db.insert(schema.users).values({ email: `${randomUUID()}@test.local`, username: 'reported_one', collectionPublic: true }).returning();
    expect((await call('POST', '/users/reported_one/report', { reason: 'other', note: `write to me at ${PERSON.email}, ${PERSON.line1}` })).statusCode).toBe(200);
    // The report's email says where the note is, not what it says; the command shows it.
    await toldOf('USER_REPORTED');
    const report = mail.find((m) => m.includes('USER_REPORTED'))!;
    expect(report).toContain(reported!.id);
    expect(report).toMatch(/"noteLength": \d\d/);
    const reportId = /under ([0-9a-f]{8})\./.exec(report)![1]!;
    expect((await run('reports')).split('\n').find((l) => l.includes(`report ${reportId}`))).toContain(PERSON.line1);

    const moveCode = /([0-9a-f]{8}) --checked/.exec(await run('user:move-email', PERSON.email, MOVED_TO, '--dry-run'))![1]!;
    await run('user:move-email', PERSON.email, MOVED_TO, moveCode, '--checked', 'they', 'wrote', 'from', PERSON.email);
    await toldOf('AUTH_CODE_GUESSING', 'WEB_PAY_PROBLEM', 'ACCOUNT_EMAIL_MOVED');
    expect(mail.find((m) => m.includes('AUTH_CODE_GUESSING'))).toContain(userId);
    expect(mail.find((m) => m.includes('ACCOUNT_EMAIL_MOVED'))).toContain(userId);
    // Enough of each address to tell them apart.
    expect(mail.find((m) => m.includes('ACCOUNT_EMAIL_MOVED'))).toMatch(/from z\*\*\*@synthetic\.test to o\*\*\*@synthetic\.test/);
    expectNothingPersonal(everything());
  });

  it("a username that is also the start of another player's id: neither is touched until it's clear which", async () => {
    const [named] = await handle.db.insert(schema.users).values({ email: 'named@past.test', username: 'DeadBeef' }).returning();
    const [other] = await handle.db.insert(schema.users).values({ id: 'deadbeef-1111-4222-8333-444455556666', email: 'other@past.test' }).returning();
    const [plain] = await handle.db.insert(schema.users).values({ email: 'plain@past.test', username: 'facade' }).returning();
    const held = async () => {
      const rows = await handle.db.select().from(schema.users).where(inArray(schema.users.id, [named!.id, other!.id, plain!.id]));
      return rows.filter((u) => u.paymentsHoldAt).map((u) => u.id).sort();
    };
    await expect(run('user:hold', 'deadbeef', 'test')).rejects.toThrow(/also the start of another player's id/);
    expect(await held()).toEqual([]);
    // A part of an id is never an id.
    await expect(run('user:hold', 'deadbeef-1111', 'test')).rejects.toThrow(/No user/);
    await run('user:hold', '@deadbeef', 'test');
    expect(await held()).toEqual([named!.id]);
    await run('user:hold', other!.id, 'test');
    await run('user:hold', 'facade', 'test');
    expect(await held()).toEqual([named!.id, other!.id, plain!.id].sort());
  });
});
