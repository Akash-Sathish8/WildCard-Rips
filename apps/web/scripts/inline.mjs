/**
 * The two small scripts the build puts inside index.html (public/boot-retry.js, public/early.js):
 * as text without its comments, and the hash the site's Content-Security-Policy knows it by.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
export const INLINED = ['boot-retry.js', 'early.js'];

/** Whole-line comments and indentation only: nothing that could change what the script does. */
export const inlineText = (file) =>
  readFileSync(PUBLIC + file, 'utf8')
    .replace(/^\s*\/\*[\s\S]*?\*\/\s*$/gm, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/^\s+/gm, '')
    .trim();

export const cspHash = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/** What public/_headers must allow and doesn't. */
export function missingHashes() {
  const csp = readFileSync(`${PUBLIC}_headers`, 'utf8').split('\n').find((l) => l.trim().startsWith('Content-Security-Policy:')) ?? '';
  const scripts = /script-src ([^;]*)/.exec(csp)?.[1]?.split(/\s+/) ?? [];
  return INLINED.map((file) => ({ file, hash: cspHash(inlineText(file)) })).filter(({ hash }) => !scripts.includes(hash));
}
