import { afterEach, expect, test, vi } from 'vitest';
import { packFaceKey } from '../src/art/drawPack';
import { packTheme } from '../src/art/packTheme';

afterEach(() => vi.unstubAllGlobals());

test('two sizes that fill the same pixels at different scales are different faces', () => {
  const theme = packTheme('king');
  const at = (dpr: number, w: number) => {
    vi.stubGlobal('window', { devicePixelRatio: dpr });
    return packFaceKey(theme, 'King', null, true, true, w, w * 1.25);
  };
  expect(at(2, 192)).not.toBe(at(3, 128));
  expect(at(2, 192)).toBe(at(2, 192.1));
});
