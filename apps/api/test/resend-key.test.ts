import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resendEmailSender, resendKey, type AccountNotice } from '../src/providers';
import { fakeResend } from './resend-fake';

const NOW = 1_800_000_000_000; // the start of a minute
const TO = 'ada@example.test';

describe('resendKey', () => {
  it('is the same for the same email within a minute, and new the next', () => {
    const key = resendKey(TO, 'Subject', 'Text', NOW);
    expect(resendKey(TO, 'Subject', 'Text', NOW + 59_999)).toBe(key);
    expect(resendKey(TO, 'Subject', 'Text', NOW + 60_000)).not.toBe(key);
  });

  it('differs when the text, the subject or the address does', () => {
    const keys = [resendKey(TO, 'Subject', 'Text', NOW), resendKey(TO, 'Subject', 'Other text', NOW), resendKey(TO, 'Other', 'Text', NOW), resendKey('bo@example.test', 'Subject', 'Text', NOW)];
    expect(new Set(keys).size).toBe(4);
  });

  it("stays under Resend's 256 characters, however long the email", () => {
    expect(resendKey('a'.repeat(254), 'b'.repeat(500), 'c'.repeat(50_000), NOW).length).toBeLessThanOrEqual(256);
  });
});

describe('emails in the same minute, to a Resend that refuses a used key with another body', () => {
  beforeEach(() => void vi.spyOn(Date, 'now').mockReturnValue(NOW));
  afterEach(() => void vi.restoreAllMocks());

  const pairs: [string, AccountNotice, AccountNotice][] = [
    ['two address changes', { kind: 'address_changed', address: '9 Main St' }, { kind: 'address_changed', address: '10 Main St' }],
    ['two payout destinations', { kind: 'payout_destination_changed', destination: 'First Bank ••1111' }, { kind: 'payout_destination_changed', destination: 'Second Bank ••2222' }],
    ['two items shipped', { kind: 'shipped', title: 'Bag', carrier: 'UPS', trackingNumber: '1Z1' }, { kind: 'shipped', title: 'Watch', carrier: 'UPS', trackingNumber: '1Z2' }],
    ['two parcels credited', { kind: 'parcel_credited', title: 'Bag', valueCents: 100n, feeCents: 0n }, { kind: 'parcel_credited', title: 'Watch', valueCents: 200n, feeCents: 0n }],
    ['an account moved away and back', { kind: 'email_moved_from' }, { kind: 'email_moved_to' }],
  ];
  it.each(pairs)('%s: both go out, and a repeat of one does not', async (_what, first, second) => {
    const resend = fakeResend();
    const sender = resendEmailSender('re_key', 'x@y.z', resend.fetch, 0);
    await sender.sendNotice!(TO, first);
    await sender.sendNotice!(TO, second);
    await sender.sendNotice!(TO, second);
    expect(resend.requests.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(resend.sent).toHaveLength(2);
    expect(resend.sent[0]!.text).not.toBe(resend.sent[1]!.text);
  });

  it('sign-in and reset codes: each code goes out once', async () => {
    const resend = fakeResend();
    const sender = resendEmailSender('re_key', 'x@y.z', resend.fetch, 0);
    for (const code of ['111111', '222222', '222222']) await sender.sendLoginCode(TO, code);
    for (const code of ['33333333', '44444444', '44444444']) await sender.sendPasswordResetCode!(TO, code);
    expect(resend.sent.map((m) => /^\d+/.exec(m.subject)![0])).toEqual(['111111', '222222', '33333333', '44444444']);
  });
});
