import type { Item, StageHost } from '../../../stage';
import { Maker, photoLens, printPhoto, settle, type Fitted, type Form, type Shot } from './core';
import { desktop } from './desktop';
import { eyewear } from './eyewear';
import { diver } from './diver';
import { gamepad } from './gamepad';
import { golfwatch } from './golfwatch';
import { handheld } from './handheld';
import { gospeaker } from './gospeaker';
import { budcase } from './budcase';
import { cans } from './cans';
import { reelmat } from './mats';
import { orb } from './orb';
import { hitnet } from './hitnet';
import { puttmat } from './puttmat';
import { tablet } from './tablet';
import { firetv } from './firetv';
import { putter } from './putter';
import { party, standcam } from './standcam';
import { headset } from './headset';
import { popcase } from './popcase';
import { power } from './power';
import { trophy } from './trophy';
import { camera } from './camera';
import { rectwatch } from './rectwatch';
import { clipspeaker } from './clipspeaker';
import { minicam } from './minicam';
import { golfcan } from './golfcan';
import { headphones } from './headphones';
import { rangefinder } from './rangefinder';
import { divot } from './divot';
import { carrybag } from './carrybag';
import { clockball, pillbox } from './speakers';
import { mouse, stepmat, twinpad } from './facing';

export interface Built { kind: string; size?: number; form: Form; shot: Shot; look?: Record<string, string> }
const makers: Record<string, (k: Maker, look: Record<string, string>) => void> = { desktop, eyewear, headset, diver, power, popcase, trophy, golfwatch, gamepad, handheld, firetv, putter, camera, tablet, standcam, party, gospeaker, budcase, cans, reelmat, orb, minicam, rectwatch, clipspeaker, puttmat, hitnet, golfcan, headphones, rangefinder, divot, carrybag, clockball, pillbox, mouse, stepmat, twinpad };
/** Whether there is code to build this kind. */
export const knownKind = (kind: string) => Object.hasOwn(makers, kind);
export function assemble(k: Maker, spec: Built) {
  makers[spec.kind]!(k, spec.look ?? {});
  k.joints.forEach((j) => j.pose(0));
  settle(k.group, spec.form, spec.shot);
  return k;
}

async function loadSkin(fit: Fitted) {
  const image = new Image(), { file, width, height } = fit.skin!;
  if (file !== fit.id + '.skin.webp') throw Error('Unexpected skin name');
  image.src = new URL(file, new URL('/three-items/' + fit.id + '.json', location.href)).href;
  await image.decode();
  if (image.width !== width || image.height !== height) throw Error('Wrong skin size');
  return image;
}

/** Parts first; then the photo's print on what its camera sees. */
export async function builtItem(fit: Fitted): Promise<(host: StageHost) => Item> {
  const image = fit.skin ? await loadSkin(fit) : null;
  return (host) => {
    const spec = fit.built as Built, wrap = spec.look?.wrap === 'yes', maker = new Maker(host, fit, spec.form);
    if (image && wrap) maker.sheet = image;
    const k = assemble(maker, spec);
    // Parts that hide each other take their own pictures, side by side in one file (userData.layer counts them).
    const layers = Number(spec.look?.layers ?? 0);
    if (image && layers) k.group.children.forEach((part) => {
      if (part.userData.layer === undefined) return;
      const own = Object.assign(document.createElement('canvas'), { width: image.width / layers, height: image.height });
      own.getContext('2d')!.drawImage(image, -part.userData.layer * own.width, 0);
      printPhoto(part, own, photoLens(spec.shot), k.textures);
    });
    else if (image && !wrap) printPhoto(k.group, image, photoLens(spec.shot), k.textures, spec.look?.twin === 'yes');
    return k.item(spec.shot, spec.size);
  };
}
