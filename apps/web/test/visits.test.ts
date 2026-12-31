/**
 * Our own count of visits: what the browser sends (src/app/visits.ts), what the worker lets through
 * to the data worker (deploy/worker.ts), and that neither can get in a visitor's way.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { type Visit } from '../deploy/worker';
import { creatorName } from '../src/lib/creator';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('what the browser sends', () => {
  const sent: { url: string; init: RequestInit; body: unknown }[] = [];
  let events: EventTarget;
  let answer: () => Promise<Response>;

  /** The page as freshly opened. `idle: false`: a Safari, without requestIdleCallback. */
  async function opened({ referrer = '', search = '', webdriver = false, idle = true, readyState = 'complete' } = {}) {
    vi.resetModules();
    events = new EventTarget();
    vi.stubGlobal('window', events);
    vi.stubGlobal('location', new URL(`https://ripwildcard.com/packs${search}`));
    vi.stubGlobal('document', { referrer, readyState });
    vi.stubGlobal('navigator', { webdriver });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    vi.stubGlobal('requestIdleCallback', idle ? (run: () => void) => setTimeout(run, 10) : undefined);
    (await import('../src/lib/creator')).rememberCreator(search);
    return import('../src/app/visits');
  }
  const bodies = () => {
    vi.runAllTimers();
    return sent.map((s) => s.body);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    sent.length = 0;
    answer = async () => new Response(null, { status: 204 });
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      sent.push({ url, init, body: JSON.parse(String(init.body)) });
      return answer();
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is one a load, and one for each move to another page', async () => {
    const page = await opened();
    page.countVisit('/packs');
    page.countVisit('/packs');
    expect(bodies()).toEqual([{ path: '/packs', ref: null, c: null }]);
    page.countVisit('/packs/daily-wear');
    page.countVisit('/packs/daily-wear');
    page.countVisit('/packs');
    expect(bodies().map((b) => (b as { path: string }).path)).toEqual(['/packs', '/packs/daily-wear', '/packs']);
  });

  it('goes to our own site, without cookies or the full address, and outlives the page', async () => {
    (await opened()).countVisit('/packs');
    bodies();
    expect(sent[0]!.url).toBe('/v');
    expect(sent[0]!.init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'origin' });
  });

  it('never has anyone’s name or a sign-in in it', async () => {
    const { visitPath, countVisit } = await opened();
    for (const [path, counted] of [
      ['/', '/'], ['/Packs/', '/packs'], ['/packs/daily-wear', '/packs/daily-wear'], ['/profile/address', '/profile/address'], ['/wallet', '/wallet'],
      ['/u/maya', '/u'], ['/U/Maya/', '/u'], ['/u/maya/more', '/u'],
      ['/auth/google/callback', null], ['/auth', null], ['/wallet/return', null], ['/wallet/return/', null], ['/Wallet/Return', null],
      ['/maya@example.com', null], ['/packs/maya%40example.com', null], [`/${'a'.repeat(100)}`, null],
    ] as const) expect([path, visitPath(path)]).toEqual([path, counted]);
    countVisit('/auth/google/callback');
    countVisit('/wallet/return');
    expect(bodies()).toEqual([]);
  });

  it('says which site they came from the first time only, and never our own', async () => {
    let page = await opened({ referrer: 'https://www.tiktok.com/@maya/video/1?x=2' });
    page.countVisit('/packs');
    page.countVisit('/collection');
    expect(bodies()).toEqual([{ path: '/packs', ref: 'www.tiktok.com', c: null }, { path: '/collection', ref: null, c: null }]);
    sent.length = 0;
    page = await opened({ referrer: 'https://ripwildcard.com/terms' });
    page.countVisit('/packs');
    expect(bodies()).toEqual([{ path: '/packs', ref: null, c: null }]);
    // Back from paying or from Google's sign-in: not where the visitor came from.
    sent.length = 0;
    page = await opened({ referrer: 'https://accounts.google.com/' });
    page.countVisit('/auth/google/callback');
    page.countVisit('/packs');
    expect(bodies()).toEqual([{ path: '/packs', ref: null, c: null }]);
  });

  it('has the creator whose link they came by', async () => {
    const page = await opened({ search: '?c=Maya.Scents' });
    page.countVisit('/packs');
    page.countVisit('/wallet');
    expect(bodies()).toEqual([{ path: '/packs', ref: null, c: 'maya.scents' }, { path: '/wallet', ref: null, c: 'maya.scents' }]);
  });

  it('is nothing at all from an automated browser', async () => {
    (await opened({ webdriver: true })).countVisit('/packs');
    expect(bodies()).toEqual([]);
  });

  it('waits for the page to load and be idle, in Safari too', async () => {
    for (const idle of [true, false]) {
      sent.length = 0;
      (await opened({ idle, readyState: 'loading' })).countVisit('/packs');
      expect(bodies()).toEqual([]);
      events.dispatchEvent(new Event('load'));
      expect(sent).toEqual([]);
      expect(bodies()).toHaveLength(1);
    }
  });

  it('is sent as they leave, if they leave first, and then not again', async () => {
    (await opened({ readyState: 'loading' })).countVisit('/packs');
    events.dispatchEvent(new Event('pagehide'));
    expect(sent).toHaveLength(1);
    events.dispatchEvent(new Event('load'));
    expect(bodies()).toHaveLength(1);
  });

  it('fails quietly', async () => {
    const page = await opened();
    answer = () => Promise.reject(new TypeError('offline'));
    page.countVisit('/packs');
    answer = () => { throw new Error('blocked'); };
    page.countVisit('/wallet');
    expect(() => vi.runAllTimers()).not.toThrow();
    // An unhandled rejection would fail the run.
    await Promise.resolve();
    expect(sent).toHaveLength(2);
  });

  it('is allowed by the site’s own policy as it stands', () => {
    const connect = /connect-src ([^;]*)/.exec(read('../public/_headers'))![1]!.split(' ');
    expect(connect).toContain("'self'");
  });
});

describe('what the worker counts', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1';
  const good = { path: '/packs', ref: 'www.tiktok.com', c: 'maya' };
  const ours = { origin: 'https://ripwildcard.com', 'user-agent': IPHONE, 'cf-connecting-ip': '203.0.113.7' };
  const assets = vi.fn(async () => new Response('a page'));

  async function post(body: unknown, headers: Record<string, string> = ours, { cf = { country: 'US' } as object, count = async () => {} } = {}) {
    const counted: Visit[] = [];
    const waiting: Promise<unknown>[] = [];
    const request = Object.assign(new Request('https://ripwildcard.com/v', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }), { cf });
    const env = { ASSETS: { fetch: assets }, VISITS: { count: (v: Visit) => (counted.push(v), count()) } };
    const res = await worker.fetch(request, env, { waitUntil: (p: Promise<unknown>) => void waiting.push(p) });
    expect([res.status, res.headers.get('cache-control'), await res.text()]).toEqual([204, 'no-store', '']);
    await Promise.all(waiting);
    return counted;
  }

  it('hands a visit over whole', async () => {
    expect(await post(good)).toEqual([{ path: '/packs', referrer: 'www.tiktok.com', creator: 'maya', device: 'mobile', country: 'US', ip: '203.0.113.7', agent: IPHONE }]);
    expect(await post({ path: '/u' })).toMatchObject([{ path: '/u', referrer: null, creator: null }]);
    for (const cf of [{}, { country: 'XX' }, { country: 'T1' }]) expect((await post(good, ours, { cf }))[0]!.country).toBeNull();
    expect(assets).not.toHaveBeenCalled();
  });

  it('takes them from our own pages only', async () => {
    const { origin: _, ...none } = ours;
    expect(await post(good, { ...none, 'sec-fetch-site': 'same-origin' })).toHaveLength(1);
    expect(await post(good, none)).toEqual([]);
    for (const origin of ['https://example.com', 'http://ripwildcard.com', 'https://ripwildcard.com.example.com', 'null']) expect(await post(good, { ...ours, origin, 'sec-fetch-site': 'cross-site' })).toEqual([]);
  });

  it('drops what isn’t a visit', async () => {
    for (const body of ['', 'null', '[]', '7', '{', 'path=/packs', {}, { path: 7 }]) expect([body, await post(body)]).toEqual([body, []]);
    // 1 KB, and one byte less.
    const sized = (n: number) => JSON.stringify(good).padEnd(n, ' ');
    expect(await post(sized(1024))).toEqual([]);
    expect(await post(sized(1023))).toHaveLength(1);
  });

  it('stops reading a body that says nothing of its length', async () => {
    let pulled = 0;
    const endless = new ReadableStream({ pull: (c) => { pulled++; c.enqueue(new Uint8Array(400).fill(32)); } });
    const count = vi.fn(async () => {});
    const request = new Request('https://ripwildcard.com/v', { method: 'POST', headers: ours, body: endless, duplex: 'half' } as RequestInit);
    expect((await worker.fetch(request, { ASSETS: { fetch: assets }, VISITS: { count } })).status).toBe(204);
    expect(count).not.toHaveBeenCalled();
    expect(pulled).toBeLessThan(10);
  });

  it('takes the app’s own pages, with nobody’s name in them', async () => {
    for (const path of ['/', '/packs', '/packs/daily-wear', '/collection', '/wallet', '/profile', '/profile/address', '/joker', '/3d', '/u']) expect([path, (await post({ path })).length]).toEqual([path, 1]);
    for (const path of ['packs', '', '/nope', '/v', '/u/maya', '/U/maya', '/auth/google/callback', '/wallet/return', '/packs?c=maya', '/packs/a#b', '/packs/maya@example.com', '/packs/a b', `/packs/${'a'.repeat(94)}`]) {
      expect([path, await post({ path })]).toEqual([path, []]);
    }
    expect(await post({ path: `/packs/${'a'.repeat(93)}` })).toHaveLength(1);
  });

  it('takes the creators the app does', async () => {
    for (const c of ['maya', 'maya.scents', '7', 'a_b-c', 'a'.repeat(64), '', '.maya', 'maya scents', '<b>', 'é', 'a'.repeat(65)]) {
      expect([c, (await post({ path: '/', c })).length]).toEqual([c, creatorName(c) === c ? 1 : 0]);
    }
    expect(await post({ path: '/', c: 7 })).toEqual([]);
  });

  it('takes a site’s name, and nothing longer', async () => {
    for (const ref of ['t.co', 'www.google.com', 'l.instagram.com', 'com.google.android.gm', 'xn--e1afmkfd.xn--p1ai']) expect([ref, (await post({ path: '/', ref })).length]).toEqual([ref, 1]);
    for (const ref of ['', 'localhost', '10.0.0.1', 'https://t.co', 't.co/abc', 't.co:443', 'a@t.co', '-a.com', 'a..com', `${'a.'.repeat(50)}com`, 7]) expect([ref, await post({ path: '/', ref })]).toEqual([ref, []]);
  });

  it('leaves programs out, and not the people whose browser sounds like one', async () => {
    for (const agent of [
      '', 'curl/8.7.1', 'python-requests/2.32', 'facebookexternalhit/1.1', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)', 'Mozilla/5.0 AppleWebKit/537.36 (compatible; GPTBot/1.2)', 'Mozilla/5.0 (Linux; Android 5.0) (compatible; Bytespider)',
      'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0.0.0 Safari/537.36', 'Mozilla/5.0 (Linux; Android 11) Chrome/140 Mobile Safari/537.36 Chrome-Lighthouse',
      'Mozilla/5.0 (compatible; Pinterestbot/1.0; +http://www.pinterest.com/bot.html)',
    ]) expect([agent, await post(good, { ...ours, 'user-agent': agent })]).toEqual([agent, []]);
    for (const agent of [`${IPHONE} [Pinterest/iOS]`, `${IPHONE} Instagram 360.0.0.0`, 'Mozilla/5.0 (Linux; Android 13; CUBOT X70) Chrome/140 Mobile Safari/537.36']) {
      expect([agent, (await post(good, { ...ours, 'user-agent': agent })).length]).toEqual([agent, 1]);
    }
  });

  it('tells a phone from a tablet from a computer', async () => {
    for (const [agent, device] of [
      [IPHONE, 'mobile'], ['Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140 Mobile Safari/537.36', 'mobile'],
      ['Mozilla/5.0 (iPad; CPU OS 17_1 like Mac OS X) Version/17.1 Mobile/15E148 Safari/604.1', 'tablet'], ['Mozilla/5.0 (Linux; Android 14; SM-X710) Chrome/140 Safari/537.36', 'tablet'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', 'desktop'], ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140 Safari/537.36', 'desktop'],
    ] as const) expect([agent, (await post(good, { ...ours, 'user-agent': agent }))[0]?.device]).toEqual([agent, device]);
  });

  it('answers the same with nowhere to count, or when counting fails', async () => {
    const request = () => new Request('https://ripwildcard.com/v', { method: 'POST', headers: ours, body: JSON.stringify(good) });
    expect((await worker.fetch(request(), { ASSETS: { fetch: assets } })).status).toBe(204);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await post(good, ours, { count: async () => { throw new Error('203.0.113.7'); } });
      await post(good, ours, { count: () => { throw new Error('203.0.113.7'); } });
      expect(warn).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(warn.mock.calls)).not.toContain('203.0.113.7');
    } finally {
      warn.mockRestore();
    }
  });

  it('answers before the count is made', async () => {
    const waiting: Promise<unknown>[] = [];
    const never = { count: () => new Promise<void>(() => {}) };
    const request = new Request('https://ripwildcard.com/v', { method: 'POST', headers: ours, body: JSON.stringify(good) });
    expect((await worker.fetch(request, { ASSETS: { fetch: assets }, VISITS: never }, { waitUntil: (p: Promise<unknown>) => void waiting.push(p) })).status).toBe(204);
    expect(waiting).toHaveLength(1);
  });

  it('is a POST and nothing else', async () => {
    for (const method of ['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']) {
      const res = await worker.fetch(new Request('https://ripwildcard.com/v', { method }), { ASSETS: { fetch: assets } });
      expect([method, res.status, res.headers.get('allow'), res.headers.get('cache-control')]).toEqual([method, 405, 'POST', 'no-store']);
    }
  });

  it('is bound to the data worker in production, and to nothing in previews', () => {
    expect(read('../deploy/wrangler.jsonc')).toContain('{ "binding": "VISITS", "service": "wildcard-data", "entrypoint": "Visits" }');
    expect(read('../deploy/wrangler.preview.json')).not.toMatch(/VISITS|wildcard-data/);
  });
});
