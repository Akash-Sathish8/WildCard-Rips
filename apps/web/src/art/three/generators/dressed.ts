/**
 * OWNER: art. What goes over a bottle or a wallet once its generator has built it: the picture on its
 * front, a sculpted cap or body, ornaments. The app (catalog.ts) and the scorers (batch.ts) both come
 * through here, so what is scored is what is shown. A new layer is one line here and nothing in those two.
 */
import type { ThreeItem } from '../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../stage';
import type { Leaved } from './leaves';
import type { MeshItem } from './mesh';
import type { OpenedItem } from './opened';

type Make = (host: StageHost) => Item;

export async function dressed(item: ThreeItem, make: Make | null): Promise<Make | null> {
  // A bottle cut from its own measures.
  if ('chisel' in item) return (await import('./chiselled')).chiselledOf(item as Parameters<(typeof import('./chiselled'))['chiselledOf']>[0]);
  // A folding wallet drawn leaf by leaf is built whole, not laid over another.
  if ('leaves' in item) return (await import('./leaves')).leavesOf(item as unknown as Leaved);
  if ('opened' in item) return (await import('./opened')).openedOf(item as unknown as OpenedItem);
  const { skin, mesh, ornaments, drop } = item as { skin?: unknown; mesh?: { file?: string; bin?: string }; ornaments?: unknown; drop?: unknown };
  if (mesh?.bin) await (await import('./mesh')).loadParts(item as MeshItem);
  if (skin) make = await (await import('./skin')).withSkin(item, make);
  // `mesh.file` is a part to lay over the generator's; `mesh.parts` is a whole item of its own (index.ts).
  if (mesh?.file) make = await (await import('./capMesh')).withMesh(item, make);
  if (ornaments || drop) make = await (await import('./ornaments')).withOrnaments(item, make);
  return make;
}
