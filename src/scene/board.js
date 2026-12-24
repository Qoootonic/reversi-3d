import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { goldMaterial, walnutMaterial } from './assets.js';
import {
  DISC_R, FELT_Y, FRAME_TOP, OPENING, OUTER, RAIL_FLOOR, RAIL_HALF_L, RAIL_HALF_W, RAIL_Z,
} from './dims.js';

/** 角の丸い正方形の一辺分（右下の角の中央〜左下の角の中央…）を順にたどる点列 */
function sidePoints(half, radius, side, arc = 10, straight = 14) {
  const pts = [];
  const c = half - radius;
  const push = (x, z) => {
    const a = (side * Math.PI) / 2;
    pts.push([x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)]);
  };
  for (let i = 0; i <= arc; i++) {
    const a = Math.PI * 0.75 - (i / arc) * Math.PI * 0.25;
    push(-c + Math.cos(a) * radius, c + Math.sin(a) * radius);
  }
  for (let i = 1; i < straight; i++) push(-c + (2 * c * i) / straight, half);
  for (let i = 0; i <= arc; i++) {
    const a = Math.PI * 0.5 - (i / arc) * Math.PI * 0.25;
    push(c + Math.cos(a) * radius, c + Math.sin(a) * radius);
  }
  return pts;
}

/** 枠：4辺を留め継ぎ（45度）で合わせ、断面の角は丸く面取りする */
function frameGeometry() {
  const w = OUTER - OPENING;
  const b = 0.13; // 外側の面取り
  const bi = 0.06; // 内側の面取り
  const prof = []; // [内側からの位置, 高さ]
  prof.push([0, FELT_Y - 0.06], [0, FRAME_TOP - bi]);
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * Math.PI / 2;
    prof.push([bi - bi * Math.cos(a), FRAME_TOP - bi + bi * Math.sin(a)]);
  }
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI / 2;
    prof.push([w - b + b * Math.sin(a), FRAME_TOP - b + b * Math.cos(a)]);
  }
  prof.push([w, 0.1]);
  for (let i = 1; i <= 4; i++) {
    const a = (i / 4) * Math.PI / 2;
    prof.push([w - 0.05 + 0.05 * Math.cos(a), 0.1 - 0.07 * Math.sin(a)]);
  }
  const lens = [0];
  for (let i = 1; i < prof.length; i++) {
    lens.push(lens[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  }
  const geos = [];
  for (let side = 0; side < 4; side++) {
    const outer = sidePoints(OUTER, 0.62, side);
    const inner = sidePoints(OPENING, 0.1, side);
    const pos = [];
    const uv = [];
    const idx = [];
    const n = prof.length;
    const ca = Math.cos((-side * Math.PI) / 2);
    const sa = Math.sin((-side * Math.PI) / 2);
    outer.forEach((o, i) => {
      const p = inner[i];
      prof.forEach(([d, y], j) => {
        const s = d / w;
        const x = p[0] + (o[0] - p[0]) * s;
        const z = p[1] + (o[1] - p[1]) * s;
        pos.push(x, y, z);
        const along = x * ca - z * sa;
        uv.push(along / 13 + side * 0.27, (lens[j] / 3.4) + 0.08 + side * 0.21);
        if (i < outer.length - 1 && j < n - 1) {
          const k = i * n + j;
          idx.push(k, k + 1, k + n, k + 1, k + n + 1, k + n);
        }
      });
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    geos.push(g);
  }
  return mergeGeometries(geos);
}

function roundedRect(path, h, r) {
  path.moveTo(-h + r, -h);
  path.lineTo(h - r, -h);
  path.absarc(h - r, -h + r, r, -Math.PI / 2, 0);
  path.lineTo(h, h - r);
  path.absarc(h - r, h - r, r, 0, Math.PI / 2);
  path.lineTo(-h + r, h);
  path.absarc(-h + r, h - r, r, Math.PI / 2, Math.PI);
  path.lineTo(-h, -h + r);
  path.absarc(-h + r, -h + r, r, Math.PI, Math.PI * 1.5);
  return path;
}

function goldRing(half, r, width) {
  const s = roundedRect(new THREE.Shape(), half, r);
  s.holes.push(roundedRect(new THREE.Path(), half - width, Math.max(0.01, r - width)));
  return new THREE.ShapeGeometry(s, 16).rotateX(-Math.PI / 2);
}

/** 盤面の金線。薄いシール（約0.3mm）の厚みと、光を拾うわずかな面取りを付ける */
function lineGeometry() {
  const H = 0.008;
  const strip = (len, width) => {
    const s = new THREE.Shape();
    const a = width / 2;
    s.moveTo(-a, 0);
    s.lineTo(-a + 0.004, H);
    s.lineTo(a - 0.004, H);
    s.lineTo(a, 0);
    return new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2);
  };
  const geos = [];
  for (let i = 0; i <= 8; i++) {
    const edge = i === 0 || i === 8;
    const w = edge ? 0.04 : 0.024;
    const len = 8 + 0.04;
    geos.push(strip(len, w).translate(i - 4, 0, 0));
    geos.push(strip(len, w).rotateY(Math.PI / 2).translate(0, 0.0004, i - 4));
  }
  for (const x of [-2, 2]) {
    for (const z of [-2, 2]) {
      geos.push(new THREE.CylinderGeometry(0.058, 0.064, H + 0.002, 24).toNonIndexed().translate(x, H / 2, z));
    }
  }
  return mergeGeometries(geos).translate(0, FELT_Y, 0);
}

/** 座標の文字を、枠の上に置く小さな板にまとめる */
function labels() {
  const cell = 128;
  const canvas = document.createElement('canvas');
  canvas.width = cell * 8;
  canvas.height = cell * 2;
  const c = canvas.getContext('2d');
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.fillStyle = '#fff';
  c.font = '600 92px "Cormorant Garamond", Georgia, serif';
  [...'abcdefgh'].forEach((ch, i) => c.fillText(ch, (i + 0.5) * cell, 90));
  c.font = '600 70px Cinzel, Georgia, serif';
  [...'12345678'].forEach((ch, i) => c.fillText(ch, (i + 0.5) * cell, cell + 86));
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  const quad = (col, row, x, z) => {
    const g = new THREE.PlaneGeometry(0.62, 0.62).rotateX(-Math.PI / 2).translate(x, FRAME_TOP + 0.004, z);
    const uv = g.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setXY(i, (col + uv.getX(i)) / 8, (uv.getY(i) + (1 - row)) / 2);
    return g;
  };
  const mid = (OPENING + OUTER) / 2 - 0.02;
  const geos = [];
  for (let i = 0; i < 8; i++) {
    geos.push(quad(i, 0, i - 3.5, mid));
    geos.push(quad(i, 1, -mid, i - 3.5));
  }
  const mat = goldMaterial({
    color: 0xffcd74, alphaMap: tex, transparent: true, depthWrite: false, roughness: 0.42,
    emissive: 0x5c3a10, emissiveIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: -2,
  });
  return new THREE.Mesh(mergeGeometries(geos), mat);
}

/** フェルト。凹みの影・石の接地影・打てる場所の光を、まとめてここで描く */
function feltMesh(tex, cells) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x08442a, roughness: 0.96, sheen: 1, sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0x0c3f28), envMapIntensity: 0.55,
    bumpMap: tex.felt, bumpScale: 1.6,
  });
  const uniforms = { uCells: { value: cells }, uTime: { value: 0 } };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vP; uniform sampler2D uCells; uniform float uTime; float gAO;`)
      .replace('#include <map_fragment>', `
        float fz = texture2D(bumpMap, vBumpMapUv).r;
        float fz2 = texture2D(bumpMap, vBumpMapUv * .137 + .3).r;
        diffuseColor.rgb *= mix(.72, 1.34, fz) * mix(.86, 1.14, fz2);
        vec2 e = ${OPENING.toFixed(2)} - abs(vP);
        gAO = mix(.42, 1., smoothstep(-.02, .34, e.x)) * mix(.42, 1., smoothstep(-.02, .34, e.y));
        vec2 g = vP + 4.;
        vec2 b = floor(g - .5);
        for (int i = 0; i < 4; i++) {
          vec2 c = b + vec2(float(i & 1), float(i >> 1));
          if (c.x < 0. || c.y < 0. || c.x > 7. || c.y > 7.) continue;
          float k = texelFetch(uCells, ivec2(c), 0).r;
          float d = length(g - c - .5) - .33;
          gAO *= 1. - k * .72 * exp(-max(d, 0.) * max(d, 0.) * 62.);
        }
        diffuseColor.rgb *= gAO;`)
      .replace('#include <emissivemap_fragment>', `
        {
          vec2 q = vP + 4.;
          vec2 cc = floor(q);
          if (cc.x >= 0. && cc.y >= 0. && cc.x < 8. && cc.y < 8.) {
            vec4 k = texelFetch(uCells, ivec2(cc), 0);
            float r = length(q - cc - .5);
            float pulse = .86 + .14 * sin(uTime * 1.7);
            float soft = exp(-r * r * 13.);
            float ring = exp(-pow((r - .31) / .014, 2.));
            totalEmissiveRadiance += vec3(1., .72, .36) * (exp(-r * r * 90.) * .42 + soft * .06 + ring * .34) * k.g * pulse;
            totalEmissiveRadiance += vec3(1., .82, .46) * (soft * .30 + ring * .45) * k.a;
            float wave = .65 + .35 * sin(uTime * 4.);
            float ring2 = exp(-pow((r - .36) / .03, 2.));
            totalEmissiveRadiance += vec3(.45, .85, 1.) * (soft * .42 + ring2 * .9) * k.b * wave;
          }
        }`);
  };
  const geo = new THREE.PlaneGeometry(OPENING * 2 + 0.1, OPENING * 2 + 0.1).rotateX(-Math.PI / 2);
  const uv = geo.attributes.uv;
  for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * 2.6, uv.getY(i) * 2.6);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = FELT_Y;
  return { mesh, uniforms };
}

/** 持ち石のレール：四角い溝を掘った細長い箱。closed は両端のふた */
function railGeometry(half, { grow = 0, closed = false } = {}) {
  const w = RAIL_HALF_W + grow;
  const top = 0.4 + grow;
  const r = 0.05;
  const inner = DISC_R + 0.022 - grow;
  const floor = RAIL_FLOOR - 0.004 + grow;
  const s = new THREE.Shape();
  s.moveTo(-w + 0.03, 0.02);
  s.lineTo(w - 0.03, 0.02);
  s.lineTo(w, 0.05);
  s.lineTo(w, top - r);
  s.absarc(w - r, top - r, r, 0, Math.PI / 2);
  if (!closed) {
    s.lineTo(inner, top);
    s.lineTo(inner, floor + 0.04);
    s.absarc(inner - 0.04, floor + 0.04, 0.04, 0, -Math.PI / 2, true);
    s.lineTo(-inner + 0.04, floor);
    s.absarc(-inner + 0.04, floor + 0.04, 0.04, -Math.PI / 2, -Math.PI, true);
    s.lineTo(-inner, top);
  }
  s.lineTo(-w + r, top);
  s.absarc(-w + r, top - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-w, 0.05);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: half * 2, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 14,
  });
  g.translate(0, 0, -half).rotateY(Math.PI / 2);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 11 + 0.33, (p.getZ(i) + p.getY(i) * 0.8) / 3.4 + 0.62);
  return g;
}

export function createBoard(tex) {
  const group = new THREE.Group();
  const wood = walnutMaterial(tex);
  const gold = goldMaterial();
  const add = (geo, mat, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  add(frameGeometry(), wood);
  add(goldRing(OPENING + 0.15, 0.2, 0.028).translate(0, FRAME_TOP + 0.003, 0), gold, false);
  add(goldRing(OUTER - 0.16, 0.48, 0.016).translate(0, FRAME_TOP + 0.003, 0), gold, false);
  add(lineGeometry(), goldMaterial({ roughness: 0.44, color: 0xe8b45c, envMapIntensity: 2.2 }), false);
  group.add(labels());

  // R: 接地影 G: 打てる場所 B: ヒント A: カーソル
  const cellData = new Float32Array(64 * 4);
  const cells = new THREE.DataTexture(cellData, 8, 8, THREE.RGBAFormat, THREE.FloatType);
  cells.needsUpdate = true;
  const felt = feltMesh(tex, cells);
  felt.mesh.receiveShadow = true;
  group.add(felt.mesh);

  const rail = railGeometry(RAIL_HALF_L);
  const end = railGeometry(0.06, { closed: true });
  const band = railGeometry(0.012, { grow: 0.007 });
  const railWood = walnutMaterial(tex);
  for (const z of [-RAIL_Z, RAIL_Z]) {
    add(rail, railWood).position.z = z;
    for (const side of [-1, 1]) {
      add(end, railWood).position.set(side * (RAIL_HALF_L - 0.05), 0, z);
      add(band, gold, false).position.set(side * (RAIL_HALF_L - 0.16), 0, z);
    }
  }
  return { group, cells, cellData, feltUniforms: felt.uniforms };
}
