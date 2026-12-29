import * as T from 'three';
import type { LegoItem } from '../../../../../scripts/three-fit/schema-lego';
import type { Item, StageHost } from '../../stage';
import { carton } from './carton';
import { ldraw, unpack } from './ldraw';
import { Swipe } from './swipe';
import { shape } from './shape';
import { built, fetchBuilt } from './mesh';

export { meshes, unpack } from './ldraw';
export type LegoOptions = { opened?: boolean };

async function picture(url:string) {
  const image=new Image();
  image.src=url;
  await image.decode();
  return image;
}

/** Resolve both assets against the fetched JSON's final URL, before Stage.show. */
export async function prepareLego(item: LegoItem, url: string, options: LegoOptions = {}) {
  const address = new URL(url,location.href);
  if (address.origin!==location.origin) throw Error('Expected same-origin item');
  const asset = (file:string) => {
    if (!file.startsWith(item.id+'.') || /[/\\?#]/.test(file)) throw Error('Invalid LEGO asset');
    return new URL(file,address).href;
  };
  const photo = await picture(asset(item.skin.file));
  const packed = item.assembly ? await unpack(item) : null;
  const generated = !packed && item.shape ? await shape(asset(item.shape.file),item.shape,photo) : null;
  const mesh = item.built ? await Promise.all([fetchBuilt(asset(item.built.file)), picture(asset(item.built.skin))]) : null;
  return (host:StageHost) => {
    const set = mesh ? built(host,...mesh) : packed ? ldraw(host,item,{...packed,axles:packed.axles.slice(),placements:packed.placements.map(r=>r.slice())}) : generated;
    // In the collection a set stands built; out of a rip it is in its box (StageHost.opened).
    return reveal(host,item,carton(item,photo),set,{opened:host.opened,...options});
  };
}

export function reveal(host:StageHost,item:LegoItem,box:ReturnType<typeof carton>,set:Item|null,options:LegoOptions): Item {
  const group=new T.Group();
  const [width,height]=[item.box.mm[0]/100,item.box.mm[1]/100];
  const state=new Swipe(!!options.opened && !!set);
  const world=new T.Vector3();
  const falling: {mesh:T.Mesh; origin:T.Vector3; delay:number; lift:T.Vector3}[]=[];
  const root=new T.Group();
  group.add(box.group,root);
  if (set) {
    root.add(set.group);
    root.scale.setScalar(Math.min(width/set.frame.width,height/set.frame.height));
    root.position.y=(height-root.scale.y*set.frame.height)/2;
    root.updateMatrixWorld(true);
    root.traverse(o=>{
      if (!(o instanceof T.Mesh) || o.userData.rides) return;
      const center=new T.Box3().setFromObject(o,!o.geometry.boundingBox).getCenter(new T.Vector3());
      const inverse=o.parent!.matrixWorld.clone().invert();
      const lift=new T.Vector3(0,height*.85,0).applyMatrix4(inverse).sub(new T.Vector3().applyMatrix4(inverse));
      falling.push({mesh:o,origin:o.position.clone(),delay:T.MathUtils.clamp(center.y/height,0,1)*.48,lift});
    });
  }
  function visible(node:T.Group,show:boolean) {
    if (node.visible===show) return;
    node.visible=show;
    // Raycaster tests invisible objects too.
    node.traverse(o=>{ if (o instanceof T.Mesh) o.layers.set(show?0:31); });
  }
  const frame={width:Math.max(width,item.box.mm[2]/100),height};
  function sync() {
    const opened=state.phase==='opened';
    const building=state.phase==='building';
    visible(box.group,!opened&&!building);
    visible(root,opened||building);
    for (const top of (set?.group.userData.tops ?? []) as T.Object3D[]) top.visible=building;
    if (!opened&&!building) {
      world.set(state.offset.x,state.offset.y,0).applyQuaternion(host.camera.quaternion);
      box.group.position.copy(world).multiplyScalar(Math.max(width,height));
    } else {
      const blend=T.MathUtils.smoothstep(state.progress,0,.45);
      const finalHeight=root.scale.y*set!.frame.height;
      root.position.y=(height-finalHeight)*(1-blend)/2;
      frame.height=T.MathUtils.lerp(height,finalHeight,blend);
      frame.width=T.MathUtils.lerp(width,root.scale.x*set!.frame.width,blend);
      for(const {mesh,origin,delay,lift} of falling) {
        const t=T.MathUtils.clamp((state.progress-delay)/.51,0,1);
        const bounce=(t-.74)/.26;
        const y=t<.74 ? 1-(t/.74)**2 : .055*4*bounce*(1-bounce);
        mesh.visible=t>0;
        mesh.position.copy(origin).addScaledVector(lift,y);
      }
      set?.sync();
    }
  }
  sync();
  return {
    name:item.title,group,frame,
    // A first swipe often starts just above a low box.
    get wide() { return state.phase==='closed'||state.phase==='returning' ? box.group : null; },
    grab(hit) {
      if (state.phase==='opened') return set?.grab(hit)??null;
      if (!box.group.getObjectById(hit.object.id)||!state.begin(host.reduced))return null;
      const canvas=host.renderer.domElement;
      const span=Math.max(1,Math.min(canvas.clientWidth,canvas.clientHeight)*.8);
      const start=state.offset.clone();
      return {
        move(_ray,x,y) { state.move(start.x+x/span,start.y-y/span); },
        end(){ state.release(!!set); sync(); host.changed(); },
      };
    },
    step(dt,feel) {
      const phase=state.phase;
      state.step(dt);
      if (phase!==state.phase)host.changed();
      if (state.phase==='opened')set?.step(dt,feel);
    },
    sync, busy:()=>state.busy()||!!set?.busy(), nudge(){}, hint:()=>'', actions:()=>[], act(){},
    state:()=>({...set?.state(),set:item.set,box:state.phase,opened:state.phase==='opened',ready:!!set,progress:state.progress}),
    dispose(){box.dispose();set?.dispose?.();},
  };
}
