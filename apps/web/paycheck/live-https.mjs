#!/usr/bin/env node
/**
 * Every ripwildcard.com host must send plain http to https (301 or 308) before answering anything, and
 * tell browsers to keep to https (Strict-Transport-Security) on its https answers. Some hosts aren't
 * deployed from here (payout-lab, img's R2 bucket), so these are Cloudflare zone settings (Always Use
 * HTTPS and HSTS): tools/deploy/edge-tls.sh sets them from EDGE_HTTPS below. Run by .github/workflows/tls-live.yml.
 *
 *   node paycheck/live-https.mjs [host ...]     check the live hosts (all of HOSTS by default)
 *   node paycheck/live-https.mjs --policy       print EDGE_HTTPS as JSON
 */
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { HOSTS } from './live-tls.mjs';

// The zone's security_header and always_use_https settings. A year, like public/_headers; no
// includeSubDomains or preload, which can't be taken back quickly.
export const EDGE_HTTPS = {
  alwaysUseHttps: 'on',
  hsts: { enabled: true, max_age: 31536000, include_subdomains: false, preload: false, nosniff: false },
};

/** One request, no redirects followed. Resolves the status and headers, or null if nothing answered. */
function ask(mod, options, timeoutMs) {
  return new Promise((resolve) => {
    const req = mod.request({ method: 'GET', ...options }, (res) => {
      res.resume();
      resolve({ status: res.statusCode ?? 0, headers: res.headers });
    });
    req.setTimeout(timeoutMs, () => req.destroy());
    req.once('error', () => resolve(null));
    req.end();
  });
}

/** What is wrong with one host, as sentences. Empty when it meets EDGE_HTTPS. */
// Not just the front page: app. and www. redirect / but serve Apple's files themselves (deploy/redirect/worker.ts).
export const PATHS = ['/', '/.well-known/apple-app-site-association'];

export async function checkHttps(host, { address = host, httpPort = 80, httpsPort = 443, path = '/', timeoutMs = 8000 } = {}) {
  const problems = [];
  const where = path === '/' ? host : `${host}${path}`;
  const headers = { host, 'user-agent': 'wildcard-live-https' };
  let plain = await ask(http, { host: address, port: httpPort, path, headers }, timeoutMs);
  if (!plain) plain = await ask(http, { host: address, port: httpPort, path, headers }, timeoutMs);
  if (!plain) problems.push(`${where} doesn't answer plain http`);
  else if (![301, 308].includes(plain.status)) problems.push(`${where} answers plain http with ${plain.status} instead of sending it to https`);
  else if (!String(plain.headers.location ?? '').startsWith('https://')) problems.push(`${where} redirects plain http to ${plain.headers.location ?? 'nowhere'}, not https`);

  const opts = { host: address, port: httpsPort, path, headers, servername: host, rejectUnauthorized: address === host };
  let secure = await ask(https, opts, timeoutMs);
  if (!secure) secure = await ask(https, opts, timeoutMs);
  if (!secure) problems.push(`${where} doesn't answer https`);
  else {
    const hsts = String(secure.headers['strict-transport-security'] ?? '');
    const age = Number(/max-age=(\d+)/i.exec(hsts)?.[1] ?? 0);
    if (!hsts) problems.push(`${where} sends no Strict-Transport-Security over https`);
    else if (age < EDGE_HTTPS.hsts.max_age) problems.push(`${where} sends Strict-Transport-Security max-age=${age}, under ${EDGE_HTTPS.hsts.max_age}`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--policy') {
    process.stdout.write(JSON.stringify(EDGE_HTTPS));
    process.exit(0);
  }
  const hosts = args.length ? args : HOSTS;
  const problems = (await Promise.all(hosts.flatMap((h) => PATHS.map((path) => checkHttps(h, { path }))))).flat();
  if (problems.length) {
    for (const p of problems) console.error(p);
    console.error('Set the zone with tools/deploy/edge-tls.sh (docs/runbook.md 3.9).');
    process.exit(1);
  }
  console.log(`${hosts.length} hosts (${PATHS.join(', ')}) send plain http to https and answer https with Strict-Transport-Security.`);
}
