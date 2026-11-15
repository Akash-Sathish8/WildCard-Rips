#!/usr/bin/env node
// Add a list of emails to the waitlist KV as tagged entries, all dated now.
//
//   node scripts/seed-targets.mjs <export.csv> [--tag target] [--apply] [--local]
//
// - Reads the `Email` column of a CSV (e.g. a Substack subscriber export); `Country` is kept if present.
// - Skips invalid addresses, duplicates, and real sign-ups already on the waitlist (never touched).
//   Entries that already carry a tag are rewritten (re-running the script re-dates them to now).
// - /admin/waitlist shows each with a badge for its tag and counts them apart from real sign-ups.
// - If a seeded person later signs up through the site, their sign-up replaces the seeded entry.
// - Dry run by default: prints the plan. --apply writes to production KV (--local: the local dev KV).
//
// Run from apps/site. Production needs wrangler logged in to the ripswildcard Cloudflare account.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const NAMESPACE_ID = '5d1d7dfbaacd47db9f0e21d9c29b14bf';
const ACCOUNT_ID = 'ac70971995455ea013592df704d40a3a';
const WRANGLER = ['-y', 'wrangler@4.40.0'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/; // same check as functions/api/waitlist.ts

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const csvPath = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['--apply', '--local'].includes(args[i - 1])));
const tag = option('--tag', 'target');
const apply = flag('--apply');
const local = flag('--local');

if (!csvPath || !tag) {
  console.error('usage: node scripts/seed-targets.mjs <export.csv> [--tag target] [--apply] [--local]');
  process.exit(1);
}

// ---------- CSV (RFC 4180) ----------

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

const [header, ...records] = parseCsv(readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, ''));
const col = (name) => header.findIndex((h) => h.trim().toLowerCase() === name);
const emailCol = col('email');
const countryCol = col('country');
if (emailCol < 0) {
  console.error('No "Email" column in the CSV header.');
  process.exit(1);
}

// ---------- Wrangler ----------

function wrangler(cmd) {
  const target = local ? ['--local'] : ['--remote'];
  return execFileSync('npx', [...WRANGLER, ...cmd, '--namespace-id', local ? 'WAITLIST' : NAMESPACE_ID, ...target], {
    encoding: 'utf8',
    env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID },
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

// Real sign-ups on the waitlist (entries without a tag); tagged entries may be rewritten.
function realSignups() {
  const out = wrangler(['kv', 'key', 'list', '--prefix', 'email:']);
  const keys = JSON.parse(out.slice(out.indexOf('[')));
  return new Set(keys.filter((k) => !k.metadata?.tag).map((k) => k.name.slice('email:'.length)));
}

// ---------- Plan ----------

const already = realSignups();
const seen = new Set();
const skipped = { invalid: [], duplicate: 0, existing: [] };
const chosen = [];
for (const r of records) {
  const email = (r[emailCol] ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) {
    skipped.invalid.push(r[emailCol] ?? '');
    continue;
  }
  if (seen.has(email)) {
    skipped.duplicate++;
    continue;
  }
  seen.add(email);
  if (already.has(email)) {
    skipped.existing.push(email);
    continue;
  }
  const country = countryCol >= 0 ? (r[countryCol] ?? '').trim().toUpperCase() : '';
  chosen.push({ email, country: /^[A-Z]{2}$/.test(country) ? country : null });
}

const createdAt = new Date().toISOString();
const entries = chosen.map((c) => {
  const record = { createdAt, country: c.country, tag };
  return { key: `email:${c.email}`, value: JSON.stringify(record), metadata: record };
});

console.log(`CSV rows:             ${records.length}`);
console.log(`To seed (tag "${tag}"):  ${entries.length}`);
console.log(`Skipped, invalid:     ${skipped.invalid.length}${skipped.invalid.length ? `  (${skipped.invalid.slice(0, 5).join(', ')}${skipped.invalid.length > 5 ? ', …' : ''})` : ''}`);
console.log(`Skipped, duplicate:   ${skipped.duplicate}`);
console.log(`Skipped, on waitlist: ${skipped.existing.length}${skipped.existing.length ? `  (${skipped.existing.join(', ')})` : ''}`);

if (!apply) {
  console.log('\nDry run: nothing written. Add --apply to write.');
  process.exit(0);
}
if (!entries.length) process.exit(0);

const dir = mkdtempSync(join(tmpdir(), 'seed-targets-'));
try {
  const file = join(dir, 'entries.json');
  writeFileSync(file, JSON.stringify(entries));
  wrangler(['kv', 'bulk', 'put', file]);
  console.log(`\nWrote ${entries.length} entries to ${local ? 'local' : 'production'} KV.`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
