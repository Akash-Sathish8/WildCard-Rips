/// <reference lib="webworker" />
/**
 * OWNER: art. Builds a bottle's surface maps off the main thread (the distance transform is the
 * only part with real cost). Takes RGBA pixels already scaled to the map's size.
 */
import { buildSurfaceMaps } from './maps';

interface Request {
  id: number;
  rgba: Uint8ClampedArray;
  w: number;
  h: number;
}

self.onmessage = (e: MessageEvent<Request>) => {
  const { id, rgba, w, h } = e.data;
  const maps = buildSurfaceMaps(rgba, w, h);
  (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, maps }, [maps.normals.buffer, maps.regions.buffer]);
};
