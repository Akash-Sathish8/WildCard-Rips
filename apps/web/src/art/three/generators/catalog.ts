/** OWNER: art. Any item in the 3D catalog to something to hold. Each family's code loads only when one of its items is opened. */
import type { ThreeItem } from '../../../../scripts/three-fit/schema';
import type { CaseItem } from '../../../../scripts/three-fit/schema-cases';
import type { GolfItem } from '../../../../scripts/three-fit/schema-golf';
import type { LegoItem } from '../../../../scripts/three-fit/schema-lego';
import type { TechItem } from '../../../../scripts/three-fit/schema-tech';
import type { TubeItem } from '../../../../scripts/three-fit/schema-tubes';
import type { Item, StageHost } from '../stage';
import type { BagItem } from './bag/types';
import type { GamingItem } from './gaming';
import type { JokerItem } from './joker';
import type { MakeupItem } from './makeup';

export type CatalogItem = GamingItem | JokerItem | ThreeItem | GolfItem | TubeItem | CaseItem | TechItem | LegoItem | import('./coin').CoinItem | BagItem;
type Make = (host: StageHost) => Item;

/** A picture skin looks right from where the picture was taken: that is how it is first shown. */
export async function makerOf(item: CatalogItem): Promise<Make | null> {
  const make = await generatorOf(item);
  const { skin, camera } = item as { skin?: unknown; camera?: { angles?: number[] } };
  const [pitch, yaw] = camera?.angles ?? [];
  if (!make || !skin || pitch === undefined || yaw === undefined) return make;
  return (host) => Object.assign(make(host), { view: { yaw, pitch } });
}

/** Pictures and meshes are read before the item is built: building is one step, inside a frame. */
async function generatorOf(item: CatalogItem): Promise<Make | null> {
  if ('bag' in item) return (await import('./bag')).prepareBag(item);
  if ('gaming' in item) {
    const { makeGaming } = await import('./gaming');
    return (host) => makeGaming(host, item);
  }
  if ('joker' in item) {
    const { makeJoker } = await import('./joker');
    return (host) => makeJoker(host, item);
  }
  if ('parted' in item) return (await import('./makeup')).makeupItem(item as unknown as MakeupItem);
  if (item.category === 'gold') return (await import('./coin')).prepareCoin(item);
  const address = `/three-items/${item.id}.json`;
  // Assembled from the tech family's parts, whatever it is: a putter, a trophy bottle.
  if (item.category !== 'tech' && item.category !== 'lego' && ('built' in item || (item as { model?: unknown }).model === 'built')) return (await import('./tech/built')).builtItem(item as unknown as Parameters<(typeof import('./tech/built'))['builtItem']>[0]);
  // Built from the golf kit's pieces, whatever it is: a wallet can be.
  if (item.category === 'golf' || (item as { model?: { kit?: unknown } }).model?.kit) {
    const golf = await import('./golf');
    if ((item as GolfItem).skin) await (await import('./golf/skin')).loadGolfItem(address, item as GolfItem);
    return golf.generatorFor(item as GolfItem);
  }
  if ('goods' in item) return (await import('./goods')).goodsOf(item as unknown as import('./goods').GoodsItem);
  if (item.category === 'tech') return (await import('./tech')).generatorFor(item as TechItem);
  if (item.category === 'lego' && item.kind === 'Accessory') return (await import('./lego/accessories')).accessory(item, address);
  if (item.category === 'lego') return (await import('./lego')).prepareLego(item, address);
  if ('tube' in item) {
    const tubes = await import('./tubes');
    if (item.skin) await tubes.loadTube(address, item);
    return tubes.generatorFor(item);
  }
  if (item.category === 'makeup') return (await import('./cases')).generatorFor(item);
  return (await import('./dressed')).dressed(item as ThreeItem, (await import('.')).generatorFor(item as ThreeItem));
}
