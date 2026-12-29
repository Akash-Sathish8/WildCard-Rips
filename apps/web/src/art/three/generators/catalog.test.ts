import { expect, it, vi } from 'vitest';
import { makerOf } from './catalog';

const { loadGolfItem } = vi.hoisted(() => ({ loadGolfItem: vi.fn() }));
vi.mock('./golf', () => ({ generatorFor: () => () => ({}) }));
vi.mock('./golf/skin', () => ({ loadGolfItem }));

it('reads the picture of a wallet built from the golf kit before it is made: without it, it is black', async () => {
  const id = 'wallets-frye-logan-leather-billfold-wallet-cognac';
  const item = { id, category: 'wallets', model: { kit: 'billfold' }, skin: { image: `${id}.skin.webp` } } as unknown as Parameters<typeof makerOf>[0];
  expect(await makerOf(item)).toBeTruthy();
  expect(loadGolfItem).toHaveBeenCalledWith(`/three-items/${id}.json`, item);
});
