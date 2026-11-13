// Crop a region (in points, 3x) out of a PNG: node crop.mjs in.png out.png x y w h [scale]
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const [input, output, x, y, w, h, s = '3'] = process.argv.slice(2);
const scale = Number(s);
const src = PNG.sync.read(readFileSync(input));
const [X, Y, W, H] = [x, y, w, h].map((v) => Math.round(Number(v) * scale));
const out = new PNG({ width: W, height: H });
PNG.bitblt(src, out, X, Y, W, H, 0, 0);
writeFileSync(output, PNG.sync.write(out));
