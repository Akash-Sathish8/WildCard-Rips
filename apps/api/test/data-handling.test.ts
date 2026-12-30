/**
 * What ops read about a player (alert emails and texts, the API's log, the words a player is told to
 * write to support with) names them by id. A made-up account with values found nowhere else goes
 * through every money and account step, some of them failing, and none of those values may appear.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { inTransaction, rawAll, rawRun, schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, createPack, ensureSystemAccounts, intakeItem, reverseDeposit, setKycStatus, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { createJobStepRunner } from '../src/jobs';
import { manualPayouts, type PayoutsProvider } from '../src/payouts';
import { emailAlerts, fakePayments, headerGeoProvider } from '../src/providers';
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
const secrets: Record<string, string> = { ...PERSON };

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
  const verify = await call('POST', '/auth/email/verify', { email: PERSON.email, code: secrets.code });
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
beforeEach(() => {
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
