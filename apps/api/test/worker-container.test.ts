import { afterEach, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(readonly ctx: unknown, readonly env: unknown) {}
  },
}));
vi.mock('cloudflare:email', () => ({ EmailMessage: class {} }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Run the Durable Object with a virtual clock and a container port we control.
async function setup(running = false) {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 });
  const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
  vi.stubGlobal('scheduler', { wait: advance });
  const storage = new Map<string, unknown>([['startedByVersion', 'old']]);
  const fetch = vi.fn(async () => new Response('ok'));
  const container = {
    running, images: { base: 'new' },
    start: vi.fn(() => { container.running = true; }),
    destroy: vi.fn(() => { container.running = false; }),
    setInactivityTimeout: async () => {},
    getTcpPort: () => ({ fetch }),
  };
  const ctx = {
    container,
    storage: { get: storage.get.bind(storage), put: storage.set.bind(storage), delete: storage.delete.bind(storage) },
    blockConcurrencyWhile: (run: () => unknown) => run(),
  };
  const entry = '../deploy/src/index.ts';
  const { ApiContainer } = await import(entry) as {
    ApiContainer: new (ctx: unknown, env: unknown) => { fetch(req: Request): Promise<Response>; restartIfHung(): Promise<string | null> };
  };
  const api = new ApiContainer(ctx, { CF_VERSION_METADATA: { id: 'new' }, RESEND_PER_SECOND: '6' });
  const ready = () => api.fetch(new Request('https://api/health/ready'));
  return { container, storage, fetch, advance, api, ready };
}

it('replaces the old image before serving requests and shares the cold start', async () => {
  const { container, storage, fetch, ready } = await setup(true);
  fetch.mockRejectedValueOnce(new Error('not listening'));
  await Promise.all([ready(), ready()]);
  expect(container.destroy).toHaveBeenCalledBefore(container.start);
  expect(container.start).toHaveBeenCalledTimes(1);
  expect(container.start).toHaveBeenCalledWith(expect.objectContaining({ image: 'new', env: expect.objectContaining({ RESEND_PER_SECOND: '6' }) }));
  expect(storage.get('startedByVersion')).toBe('new');
  expect(fetch).toHaveBeenCalledTimes(4); // two probes, then both requests
});

it('never forwards to an old image that has not stopped', async () => {
  const { ready, container, fetch } = await setup(true);
  container.destroy.mockImplementationOnce(() => {});
  await expect(ready()).rejects.toThrow('previous container has not stopped');
  expect(fetch).not.toHaveBeenCalled();
  await ready();
  expect(container.destroy).toHaveBeenCalledTimes(2);
});

it('counts slow probes against the three minutes and retries on the next request', async () => {
  const { ready, fetch, advance } = await setup();
  fetch.mockImplementation(async () => {
    advance(1000);
    throw new Error('timeout');
  });
  await expect(ready()).rejects.toThrow('did not become ready');
  expect(Date.now()).toBe(180_000);
  fetch.mockImplementation(async () => new Response('ok'));
  await expect(ready()).resolves.toBeInstanceOf(Response);
});

it('stops polling an exited process so the next request starts a fresh one', async () => {
  const { ready, fetch, container } = await setup();
  fetch.mockImplementationOnce(async () => {
    container.running = false;
    throw new Error('exited');
  });
  await expect(ready()).rejects.toThrow('did not become ready');
  await ready();
  expect(container.start).toHaveBeenCalledTimes(2);
});

it('destroys an unresponsive process only after two failed checks and starts again on demand', async () => {
  const { ready, fetch, api, advance, container } = await setup();
  await ready();
  fetch.mockRejectedValue(new Error('timeout'));
  await api.restartIfHung();
  expect(container.destroy).not.toHaveBeenCalled();
  advance(300_000);
  await api.restartIfHung();
  expect(container.destroy).toHaveBeenCalledTimes(1);
  fetch.mockImplementation(async () => new Response('ok'));
  await ready();
  expect(container.start).toHaveBeenCalledTimes(2);
});
