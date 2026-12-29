import * as T from 'three';
import { loopsOf } from '../shape';
import { fillTexture } from '../seen';
import type { Hex } from '../../../../../scripts/three-fit/schema';

// Studio response for enamel, pressed powder and the silvered glass. Colour
// stops are in display space. All highlights move with the viewing angle.
export function finish(colors: Hex | Hex[], shine = .07, grain = 0, height = 1) {
  const stops = Array.isArray(colors) ? colors : [colors];
  const palette = Array.from({ length: 7 }, (_, i) => new T.Color(stops[Math.min(stops.length - 1, i)]!).convertLinearToSRGB());
  return new T.ShaderMaterial({
    uniforms: { palette: { value: palette }, shine: { value: shine }, grain: { value: grain }, height: { value: height } },
    vertexShader: `
   varying vec3 n, point;
   void main(){
    point=position; n=normalMatrix*normal;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
    fragmentShader: `
   varying vec3 n, point;
   uniform vec3 palette[7];
   uniform float shine,grain,height;

   void main(){
    vec3 v=normalize(n);
    float f=clamp(-point.y/height*7.-.5,0.,5.99999);
    int i=int(f);
    vec3 c=mix(palette[i],palette[i+1],fract(f));
    float band=v.x+.22*v.y;
    float lamp=max(0.,1.-abs(band+.37)*5.);
    float rim=1.-abs(v.z);
    float l=1.+.085*v.y-.06*v.x-.23*rim;
    float s=shine*(lamp*lamp+.35*rim*rim);
    if(grain>0.){
     vec2 p=floor(point.xy*760.);
     float a=fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));
     l+=grain*(a-.5);
     s+=grain*.36*max(0.,a-.8);
    }
    gl_FragColor=vec4(clamp(c*l+s,0.,1.),1.);
   }`,
    toneMapped: false
  });
}

// Three reflection bands on the broad facets of a polished pot.
export function polished(stops: [
  number,
  Hex
][][], height: number, span: number, facet: [
  number,
  number,
  number
]) {
  const material = finish('#ffffff', .035);
  const textures = stops.map(down => fillTexture({ down, across: Array.from({ length: 9 }, () => [0, 0, 0]) }));
  Object.assign(material.uniforms, {
    bands: { value: textures }, span: { value: span }, tall: { value: height }, facet: { value: new T.Vector3(...facet) }
  });
  material.fragmentShader = 'uniform sampler2D bands[3]; uniform float span,tall; uniform vec3 facet;\n' + material.fragmentShader.replace('float band=', `
  vec2 strip=vec2(.5,1.-point.y/tall);
  float u=point.x/span;
  // Refraction rises in the centre of a thick glass foot.
  strip.y-=min(.12,1.5*u*u)*smoothstep(.63,.90,strip.y);
  float split=mix(mix(facet.x,facet.y,smoothstep(.18,.52,strip.y)),facet.z,smoothstep(.52,.94,strip.y));
  split*=1.-.18*smoothstep(.68,1.,strip.y);
  float seam=1.-smoothstep(0.,.004,abs(abs(u)-split));
  {
   float lateral=smoothstep(.32,.48,abs(u));
   float fade=smoothstep(.175,.30,abs(u));
   vec3 reflection=mix(texture2D(bands[1],strip).rgb,u<0.?texture2D(bands[0],strip).rgb:texture2D(bands[2],strip).rgb,fade);
   c=sRGBTransferOETF(vec4(reflection,1.)).rgb;
   c*=1.-.067*seam-.23*lateral;
   // Two glass interfaces return narrow glints at grazing angles.
   float side=abs(v.x);
   float glassEdge=smoothstep(.41,.46,abs(u));
   float reflectionBand=.5+.5*cos(52.*side+2.*v.y);
   c=mix(c,vec3(.68,.68,.72)+.10*reflectionBand,glassEdge*.84);
   c+=.13*exp(-pow(abs(abs(u)-.441)*150.,2.));
   c-=.065*exp(-pow(abs(abs(u)-.428)*200.,2.));
   c+=.08*exp(-pow(abs(abs(u)-.464)*170.,2.));
   c-=.11*seam;
   float foot=length(vec2(u*3.9,(strip.y-1.)*10.));
   c+=.15*exp(-pow(abs(foot-1.)*16.,2.))-.105*exp(-pow(abs(foot-.90)*13.,2.));
  }
  float band=`).replace('float l=1.+.085*v.y-.06*v.x-.23*rim;', 'float l=1.-.055*rim;');
  material.addEventListener('dispose', () => textures.forEach(t => t.dispose()));
  return material;
}

// The moving mirror reflects the actual pan layout. Intersect a reflected
// eye ray with the tray plane. No extra scene traversal or render target.
export function mirror(t: import('../../../../../scripts/three-fit/schema-cases').Tray, k: number) {
  if (t.glass) return looking(t, k);
  const mat = new T.MeshStandardMaterial({ color: 0xe6e8ed, metalness: 1, roughness: .075 });
  const windows = t.pans.map(([x, y, w, h]) => new T.Vector4(x * k, y * k, w * k * .5, h * k * .5));
  const cakes = t.pans.map(([, , , , r, c]) => {
    const col = new T.Color(c);
    return new T.Vector4(col.r, col.g, col.b, r * k);
  });
  const deck = new T.Color(t.deck);
  const limits = new T.Vector4(t.w * k * .5, t.h * k * .5, t.r * k, 0);
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { windows: { value: windows }, cakes: { value: cakes }, deck: { value: deck }, limits: { value: limits } });
    shader.vertexShader = 'varying vec3 ray,origin;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
  origin=(modelMatrix*vec4(position,1.)).xyz;
  ray=reflect(origin-cameraPosition,normalize(mat3(modelMatrix)*vec3(0.,0.,1.)));
  #include <begin_vertex>`);
    shader.fragmentShader = `
  varying vec3 ray,origin;
  uniform vec4 windows[${windows.length}],cakes[${windows.length}],limits;
  uniform vec3 deck;
  bool within(vec2 p,vec2 size,float r){
   return length(max(abs(p)-size+r,0.))<=r;
  }
 ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
  if(ray.z<-.0001){
   vec2 q=origin.xy-ray.xy*origin.z/ray.z;
   if(within(q-vec2(0.,limits.y),limits.xy,limits.z)){
    vec3 reflected=deck;
    for(int j=0;j<${windows.length};j++){
     if(within(q-windows[j].xy,windows[j].zw,cakes[j].w))reflected=cakes[j].rgb;
    }
    outgoingLight=mix(outgoingLight,reflected*${t.reflection?.toFixed(3) ?? "1."},.86);
   }
  }
  #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'case-mirror-' + windows.length + '-' + (t.reflection ?? 1);
  return mat;
}

// A looking-glass: silver all over, with the tray before it reflected and running out softly into the silver, so
// the picture never stops at a line. The tray is the finished one of the skin where there is one.
function looking(t: import('../../../../../scripts/three-fit/schema-cases').Tray, k: number) {
  const n = t.pans.length, seen: Record<string, T.IUniform> = {
    windows: { value: t.pans.map(([x, y, w, h]) => new T.Vector4(x * k, y * k, w * k * .5, h * k * .5)) },
    cakes: { value: t.pans.map(([, , , , r, c]) => { const q = new T.Color(c).convertLinearToSRGB(); return new T.Vector4(q.r, q.g, q.b, r * k); }) },
    deck: { value: new T.Color(t.deck).convertLinearToSRGB() }, limits: { value: new T.Vector2(t.w * k * .5, t.h * k * .5) },
    round: { value: Math.min(t.r * k, t.h * k * .5) }, stock: { value: null }, frame: { value: new T.Vector3() },
  };
  const mat = new T.ShaderMaterial({ toneMapped: false, uniforms: seen, vertexShader: `
   varying vec3 ray, origin;
   void main() {
    vec4 p = modelMatrix * vec4(position, 1.);
    origin = p.xyz;
    ray = reflect(p.xyz - cameraPosition, normalize(mat3(modelMatrix) * vec3(0., 0., 1.)));
    gl_Position = projectionMatrix * viewMatrix * p;
   }`, fragmentShader: `
   varying vec3 ray, origin;
   uniform vec4 windows[${n}], cakes[${n}]; uniform vec3 deck, frame; uniform vec2 limits; uniform float round; uniform sampler2D stock;
   float edge(vec2 p, vec2 size, float r) { vec2 q = abs(p) - size + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
   void main() {
    vec3 r = normalize(ray);
    vec3 c = mix(vec3(.66, .68, .71), vec3(.90, .91, .93), smoothstep(-.8, .7, r.y + .5 * r.x));
    if (ray.z < -.0001) {
     vec2 q = origin.xy - ray.xy * origin.z / ray.z;
     float out_ = edge(q - vec2(0., limits.y), limits, round);
     vec3 seen = deck;
     if (frame.x > 0.) {
      // Past its rim the tray's own edge colour carries on until the silver has it.
      vec2 to = q - vec2(0., limits.y);
      if (out_ > -.012) to *= max(0., 1. - (out_ + .012) / max(length(to), .001));
      vec2 at = (to + vec2(0., limits.y) + vec2(frame.x * .5 + frame.z, 0.)) / frame.xy;
      seen = texture2D(stock, vec2(at.x, .5 * clamp(at.y, .004, .996)), 5. * smoothstep(-.012, .05, out_)).rgb;
     } else for (int j = 0; j < ${n}; j++) seen = mix(seen, cakes[j].rgb, 1. - smoothstep(-.002, .002, edge(q - windows[j].xy, windows[j].zw, cakes[j].w)));
     c = mix(c, seen * .97 + .02, .92 * (1. - smoothstep(-.01, limits.y * .7, out_)));
    }
    gl_FragColor = vec4(c, 1.);
   }` });
  mat.userData.seen = mat.uniforms;
  return mat;
}

// The enamel skirt and metallic trim on round compacts.
export function ring(colors: Hex[], center: number, radius: number, width: number) {
  const m = finish(colors, .16);
  m.uniforms.ring = { value: new T.Vector3(center, radius, width) };
  m.fragmentShader = 'uniform vec3 ring;\n' + m.fragmentShader.replace(
    '-point.y/height', '(ring.y-length(point.xy-vec2(0.,ring.x)))/ring.z'
  );
  return m;
}

// A single lacquer pigment. The highlights come from the stage's PMREM.
export function enamel(color: Hex) {
  const pigment = new T.Color(color);
  return new T.MeshPhysicalMaterial({
    color: pigment.clone().multiplyScalar(.155), emissive: pigment.clone().multiplyScalar(.78),
    roughness: .38, metalness: .04, specularIntensity: .075, clearcoat: .032,
    clearcoatRoughness: .29, toneMapped: false
  });
}

// Rasterize only the fitted vector grooves. The resulting height field
// supplies the pressed powder's local surface normal under moving light.
function stamp(path: string, x: number, y: number, w: number, h: number, k: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = 'black';
  ctx.filter = 'blur(1.6px)';
  ctx.beginPath();
  for (const loop of loopsOf(path)) {
    loop.forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo'](512 * ((a * k - x) / w + .5), 512 * (.5 - (b * k - y) / h)));
    ctx.closePath();
  }
  ctx.fill('evenodd');
  return new T.CanvasTexture(canvas);
}

export function pressed(color: Hex, grain: number, x: number, y: number, w: number, h: number, radius: number, path: string | undefined, k: number) {
  const mat = finish(color, .012);
  const height = path && typeof document !== 'undefined' ? stamp(path, x, y, w, h, k) : null;
  if (height) mat.addEventListener('dispose', () => height.dispose());
  Object.assign(mat.uniforms, {
    shape: { value: new T.Vector4(x, y, w / 2, h / 2) }, bevel: { value: radius },
    dust: { value: grain / 60 }, relief: { value: height }
  });
  mat.fragmentShader = `
    uniform vec4 shape;
    uniform float bevel, dust;
    uniform sampler2D relief;
    float noiseAt(vec2 p) {
      vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
      q += dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
  ` + mat.fragmentShader.replace('gl_FragColor=', `
    vec2 local=point.xy-shape.xy;
    vec2 q=abs(local)-shape.zw+bevel;
    float inset=bevel-length(max(q,0.))-min(0.,max(q.x,q.y));
    float size=min(shape.z,shape.w);
    l*=1.-.22*exp(-max(inset,0.)/(.046*size));
    // A shallow compression bevel catches light at the pan edge.
    s+=.058*exp(-abs(inset/size-.035)*42.)*(.6-.4*local.y/shape.w);
    vec2 seed=floor(local*690.);
    float speck=noiseAt(seed);
    float sparkle=smoothstep(.19,.78,dust);
    float glint=noiseAt(seed+vec2(21.,33.));
    l+= (.03+.39*sparkle)*(speck-.5);
    s+= sparkle*smoothstep(.81,1.,speck)*(.047+.54*pow(max(0.,cos(glint*6.28+v.x*12.+v.y*6.)),8.));
    ${height ? `
    vec2 uv=.5+.5*local/shape.zw;
    vec2 d=vec2(.0035,0.);
    vec2 grad=vec2(texture2D(relief,uv+d).r-texture2D(relief,uv-d).r,
                   texture2D(relief,uv+d.yx).r-texture2D(relief,uv-d.yx).r);
    l+=dot(grad,vec2(.19,-.28))-.08*(1.-texture2D(relief,uv).r);
    ` : ''}
    gl_FragColor=`);
  return mat;
}

// Polished alloy under the studio lights and a wide frontal softbox.
// The box follows the viewer like the stage key. All facets share one
// pigment and the reflections depend only on angle.
export function plated(color: Hex) {
  const metal = new T.MeshStandardMaterial({ color, roughness: .23, metalness: .96 });
  metal.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 bounce=reflect(-normalize(vViewPosition),normal);
      float box = smoothstep(.71,.985,bounce.z);
      float strip = exp(-pow(abs(bounce.y-.355)*5.2,2.))*smoothstep(.65,.87,bounce.z);
      float left = smoothstep(.2,.73,-bounce.x);
      float ceiling = smoothstep(.65,.77,normal.y);
      float fill = smoothstep(.35,.7,normal.x);
      outgoingLight=outgoingLight*.007
        +diffuseColor.rgb*(1.24*box+1.32*strip+.56*ceiling+1.95*left+.125*fill);
      #include <opaque_fragment>`);
  };
  return metal;
}
