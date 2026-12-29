import * as T from 'three';
import { add, block, disc, Kit, Motion, satin } from './kit';
import { housing } from './oblique';
import { Stick } from './pad';
import { inscription } from './detail';
import { loft } from '../shape';

export function handheld(k: Kit) {
  const { fit,group:g } = k;
  const portal=fit.variant==='portal', pro=fit.variant==='switchPro';
  const [w,h,d]=fit.spec!.mm;
  const width=portal || pro?w/h:2.59;
  const black=satin(0x141518), plastic=satin(portal?0xe6e6e9:0x303134);
  const press=(obj:T.Object3D)=>{
    const z=obj.position.z;
    k.joints.push(new Motion(k.host,obj,'Press key',t=>{obj.position.z=z-.008*t;},32,true));
  };
  if(portal) {
    add(g,housing(1.44,.912,.092,.048,.012),black,0,.519,-.042);
    add(g,block(1.307,.794,.007,.016),satin(0x1c294e),0,.519,.005);
    add(g,housing(1.795,.34,.15,.112,.048),plastic,0,.691,-.157);
  } else if(pro) {
    add(g,housing(1.226,.635,.352,.257,.111),satin(0x36383a),0,.65,-.179);
    add(g,housing(.879,.316,.227,.123,.055),black,0,.504,-.148);
    add(g,block(.11,.054,.009,.024),black,0,.967,-.19).rotation.x=-Math.PI/2;
  } else {
    // The rails overlap behind the phone and remain captive when extended.
    add(g,housing(1.91,.419,.091,.057,.021),black,0,.509,-.123);
    add(g,housing(1.39,.375,.026,.05,.01),satin(0x25262a),0,.51,-.175);
    if (typeof document !== 'undefined') {
      const label=inscription(k,g,'BACKBONE','#68686a',.342,.062);
      label.rotation.y=Math.PI;
      label.position.set(0,.51,-.189);
    }
    add(g,housing(1.69,.815,.096,.135,.013),satin(0xa8a6a1,.55),0,.587,-.034);
    add(g,block(1.654,.792,.012,.124),black,0,.587,.015);
  }
  for(const side of [-1,1]) {
    const body=new T.Group();
    const rail = new T.Group();
    g.add(rail);
    rail.add(body);
    body.scale.x=side;
    // Centre and section radii vary along the grips. The lower end
    // rolls back behind the bridge, especially on the Portal.
    const grip=portal?
      [[0,1.005,.014,.029],[.032,1,.071,.097],[.123,.993,.117,.149],[.29,.961,.159,.173],[.51,.914,.187,.182],[.71,.887,.221,.19],[.89,.882,.179,.135],[.947,.875,.136,.078],[.959,.887,.099,.05]]:
      pro?[[0,.568,.019,.062],[.018,.57,.084,.116],[.072,.562,.134,.155],[.159,.554,.158,.184],[.382,.51,.178,.218],[.61,.449,.197,.204],[.79,.411,.196,.166],[.926,.389,.132,.099]]:
      [[0,1.073,.025,.039],[.023,1.07,.127,.095],[.081,1.069,.202,.121],[.19,1.067,.225,.132],[.422,1.06,.224,.123],[.748,1.035,.21,.101],[.886,1.028,.184,.089],[.932,1.004,.168,.07],[.964,.988,.134,.056]];
    const rows=grip.map(([y,x,a,b])=>({y:y!,c:x!,a:a!,b:b!,rx:a!*.74,rz:b!*.92}));
    const geometry=loft(rows,{foot:0,top:1});
    const p=geometry.attributes.position!;
    for(let i=0;i<p.count;i++){
      const y=p.getY(i);
      p.setZ(i,p.getZ(i)-(portal || pro?.177:.093)-(portal?.24:pro?.144:.057)*(1-T.MathUtils.smoothstep(y,.08,.53)));
    }
    geometry.computeVertexNormals();
    add(body,geometry,plastic);
    const sx=portal?.882:pro?.392:1.03;
    const shoulder=add(body,housing(portal?.252:.229,.092,.139,.043,.021),black,sx,.933,-.172);
    k.joints.push(new Motion(k.host,shoulder,'Squeeze trigger',t=>{shoulder.rotation.x=.31*t;shoulder.position.y=.933-.032*t;},25,true));
    if(!portal && !pro) {
      const bumper = add(body,housing(.277,.055,.111,.025,.014),black,1.026,.937,-.056);
      k.joints.push(new Motion(k.host,bumper,'Press bumper',t=>{bumper.position.y=.937-.011*t;},30,true));
    }
    const rx=portal?.746:pro?side<0?.402:.225:side<0?1.073:1.029;
    const ry=portal?.612:pro?side<0?.695:.503:side<0?.744:.44;
    const pivot=new T.Group(), lever=new T.Group();
    rail.add(pivot);
    pivot.add(lever);
    pivot.position.set(side*rx,ry,.021);
    const r=portal?.058:pro?.091:.071;
    disc(pivot,r*1.36,.077,0x121319,0,0,-.022);
    disc(lever,r*.62,.08,0x1a1b20,0,0,.048);
    disc(lever,r,.041,0x222326,0,0,.088);
    add(lever,new T.TorusGeometry(r*.864,r*.121,10,36),black,0,0,.109);
    k.joints.push(new Stick(k.host,pivot,lever));
    const bx=portal?.916:pro?side>0?.412:.217:1.035;
    const by=portal?.765:pro?side>0?.708:.499:side>0?.745:.444;
    if (!pro && !portal) {
      // Bottom USB-C and headset openings. The bumper sits immediately
      // above a separate rear trigger. Let the left clamp spring back.
      const port=add(body,block(side>0?.094:.045,.043,.016,.021),black,1.073,.008,-.147);
      port.rotation.x=Math.PI/2;
      add(body,housing(.326,.644,.108,.134,.044),plastic,1.061,.486,-.165);

      add(body,housing(.098,.767,.116,.033,.021),black,.867,.57,-.076);
      add(body,block(.193,.34,.065,.042),black,.818,.51,-.135);

    }
    if(side<0 && !portal) {
      const pad=new T.Group();
      body.add(pad);pad.position.set(bx,by,pro?.05:.032);
      for(const angle of [0,Math.PI/2])add(pad,block(.218,.078,.08,.032),black).rotation.z=angle;
      const rocker = new T.Group();
      body.add(rocker);
      rocker.position.copy(pad.position);
      pad.position.set(0,0,0);
      rocker.add(pad);
      k.joints.push(new Stick(k.host,rocker,pad,.109));
    } else for(let j=0;j<4;j++){
      const t=j*Math.PI/2, dist=portal?.078:pro?.105:.089;
      const x=bx+dist*Math.cos(t), y=by+dist*Math.sin(t);
      disc(body,portal?.043:pro?.059:.049,.093,0x101115,x,y,-.021);
      press(disc(body,portal?.039:pro?.053:.044,.077,portal?0xdbdce3:0x212226,x,y,.023));
    }
    if(pro || portal) {
      press(disc(body,pro?.048:.026,.039,pro?0x18191b:0xe5e5e7,pro?.171:.787,pro?.816:.873,.016));
      if(pro)press(disc(body,.047,.039,0x121315,.139,.669,.015));
    } else {
      for(const i of [0,1]) {
        const x=.962+i*.139, y=.253-i*.054;
        disc(body,.047,.091,0x141415,x,y,-.042);
        press(disc(body,.043,.059,side===1 && !i?0xf4824c:0x1a1b1e,x,y,.003));
      }
    }
    if(!portal && !pro && side<0) k.joints.push(new Motion(k.host,rail,'Stretch clamp',t=>{rail.position.x=-.078*t;},18,true));
  }
  if(pro || portal) {
    const size=new T.Box3().setFromObject(g,true).getSize(new T.Vector3());
    g.scale.set(width/size.x,1/size.y,d/h/size.z);
  } else {
    const size=new T.Box3().setFromObject(g,true).getSize(new T.Vector3());
    g.scale.z=d/h/size.z;
  }
  return k.item(.98);
}
