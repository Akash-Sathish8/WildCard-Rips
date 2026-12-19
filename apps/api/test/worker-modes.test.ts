import { describe, expect, it } from 'vitest';
import { parseMode, refusedInMode } from '../deploy/src/modes';

describe('the maintenance switch', () => {
  it('open lets everything through; an unknown value is open', () => {
    expect(parseMode(null)).toBe('open');
    expect(parseMode('READONLY')).toBe('open');
    expect(refusedInMode('open', 'POST', '/rips')).toBe(false);
  });

  it('read-only refuses writes, but Whop webhooks and Sign out still go', () => {
    expect(refusedInMode('readonly', 'GET', '/me')).toBe(false);
    expect(refusedInMode('readonly', 'OPTIONS', '/rips')).toBe(false);
    expect(refusedInMode('readonly', 'POST', '/rips')).toBe(true);
    expect(refusedInMode('readonly', 'POST', '/auth/email/start')).toBe(true);
    expect(refusedInMode('readonly', 'POST', '/webhooks/whop')).toBe(false);
    // A player who taps Sign out on a shared phone is signed out, not shown signed out.
    expect(refusedInMode('readonly', 'POST', '/auth/logout')).toBe(false);
  });

  it('closed refuses all but webhooks, health, Sign out and preflights; frozen refuses webhooks too', () => {
    expect(refusedInMode('closed', 'GET', '/me')).toBe(true);
    // Sign out still goes: the screen only says "signed out" once the server has ended the session.
    expect(refusedInMode('closed', 'POST', '/auth/logout')).toBe(false);
    expect(refusedInMode('frozen', 'POST', '/auth/logout')).toBe(true);
    expect(refusedInMode('closed', 'POST', '/webhooks/whop')).toBe(false);
    expect(refusedInMode('closed', 'GET', '/health/ready')).toBe(false);
    expect(refusedInMode('closed', 'OPTIONS', '/me')).toBe(false);
    expect(refusedInMode('frozen', 'POST', '/webhooks/whop')).toBe(true);
    expect(refusedInMode('frozen', 'GET', '/health')).toBe(false);
    expect(refusedInMode('frozen', 'OPTIONS', '/me')).toBe(false);
  });

  it('ops commands still go while read-only or closed (the switches are needed most then); frozen stops them', () => {
    expect(refusedInMode('readonly', 'POST', '/ops/run')).toBe(false);
    expect(refusedInMode('closed', 'POST', '/ops/run')).toBe(false);
    expect(refusedInMode('frozen', 'POST', '/ops/run')).toBe(true);
    expect(refusedInMode('closed', 'GET', '/ops/run')).toBe(true);
  });
});
