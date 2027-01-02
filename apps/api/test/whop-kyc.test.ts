import { describe, expect, it } from 'vitest';
import type { Alert } from '@rip/core';
import { whopKyc, whopKycResult, type IdentityInfo, type WhopKycStore } from '../src/kyc';
import { WHOP_API_VERSION, type WhopConfig } from '../src/whop';

// Whop's ID check (KYC_PROVIDER=whop): a sub-account per player only to run the check on, then
// Whop's hosted verification. The player's SSN is typed on Whop's page; we never send one.

type Req = { method: string; url: string; headers: Record<string, string>; body: unknown };

function fakeFetch(respond: (r: Req) => unknown) {
  const requests: Req[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    const r: Req = { method: init.method ?? 'GET', url, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined };
    requests.push(r);
    const out = respond(r);
    return out instanceof Response ? out : new Response(JSON.stringify(out ?? {}), { status: 200 });
  }) as unknown as typeof fetch;
  return { requests, doFetch };
}

const cfg = (doFetch: typeof fetch): WhopConfig => ({
  env: 'sandbox',
  apiKey: 'whop_test_key',
  accountId: 'biz_ours',
  returnUrls: { app: 'wildcardrips://wallet/return', web: 'https://app.example.com/wallet/return' },
  fetch: doFetch,
});
const path = (r: Req) => `${r.method} ${r.url.replace(/^https:\/\/(sandbox-)?api\.whop\.com\/api\/v1/, '')}`;

function memoryStore(now: () => number = () => 0): WhopKycStore & { rows: Map<string, { accountId: string | null; reference: string | null }> } {
  const rows = new Map<string, { accountId: string | null; reference: string | null }>();
  const row = (id: string) => rows.get(id) ?? { accountId: null, reference: null };
  // reminders.ts, in memory: due when never told or told `everyMs` ago.
  const told = new Map<string, number>();
  return {
    rows,
    async remind(key, everyMs) {
      const last = told.get(key);
      if (last !== undefined && now() - last < everyMs) return false;
      told.set(key, now());
      return true;
    },
    async get(userId) {
      return row(userId);
    },
    async setAccount(userId, accountId) {
      rows.set(userId, { ...row(userId), accountId });
    },
    async setReference(userId, reference) {
      rows.set(userId, { ...row(userId), reference });
    },
    async userForReference(reference) {
      return [...rows].find(([, r]) => r.reference === reference)?.[0] ?? null;
    },
  };
}

const ADA: IdentityInfo = {
  userId: 'user-1',
  email: 'ada@test.local',
  firstName: 'Ada',
  lastName: 'Lovelace',
  dateOfBirth: '1990-04-12',
  address: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' },
};

describe('Whop ID check', () => {
  it('makes the sub-account once, then a prefilled check, and hands back Whop’s page', async () => {
    const { requests, doFetch } = fakeFetch((r) => {
      if (path(r) === 'POST /accounts') return { id: 'biz_ada' };
      if (path(r).startsWith('POST /verifications')) return { id: 'idpf_1', status: 'pending', session_url: 'https://in.sumsub.com/websdk/p/x' };
      if (path(r) === 'GET /verifications/idpf_1') return { id: 'idpf_1', status: 'pending', session_url: 'https://in.sumsub.com/websdk/p/x' };
      throw new Error(`unexpected ${path(r)}`);
    });
    const store = memoryStore();
    const kyc = whopKyc(cfg(doFetch), store, { alerts: { send() {} } });

    expect(await kyc.start(ADA)).toEqual({ status: 'pending', url: 'https://in.sumsub.com/websdk/p/x', reference: 'idpf_1' });
    expect(requests.map(path)).toEqual(['POST /accounts', 'POST /verifications?account_id=biz_ada']);
    expect(requests[0]!.headers).toMatchObject({ authorization: 'Bearer whop_test_key', 'idempotency-key': 'kyc-account:user-1', 'api-version-date': WHOP_API_VERSION });
    expect(requests[0]!.body).toEqual({ email: 'ada@test.local', title: 'Ada Lovelace', external_id: 'wildcard:user-1' });
    expect(requests[1]!.body).toEqual({
      kind: 'individual',
      first_name: 'Ada',
      last_name: 'Lovelace',
      date_of_birth: '1990-04-12',
      country: 'US',
      address: { line1: '1 Franklin St', city: 'Chapel Hill', state: 'NC', postal_code: '27514', country: 'US' },
    });
    // No SSN ever leaves our side.
    expect(JSON.stringify(requests.map((r) => r.body))).not.toMatch(/tax_identification|ssn/i);
    expect(store.rows.get('user-1')).toEqual({ accountId: 'biz_ada', reference: 'idpf_1' });

    // Tapping Withdraw again: the same sub-account and Whop's active session, no second account.
    requests.length = 0;
    expect((await kyc.start(ADA)).url).toBe('https://in.sumsub.com/websdk/p/x');
    expect(requests.map(path)).toEqual(['GET /verifications/idpf_1', 'POST /verifications?account_id=biz_ada']);
    expect(await kyc.userForReference!('idpf_1')).toBe('user-1');
  });

  it('reads a finished check back without starting another (Whop refuses one once approved)', async () => {
    let status = 'pending';
    const { requests, doFetch } = fakeFetch((r) => {
      if (path(r) === 'POST /accounts') return { id: 'biz_ada' };
      if (path(r).startsWith('POST /verifications')) return { id: 'idpf_1', status, session_url: 'https://in.sumsub.com/x' };
      if (path(r) === 'GET /verifications/idpf_1') return { id: 'idpf_1', status };
      throw new Error(`unexpected ${path(r)}`);
    });
    const kyc = whopKyc(cfg(doFetch), memoryStore(), { alerts: { send() {} } });
    expect(await kyc.refresh!('user-1')).toBeNull();
    await kyc.start(ADA);
    status = 'approved';
    requests.length = 0;
    expect(await kyc.refresh!('user-1')).toEqual({ status: 'verified', url: null, reference: 'idpf_1' });
    expect(await kyc.start(ADA)).toEqual({ status: 'verified', url: null, reference: 'idpf_1' });
    expect(requests.map(path)).toEqual(['GET /verifications/idpf_1', 'GET /verifications/idpf_1']);
  });

  it('finds the sub-account again when Whop already has one for this player under another email', async () => {
    const { requests, doFetch } = fakeFetch((r) => {
      if (path(r) === 'POST /accounts') return new Response(JSON.stringify({ error: { message: 'external_id taken' } }), { status: 409 });
      if (path(r) === 'GET /accounts?external_id=wildcard%3Auser-1') return { data: [{ id: 'biz_old' }] };
      if (path(r).startsWith('POST /verifications')) return { id: 'idpf_2', status: 'not_started', session_url: 'https://in.sumsub.com/y' };
      throw new Error(`unexpected ${path(r)}`);
    });
    const store = memoryStore();
    const kyc = whopKyc(cfg(doFetch), store, { alerts: { send() {} } });
    expect(await kyc.start(ADA)).toEqual({ status: 'pending', url: 'https://in.sumsub.com/y', reference: 'idpf_2' });
    expect(requests.map(path)).toEqual(['POST /accounts', 'GET /accounts?external_id=wildcard%3Auser-1', 'POST /verifications?account_id=biz_old']);
    expect(store.rows.get('user-1')?.accountId).toBe('biz_old');
  });

  it('surfaces any other Whop error (the app shows it and the player can try again)', async () => {
    const { doFetch } = fakeFetch(() => new Response(JSON.stringify({ error: { message: 'missing scope identity:write' } }), { status: 403 }));
    const kyc = whopKyc(cfg(doFetch), memoryStore(), { alerts: { send() {} } });
    await expect(kyc.start(ADA)).rejects.toThrow(/^Whop error 403 \(about identity:write, 28 characters not shown\)$/);
  });

  it('maps every Whop state; the player gets Whop’s page whenever there is something to do on it', async () => {
    expect(whopKycResult({ id: 'i', status: 'approved' })).toEqual({ status: 'verified', url: null });
    expect(whopKycResult({ id: 'i', status: 'rejected' })).toEqual({ status: 'rejected', url: null });
    expect(whopKycResult({ id: 'i', status: 'pending', session_url: 'u' })).toEqual({ status: 'pending', url: 'u' });
    expect(whopKycResult({ id: 'i', status: 'not_started', session_url: 'u' })).toEqual({ status: 'pending', url: 'u' });
    // Whop wants a document: its page takes it.
    expect(whopKycResult({ id: 'i', status: 'action_required', session_url: 'u' })).toEqual({ status: 'pending', url: 'u' });
    expect(whopKycResult({ id: 'i', status: 'action_required' })).toEqual({ status: 'pending', url: null });
    expect(whopKycResult({ id: 'i', status: 'manual_review', session_url: 'u' })).toEqual({ status: 'pending', url: null });
    expect(whopKycResult({ id: 'i', status: 'something_new' })).toEqual({ status: 'pending', url: null });
  });

  it('tells ops daily while Whop needs more from the player, and once when it rejects the check', async () => {
    const alerts: Alert[] = [];
    let t = 4_000_000;
    let status = 'action_required';
    const { doFetch } = fakeFetch(() =>
      status === 'rejected'
        ? { id: 'idpf_1', status, session_url: null }
        : { id: 'idpf_1', status, session_url: 'https://verify.whop.com/session/idpf_1', requested_information: [{ id: 'inrqi_1', requirement: 'identity_document' }] },
    );
    const store = memoryStore(() => t);
    await store.setReference('user-1', 'idpf_1');
    const kyc = whopKyc(cfg(doFetch), store, { alerts: { send: (a) => void alerts.push(a) } });
    expect(await kyc.refresh!('user-1')).toEqual({ status: 'pending', url: 'https://verify.whop.com/session/idpf_1', reference: 'idpf_1' });
    await kyc.refresh!('user-1');
    expect(alerts.map((a) => a.code)).toEqual(['KYC_ACTION_REQUIRED']);
    expect(alerts[0]).toMatchObject({ severity: 'warning', data: { userId: 'user-1', verificationId: 'idpf_1', requested: ['identity_document'] } });
    expect(alerts[0]!.message).toContain('idpf_1');
    t += 3_600_001;
    expect(await kyc.start(ADA)).toEqual({ status: 'pending', url: 'https://verify.whop.com/session/idpf_1', reference: 'idpf_1' });
    expect(alerts).toHaveLength(1);
    t += 24 * 3_600_000;
    await kyc.refresh!('user-1');
    expect(alerts).toHaveLength(2);

    status = 'rejected';
    expect(await kyc.refresh!('user-1')).toEqual({ status: 'rejected', url: null, reference: 'idpf_1' });
    expect(await kyc.start(ADA)).toEqual({ status: 'rejected', url: null, reference: 'idpf_1' });
    t += 30 * 24 * 3_600_000;
    await kyc.refresh!('user-1');
    expect(alerts.map((a) => a.code)).toEqual(['KYC_ACTION_REQUIRED', 'KYC_ACTION_REQUIRED', 'KYC_REJECTED']);
    expect(alerts[2]).toMatchObject({ severity: 'warning', data: { userId: 'user-1', verificationId: 'idpf_1' } });
  });
});
