/**
 * Capture the web app in WebKit at the iPhone's exact size, scale and safe areas, signed in as
 * the parity account (its session token set as the cookie).
 *
 *   PARITY_WEB=http://localhost:5181 npx tsx parity/capture-web.ts [stateId ...]
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { webkit } from '@playwright/test';
import { DEVICE, STATES, THEMES } from './states';

const WEB = process.env.PARITY_WEB ?? 'http://localhost:5181';
const OUT = fileURLToPath(new URL('./out/web/', import.meta.url));
const session = JSON.parse(readFileSync(new URL('./out/session.json', import.meta.url), 'utf8')) as {
  sessions: Record<'parity' | 'fresh' | 'eligible', string>;
  api: string;
};
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));

mkdirSync(OUT, { recursive: true });
const browser = await webkit.launch();
for (const theme of THEMES) {
  for (const state of STATES.filter((s) => only.length === 0 || only.includes(s.id))) {
    const context = await browser.newContext({
      viewport: { width: DEVICE.width, height: DEVICE.height },
      deviceScaleFactor: DEVICE.scale,
      isMobile: true,
      hasTouch: true,
      colorScheme: theme,
      reducedMotion: state.reducedMotion ? 'reduce' : 'no-preference',
    });
    // Same session as the iOS app: the API accepts the token as the web cookie too.
    const who = state.session ?? 'parity';
    if (who !== 'none') {
      await context.addCookies([{ name: 'rip_session', value: session.sessions[who], domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
    }
    const page = await context.newPage();
    const sep = state.web.includes('?') ? '&' : '?';
    await page.goto(`${WEB}${state.web}${sep}parity=${DEVICE.safeTop},${DEVICE.safeBottom}&api=${encodeURIComponent(session.api)}`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout((state.settle ?? 1.5) * 1000);
    await page.screenshot({ path: `${OUT}${state.id}-${theme}.png`, animations: 'disabled', caret: 'hide' });
    await context.close();
    console.log(`web  ${state.id} ${theme}`);
  }
}
await browser.close();
