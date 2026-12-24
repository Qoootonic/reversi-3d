import * as THREE from 'three';
import { GLASS_POS, OUTER, RAIL_HALF_L, RAIL_HALF_W, RAIL_Z } from './dims.js';

function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 映り込み用の環境。頭上の照明・棚の明かりなど、実際には画面に映らない光源を置く */
export function createEnvironment(renderer) {
  const scene = new THREE.Scene();
  const box = (color, power, w, h, pos, target = [0, 0, 0]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide,
    }));
    m.position.set(...pos);
    m.lookAt(...target);
    scene.add(m);
  };
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 d; void main(){ float y = normalize(d).y;
      vec3 c = mix(vec3(.016,.010,.007), vec3(.006,.005,.005), smoothstep(-.1,.8,y));
      c += vec3(.05,.027,.012) * exp(-pow((y-.12)/.16,2.));
      gl_FragColor = vec4(c,1.); }`,
  })));
  box(0xffe6c8, 20, 4.6, 2.0, [-2.5, 16, -8.5]);
  box(0xffd9b0, 1.5, 9, 5, [-7, 25, -23]); // 平らな石の面に流れる、ほのかなつや
  box(0xffd0a0, 0.7, 12, 7, [9, 24, -25]);
  box(0xffc48a, 2.2, 16, 1.2, [2, 13, -26]);
  box(0xffb06a, 2.6, 3, 3, [-17, 15, -16]);
  box(0xffb06a, 2.4, 2.5, 2.5, [18, 12, -18]);
  box(0xffd0a0, 1.1, 5, 9, [24, 8, 4]);
  box(0xffc48c, .8, 5, 8, [-26, 7, 8]);
  box(0xc8d8ff, 0.4, 16, 5, [0, 12, 30]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0.012, 0.1, 100).texture;
  pmrem.dispose();
  return env;
}

/** ぼかしたバーの明かり。奥行きのある位置に丸ぼけを置くので、カメラを回すと自然にずれる */
export function createBackdrop() {
  const group = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 d;
      float g(float x, float c, float w){ x = (x-c)/w; return exp(-x*x); }
      void main(){ vec3 n = normalize(d); float y = n.y; float a = atan(n.x, -n.z);
        vec3 c = vec3(.0075,.0048,.0036);
        // 奥の棚と壁にぼんやり回る明かり
        float shelf = g(y,-.02,.07) + .75*g(y,.13,.05) + .55*g(y,.27,.05);
        c += vec3(.105,.046,.015) * shelf * (.45+.55*g(a,.15,.75)) * (.7+.3*sin(a*9.+1.)*sin(a*4.));
        c += vec3(.095,.040,.014) * g(y,-.38,.20) * (.55+.45*sin(a*3.+.6));
        c += vec3(.015,.020,.026) * g(a,-1.15,.4) * g(y,.1,.35);
        gl_FragColor = vec4(c, 1.); }`,
  }));
  dome.renderOrder = -10;
  group.add(dome);

  const r = rng(42);
  const count = 230;
  const offset = new Float32Array(count * 3);
  const tint = new Float32Array(count * 4);
  const size = new Float32Array(count);
  const palette = [[1, .55, .18], [1, .64, .28], [1, .46, .13], [1, .74, .42], [.95, .36, .12], [.62, .66, .60]];
  for (let i = 0; i < count; i++) {
    const front = i < 150;
    const ang = front ? (r() - 0.5) * 2.0 : r() * Math.PI * 2;
    const dist = 30 + r() * 26;
    const kind = r();
    // 棚の列・ペンダントライト・床やカウンターの照り返し
    let y;
    if (kind < 0.42) y = [-3, 3.5, 9.5][Math.floor(r() * 3)] + (r() - 0.5) * 1.2;
    else if (kind < 0.62) y = 15 + r() * 24;
    else y = -8 - r() * 26;
    offset.set([Math.sin(ang) * dist, y, -Math.cos(ang) * dist], i * 3);
    const c = palette[Math.min(5, Math.floor(r() ** 1.3 * 6))];
    const low = y < -5 ? 0.45 : 1;
    const p = (0.10 + 0.55 * r() ** 3) * low;
    tint.set([c[0] * p, c[1] * p, c[2] * p, r() * 6.28], i * 4);
    size[i] = (0.8 + r() * 1.7) * (dist / 36);
  }
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offset, 3));
  geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 4));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 1));
  geo.instanceCount = count;
  const uniforms = { uTime: { value: 0 } };
  const bokeh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 aOffset; attribute vec4 aTint; attribute float aSize; uniform float uTime;
      varying vec2 p; varying vec3 c;
      void main(){ p = position.xy; c = aTint.rgb * (.88 + .12*sin(uTime*.5 + aTint.a));
        vec4 v = viewMatrix * vec4(aOffset,1.); v.xy += position.xy * aSize; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `varying vec2 p; varying vec3 c;
      void main(){ float r = length(p); float m = 1. - smoothstep(.86,1.,r); float rim = smoothstep(.55,.93,r);
        gl_FragColor = vec4(c * m * (.62 + .5*rim), 1.); }`,
  }));
  bokeh.frustumCulled = false;
  bokeh.renderOrder = -9;
  group.add(bokeh);

  return { group, uniforms };
}

export const TABLE = { x: 15, z: 8.6, shift: 1.25 };

/** テーブル。周りの物の接地影と、グラスを通った琥珀色の光もここで落とす */
export function createTable(tex, reflection) {
  const map = tex.table.clone();
  const bump = tex.tableH.clone();
  const mat = new THREE.MeshPhysicalMaterial({
    map, color: 0xd6cdc4, roughness: 0.6, bumpMap: bump, bumpScale: 0.8,
    specularIntensity: 0.35, envMapIntensity: 0.35,
  });
  const uniforms = {
    uRefl: { value: reflection.texture }, uReflMatrix: { value: reflection.matrix },
    uReflOn: { value: 1 }, uGlassOn: { value: 1 }, uTime: { value: 0 },
  };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec4 vRefl; uniform mat4 uReflMatrix;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vW = (modelMatrix * vec4(transformed,1.)).xyz; vRefl = uReflMatrix * vec4(vW,1.);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW; varying vec4 vRefl; uniform sampler2D uRefl; uniform float uReflOn, uGlassOn, uTime;
        float boxD(vec2 p, vec2 b, float r){ vec2 q = abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
        float contact(float d, float w){ d = max(d,0.)/w; return exp(-d*1.6); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float ao = 1.;
        ao *= 1. - .80*contact(boxD(vW.xz, vec2(${OUTER.toFixed(3)}), .62), .42);
        ao *= 1. - .72*contact(boxD(vec2(vW.x, abs(vW.z)-${RAIL_Z.toFixed(3)}), vec2(${RAIL_HALF_L.toFixed(3)},${RAIL_HALF_W.toFixed(3)}), .05), .24);
        vec2 gp = vW.xz - vec2(${GLASS_POS[0].toFixed(3)},${GLASS_POS[2].toFixed(3)});
        ao *= 1. - .7*uGlassOn*contact(length(gp)-1.15, .22);
        diffuseColor.rgb *= ao;`)
      .replace('#include <emissivemap_fragment>', `
        {
          // グラスを抜けてテーブルに落ちる、琥珀色の光の溜まり
          vec2 q = gp - vec2(1.42,.7);
          float a = atan(q.y,q.x);
          float r = length(q*vec2(.8,1.15));
          float wav = .5+.5*sin(a*5.+sin(r*7.+uTime*.13)*1.7+uTime*.09);
          float web = pow(wav, 3.)*exp(-pow((r-.62)/.26,2.));
          float fade = smoothstep(1.1,1.4,length(gp));
          totalEmissiveRadiance += uGlassOn*fade*vec3(1.,.42,.10)*(.34*exp(-r*r*1.6)+.20*web*exp(-r*r*.8))*(.3+2.2*diffuseColor.r);
        }`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 V = normalize(cameraPosition - vW);
          float up = smoothstep(.6,.95, normalize(vNormal).y*0.+1.);
          float F = .045 + .955*pow(1.-clamp(V.y,0.,1.),5.);
          vec2 uv = vRefl.xy/vRefl.w + (texture2D(bumpMap, vBumpMapUv).r-.6)*.006;
          vec3 R = vec3(0.);
          R += textureLod(uRefl, uv, 1.).rgb*.4;
          R += textureLod(uRefl, uv, 2.5).rgb*.35;
          R += textureLod(uRefl, uv, 4.).rgb*.25;
          outgoingLight += R*F*uReflOn*1.5*up*mix(1.,ao,.6);
        }
        #include <opaque_fragment>`);
  };

  // 角と縁を丸めた天板
  const { x, z } = TABLE;
  const r = 0.9;
  const shape = new THREE.Shape();
  shape.moveTo(-x + r, -z);
  shape.lineTo(x - r, -z);
  shape.absarc(x - r, -z + r, r, -Math.PI / 2, 0);
  shape.lineTo(x, z - r);
  shape.absarc(x - r, z - r, r, 0, Math.PI / 2);
  shape.lineTo(-x + r, z);
  shape.absarc(-x + r, z - r, r, Math.PI / 2, Math.PI);
  shape.lineTo(-x, -z + r);
  shape.absarc(-x + r, -z + r, r, Math.PI, Math.PI * 1.5);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.6, bevelEnabled: true, bevelSize: 0.18, bevelThickness: 0.18, bevelSegments: 5, curveSegments: 12,
  });
  geo.rotateX(Math.PI / 2).translate(0, -0.18, TABLE.shift);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 21 + 0.5, (p.getZ(i) + p.getY(i)) / 21 + 0.47);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return { mesh, uniforms };
}

/** 照明の光の中だけで見える、ゆっくり舞うほこり */
export function createDust() {
  const r = rng(5);
  const n = 260;
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos.set([(r() - 0.5) * 20, r() * 9, (r() - 0.5) * 17], i * 3);
    seed.set([r(), r(), r()], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const uniforms = { uTime: { value: 0 }, uScale: { value: 800 }, uLight: { value: 1 } };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 aSeed; uniform float uTime, uScale; varying float a;
      void main(){ vec3 p = position; float t = uTime;
        p.x += sin(t*.11*(.5+aSeed.x)+aSeed.y*6.3)*.9 + t*.02*(aSeed.z-.5);
        p.z += cos(t*.09*(.5+aSeed.y)+aSeed.x*6.3)*.9;
        p.y = mod(p.y - t*.035*(.4+aSeed.z) + sin(t*.2+aSeed.x*20.)*.12, 9.) + .75;
        vec4 v = modelViewMatrix * vec4(p,1.); gl_Position = projectionMatrix * v;
        float cone = 1. - smoothstep(2.5, 7.5 + (9.-p.y)*.25, length(p.xz));
        float tw = .55 + .45*sin(t*(.4+aSeed.y*.9)+aSeed.z*40.);
        a = cone * tw * smoothstep(.75,1.8,p.y) * (1.-smoothstep(7.5,9.5,p.y)) * (.25+.75*aSeed.x*aSeed.x);
        gl_PointSize = clamp((.018+.034*aSeed.z) * uScale / -v.z, 1.2, 9.); }`,
    fragmentShader: `uniform float uLight; varying float a;
      void main(){ float r = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(vec3(1.,.80,.54)*a*uLight*.34*exp(-r*r*3.2),1.); }`,
  }));
  points.frustumCulled = false;
  return { points, uniforms };
}

export function createLights() {
  const group = new THREE.Group();
  const key = new THREE.SpotLight(0xffdcb4, 5.4, 0, 0.55, 1, 0);
  key.position.set(-8, 19.5, -4.2);
  key.target.position.set(0.3, 0, 0.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 12;
  key.shadow.camera.far = 28;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  key.shadow.focus = 0.66;
  key.shadow.radius = 6;
  key.shadow.autoUpdate = false;
  group.add(key, key.target);
  const rim = new THREE.DirectionalLight(0xff9a4a, 0.16);
  rim.position.set(6, 5, -12);
  group.add(rim);
  return { group, key, rim };
}
