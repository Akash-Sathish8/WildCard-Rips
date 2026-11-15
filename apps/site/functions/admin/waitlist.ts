// GET /admin/waitlist             every waitlist sign-up, newest first (HTML)
// GET /admin/waitlist?format=csv  the same list as a CSV download
//
// HTTP Basic Auth, two ways in (Pages secrets in production, apps/site/.dev.vars locally):
//   ADMIN_PASSWORD  any username with this password
//   ADMIN_USERS     named logins, `username:password` pairs separated by commas or newlines; the
//                   username must match exactly (case-sensitive)
// With neither set every request is refused.
// Failed attempts are counted per IP in WAITLIST under `adminfail:<ip>`; 10 within 10 minutes lock
// that IP out (429) until the window passes.
//
// Sign-ups are `email:<addr>` keys written by functions/api/waitlist.ts. Newer ones carry
// { createdAt, country } as KV metadata, so a list call returns them without reading each key.
// Older ones (written before the metadata) are read one by one, within Workers' limit of 1,000 KV
// operations per request; any beyond that are shown without a date or country, with a notice.
//
// Entries with a `tag` (e.g. "target", written by scripts/seed-targets.mjs) were added by us, not
// signed up through the site: they get a tag badge and their own count, apart from real sign-ups.
// Entries dated in the future stay hidden (page and CSV) until that time, which is how a seed is
// spread out. Times on the page are US Eastern; the CSV keeps UTC and adds an Eastern column.

interface Env {
  WAITLIST: KVNamespace;
  ADMIN_PASSWORD?: string;
  ADMIN_USERS?: string;
}

interface Signup {
  email: string;
  createdAt: string | null; // ISO 8601, UTC
  country: string | null;
  tag: string | null; // set on entries we added (e.g. "target"); null for real sign-ups
}

const PREFIX = 'email:';
const FAIL_LIMIT = 10;
const FAIL_WINDOW = 600; // seconds
const KV_BUDGET = 990; // Workers allow 1,000 KV operations per invocation; the auth check uses up to 2
const GET_CONCURRENCY = 20;

const BASE_HEADERS: Record<string, string> = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};
const LOCKED_CSP = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const text = (body: string, status: number, extra: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: { ...BASE_HEADERS, 'content-security-policy': LOCKED_CSP, 'content-type': 'text/plain; charset=utf-8', ...extra },
  });

const unauthorized = () => text('Authentication required.\n', 401, { 'www-authenticate': 'Basic realm="WildCard admin", charset="UTF-8"' });
const tooMany = () => text('Too many failed attempts. Try again in 10 minutes.\n', 429, { 'retry-after': String(FAIL_WINDOW) });

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const users = parseUsers(env.ADMIN_USERS);
  if (!env.ADMIN_PASSWORD && users.length === 0) return text('Admin is not configured.\n', 503);

  // No credentials yet (a browser's first request): ask for them without spending KV operations.
  const given = basicCredentials(request.headers.get('authorization'));
  if (given === null) return unauthorized();

  const failKey = `adminfail:${request.headers.get('cf-connecting-ip') ?? 'local'}`;
  const fails = Number(await env.WAITLIST.get(failKey)) || 0;
  if (fails >= FAIL_LIMIT) return tooMany();

  if (!(await allowed(given, env.ADMIN_PASSWORD, users))) {
    // KV allows one write per second per key; a dropped count is better than a 500.
    await env.WAITLIST.put(failKey, String(fails + 1), { expirationTtl: FAIL_WINDOW }).catch(() => {});
    return fails + 1 >= FAIL_LIMIT ? tooMany() : unauthorized();
  }
  if (fails > 0) await env.WAITLIST.delete(failKey).catch(() => {});

  const now = new Date();
  const list = await loadSignups(env.WAITLIST, now);

  if (new URL(request.url).searchParams.get('format') === 'csv') {
    return new Response(toCsv(list.signups), {
      headers: {
        ...BASE_HEADERS,
        'content-security-policy': LOCKED_CSP,
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="waitlist-${now.toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  const nonce = randomNonce();
  return new Response(renderPage(list, now, nonce), {
    headers: {
      ...BASE_HEADERS,
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': [
        "default-src 'none'",
        `script-src 'nonce-${nonce}'`,
        `style-src 'nonce-${nonce}'`,
        "font-src 'self'",
        "img-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
    },
  });
};

// ---------- Auth ----------

interface Credentials {
  user: string;
  password: string;
}

// The username and password from a Basic Authorization header: null when there is no Basic header
// at all, empty strings when one is present but malformed (which counts as a failed attempt).
function basicCredentials(header: string | null): Credentials | null {
  const match = header && /^Basic\s+(\S+)\s*$/i.exec(header);
  if (!match) return null;
  try {
    const bytes = Uint8Array.from(atob(match[1]!), (c) => c.charCodeAt(0));
    const pair = new TextDecoder().decode(bytes);
    const colon = pair.indexOf(':');
    return colon < 0 ? { user: '', password: '' } : { user: pair.slice(0, colon), password: pair.slice(colon + 1) };
  } catch {
    return { user: '', password: '' };
  }
}

// ADMIN_USERS: `username:password` pairs separated by commas or newlines. A password may contain
// colons (the first colon splits); entries without a username or password are ignored.
function parseUsers(raw: string | undefined): Credentials[] {
  if (!raw) return [];
  return raw
    .split(/[,\n]/)
    .map((entry) => entry.trim())
    .map((entry) => {
      const colon = entry.indexOf(':');
      return colon < 0 ? null : { user: entry.slice(0, colon), password: entry.slice(colon + 1) };
    })
    .filter((c): c is Credentials => c !== null && c.user !== '' && c.password !== '');
}

// Checks every configured login (no early exit), so timing does not show which one matched.
async function allowed(given: Credentials, sharedPassword: string | undefined, users: Credentials[]): Promise<boolean> {
  const checks: Promise<boolean>[] = [];
  if (sharedPassword) checks.push(sameSecret(given.password, sharedPassword));
  for (const u of users) {
    checks.push(Promise.all([sameSecret(given.user, u.user), sameSecret(given.password, u.password)]).then(([a, b]) => a && b));
  }
  return (await Promise.all(checks)).some(Boolean);
}

// Constant-time: both sides are hashed to 32 bytes first, so neither the length nor the content of
// the password shows in the comparison's timing.
async function sameSecret(given: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(given)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

// ---------- Data ----------

interface SignupList {
  signups: Signup[];
  undated: number; // older keys not read within the KV budget (no date or country shown)
  incomplete: boolean; // the key listing itself stopped at the budget
}

async function loadSignups(kv: KVNamespace, now: Date): Promise<SignupList> {
  const signups: Signup[] = [];
  const legacy: string[] = [];
  let ops = 0;
  let cursor: string | undefined;
  let incomplete = false;

  for (;;) {
    if (ops >= KV_BUDGET) {
      incomplete = true;
      break;
    }
    const page = await kv.list<unknown>({ prefix: PREFIX, cursor });
    ops++;
    for (const key of page.keys) {
      if (key.metadata) signups.push(toSignup(key.name, key.metadata));
      else legacy.push(key.name);
    }
    if (page.list_complete) break;
    cursor = page.cursor;
  }

  const readable = legacy.slice(0, Math.max(0, KV_BUDGET - ops));
  for (let i = 0; i < readable.length; i += GET_CONCURRENCY) {
    const names = readable.slice(i, i + GET_CONCURRENCY);
    const values = await Promise.all(names.map((name) => kv.get(name)));
    names.forEach((name, j) => {
      const value = values[j];
      if (value != null) signups.push(toSignup(name, parseJson(value))); // null: deleted since the list
    });
  }
  const unread = legacy.slice(readable.length);
  for (const name of unread) signups.push(toSignup(name, null));

  // Seeded entries scheduled for later are not shown until their time comes.
  const cutoff = now.toISOString();
  const visible = signups.filter((s) => s.createdAt === null || s.createdAt <= cutoff);
  signups.length = 0;
  signups.push(...visible);

  // Newest first; undated entries last.
  signups.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || a.email.localeCompare(b.email));
  return { signups, undated: unread.length, incomplete };
}

function toSignup(key: string, record: unknown): Signup {
  const r = (record && typeof record === 'object' ? record : {}) as { createdAt?: unknown; country?: unknown; tag?: unknown };
  const time = typeof r.createdAt === 'string' ? Date.parse(r.createdAt) : NaN;
  return {
    email: key.slice(PREFIX.length),
    createdAt: Number.isFinite(time) ? new Date(time).toISOString() : null,
    country: typeof r.country === 'string' && r.country ? r.country : null,
    tag: typeof r.tag === 'string' && r.tag ? r.tag : null,
  };
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// ---------- CSV ----------

// RFC 4180 quoting, plus a leading ' on cells a spreadsheet would run as a formula.
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function toCsv(signups: Signup[]): string {
  const rows = signups.map((s) =>
    [s.email, s.createdAt ?? '', s.createdAt ? eastern(s.createdAt) : '', s.country ?? '', s.tag ?? ''].map(csvCell).join(','),
  );
  return ['email,signed_up_at_utc,signed_up_eastern,country,tag', ...rows].join('\r\n') + '\r\n';
}

// ---------- HTML ----------

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value: string) => value.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

// "2026-11-15T01:55:41Z" -> "Nov 14, 2026, 8:55 PM EST" (EDT in summer)
const EASTERN = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});
const eastern = (iso: string) => EASTERN.format(new Date(iso));

// The rows sit inside <!--email_off--> so Cloudflare's Email Obfuscation leaves the addresses alone:
// it would rewrite them to "[email protected]" and rely on a decoder script the CSP blocks.
function renderPage({ signups, undated, incomplete }: SignupList, now: Date, nonce: string): string {
  const total = signups.length;
  const tagged = signups.filter((s) => s.tag).length;
  const real = total - tagged;
  const rows = signups
    .map(
      (s) =>
        `<tr><td>${esc(s.email)}${s.tag ? ` <span class="tag">${esc(s.tag)}</span>` : ''}</td>` +
        (s.createdAt
          ? `<td class="when"><time datetime="${esc(s.createdAt)}" title="${esc(s.createdAt)}">${esc(eastern(s.createdAt))}</time></td>`
          : '<td class="muted">unknown</td>') +
        (s.country ? `<td>${esc(s.country)}</td>` : '<td class="muted">—</td>') +
        '</tr>',
    )
    .join('\n');

  const notices: string[] = [];
  if (undated > 0)
    notices.push(
      `${undated} older sign-up${undated === 1 ? '' : 's'} (from before dates were kept in the key list) could not be read in this request: Cloudflare allows 1,000 KV operations per request. ${undated === 1 ? 'It is' : 'They are'} listed last without a date or country; the emails and the count are complete.`,
    );
  if (incomplete)
    notices.push('The list stopped early at the per-request KV limit, so the count and table are incomplete. Use <code>wrangler kv key list</code> for the full set.');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#050706">
<title>Waitlist · WildCard admin</title>
<link rel="icon" type="image/png" href="/img/favicon.png">
<style nonce="${nonce}">
@font-face { font-family: "Inter"; src: url("/fonts/inter-latin-wght-normal.woff2") format("woff2"); font-weight: 100 900; font-display: swap; }
@font-face { font-family: "Cormorant"; src: url("/fonts/cormorant-garamond-latin-400-italic.woff2") format("woff2"); font-weight: 400; font-style: italic; font-display: swap; }
:root {
  --ink: #050706; --ink-2: #0a110d; --ink-3: #0f1813; --emerald: #1fd286;
  --ivory: #efebe3; --ivory-2: rgba(239, 235, 227, 0.72); --ivory-3: rgba(239, 235, 227, 0.5);
  --line: rgba(220, 228, 224, 0.12); --line-2: rgba(220, 228, 224, 0.2);
  color-scheme: dark;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--ink); color: var(--ivory); font: 400 16px/1.5 "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
main { max-width: 960px; margin: 0 auto; padding: 32px max(16px, env(safe-area-inset-right)) 48px max(16px, env(safe-area-inset-left)); }
[hidden] { display: none !important; }
:focus-visible { outline: 2px solid var(--emerald); outline-offset: 2px; }
.head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px; margin: 0 0 24px; }
.eyebrow { font-size: 12px; font-weight: 500; letter-spacing: 0.32em; text-transform: uppercase; color: var(--ivory-3); margin: 0 0 10px; }
h1 { font: italic 400 44px/1.05 "Cormorant", Georgia, serif; margin: 0; }
.count { margin: 8px 0 0; color: var(--ivory-2); }
.count strong { color: var(--ivory); font-variant-numeric: tabular-nums; }
.btn { display: inline-flex; align-items: center; min-height: 44px; padding: 0 20px; border-radius: 999px; background: var(--emerald); color: var(--ink); font-weight: 600; text-decoration: none; }
.btn:hover { filter: brightness(1.08); }
.notice { margin: 0 0 16px; padding: 12px 14px; border: 1px solid rgba(240, 190, 80, 0.4); border-radius: 10px; background: rgba(240, 190, 80, 0.08); }
.tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin: 0 0 12px; }
input { flex: 1 1 260px; min-width: 0; min-height: 44px; padding: 0 14px; font: inherit; font-size: 16px; color: var(--ivory); background: var(--ink-2); border: 1px solid var(--line-2); border-radius: 10px; }
input::placeholder { color: var(--ivory-3); }
.shown { color: var(--ivory-3); font-size: 14px; font-variant-numeric: tabular-nums; }
.shown:empty { display: none; }
.scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; border: 1px solid var(--line); border-radius: 12px; background: var(--ink-2); }
table { width: 100%; border-collapse: collapse; font-size: 15px; }
th, td { padding: 10px 14px; text-align: left; white-space: nowrap; border-bottom: 1px solid var(--line); }
th { font-size: 12px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ivory-3); background: var(--ink-3); }
tbody tr:last-child td { border-bottom: 0; }
.when { color: var(--ivory-2); font-variant-numeric: tabular-nums; }
.muted { color: var(--ivory-3); }
.tag { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 999px; font-size: 12px; font-weight: 500; letter-spacing: 0.04em; color: var(--emerald); border: 1px solid rgba(31, 210, 134, 0.4); background: rgba(31, 210, 134, 0.08); vertical-align: 1px; }
.empty { margin: 0; padding: 20px 14px; color: var(--ivory-2); }
.foot { margin: 16px 0 0; font-size: 13px; color: var(--ivory-3); }
</style>
</head>
<body>
<main>
  <header class="head">
    <div>
      <p class="eyebrow">WildCard admin</p>
      <h1>Waitlist</h1>
      <p class="count"><strong>${real.toLocaleString('en-US')}</strong> sign-up${real === 1 ? '' : 's'}${tagged ? ` · <strong>${tagged.toLocaleString('en-US')}</strong> tagged` : ''}</p>
    </div>
    <a class="btn" href="/admin/waitlist?format=csv">Download CSV</a>
  </header>
${notices.map((n) => `  <p class="notice">${n}</p>`).join('\n')}
  <div class="tools" id="tools" hidden>
    <input id="q" type="search" placeholder="Filter by email, date, country or tag" aria-label="Filter sign-ups" autocomplete="off" autocapitalize="off" spellcheck="false">
    <span class="shown" id="shown" aria-live="polite"></span>
  </div>
  <div class="scroll">
    <table>
      <thead><tr><th scope="col">Email</th><th scope="col">Signed up (Eastern)</th><th scope="col">Country</th></tr></thead>
      <tbody>
<!--email_off-->
${rows}
<!--/email_off-->
      </tbody>
    </table>
    <p class="empty" id="none"${total === 0 ? '' : ' hidden'}>${total === 0 ? 'No sign-ups yet.' : 'No matches.'}</p>
  </div>
  <p class="foot">As of ${esc(eastern(now.toISOString()))}. New sign-ups can take up to a minute to appear.</p>
</main>
<script nonce="${nonce}">
(() => {
  const input = document.getElementById('q');
  const shown = document.getElementById('shown');
  const none = document.getElementById('none');
  const rows = Array.from(document.querySelectorAll('tbody tr'));
  if (!rows.length) return;
  const text = rows.map((tr) => Array.from(tr.cells, (td) => td.textContent).join(' ').toLowerCase());
  const apply = () => {
    const terms = input.value.toLowerCase().split(/\\s+/).filter(Boolean);
    let count = 0;
    rows.forEach((tr, i) => {
      const hit = terms.every((t) => text[i].includes(t));
      tr.hidden = !hit;
      if (hit) count++;
    });
    shown.textContent = terms.length ? count + ' of ' + rows.length + ' shown' : '';
    none.hidden = count > 0;
  };
  input.addEventListener('input', apply);
  document.getElementById('tools').hidden = false;
  apply();
})();
</script>
</body>
</html>
`;
}
