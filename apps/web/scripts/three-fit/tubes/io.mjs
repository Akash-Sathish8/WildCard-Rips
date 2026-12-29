import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { decode } from '../lib/image.mjs';
export const root = new URL('../../../../../', import.meta.url).pathname;
export const out = root + 'out/';
export const dest = root + 'apps/web/three-items-tubes/';
export const browser = () => process.env.THREE_CHROME_GPU === '1' ?
  chromium.launch({
    channel: 'chrome', headless: false,
    ignoreDefaultArgs: ['--enable-unsafe-swiftshader'],
    args: ['--enable-gpu', '--use-angle=metal', '--disable-software-rasterizer'],
  }) : chromium.launch({ args: ['--single-process', '--no-zygote', '--in-process-gpu'] });
// Some development machines have ffmpeg but no dwebp.
export function read(file) {
  if (!file.endsWith('.webp')) return decode(file);
  const b = execFileSync('ffmpeg', ['-loglevel', 'error', '-threads', '1', '-i', file, '-frames:v', '1', '-pix_fmt', 'rgba', '-c:v', 'pam', '-f', 'image2pipe', '-'], { maxBuffer: 1 << 26 });
  const end = b.indexOf('ENDHDR\n') + 7;
  const [, w, h] = /WIDTH (\d+)\nHEIGHT (\d+)/.exec(b.toString('ascii', 0, end));
  return { w: +w, h: +h, d: new Uint8Array(b.buffer, b.byteOffset + end, w * h * 4) };
}
