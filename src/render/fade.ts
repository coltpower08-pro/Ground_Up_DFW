// The hand-over between the simple far-view shapes and the detailed kit models. Rather than swapping whole tiles at
// once (which pops), every material involved tests each pixel against a ring around the camera target: the simple
// shapes draw outside it, the kit models inside it, and a dithered band blends one into the other. The ring follows the
// camera continuously and shrinks to nothing as the camera pulls back, so nothing ever appears or vanishes in one frame.
import * as THREE from 'three';

/** Shared by every patched material: ring centre x, centre z, radius (below zero = off) and the width of the dithered band; and how dark it is. */
export const RING = { value: new THREE.Vector4(0, 0, -1, 0.7) }, NIGHT = { value: 0 };

export type FadeMode = 'in' | 'out';
/**
 * Patch a material in place. 'out' is a far-view shape (hidden inside the ring), 'in' is close-up detail (hidden outside).
 * windows lights alternate floors of a kit building after dark, picked out by the blue of its window glass.
 */
export function fade<T extends THREE.Material>(m: T, mode: FadeMode, windows = false): T {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRing = RING; sh.uniforms.uNight = NIGHT;
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'varying vec3 vRingPos;\nvarying vec2 vRingSeed;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 rp = vec4(transformed, 1.0); vRingSeed = vec2(0.0);
      #ifdef USE_INSTANCING
        rp = instanceMatrix * rp; vRingSeed = instanceMatrix[3].xz;
      #endif
      vRingPos = (modelMatrix * rp).xyz; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec4 uRing;\nuniform float uNight;\nvarying vec3 vRingPos;\nvarying vec2 vRingSeed;\nvoid main() {')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      { float rn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float rd = distance(vRingPos.xz, uRing.xy) + uRing.w * (rn - 0.5);
        if (rd ${mode === 'in' ? '>' : '<='} uRing.z) discard; }`);
    if (windows) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float glassy = smoothstep(0.06, 0.2, diffuseColor.b - diffuseColor.r) * step(0.02, vRingPos.y);
        float fl = floor(vRingPos.y * 26.0), seed = fract(sin(dot(vRingSeed * 37.0 + fl, vec2(12.9898, 78.233))) * 43758.5453);
        totalEmissiveRadiance += vec3(1.0, 0.8, 0.5) * glassy * step(0.5, seed) * (0.45 + 0.55 * fract(seed * 7.3)) * uNight * 0.8; }`);
  };
  m.customProgramCacheKey = () => `ring-${mode}${windows ? '-w' : ''}`;
  m.needsUpdate = true;
  return m;
}

/** Shadow-pass stand-ins, so a shape hidden by the ring does not go on casting a shadow. */
export const DEPTH_OUT = fade(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 'out'), DEPTH_IN = fade(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 'in');
/**
 * The ambient-occlusion pass draws the whole scene with one material of its own, so it cannot be told per material which
 * side of the ring an object is on. Instead each object carries a mark in its height (a tenth of a millimetre at map
 * scale, far too small to see) which that one material reads back from the object's transform.
 */
const MARK = { out: 1e-4, in: 2e-4 };
/** Tell the shadow and ambient-occlusion passes which side of the ring this object belongs to. Its own materials must be patched with fade() as well. */
export function mark<T extends THREE.Object3D>(o: T, mode: FadeMode): T { o.position.y = MARK[mode]; o.customDepthMaterial = mode === 'out' ? DEPTH_OUT : DEPTH_IN; return o; }
/** Patch the ambient-occlusion pass's scene material so marked objects obey the ring there too. */
export function fadeOverride(m: THREE.Material) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRing = RING;
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'varying vec3 vRingPos;\nvarying float vRingMark;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 rp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        rp = instanceMatrix * rp;
      #endif
      vRingPos = (modelMatrix * rp).xyz; vRingMark = modelMatrix[3].y * 1.0e4; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec4 uRing;\nvarying vec3 vRingPos;\nvarying float vRingMark;\nvoid main() {')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (vRingMark > 0.5 && vRingMark < 2.5) {
        float rn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float rd = distance(vRingPos.xz, uRing.xy) + uRing.w * (rn - 0.5);
        if (vRingMark < 1.5 ? rd <= uRing.z : rd > uRing.z) discard;
      }`);
  };
  m.customProgramCacheKey = () => 'ring-override';
  m.needsUpdate = true;
}

const clones = new WeakMap<THREE.Material, THREE.Material>();
/** A far-view copy of a material that hides inside the ring. The same original always gives the same copy. */
export function fadeOutCopy(m: THREE.Material): THREE.Material {
  let c = clones.get(m);
  if (!c) { c = fade(m.clone(), 'out'); c.userData = { ...m.userData }; clones.set(m, c); }
  return c;
}
