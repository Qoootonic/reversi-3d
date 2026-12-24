import * as THREE from 'three';
import { GLASS_POS } from './dims.js';
import { goldMaterial } from './assets.js';

/**
 * ウイスキーグラス。ガラス・酒・氷の境目ごとに光線を屈折させて描く専用シェーダー。
 * 映り込みと透けて見える景色には、グラスの位置から撮った実際の部屋（キューブマップ）を使う。
 */
const FRAG = /* glsl */`
precision highp float;
uniform samplerCube uEnv; uniform vec3 uCam; uniform float uTime, uPixel; uniform mat3 uIce[3]; uniform vec3 uIceP[3];
varying vec3 vP;
const float H = 2.05, LV = .98, BASE = .30;
const vec3 AMBER = vec3(.42, 1.45, 4.2);

float rOut(float y){ return .90 + .055*y; }
float sdOuter(vec3 p){
  float r = length(p.xz), a = atan(p.z,p.x);
  // 下半分に縦のカット面
  float s = 6.28318/14.; float f = (mod(a,s)-.5*s);
  float k = 1.-smoothstep(1.02,1.16,p.y);
  float rr = mix(r, r*cos(f)*1.022, k);
  vec2 d = vec2(rr-rOut(p.y), abs(p.y-H*.5)-H*.5) + .05;
  return (min(max(d.x,d.y),0.)+length(max(d,0.))-.05)*.93;
}
float sdCav(vec3 p){
  float r = length(p.xz);
  vec2 d = vec2(r-(rOut(p.y)-.075), BASE-p.y) + .12;
  return (min(max(d.x,d.y),0.)+length(max(d,0.))-.12)*.97;
}
float hash(vec3 p){ return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5); }
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float sdIce(vec3 p){
  float m = 9.;
  for(int i=0;i<3;i++){
    vec3 q = uIce[i]*(p-uIceP[i]);
    vec3 b = abs(q)-(i==0?vec3(.35,.33,.34):i==1?vec3(.30,.31,.33):vec3(.29,.27,.31))+.09;
    float d = length(max(b,0.))+min(max(b.x,max(b.y,b.z)),0.)-.09;
    d += .016*sin(q.x*9.+q.y*5.)*sin(q.z*8.+q.y*4.);
    m = min(m,d);
  }
  return m*.92;
}
float level(vec3 p){ return p.y-LV-.004*sin(p.x*7.+uTime*.7)*sin(p.z*6.-uTime*.5); }

// 媒質：0空気 1ガラス 2酒 3氷   d：最寄りの境目までの距離   w：その境目の種類
int medium(vec3 p, out float d, out int w){
  float o = sdOuter(p);
  d = abs(o); w = 0;
  if(o>0.) return 0;
  float c = sdCav(p);
  if(abs(c)<d){ d=abs(c); w=1; }
  if(c>0.) return 1;
  float ic = sdIce(p), l = level(p);
  if(abs(ic)<d){ d=abs(ic); w=2; }
  if(ic<0.) return 3;
  if(abs(l)<d){ d=abs(l); w=3; }
  return l<0. ? 2 : 0;
}
float sdf(vec3 p,int w){ return w==0?sdOuter(p):w==1?sdCav(p):w==2?sdIce(p):level(p); }
vec3 grad(vec3 p,int w){
  const vec2 e = vec2(1.,-1.)*.0015;
  return normalize(e.xyy*sdf(p+e.xyy,w)+e.yyx*sdf(p+e.yyx,w)+e.yxy*sdf(p+e.yxy,w)+e.xxx*sdf(p+e.xxx,w));
}
float ior(int m){ return m==0?1.:m==1?1.5:m==2?1.36:1.31; }
vec3 env(vec3 p, vec3 d){
  if(d.y<-.02){ // 近いテーブルは位置のずれを補正して見る
    float t = (-${GLASS_POS[1].toFixed(2)}-p.y)/d.y; vec3 h = p+d*max(t,0.);
    if(length(h.xz)<1.2) return vec3(.016,.009,.006);
    d = normalize(h-vec3(0.,1.2,0.));
  }
  return min(textureCube(uEnv, d).rgb, vec3(24.))*1.35 + vec3(.050,.030,.016)*smoothstep(-.1,.9,d.y);
}
void main(){
  vec3 rd = normalize(vP-uCam), p = vP, T = vec3(1.), col = vec3(0.);
  float d; int w; int m = medium(p,d,w);
  float near = 1e3; bool hit = false; int bounces = 0; float path = 0.;
  for(int i=0;i<130;i++){
    float st = max(d,.0035);
    vec3 q = p+rd*st; path += st;
    if(!hit) near = min(near,d);
    float d2; int w2; int m2 = medium(q,d2,w2);
    if(m==2){ T *= exp(-AMBER*st); col += T*vec3(1.,.42,.09)*.13*st; }
    if(m==3){ float c = smoothstep(.45,.95,vn(q*7.)+.35*vn(q*21.)); float k = 1.-exp(-c*1.5*st);
      col += T*k*vec3(.62,.50,.38)*.55; T *= 1.-k; }
    if(m==1) T *= exp(-vec3(.10,.05,.07)*st);
    if(m2!=m){
      hit = true;
      int s = d<d2 ? w : w2;
      vec3 n = grad(q,s); if(dot(n,rd)>0.) n=-n;
      float a = ior(m), b = ior(m2), eta = a/b, c = -dot(n,rd);
      float r0 = (a-b)/(a+b); r0*=r0;
      float F = r0+(1.-r0)*pow(1.-c,5.);
      vec3 rr = refract(rd,n,eta);
      if(dot(rr,rr)<.01){ rd = reflect(rd,n); p += rd*.006; m = medium(p,d,w); }
      else {
        if(bounces<3){ // 照明そのものの鋭いきらめき
          float g = max(dot(reflect(rd,n), normalize(vec3(-.52,.80,-.30))),0.);
          col += T*(F+.02)*vec3(1.,.84,.62)*(pow(g,900.)*160.+pow(g,60.)*2.2);
        }
        if(bounces==0 && q.y>H-.09){ // 飲み口の縁が拾う、柔らかな明かり
          float up = max(n.y,0.); float side = .55+.45*dot(normalize(q.xz), normalize(vec2(-.6,-.5)));
          col += vec3(1.,.80,.56)*(.05+.34*up*up*side); T *= mix(1.,1.6,up);
        }
        if(bounces<4) col += T*F*env(q, m==0||m2==0 ? reflect(rd,n) : rr);
        T *= 1.-F; rd = rr; p = q+rd*.004; m = medium(p,d,w);
      }
      if(++bounces>10) break;
    } else { p=q; m=m2; d=d2; w=w2; }
    if(m==0 && d>.02 && (p.y>H+.05 || p.y<-.02 || length(p.xz)>1.10) && dot(p.xz,rd.xz)+p.y*rd.y*.0>0.) break;
    if(path>9.) break;
  }
  float cover = hit ? 1. : 1.-smoothstep(0., uPixel, near);
  if(cover<.01) discard;
  if(!hit){ gl_FragColor = vec4(.13,.09,.06, cover*.7); return; }
  col += T*env(p,rd);
  gl_FragColor = vec4(col, cover);
}`;

const SIZE = 0.9;

export function createGlass() {
  const group = new THREE.Group();
  group.position.set(GLASS_POS[0], GLASS_POS[1], GLASS_POS[2]);
  group.scale.setScalar(SIZE);

  const target = new THREE.WebGLCubeRenderTarget(384, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cube = new THREE.CubeCamera(0.3, 120, target);
  cube.position.set(GLASS_POS[0], GLASS_POS[1] + 1.1, GLASS_POS[2]);

  const uniforms = {
    uEnv: { value: target.texture }, uCam: { value: new THREE.Vector3() },
    uTime: { value: 0 }, uPixel: { value: 0.01 },
    uIce: { value: [new THREE.Matrix3(), new THREE.Matrix3(), new THREE.Matrix3()] },
    uIceP: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
  };
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(1.06, 0.95, 2.09, 48).translate(0, 1.025, 0),
    new THREE.ShaderMaterial({
      uniforms, transparent: true, fragmentShader: FRAG,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    }),
  );
  glass.renderOrder = 3;
  group.add(glass);

  // 革のコースター
  const coaster = new THREE.Mesh(
    new THREE.CylinderGeometry(1.24, 1.27, 0.07, 64).translate(0, -0.035, 0),
    new THREE.MeshPhysicalMaterial({ color: 0x120a07, roughness: 0.65, clearcoat: 0.2, clearcoatRoughness: 0.5 }),
  );
  coaster.receiveShadow = true;
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.135, 1.155, 72).rotateX(-Math.PI / 2).translate(0, 0.003, 0), goldMaterial());
  group.add(coaster, ring);

  const e = new THREE.Euler();
  const m4 = new THREE.Matrix4();
  const pose = [
    { p: [-0.28, 0.94, 0.16], r: [0.35, 0.5, 0.25] },
    { p: [0.36, 0.80, -0.20], r: [-0.4, 1.2, 0.5] },
    { p: [0.10, 0.62, 0.42], r: [0.9, 0.2, -0.5] },
  ];
  function update(time, camera, height) {
    uniforms.uTime.value = time;
    uniforms.uCam.value.copy(camera.position).sub(group.position).divideScalar(SIZE);
    const dist = uniforms.uCam.value.length();
    uniforms.uPixel.value = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / height * 1.5;
    pose.forEach(({ p, r }, i) => {
      // 氷がごくゆっくり揺れ、反射の位置が動いてきらめく
      const t = time * 0.35 + i * 2.1;
      e.set(r[0] + 0.05 * Math.sin(t), r[1] + 0.07 * Math.sin(t * 0.7), r[2] + 0.05 * Math.cos(t * 0.9));
      m4.makeRotationFromEuler(e).invert();
      uniforms.uIce.value[i].setFromMatrix4(m4);
      uniforms.uIceP.value[i].set(p[0], p[1] + 0.012 * Math.sin(t * 1.3), p[2]);
    });
  }
  return { group, glass, cube, update };
}
