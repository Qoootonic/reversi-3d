import * as THREE from 'three';

const base = import.meta.env.BASE_URL;

export async function loadTextures(anisotropy) {
  const loader = new THREE.TextureLoader();
  const load = async (file, srgb) => {
    const t = await loader.loadAsync(`${base}tex/${file}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const [table, tableH, frame, frameH, felt, ivory] = await Promise.all([
    load('walnut-table.webp', true), load('walnut-table-h.webp'),
    load('walnut-frame.webp', true), load('walnut-frame-h.webp'),
    load('felt.webp'), load('ivory.webp', true),
  ]);
  return { table, tableH, frame, frameH, felt, ivory };
}

/** 照明が一点で白飛びして文字を隠さないよう、直接光の鏡面反射だけ上限を付ける */
export function softenHighlights(mat, limit) {
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 c = reflectedLight.directSpecular; reflectedLight.directSpecular *= min(1., ${limit.toFixed(2)} / max(max(c.r, max(c.g, c.b)), 1e-4)); }
      #ifdef USE_CLEARCOAT
        { vec3 c = clearcoatSpecularDirect; clearcoatSpecularDirect *= min(1., ${(limit * 0.11).toFixed(2)} / max(max(c.r, max(c.g, c.b)), 1e-4)); }
      #endif`);
  };
  mat.customProgramCacheKey = () => `soft${limit}`;
  return mat;
}

/** つや出し塗装をしたウォールナット */
export function walnutMaterial(tex) {
  return softenHighlights(new THREE.MeshPhysicalMaterial({
    map: tex.frame,
    color: 0xe9d8cc,
    roughness: 0.62,
    specularIntensity: 0.5,
    bumpMap: tex.frameH,
    bumpScale: 0.6,
    clearcoat: 0.9,
    clearcoatRoughness: 0.16,
    envMapIntensity: 0.9,
  }), 0.7);
}

export function goldMaterial(opts = {}) {
  return softenHighlights(new THREE.MeshStandardMaterial({
    color: 0xd9a550, metalness: 1, roughness: 0.32, envMapIntensity: 1.5, ...opts,
  }), 1.8);
}
