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

function memoryStore(): WhopKycStore & { rows: Map<string, { accountId: string | null; reference: string | null }> } {
  const rows = new Map<string, { accountId: string | null; reference: string | null }>();
  const row = (id: string) => rows.get(id) ?? { accountId: null, reference: null };
  return {
    rows,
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

    expect(await kyc.start(ADA)).toEqual({ status: 'pending', url: 'https://in.sumsub.com/websdk/p/x' });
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
    expect(await kyc.refresh!('user-1')).toEqual({ status: 'verified', url: null });
    expect(await kyc.start(ADA)).toEqual({ status: 'verified', url: null });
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
    expect(await kyc.start(ADA)).toEqual({ status: 'pending', url: 'https://in.sumsub.com/y' });
    expect(requests.map(path)).toEqual(['POST /accounts', 'GET /accounts?external_id=wildcard%3Auser-1', 'POST /verifications?account_id=biz_old']);
    expect(store.rows.get('user-1')?.accountId).toBe('biz_old');
  });

  it('surfaces any other Whop error (the app shows it and the player can try again)', async () => {
    const { doFetch } = fakeFetch(() => new Response(JSON.stringify({ error: { message: 'missing scope identity:write' } }), { status: 403 }));
    const kyc = whopKyc(cfg(doFetch), memoryStore(), { alerts: { send() {} } });
    await expect(kyc.start(ADA)).rejects.toThrow(/Whop error 403: missing scope identity:write/);
  });

  it('maps every Whop state, and tells ops once an hour when Whop needs more from the player', async () => {
    expect(whopKycResult({ id: 'i', status: 'approved' })).toEqual({ status: 'verified', url: null });
    expect(whopKycResult({ id: 'i', status: 'rejected' })).toEqual({ status: 'rejected', url: null });
    expect(whopKycResult({ id: 'i', status: 'pending', session_url: 'u' })).toEqual({ status: 'pending', url: 'u' });
    expect(whopKycResult({ id: 'i', status: 'not_started', session_url: 'u' })).toEqual({ status: 'pending', url: 'u' });
    expect(whopKycResult({ id: 'i', status: 'action_required', session_url: 'u' })).toEqual({ status: 'pending', url: null });
    expect(whopKycResult({ id: 'i', status: 'something_new' })).toEqual({ status: 'pending', url: null });

    const alerts: Alert[] = [];
    let t = 0;
    const { doFetch } = fakeFetch(() => ({ id: 'idpf_1', status: 'action_required' }));
    const store = memoryStore();
    await store.setReference('user-1', 'idpf_1');
    const kyc = whopKyc(cfg(doFetch), store, { alerts: { send: (a) => void alerts.push(a) }, now: () => t });
    t = 4_000_000;
    await kyc.refresh!('user-1');
    await kyc.refresh!('user-1');
    expect(alerts.map((a) => a.code)).toEqual(['KYC_ACTION_REQUIRED']);
    t += 3_600_001;
    expect(await kyc.start(ADA)).toEqual({ status: 'pending', url: null });
    expect(alerts).toHaveLength(2);
  });
});
