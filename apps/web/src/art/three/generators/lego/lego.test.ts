import { afterEach, describe, expect, it, vi } from 'vitest';
import { gzipSync } from 'node:zlib';
import * as T from 'three';
import type { Feel, StageHost } from '../../stage';
import type { LegoItem } from '../../../../../scripts/three-fit/schema-lego';
import { Swipe } from './swipe';
import { carton } from './carton';
import { prepareLego, reveal } from './index';
import { ldraw, unpack } from './ldraw';

/** Four studless bricks and a wheel, made up: tests lean on no real set. Packed the way ldraw.ts reads it. */
function madeUp(): string {
  const bytes:number[]=[];
  const put=(v:number)=>{
    let n=((v<<1)^(v>>31))>>>0;
    for(;n>127;n>>>=7)bytes.push(n&127|128);
    bytes.push(n);
  };
  const at=(colour:number,x:number,y:number,group=0)=>[0,colour,1,0,0,x,0,1,0,y,0,0,1,0,group];
  const head=[...new TextEncoder().encode(JSON.stringify({
    palette:['#c91a09','#f2cd37'],axles:[[0,0,40]],
    placements:[at(0,0,0),at(1,0,40),at(0,0,80),at(1,0,120),at(1,0,0,1)],
  }))];
  put(head.length);
  bytes.push(...head);
  const corners=[-1,1].flatMap(x=>[-1,1].flatMap(y=>[-1,1].map(z=>[x*80,y*80,z*80])));
  put(corners.length*3);
  corners.flat().forEach((v,i,all)=>put(v-(all[i-3]??0)));
  const faces=[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]].flatMap(([a,b,c,d])=>[[a,b,c],[a,c,d]] as number[][]);
  put(faces.length*4);
  let last=0;
  for(const face of faces){
    for(const v of face){ put(v-last); last=v; }
    put(-1);
  }
  return gzipSync(Uint8Array.from(bytes)).toString('base64');
}
const item:LegoItem={
  v:1,category:'lego',id:'lego-made-up',title:'LEGO Made Up',set:1,kind:'Test',angles:[.4,.2],guesses:[],credits:[],
  assembly:madeUp(),box:{mm:[200,150,60],pieces:5,age:'9+'},
  skin:{file:'lego-made-up.skin.webp',placement:'carton front',projection:'front orthographic'},
};
const photo={width:640,height:480} as HTMLImageElement;
const ray=new T.Ray();
const tick=1/120;
afterEach(()=>vi.unstubAllGlobals());
describe('sealed carton',()=>{
  it('keeps the carton for taps, pulls down, short pulls and unavailable assemblies',()=>{
    for(const [dx,dy,available] of [[0,0,1],[0,-1,1],[.28,0,1],[1,0,0]] as const){
      const state=new Swipe(false);
      state.begin(false);
      state.move(dx,dy);
      for(let i=0;i<20;i++)state.step(tick);
      state.release(!!available);
      for(let i=0;i<120;i++)state.step(tick);
      expect(state.phase).toBe('closed');
      expect(state.busy()).toBe(false);
      expect(state.offset.length()).toBe(0);
    }
  });
  it('accepts either horizontal direction and upward releases, with a weighted follow and settle',()=>{
    for(const [dx,dy] of [[1,0],[-1,0],[0,1]] as const){
      const state=new Swipe(false);
      state.begin(false);
      state.move(dx,dy);
      state.step(tick);
      expect(state.offset.length()).toBeLessThan(.2);
      state.release(true);
      for(let i=0;i<65;i++)state.step(tick);
      expect(state.phase).toBe('building');
      expect(state.progress).toBeGreaterThan(0);
      for(let i=0;i<84;i++)state.step(tick);
      expect(state.phase).toBe('opened');
      expect(state.busy()).toBe(false);
    }
  });
  it('swaps immediately for reduced motion and respects collection entry',()=>{
    const state=new Swipe(false);
    state.begin(true);
    state.move(.3,0);
    state.step(tick);
    expect(state.offset.length()).toBe(0);
    state.release(true);
    expect(state.phase).toBe('opened');
    expect(new Swipe(true).phase).toBe('opened');
  });
  it('fits physical dimensions and exposes only the visible group to picking',async()=>{
    vi.stubGlobal('document',{createElement:()=>({getContext:()=>({measureText:()=>({width:100}),fillText(){},fillRect(){},drawImage(){}})})});
    const host={changed(){},camera:new T.PerspectiveCamera(),renderer:{domElement:{clientWidth:390,clientHeight:700}}} as unknown as StageHost;
    const set=ldraw(host,item,await unpack(item));
    const box=carton(item,photo);
    const size=new T.Box3().setFromObject(box.group,true).getSize(new T.Vector3());
    size.toArray().forEach((n,i)=>expect(Math.abs(n*100-item.box.mm[i]!)).toBeLessThan(1));
    const model=reveal(host,item,box,set,{});
    const layer=new T.Layers();
    const visible=(node:T.Group)=>node.traverse(o=>{if(o instanceof T.Mesh)expect(o.layers.test(layer)).toBe(node===box.group?!model.state().opened:model.state().opened);});
    visible(box.group);
    visible(set.group);
    expect(model.grab({object:new T.Group(),distance:0,point:new T.Vector3()})).toBeNull();
    const hand=model.grab({object:box.group.children[0]} as T.Intersection)!;
    hand.move!(ray,0,-140);
    hand.end!(false);
    for(let i=0;i<160;i++){model.step(tick,{} as Feel);model.sync();}
    expect(model.state().opened).toBe(true);
    expect(model.busy()).toBe(false);
    visible(box.group);
    visible(set.group);
    model.dispose?.();
    model.group.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose();}});
  });
  it('is in its box out of a rip and built in the collection, as the page says',async()=>{
    vi.stubGlobal('document',{createElement:()=>({getContext:()=>({measureText:()=>({width:100}),fillText(){},fillRect(){},drawImage(){}})})});
    vi.stubGlobal('location',new URL('https://wildcard.example/'));
    vi.stubGlobal('Image',class{width=640;height=480;src='';decode(){return Promise.resolve();}});
    const make=await prepareLego(item,`/three-items/${item.id}.json`);
    for(const opened of [false,true]){
      const model=make({opened,changed(){},camera:new T.PerspectiveCamera(),renderer:{domElement:{}}} as unknown as StageHost);
      expect(model.state()).toMatchObject({opened,ready:true});
      model.dispose?.();
    }
  });
});
