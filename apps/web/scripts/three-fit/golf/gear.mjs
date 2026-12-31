/* global document, Image */
// From apps/web: node scripts/three-fit/golf/gear.mjs <cutouts> <catalog.json> [indices...]
// The 56 cutouts in this batch, in filename order. Measurements are in their original pixels.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { contours } from '../lib/trace.mjs';
import { simplify } from '../../../src/art/ar/contour.ts';
import { alphaMask, decode, encodePng, warp } from '../lib/image.mjs';

process.env.PATH += ':' + new URL('.', import.meta.url).pathname;
const [folder, catalog, ...only] = process.argv.slice(2);
const titles=Object.fromEntries(JSON.parse(readFileSync(catalog)).map(({id,title})=>[id,title]));
const ids = readdirSync(folder).filter(x => /^golf-.*\.webp$/.test(x)).sort().map(x => x.slice(0,-5));
if (ids.length !== 56 || !ids[55].includes('t350')) throw Error('Expected 56 golf cutouts');
const target = 'three-items-golf/';
const photo = i => decode(folder + '/' + ids[i] + '.webp');
const guess = value => ({value,confidence:0.6,by:'script'});
function kit(img, pieces, angles = [0,0]) {
  const { w,h } = img;
  return {img,angles,model:{shape:'kit',kit:{camera:{eye:[0,0,50],q:[0,0,0,1],f:50*h,size:[w,h],c:[w/2,h/2]},pieces}}};
}

function bleed(img, rounds=8) {
  const {w,h,d}=img;
  for(let i=0;i<rounds;i++) {
    const src=d.slice();
    for(let j=0;j<w*h;j++) if(src[j*4+3]<128) {
      for(const p of [j-w,j+w,j-1,j+1]) if(src[p*4+3]>=128) {
        d.set(src.subarray(4*p,4*p+4),4*j);
        break;
      }
    }
  }
  return img;
}

function dozen(i, img) {
  const sr=i<34, tm=i===40, dash=i===49;
  const template=sr?'srixon-q-star-tour-6':tm?'taylormade-tp5-stripe':'titleist-pro-v1-2025-enhanced-alignment';
  const spec=JSON.parse(readFileSync(target+'golf-'+template+'-golf-balls.json')).model.dozen;
  const {ball,sleeve,marks}=spec;
  delete ball.ring;
  delete ball.bare;
  ball.at=[-2,4.6,8];
  if(i>=48) ball.number='#bc161c';
  if(sr || i>=48) {
    delete marks[sleeve.foot];
    sleeve.foot=sleeve.top;
    sleeve.footWide=21;
  }
  const base=({31:'#161616',32:'#979798',33:'#c3c2c3',40:'#092745',46:'#111113',48:'#ececee',49:'#c2c2c4'})[i];
  Object.assign(sleeve,{color:base,ink:[32,33,48,49].includes(i)?'#17171a':'#ffffff',trim:sr?'#deae47':tm?'#68b1d4':i===46?'#cc6a1a':'#b51022'});
  // The near fold, far end and top and bottom of each panel.
  const [fold,end,a,b,c,d]=sr?[55,636,4,560,84,524]:tm?[582,3,3,519,43,429]:dash?[68,637,4,482,34,465]:[61,637,4,471,23,454];
  const seam=tm?720:180;
  const skin=warp(img,900,540,(x,y)=>{
    const u=(tm?seam-x:x-seam);
    const f=Math.abs(u)/(u<0?180:720);
    const [xx,top,low]=u<0?[tm?636:4,tm?12:sr?49:16,tm?450:sr?519:img.h-12]:[end,c,d];
    const v=y/540;
    return [fold+(xx-fold)*f,(a+(top-a)*f)*(1-v)+(b+(low-b)*f)*v];
  });
  const yaw=tm?.32:sr?-.33:-.26;
  return {img:bleed(skin),angles:[.025,-yaw],model:{shape:'carton',base,dozen:spec,atlas:[900,540,seam],
    camera:{yaw,width:4/3,depth:1/3},heightCm:guess(14),depthCm:guess(4.67),back:guess(base),inside:guess('Four windowed sleeves')}};
}

function display(i,img) {
  const brid=i<=6, tm=i===41;
  // Restore the missing lower print of the black carton from the matching blue edition.
  if(i===4||i===5) {
    const black=photo(4), blue=photo(6);
    for(let y=0;y<img.h;y++) for(let x=0;x<640;x++) {
      const k=(y*640+x)*4;
      if(i===5 && (x<505 || y>105)) img.d.set(black.d.subarray(k,k+4),k);
      if((y>280&&x>220) || img.d[k+3]<128) {
        const l=blue.d[k]*.58+blue.d[k+1]*.42;
        const value=x>365 && x<530 && y>339 && y<389?18:l;
        img.d.set([value,value+2,value+4,255],k);
      }
    }
  }
  const color=brid?['#a60919','#005731','#21272d','#21272d','#0b2993'][i-2]:tm?'#343437':i===9?'#b48027':i===10?'#242424':'#890a0e';
  const [fold,end,top,bottom,high,low]=brid?[219,637,4,412,61,409]:tm?[591,96,4,442,37,370]:[584,33,4,485,34,449];
  const copy=img.d.slice();
  // Fill behind the loose balls with adjacent carton ink.
  const right=brid?234:tm?136:134;
  for(let y=brid?305:tm?265:373;y<img.h;y++) for(let x=0;x<right;x++) {
    const p=4*(y*640+x), q=4*(y*640+right+3);
    img.d.set(copy.subarray(q,q+4),p);
  }
  const picture=warp(img,900,540,(x,y)=>{
    const u=x<720?x/720:(x-720)/180;
    const v=y/540;
    const f=x<720?(brid?u:1-u):u;
    const [xx,a,b]=x<720?[end,high,low]:[brid?161:637,brid?28:15,brid?390:tm?387:463];
    return [fold+(xx-fold)*f,(top+(a-top)*f)*(1-v)+(bottom+(b-bottom)*f)*v];
  });
  const skin=bleed(warp(picture,900,708,(x,y)=>[x,Math.min(539,y)]));
  const pieces=[{t:'box',size:[1.33,1,.32],color,faces:{pz:[0,0,720,540],px:[720,0,900,540],nx:[720,0,900,540]},rough:.48}];
  const balls=brid?[[65,383,63],[168,382,65]]:tm?[[66,336,65]]:[[65,443,62]];
  for(const [j,[cx,cy,r]] of balls.entries()) {
    const x=brid?-.84+j*.28:-.664, z=brid?.163+j*.163:.318;
    const rect=[j*160,546,j*160+154,700];
    for(let b=0;b<154;b++) for(let a=0;a<154;a++) {
      const k=4*(Math.round(cy+(b-77)*r/77)*640+Math.round(cx+(a-77)*r/77));
      const p=4*((546+b)*900+rect[0]+a);
      const pale=brid?[163,163,172,255]:[225,225,225,255];
      skin.d.set(Math.hypot(a-77,b-77)>75||copy[k+3]<128||(!j&&brid&&a>125)?pale:copy.subarray(k,k+4),p);
    }
    pieces.push({t:'ball',r:.155,at:[x,tm?-.23:-.35,z],color:brid?'#babac4':'#ededed',dimples:336,rough:.37,
      photo:{rect,crop:[450+(x-.155)*708,354+(tm?.075:.195)*708,450+(x+.155)*708,354+(tm?.385:.505)*708]}});
  }
  return kit(skin,pieces,[.025,brid?.25:-.32]);
}

function balls(i,img) {
  if(i===47) {
    const open=[[[.8,.6,.02,-.14],[0,0,1,-.16]]];
    img={w:512,h:512,d:new Uint8Array(512*512*4)};
    return kit(img,[{t:'ball',r:.41,color:'#126bb0'}, {t:'shell',r:.443,inner:.41,open:[[[.56,.82,.05,.09],[0,0,1,-.1]]],color:'#06417c',edge:'#063365'},
      {t:'shell',r:.49,inner:.44,dimples:360,open,color:'#e3e4e8',edge:'#fafafa',photo:{crop:[0,0,512,512],rect:[0,0,512,512]}}]);
  }
  return kit(img,[-1,0,1].map(j=>({t:'ball',r:.49,dimples:336,color:'#f1f4fa',at:[j*.92,0,j?-.4:0],
    photo:{rect:[0,0,295,295],crop:[j*.92*295,0,(1+j*.92)*295,295]}})));
}

const turn = a => [0,0,Math.sin(a/2),Math.cos(a/2)];
const tilt = a => [Math.sin(a/2),0,0,Math.cos(a/2)];
function outline(mask,w,h,tolerance=2) {
  return simplify(contours(mask,w,h).sort((a,b)=>b.length-a.length)[0],tolerance);
}

// Heel centre, shoulder, hosel radius and shaft lean.
const necks={
  11:[347,276,34,0],20:[472,225,36,.04],21:[463,224,35,.04],22:[489,226,39,.048],
  24:[485,145,36,.30],25:[485,145,36,.30],26:[435,166,34,.30],27:[473,172,36,.30],
  34:[479,272,36,0],35:[470,259,34,0],36:[464,266,35,0],
  51:[327,253,30,0],52:[348,277,32,.02],53:[315,248,29,.02],54:[339,267,31,.02],55:[337,248,30,.02]
};

function irons(i,img) {
  const [x,y,r,slope]=necks[i];
  const {w,h}=img, mask=alphaMask(img), scale=.9/(x+r);
  const black=[21,52,54].includes(i), graphite=[24,55].includes(i);
  if(i===21) {
    // The cutout loses the dark toe. Continue the rolled edge up to the sole.
    for(let j=40;j<=165;j++) for(let k=Math.round(.0028*(j-165)**2);k<118;k++){
      const p=j*w+k;
      if(!mask[p]) img.d.set([43,43,46,255],p*4);
      mask[p]=1;
    }
  }
  for(let j=y;j<h;j++)for(let k=Math.floor(x-r*1.25);k<w;k++)mask[j*w+k]=0;
  const points=outline(mask,w,h,3.4);
  const last=Math.max(...points.map(p=>p[1]));
  const right=Math.max(...points.map(p=>p[0]));
  const path=points.flatMap(([u,v])=>[(u-x)*scale,(y-v)*scale]).map(n=>+n.toFixed(4));
  const steel=black?'#363639':'#babcc1', rubber='#19191c';
  const pieces=[];
  for(let n=0;n<6;n++){
    const at=[(n-2.5)*.72,n*.158,-n*.245], q=turn(Math.atan(slope));
    const along=d=>[at[0]+d*Math.sin(Math.atan(slope)),at[1]-d*Math.cos(Math.atan(slope)),at[2]];
    const radius=r*scale;
    pieces.push({t:'plate',path:[path],at,color:steel,deep:.116,r:.022,
      bend:[[-.25,-.027,.015],[.12,-.021,.01],[.34,.057,0],[.65,.082,-.025]],
      faces:{pz:[0,0,right,last],nz:[0,650,w,650+last]},rough:.36});
    const make=(a,pts,color,metal=0)=>pieces.push({t:'lathe',at:along(a),q,pts,color,metal,rough:metal?.27:.64,seg:24});
    const l=5.45+n*.158;
    make(0,[[0,-.35],[radius,-.35],[radius,.03],[radius*.84,.087],[0,.1]],steel,.72);
    make(.35,[[0,-.157],[.045,-.157],[radius*.94,-.025],[radius,0],[0,0]],rubber);
    make(.5,[[0,-l],[.057,-l],[.048,-1.35],[.046,-1.35],[.044,-.45],[.042,-.45],[.046,.01],[0,.01]],graphite||i===52||i===54?'#37373d':'#979ca5',graphite?.22:.82);
    make(.49+l,[[0,-2.37],[.116,-2.37],[.126,-2.34],[.121,-2.29],[.073,-.025],[.075,0],[0,0]],rubber);
    make(2.77+l,[[.12,-.024],[.124,-.024],[.124,0],[.12,0]],"#92969d",.26);
  }
  const skin=warp(bleed(img),w,Math.ceil(last+654),(a,b)=>[a,Math.min(b,639)]);
  // Horizontal score lines and a satin finish on the striking face.
  for(let v=650;v<skin.h;v++)for(let u=0;u<w;u++) {
    const k=(v*w+u)*4;
    const groove=u>w*.23&&u<w*.91&&(v-650)%Math.round(last/15)<3;
    const light=Math.round((black?55:181)+27*Math.sin(u/w*5+v/130)-(groove?83:0));
    skin.d.set([light,light+1,light+3,255],k);
  }
  return kit(skin,pieces,[.055,.06]);
}

function fit(i,img) {
  if(necks[i]) return irons(i,img);
  if((i>=2&&i<=10)||i===41) return display(i,img);
  if([31,32,33,40,46,48,49].includes(i)) return dozen(i,img);
  if(i===43||i===47) return balls(i,img);
}

const browser=await chromium.launch();
const page=await browser.newPage();
try {
  for(const [i,id] of ids.entries()) {
    if(only.length&&!only.includes(String(i))) continue;
    const source=photo(i);
    const fitted=fit(i,source);
    if(!fitted) continue;
    const {img,angles,model}=fitted;
    const file=id+'.skin.webp';
    const data=await page.evaluate(async ([png,index])=>{
      const image=new Image();
      image.src='data:image/png;base64,'+png;
      await image.decode();
      const c=Object.assign(document.createElement('canvas'),{width:image.width,height:image.height});
      const g=c.getContext('2d');
      g.drawImage(image,0,0);
      if(index===47) {
        g.fillStyle='#e4e5e8';
        g.fillRect(0,0,512,512);
        g.translate(120,392);
        g.rotate(.79);
        g.fillStyle='#1b1e29';
        g.font='bold 16px Arial';
        g.textAlign='center';
        g.fillText('PRO V1',0,5);
        for(const x of [-87,36]) g.fillRect(x,-2,51,4);
      }
      if(index===4||index===5) {
        g.textAlign='center';
        g.fillStyle='white';
        g.font='italic bold 14px Arial';
        g.fillText('TOUR B',360,453);
        g.font='italic 900 52px Arial';
        g.fillText('X',360,495);
        if(index===5) {
          g.fillStyle='#b71623';
          g.fillRect(0,28,207,52);
          g.fillStyle='white';
          g.font='italic bold 21px Arial';
          g.fillText('TIGER WOODS',104,61);
        }
      }
      return c.toDataURL('image/webp',.93).split(',')[1];
    },[encodePng(img).toString('base64'),i]);
    const item={v:1,id,title:titles[id],category:'golf',flags:[],view:{box:[0,0,source.w,source.h]},camera:{angles},skin:{file,width:img.w,height:img.h,projection:model.atlas?'unfolded':'front'},model};
    const text=JSON.stringify(item,(_,v)=>typeof v==='number'?+v.toFixed(6):v);
    if(text.length>15000) throw Error(id+' too large');
    writeFileSync(target+file,Buffer.from(data,'base64'));
    writeFileSync(target+id+'.json',text);
  }
} finally {await browser.close();}
