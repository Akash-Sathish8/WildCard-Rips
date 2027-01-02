#!/usr/bin/env node
/**
 * Every ripwildcard.com host must refuse TLS 1.0, TLS 1.1 and RSA key transport (no forward secrecy),
 * and still answer TLS 1.2 with ECDHE and TLS 1.3. These are Cloudflare zone settings, not Worker
 * config: tools/deploy/edge-tls.sh sets them from EDGE_TLS below. Run by .github/workflows/tls-live.yml.
 *
 * RSA key transport is a known gap (docs/gaps.md): refusing it needs Cloudflare's paid Advanced Certificate
 * Manager, left for now on 2027-01-02. It is reported but doesn't fail the check, so a failure is always news.
 *
 *   node paycheck/live-tls.mjs [host ...]     check the live hosts (all of HOSTS by default)
 *   node paycheck/live-tls.mjs --strict       the known gap fails too (tools/deploy/edge-tls.sh, which sets the ciphers)
 *   node paycheck/live-tls.mjs --policy       print EDGE_TLS as JSON
 */
import tls from 'node:tls';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

// What the zone (and the R2 custom domain on img) is set to. Cloudflare's "modern" TLS 1.2 list:
// ECDHE only, AEAD only. TLS 1.3 suites are not configurable and are all forward secret.
export const EDGE_TLS = {
  minTlsVersion: '1.2',
  ciphers: [
    'ECDHE-ECDSA-AES128-GCM-SHA256',
    'ECDHE-ECDSA-CHACHA20-POLY1305',
    'ECDHE-RSA-AES128-GCM-SHA256',
    'ECDHE-RSA-CHACHA20-POLY1305',
    'ECDHE-ECDSA-AES256-GCM-SHA384',
    'ECDHE-RSA-AES256-GCM-SHA384',
  ],
};

export const HOSTS = [
  'ripwildcard.com',
  'www.ripwildcard.com',
  'app.ripwildcard.com',
  'api.ripwildcard.com',
  'api-staging.ripwildcard.com',
  'data.ripwildcard.com',
  'data-job.ripwildcard.com',
  'payout-lab.ripwildcard.com',
  'staging.ripwildcard.com',
  'img.ripwildcard.com',
];

// SECLEVEL=0 so this client can still offer what an old one would; the server must be the one to refuse.
const OLD = 'ALL:@SECLEVEL=0';
const PROBES = [
  { name: 'TLS 1.0', min: 'TLSv1', max: 'TLSv1', ciphers: OLD, allowed: false },
  { name: 'TLS 1.1', min: 'TLSv1.1', max: 'TLSv1.1', ciphers: OLD, allowed: false },
  { name: 'TLS 1.2 with RSA key transport', min: 'TLSv1.2', max: 'TLSv1.2', ciphers: 'kRSA:@SECLEVEL=0', allowed: false, knownGap: true },
  { name: 'TLS 1.2 with ECDHE', min: 'TLSv1.2', max: 'TLSv1.2', ciphers: 'ECDHE+AESGCM:ECDHE+CHACHA20', allowed: true },
  { name: 'TLS 1.3', min: 'TLSv1.3', max: 'TLSv1.3', allowed: true },
];

/** One handshake. Resolves the negotiated protocol and cipher, or null if the server refused. */
export function handshake(host, port, { min, max, ciphers }, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const socket = tls.connect({
      host,
      port,
      servername: net.isIP(host) ? undefined : host,
      minVersion: min,
      maxVersion: max,
      ...(ciphers ? { ciphers } : {}),
      rejectUnauthorized: false,
    });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs, () => done(null));
    socket.once('secureConnect', () => done({ protocol: socket.getProtocol(), cipher: socket.getCipher()?.name }));
    socket.once('error', () => done(null));
  });
}

/**
 * What is wrong with one host, as sentences. Empty when it meets EDGE_TLS. Given a `gaps` list, a known
 * gap goes there instead.
 */
export async function checkHost(host, { port = 443, timeoutMs, gaps } = {}) {
  const problems = [];
  for (const probe of PROBES) {
    let got = await handshake(host, port, probe, timeoutMs);
    // A refusal of something that must work gets a second try, so one dropped packet isn't an alarm.
    if (!got && probe.allowed) got = await handshake(host, port, probe, timeoutMs);
    if (got && !probe.allowed) (probe.knownGap && gaps ? gaps : problems).push(`${host} accepts ${probe.name} (${got.protocol} ${got.cipher})`);
    if (!got && probe.allowed) problems.push(`${host} refuses ${probe.name}`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--policy') {
    process.stdout.write(JSON.stringify(EDGE_TLS));
    process.exit(0);
  }
  const strict = args.includes('--strict');
  const named = args.filter((a) => a !== '--strict');
  const hosts = named.length ? named : HOSTS;
  const gaps = [];
  const problems = (await Promise.all(hosts.map((h) => checkHost(h, strict ? {} : { gaps })))).flat();
  for (const g of gaps) console.warn(`Known gap (docs/gaps.md): ${g}`);
  if (problems.length) {
    for (const p of problems) console.error(p);
    console.error('Set the zone with tools/deploy/edge-tls.sh (docs/runbook.md 3.8).');
    process.exit(1);
  }
  console.log(`${hosts.length} hosts refuse TLS 1.0${gaps.length ? ' and 1.1' : ', 1.1 and RSA key transport'}, and answer TLS 1.2 (ECDHE) and 1.3.`);
}
