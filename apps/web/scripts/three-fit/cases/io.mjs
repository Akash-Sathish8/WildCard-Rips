import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resize, encodePng } from '../lib/image.mjs';

export function photo(file) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-threads', '1', '-i', file, '-frames:v', '1', '-pix_fmt', 'rgba', '-c:v', 'pam', '-f', 'image2pipe', '-'], { maxBuffer: 1 << 26 });
  const start = b.indexOf('ENDHDR\n') + 7;
  const [, w, h] = /WIDTH (\d+)\nHEIGHT (\d+)/.exec(b.toString('latin1', 0, start));
  return { w: +w, h: +h, d: b.subarray(start) };
}

export function sheet(w, h) {
  const d = new Uint8Array(w * h * 4).fill(222);
  for (let i = 3; i < d.length; i += 4)
    d[i] = 255;
  return {
    add(img, x, y, size, height = size) {
      const f = Math.min(size / img.w, height / img.h);
      const r = resize(img, Math.round(f * img.w), Math.round(f * img.h));
      x += Math.floor((size - r.w) / 2);
      y += Math.floor((height - r.h) / 2);
      for (let j = 0; j < r.h; j++)
        for (let i = 0; i < r.w; i++) {
          const a = (j * r.w + i) * 4, b = ((y + j) * w + i + x) * 4;
          for (let c = 0; c < 3; c++)
            d[b + c] = 222 + (r.d[a + c] - 222) * r.d[a + 3] / 255;
        }
    },
    save(path) { writeFileSync('../../out/' + path + '.png', encodePng({ w, h, d })); }
  };
}
