import * as THREE from 'three';
import type { TubeItem } from '../../../../../scripts/three-fit/schema-tubes';
import type { Item, StageHost } from '../../stage';

/** A set shares the turntable, with a separate touch target and spring
 * for every piece. Stand the pieces on one baseline at their relative sizes. */
export function kit(host: StageHost, data: TubeItem, build: (host: StageHost, model: TubeItem) => Item): Item {
  const group = new THREE.Group();
  const height = THREE.MathUtils.clamp(data.heightCm, 7, 16) / 10;
  let width = 0;
  const models = data.pieces!.map(({ x, scale, model }) => {
    const part = build(host, model);
    const s = height * scale / part.frame.height;
    part.group.scale.setScalar(s);
    part.group.position.x = height * x / 4000;
    width = Math.max(width, Math.abs(part.group.position.x) * 2 + s * part.frame.width);
    group.add(part.group);
    return part;
  });
  return {
    name: 'set', group, frame: { height, width },
    step(dt, feel) { for (const m of models) m.step(dt, feel); },
    sync() {
      for (const m of models) {
        m.sync();
        // A withdrawn cap passes in front of its neighbour.
        if (!m.state().twist && !m.group.getObjectByName('balm')) {
          const cap = m.group.getObjectByName('cap')?.parent;
          if (cap) cap.position.z = m.frame.width * THREE.MathUtils.smoothstep(Number(m.state().open), .48, .7);
        }
      }
    },
    room: () => Math.min(...models.map(m => m.room?.() ?? 1)),
    busy: () => models.some(m => m.busy()),
    grab: hit => models.find(m => m.group.getObjectById(hit.object.id))?.grab(hit) ?? null,
    nudge() {}, hint: () => models[0]!.hint(), actions: () => [], act() {},
    state: () => ({ pieces: models.map(m => m.state()) }),
    dispose() { for (const m of models) m.dispose?.(); },
  };
}
