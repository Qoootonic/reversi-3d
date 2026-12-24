import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** 仕上げ：光のにじみ、フィルム調の階調、周辺減光、わずかな粒子 */
export function createPost(renderer, scene, camera) {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.13, 0.6, 1.4);
  composer.addPass(bloom);
  const grade = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, uExposure: { value: 1 }, uVignette: { value: 1 }, uTime: { value: 0 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform float uExposure, uVignette, uTime; uniform vec2 uCenter; varying vec2 vUv;
      vec3 aces(vec3 c){
        c = mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*c;
        c = (c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081);
        return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);
      }
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+uTime)*43758.5453); }
      void main(){
        vec3 c = texture2D(tDiffuse, vUv).rgb * uExposure;
        vec2 q = vUv - uCenter;
        c *= mix(1., smoothstep(.92,.20,length(q*vec2(1.02,.92))), .72*uVignette);
        c = aces(c*1.15);
        c = mix(c*12.92, 1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055, step(.0031308,c));
        c += (h(gl_FragCoord.xy)-.5)*.016;
        gl_FragColor = vec4(c,1.);
      }`,
  });
  composer.addPass(grade);
  return { composer, bloom, grade };
}
