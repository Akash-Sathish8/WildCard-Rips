/** The deployed test copy (apps/api/deploy/wrangler.jsonc, env "soak"), whichever account it's on. */
const TEST_HOSTS = [/^wildcard-api-soak\.[a-z0-9-]+\.workers\.dev$/];
const THIS_MACHINE = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Where a load script may send its traffic: this machine, or the deployed test copy (https, its
 * usual port) unless `localOnly`. Anything else throws. Answers with the origin to put paths after,
 * from the parsed URL, so what was checked is what is called.
 */
export function testTarget(name: string, raw: string | undefined, opts: { localOnly?: boolean } = {}): string {
  const refuse = (): never => {
    throw new Error(`${name} must be ${opts.localOnly ? 'on this machine' : 'this machine or the test deployment'}`);
  };
  if (!raw || !URL.canParse(raw)) return refuse();
  const url = new URL(raw); // lowercases the host
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return refuse();
  if (THIS_MACHINE.includes(url.hostname)) return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : refuse();
  if (opts.localOnly || url.protocol !== 'https:' || url.port) return refuse();
  return TEST_HOSTS.some((host) => host.test(url.hostname)) ? url.origin : refuse();
}

/** fetch for the load scripts: a redirect fails the request, so traffic stays where testTarget let it go. */
export const fetchDirect = (url: string, init: RequestInit = {}): Promise<Response> => fetch(url, { ...init, redirect: 'error' });
