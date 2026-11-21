// Renders every rank × finish vault opening through the web app's real audio graph (an
// OfflineAudioContext in full Chromium, via the Vite dev server on :5173) and writes 16-bit stereo
// WAVs for tools/sounds/check.py.   cd apps/web && pnpm dev   then   node tools/sounds/render.mjs <outDir>
import { writeFileSync } from 'node:fs';
const { chromium } = await import(new URL('../../apps/web/node_modules/@playwright/test/index.mjs', import.meta.url).href);
const out = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto('http://localhost:5173/src/features/rip/preview/index.html?screen=vault&freeze=0.1');
await page.waitForTimeout(1500);
for (const finish of ['steel', 'bronze', 'gold', 'obsidian']) {
  for (const rank of [0, 2, 4]) {
    const data = await page.evaluate(async ({ finish, rank }) => {
      const { buildTimeline } = await import('/src/features/vault/script.ts');
      const { cuesFor } = await import('/src/features/vault/audio/cues.ts');
      const { renderScore } = await import('/src/features/vault/audio/engine.ts');
      const { FINISHES } = await import('/src/features/vault/metrics.ts');
      const tl = buildTimeline({ rank, pullAt: null, reduced: false, quick: false, pace: 1, skipAt: null, failAt: null, exit: null, secondVault: true });
      const cues = cuesFor(tl, FINISHES[finish], rank);
      const buf = await renderScore(cues, tl.finishedAt + 3);
      return { sr: buf.sampleRate, l: Array.from(buf.getChannelData(0)), r: Array.from(buf.getChannelData(1)), cues: cues.length };
    }, { finish, rank });
    const n = data.l.length;
    const wav = Buffer.alloc(44 + n * 4);
    wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 4, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(data.sr, 24);
    wav.writeUInt32LE(data.sr * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 4, 40);
    for (let i = 0; i < n; i++) {
      wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(data.l[i] * 32767))), 44 + i * 4);
      wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(data.r[i] * 32767))), 46 + i * 4);
    }
    writeFileSync(`${out}/opening-${finish}-r${rank}.wav`, wav);
    console.log(`opening-${finish}-r${rank}.wav`, (n / data.sr).toFixed(2) + 's', data.cues, 'cues');
  }
}
await browser.close();
