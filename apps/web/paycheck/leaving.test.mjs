import { EventEmitter } from 'node:events';
import { expect, it } from 'vitest';
import { watchLeaving } from './leaving.mjs';

it('allows WebKit cancellations only on the way out, plus one per pending request', async () => {
  const page = new EventEmitter();
  page.mainFrame = () => page;
  const leaving = watchLeaving(page);
  const error = (path) => `Fetch API cannot load https://api.example/${path} due to access control checks.`;
  page.emit('request', { url: () => 'https://api.example/packs' });
  expect(leaving.isDropped(error('packs'))).toBe(false);
  await leaving.leave(async () => {
    page.emit('framenavigated', {});
    expect(leaving.isDropped(error('wishlist'))).toBe(true);
    expect(leaving.isDropped('some other error')).toBe(false);
    page.emit('framenavigated', page);
    expect(leaving.isDropped(error('wishlist'))).toBe(false);
  });
  expect(leaving.isDropped(error('packs'))).toBe(true);
  expect(leaving.isDropped(error('packs'))).toBe(false);
  await expect(leaving.leave(async () => { throw new Error('Navigation failed'); })).rejects.toThrow();
  expect(leaving.isDropped(error('wishlist'))).toBe(false);
});
