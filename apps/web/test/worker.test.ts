/**
 * The worker in front of the site never asks the API for anything ahead of the app (2026-12-13:
 * a Link preload of /me, sent by Safari without the session cookie and then handed to the app after
 * sign-in, signed everyone out on Safari).
 */
import { describe, expect, it } from 'vitest';
import worker from '../deploy/worker';

const html = () =>
  new Response('<!doctype html><title>Wildcard</title>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
const env = { ASSETS: { fetch: async () => html() } };

describe('the worker', () => {
  for (const path of ['/', '/packs', '/packs/minis', '/collection', '/wallet', '/profile']) {
    it(`preloads nothing from the API on ${path}`, async () => {
      const res = await worker.fetch(new Request(`https://ripwildcard.com${path}`), env);
      expect(res.status).toBe(200);
      const link = res.headers.get('link') ?? '';
      expect(link).not.toMatch(/api\.ripwildcard\.com/);
      expect(link).not.toMatch(/rel=preload[^,]*as=fetch/);
    });
  }
});
