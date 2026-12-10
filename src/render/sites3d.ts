// 3D models for development sites: vacant land, yards and buildings at every stage.
// Everything is built from simple shapes and painted textures; no art files. A job under construction is one model on a
// timeline (see stage.ts): clearing, utilities, slab, structure by type, skin, sitework, finished.
import * as THREE from 'three';
import type { Deal, DealType, Parcel } from '../engine/types';
import { DEPTH_OUT } from './fade';
import { hash } from './layout';
import { Stage, type Slot } from './stage';

const UNIT = new THREE.BoxGeometry(1, 1, 1);
const PLANE = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const BALL = new THREE.IcosahedronGeometry(0.55, 1);
const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: string, o: { rough?: number; metal?: number; emissive?: string; opacity?: number } = {}): THREE.MeshStandardMaterial {
  const key = color + JSON.stringify(o);
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.85, metalness: o.metal ?? 0, emissive: o.emissive ?? '#000000', transparent: o.opacity !== undefined, opacity: o.opacity ?? 1 });
    matCache.set(key, m);
  }
  return m;
}
/** Shared light-bulb materials: invisible by day, bright enough at night to bloom. The map sets their opacity. */
export const GLOW = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 1.9, 1.1), transparent: true, opacity: 0, depthWrite: false, fog: false });
export const GLOW_RED = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.3, 0.2), transparent: true, opacity: 0, depthWrite: false, fog: false });
GLOW.visible = GLOW_RED.visible = false;
/** Turn window light up or down on every glass surface in a model. k runs 0 (day) to 1 (night). */
export function applyNight(g: THREE.Object3D, k: number) {
  g.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; for (const x of Array.isArray(m) ? m : m ? [m] : []) if (x.userData.night) (x as THREE.MeshStandardMaterial).emissiveIntensity = k * x.userData.night; });
}
/** Glass that shows a scatter of lit windows after dark: the fuller the building, the more of them. */
function litGlass(rx: number, ry: number, tint = '#ffffff', night = 1, occ = 1): THREE.MeshStandardMaterial {
  const t = tex(), a = t.glass.clone(), b = t.lits[occ < 0.03 ? 0 : occ < 0.4 ? 1 : occ < 0.8 ? 2 : 3].clone();
  a.repeat.set(rx, ry); a.needsUpdate = true; b.repeat.set(rx / 4, ry / 4); b.needsUpdate = true;
  const m = new THREE.MeshStandardMaterial({ map: a, color: tint, roughness: 0.12, metalness: 0.55, emissive: '#ffffff', emissiveMap: b, emissiveIntensity: 0, envMapIntensity: 1.4 });
  m.userData.own = true; m.userData.night = night;
  return m;
}
export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = false): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const speckle = (c: CanvasRenderingContext2D, w: number, h: number, base: string, dots: string[], n: number, r = 1.4) => {
  c.fillStyle = base; c.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { c.fillStyle = dots[i % dots.length]; c.globalAlpha = 0.25 + hash(i, 7, 3) * 0.5; c.fillRect(hash(i, 1) * w, hash(i, 2) * h, r + hash(i, 4) * r, r + hash(i, 5) * r); }
  c.globalAlpha = 1;
};

let T: ReturnType<typeof makeTextures> | null = null;
function makeTextures() {
  const surf = (base: string, dots: string[], n: number, extra?: (c: CanvasRenderingContext2D) => void) => canvasTex(256, 256, (c) => { speckle(c, 256, 256, base, dots, n); extra?.(c); }, true);
  return {
    vacant: surf('#b59a63', ['#8f9a55', '#a38a52', '#c9b27a', '#7d8a4a'], 2600, (c) => { c.globalAlpha = 0.35; for (let i = 0; i < 26; i++) { c.fillStyle = i % 2 ? '#8c9a52' : '#c2a66c'; c.beginPath(); c.ellipse(hash(i, 3) * 256, hash(i, 9) * 256, 14 + hash(i, 5) * 30, 8 + hash(i, 6) * 16, hash(i, 8) * 3, 0, 7); c.fill(); } c.globalAlpha = 1; }),
    dirt: surf('#b08a55', ['#9a7646', '#c29c66', '#8a6a3e'], 2200, (c) => { c.strokeStyle = 'rgba(90,65,35,.35)'; c.lineWidth = 2; for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(0, i * 30 + 8); c.bezierCurveTo(80, i * 30, 170, i * 30 + 18, 256, i * 30 + 6); c.stroke(); } }),
    gravel: surf('#a39f95', ['#8d897f', '#b9b5aa', '#77736a', '#c6c2b8'], 5200, undefined),
    stabilized: surf('#b6ad9a', ['#a59c88', '#c6bda9', '#978e7b'], 3200, undefined),
    paved: surf('#cfcdc6', ['#c3c1ba', '#d9d7d0'], 900, (c) => { c.strokeStyle = 'rgba(120,118,110,.55)'; c.lineWidth = 1.5; for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, 256); c.moveTo(0, i * 64); c.lineTo(256, i * 64); c.stroke(); } }),
    asphalt: surf('#55534f', ['#4a4844', '#63615c'], 1800, (c) => { c.strokeStyle = '#e9e4d2'; c.lineWidth = 2; for (let i = 0; i < 8; i++) { c.beginPath(); c.moveTo(i * 32 + 16, 40); c.lineTo(i * 32 + 16, 110); c.moveTo(i * 32 + 16, 150); c.lineTo(i * 32 + 16, 220); c.stroke(); } }),
    wall: canvasTex(128, 128, (c) => { c.fillStyle = '#e9e3d5'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#d8d1c0'; c.fillRect(0, 96, 128, 32); c.strokeStyle = 'rgba(120,110,95,.5)'; c.lineWidth = 2; c.strokeRect(1, 0, 126, 128); c.fillStyle = '#3c4a57'; c.fillRect(34, 18, 60, 12); }, true),
    dock: canvasTex(128, 128, (c) => { c.fillStyle = '#e9e3d5'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#d8d1c0'; c.fillRect(0, 96, 128, 32); c.strokeStyle = 'rgba(120,110,95,.5)'; c.lineWidth = 2; c.strokeRect(1, 0, 126, 128); c.fillStyle = '#4b5661'; c.fillRect(30, 62, 68, 58); c.strokeStyle = '#7b8792'; c.lineWidth = 1; for (let i = 1; i < 5; i++) { c.beginPath(); c.moveTo(30, 62 + i * 11.6); c.lineTo(98, 62 + i * 11.6); c.stroke(); } c.fillStyle = '#1f2327'; c.fillRect(26, 118, 8, 10); c.fillRect(94, 118, 8, 10); c.fillStyle = '#f0c040'; c.fillRect(58, 48, 12, 8); }, true),
    roof: canvasTex(128, 128, (c) => { c.fillStyle = '#f1eee6'; c.fillRect(0, 0, 128, 128); c.strokeStyle = 'rgba(160,155,145,.5)'; c.lineWidth = 1; for (let i = 0; i < 128; i += 16) { c.beginPath(); c.moveTo(0, i); c.lineTo(128, i); c.stroke(); } c.fillStyle = '#bcd3de'; c.fillRect(24, 26, 18, 12); c.fillRect(86, 90, 18, 12); }, true),
    fence: canvasTex(64, 64, (c) => { c.clearRect(0, 0, 64, 64); c.strokeStyle = 'rgba(70,76,82,.9)'; c.lineWidth = 1.2; for (let i = -64; i < 128; i += 8) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 64, 64); c.moveTo(i + 64, 0); c.lineTo(i, 64); c.stroke(); } c.lineWidth = 3; c.beginPath(); c.moveTo(0, 2); c.lineTo(64, 2); c.stroke(); }, true),
    // lit windows at four levels of occupancy: dark, a third let, mostly let, full
    lits: [0.02, 0.16, 0.32, 0.5].map((lvl) => canvasTex(64, 64, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 64, 64); for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) { const r = hash(x, y, 41); if (r < lvl) { c.fillStyle = r < 0.08 ? '#bfe0ff' : r < 0.3 ? '#ffd9a0' : '#ffc470'; c.fillRect(x * 8 + 1, y * 16 + 3, 6, 10); } } }, true)),
    glass: canvasTex(64, 64, (c) => { c.fillStyle = '#7fa9c0'; c.fillRect(0, 0, 64, 64); c.strokeStyle = '#dfe9ee'; c.lineWidth = 3; c.strokeRect(0, 0, 64, 64); c.beginPath(); c.moveTo(32, 0); c.lineTo(32, 64); c.stroke(); c.fillStyle = 'rgba(255,255,255,.25)'; c.beginPath(); c.moveTo(4, 60); c.lineTo(28, 4); c.lineTo(40, 4); c.lineTo(16, 60); c.fill(); }, true),
  };
}
const tex = () => (T ??= makeTextures());
export const siteTex = tex;
const texMat = (t: THREE.Texture, rx: number, ry: number, o: { color?: string; rough?: number; transparent?: boolean } = {}) => {
  const tt = t.clone(); tt.repeat.set(rx, ry); tt.needsUpdate = true;
  const own = new THREE.MeshStandardMaterial({ map: tt, color: o.color ?? '#ffffff', roughness: o.rough ?? 0.9, transparent: !!o.transparent, alphaTest: o.transparent ? 0.3 : 0, side: o.transparent ? THREE.DoubleSide : THREE.FrontSide });
  own.userData.own = true; // disposed with the site that created it
  return own;
};

const signCache = new Map<string, THREE.Texture>();
function signTex(lines: string[], bg: string, fg: string): THREE.Texture {
  const key = lines.join('|') + bg;
  let t = signCache.get(key);
  if (!t) {
    t = canvasTex(256, 128, (c) => {
      c.fillStyle = bg; c.fillRect(0, 0, 256, 128); c.strokeStyle = fg; c.lineWidth = 6; c.strokeRect(5, 5, 246, 118);
      c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
      lines.forEach((l, i) => { c.font = `700 ${i === 0 ? 44 : 30}px 'Barlow Condensed', 'Arial Narrow', sans-serif`; c.fillText(l, 128, lines.length === 1 ? 64 : 44 + i * 44, 236); });
    });
    signCache.set(key, t);
  }
  return t;
}

function box(g: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material | THREE.Material[], shadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(UNIT, m);
  mesh.scale.set(w, h, d); mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = shadow; mesh.receiveShadow = true;
  g.add(mesh); return mesh;
}
function slab(g: THREE.Object3D, w: number, d: number, x: number, z: number, y: number, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(PLANE, m);
  mesh.scale.set(w, 1, d); mesh.position.set(x, y, z); mesh.receiveShadow = true;
  g.add(mesh); return mesh;
}
function sign(g: THREE.Object3D, x: number, z: number, lines: string[], bg: string, fg: string, scale = 1) {
  const w = 0.17 * scale, h = 0.085 * scale, post = mat('#5a4630');
  box(g, 0.008, 0.06 * scale + h, 0.008, x - w * 0.35, 0, z, post); box(g, 0.008, 0.06 * scale + h, 0.008, x + w * 0.35, 0, z, post);
  const m = new THREE.MeshStandardMaterial({ map: signTex(lines, bg, fg), roughness: 0.7 });
  const face = new THREE.Mesh(UNIT, [mat(bg), mat(bg), mat(bg), mat(bg), m, mat(bg)]);
  face.scale.set(w, h, 0.006); face.position.set(x, 0.06 * scale + h / 2, z + 0.006); face.castShadow = true; g.add(face);
}
const TRAILER_COLS = ['#f4f1ea', '#f4f1ea', '#e8e4da', '#c9502f', '#3f6f8f', '#e0b23f', '#f4f1ea'];
const CARS = ['#f4f1ea', '#b3402e', '#3d4248', '#2f5f8a', '#c9c5bb', '#1f2326', '#8a9198'];
const HIVIS = ['#f2c230', '#f07a1e', '#f2c230', '#e9e4d8'], STREET = ['#2f5f8a', '#b3402e', '#3d4248', '#e9e4d8', '#5c8a5a', '#c98a2b', '#7d4b8f'];
const COMING: Record<string, string> = { ios: 'STORAGE YARD', spec: 'LOGISTICS CENTER', retail: 'SHOPPING CENTER', mf: 'APARTMENTS', office: 'OFFICE BUILDING' };
const VPLANE = new THREE.PlaneGeometry(1, 1);
const DUST = new THREE.MeshStandardMaterial({ color: '#cdb88f', roughness: 1, transparent: true, opacity: 0.36, depthWrite: false });
const ease = (k: number) => k * k * (3 - 2 * k), span = (p: number, a: number, b: number) => Math.min(1, Math.max(0, (p - a) / (b - a)));
/** 0 to 1 and back, and whether this is the return leg. */
const ping = (u: number) => { const v = ((u % 2) + 2) % 2; return v < 1 ? v : 2 - v; }, back = (u: number) => ((u % 2) + 2) % 2 >= 1;
const short2 = (s: string) => s.split(' ').slice(0, 2).join(' ').toUpperCase();

export interface SiteOpts { /** the player's firm, for the monument sign */ firm?: string; /** Low quality: skip machines, dust and crews */ lite?: boolean; /** today, to know whether a project has just opened */ day?: number; /** a rival firm's project on this site: what it is, how far along, how full */ rival?: { type: DealType; prog: number; leased: number; firm?: string } | null; /** given when kit models can stand in for a finished building: returns the far-view copy of a material */ swap?: (m: THREE.Material) => THREE.Material }
export interface SiteModel { group: THREE.Group; /** buildings a kit model can replace up close, in site coordinates */ slots?: Slot[]; anim?: (t: number) => void; /** set how far along the job is, 0 to 1; only present while it is being built */ setProgress?: (p: number) => void }

/** Days after completion that the ribbon stays up. */
const RIBBON_DAYS = 30;
const justOpened = (d: Deal | undefined, day: number | undefined) => !!d && !!d.con && d.con.doneDay > 0 && !d.acq && day !== undefined && day - d.con.doneDay < RIBBON_DAYS && d.phase !== 'sold';

/** A key that changes whenever the site should be rebuilt. Construction progress is not part of it: a job in progress is one model that moves. */
export function siteKey(p: Parcel, d: Deal | undefined, day?: number): string {
  if (!d) return p.status + (p.existing ? 'x' : '');
  return [p.status, d.phase, d.type, d.acq ? 'a' : '', justOpened(d, day) ? 'new' : '', Math.round(d.occ * 10), d.reno, d.leases.map((l) => l.tenant + l.share).join(','), d.ios.surface, d.ios.security, d.spec.coverage, d.spec.clear, d.spec.extras].join('|');
}

// ---------- shared pieces ----------

function tree(S: Stage, x: number, z: number, s = 1, a = -1, out?: number) {
  S.box(x, 0, z, 0.008 * s, 0.03 * s, 0.008 * s, '#6b4f35', a, a, 'pop', { out });
  S.ball(x, 0.024 * s, z, 0.045 * s, 0.04 * s, 0.045 * s, hash(Math.round(x * 90), Math.round(z * 70), 2) < 0.5 ? '#5f8a4c' : '#74995a', a, a + 0.02, 'pop', { out, r: hash(Math.round(x * 100), Math.round(z * 100)) * 3 });
}
function truck(S: Stage, x: number, z: number, rot: number, withCab: boolean, seed: number, a = -1, out?: number) {
  // the trailer lies along local Z before it is turned
  S.box(x, 0.008, z, 0.022, 0.026, 0.1, TRAILER_COLS[Math.floor(hash(seed, 5, 1) * TRAILER_COLS.length)], a, a, 'pop', { r: rot, out });
  S.box(x, 0, z, 0.02, 0.008, 0.09, '#2a2c2e', a, a, 'pop', { r: rot, out });
  if (withCab) S.box(x + Math.sin(rot) * 0.066, 0.004, z + Math.cos(rot) * 0.066, 0.022, 0.024, 0.028, ['#b3402e', '#2f5f8a', '#f0efe9', '#3d7a52'][Math.floor(hash(seed, 9, 2) * 4)], a, a, 'pop', { r: rot, out });
}
/** Rows of parked cars on a lot. fill is the share of stalls taken. */
function carLot(S: Stage, x0: number, z0: number, x1: number, z1: number, fill: number, seed: number, y = 0.006) {
  let n = 0;
  for (let z = z0 + 0.03; z < z1 - 0.02; z += 0.062) for (let x = x0 + 0.02; x < x1 - 0.015; x += 0.027) { n++; if (hash(seed, n, 81) < fill) S.box(x, y, z, 0.018, 0.012, 0.034, CARS[Math.floor(hash(seed, n, 82) * CARS.length)]); }
}
/** A tracked machine: body, cab, and a working end out front (+Z). */
function machine(g: THREE.Object3D, body: string, tool: 'blade' | 'arm' | 'drum' | 'screed'): THREE.Group {
  const r = new THREE.Group(); g.add(r);
  box(r, 0.034, 0.014, 0.046, 0, 0.006, 0, mat(body)); box(r, 0.022, 0.014, 0.02, 0, 0.02, -0.008, mat('#2f3336'));
  box(r, 0.008, 0.01, 0.05, 0.019, 0, 0, mat('#2a2c2e'), false); box(r, 0.008, 0.01, 0.05, -0.019, 0, 0, mat('#2a2c2e'), false);
  if (tool === 'blade') box(r, 0.05, 0.016, 0.005, 0, 0.002, 0.03, mat('#3a3d40'));
  else if (tool === 'drum') box(r, 0.036, 0.016, 0.016, 0, 0, 0.03, mat('#4a4d50'));
  else if (tool === 'screed') box(r, 0.07, 0.008, 0.012, 0, 0.002, -0.03, mat('#3a3d40'));
  else { const arm = new THREE.Mesh(UNIT, mat(body)); arm.scale.set(0.007, 0.007, 0.06); arm.position.set(0, 0.034, 0.04); arm.rotation.x = -0.5; arm.castShadow = true; r.add(arm); r.userData.arm = arm; box(r, 0.012, 0.012, 0.012, 0, 0.006, 0.066, mat('#3a3d40')); }
  return r;
}
/** Puffs of dust that follow a machine. */
function dust(S: Stage, g: THREE.Object3D, a: number, out: number, follow: THREE.Object3D) {
  if (S.lite || !S.live) return;
  const im = new THREE.InstancedMesh(BALL, DUST, 6), o = new THREE.Object3D(); im.frustumCulled = false; g.add(im);
  S.rig(im, a, out, (time) => {
    for (let i = 0; i < 6; i++) { const f = (time * 0.4 + i / 6) % 1, s = Math.sin(f * Math.PI) * (0.03 + 0.012 * (i % 3)); o.position.set(follow.position.x + Math.sin(i * 2.4) * 0.022 - f * 0.02, 0.012 + f * 0.06, follow.position.z + Math.cos(i * 1.7) * 0.022); o.scale.setScalar(s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }
    im.instanceMatrix.needsUpdate = true;
  });
}

/** Clearing and rough grading: the brush goes, the dirt shows, a dozer works the leading edge. On a finished site this is just the ground. */
function prep(S: Stage, g: THREE.Group, w: number, h: number, seed: number, e0: number, e1: number) {
  const t = tex();
  if (!S.live) { slab(g, w - 0.02, h - 0.02, w / 2, h / 2, 0.004, texMat(t.dirt, w * 2, h * 2)); return; }
  slab(g, w - 0.04, h - 0.04, w / 2, h / 2, 0.003, texMat(t.vacant, w * 2, h * 2));
  const dm = texMat(t.dirt, w * 2, h * 2);
  S.mesh(slab(g, w - 0.02, h - 0.02, w / 2, h / 2, 0.0045, dm), e0, e1, 'wipeX', { maps: [dm.map!] });
  const gone = (x: number) => e0 + (x / w) * (e1 - e0) * 0.97 + 0.002;
  for (let i = 0; i < 5 + w * 3; i++) { const x = 0.1 + hash(seed, i, 1) * (w - 0.2); tree(S, x, 0.08 + hash(seed, i, 2) * (h - 0.4), 1.1 + hash(seed, i, 3) * 0.9, -1, gone(x)); }
  for (let i = 0; i < 26 * w; i++) { const x = 0.05 + hash(seed, i, 4) * (w - 0.1); S.ball(x, 0, 0.05 + hash(seed, i, 5) * (h - 0.1), 0.02 + hash(seed, i, 6) * 0.02, 0.012, 0.02 + hash(seed, i, 7) * 0.02, i % 2 ? '#8a9a52' : '#a39a5c', -1, -1, 'pop', { out: gone(x) }); }
  // silt fence around the work, the job trailer, and a laydown yard that fills and empties
  for (const [x, z, bw, bd] of [[w / 2, 0.014, w - 0.03, 0.003], [w / 2, h - 0.014, w - 0.03, 0.003], [0.014, h / 2, 0.003, h - 0.03], [w - 0.014, h / 2, 0.003, h - 0.03]]) S.temp(x, 0.004, z, bw, 0.011, bd, '#2b2d2f', e0 + 0.01, 0.95);
  S.temp(w - 0.12, 0.004, h - 0.07, 0.1, 0.03, 0.035, '#f4f1ea', 0.015, 0.985); S.temp(w - 0.12, 0.034, h - 0.07, 0.104, 0.003, 0.039, '#8a9198', 0.015, 0.985);
  if (S.lite) return;
  const dozer = machine(g, '#e0b23f', 'blade');
  S.rig(dozer, e0, e1 + 0.004, (time, p) => { const u = time * 0.2 + seed; dozer.position.set(0.05 + (w - 0.1) * ease(span(p, e0, e1)), 0, 0.08 + ping(u) * (h - 0.16)); dozer.rotation.y = back(u) ? Math.PI : 0; });
  dust(S, g, e0, e1 + 0.004, dozer);
  // an excavator loading out the strippings
  const ex = machine(g, '#d9a520', 'arm'); ex.position.set(w * 0.72, 0, h * 0.72); ex.rotation.y = 2.2;
  S.rig(ex, e0 + 0.01, e1, (time) => { ex.rotation.y = 2.2 + Math.sin(time * 0.5 + seed) * 0.7; });
  truck(S, w * 0.72 + 0.09, h * 0.72 + 0.05, 1.2, true, seed + 3, e0 + 0.01, e1);
}

/** Water, sewer and storm: a trench opens from the street, pipe goes in behind it, and it is backfilled. A hydrant stays. */
function utilities(S: Stage, g: THREE.Group, x: number, zStreet: number, zEnd: number, a: number, b: number, seed: number) {
  const len = zStreet - zEnd, zc = (zStreet + zEnd) / 2, mid = a + (b - a) * 0.5;
  S.box(x + 0.03, 0.004, zStreet - 0.03, 0.008, 0.016, 0.008, '#c9302c', b);
  if (!S.live || len < 0.05) return;
  for (const [dx, pipe] of [[0, '#3f78b5'], [0.05, '#5c8a5a']] as [number, string][]) {
    S.temp(x + dx, 0.0052, zc, 0.02, 0.002, len, '#4d3a26', a + dx, b + 0.025, mid + dx, 'wipeZ', { dir: -1 });
    const n = Math.max(3, Math.round(len / 0.07));
    for (let i = 0; i < n; i++) S.temp(x + dx, 0.006, zStreet - (i + 0.5) * (len / n), 0.008, 0.006, (len / n) * 0.88, pipe, a + dx + (b - a) * (0.25 + (0.6 * i) / n), b + 0.025);
    for (let i = 0; i < n; i += 2) S.ball(x + dx - 0.03, 0.002, zStreet - (i + 0.5) * (len / n), 0.03, 0.014, 0.04, '#9a7646', a + dx + (b - a) * ((0.5 * i) / n), a + dx + (b - a) * ((0.5 * i) / n) + 0.01, 'pop', { out: b + 0.02 });
  }
  if (S.lite) return;
  const ex = machine(g, '#e0b23f', 'arm'); ex.rotation.y = Math.PI;
  S.rig(ex, a, b + 0.01, (time, p) => { ex.position.set(x - 0.045, 0, zStreet - 0.04 - (len - 0.08) * ease(span(p, a, mid + 0.05))); ex.rotation.y = Math.PI * 0.5 + Math.sin(time * 0.6 + seed) * 0.5; });
}

/** A crawler crane that turns to whatever is being set. aim writes the target into pt and returns false when there is nothing to lift. */
function crane(S: Stage, g: THREE.Group, x: number, z: number, seed: number, a: number, out: number, tall: number, aim: (p: number, pt: { x: number; z: number }) => boolean) {
  if (!S.live) return;
  const c = new THREE.Group(); c.position.set(x, 0, z); g.add(c);
  box(c, 0.05, 0.016, 0.06, 0, 0.004, 0, mat('#2f3336')); const top = new THREE.Group(); top.position.y = 0.02; c.add(top);
  box(top, 0.04, 0.026, 0.05, 0, 0, 0, mat('#e0b23f'));
  const boom = new THREE.Mesh(UNIT, mat('#d9a520')); boom.scale.set(0.008, tall, 0.008); boom.position.set(0, tall * 0.46, -tall * 0.27); boom.rotation.x = -0.5; boom.castShadow = true; top.add(boom);
  const line = new THREE.Mesh(UNIT, mat('#3a3d40')); line.scale.set(0.002, tall * 0.5, 0.002); line.position.set(0, tall * 0.62, -tall * 0.5); top.add(line);
  const pt = { x: 0, z: 0 }; let ang = 0.6;
  S.rig(c, a, out, (time, p) => { const want = aim(p, pt) ? Math.atan2(-(pt.x - x), -(pt.z - z)) : 0.6 + Math.sin(time * 0.3 + seed) * 0.9; let d = want - ang; d = Math.atan2(Math.sin(d), Math.cos(d)); ang += d * 0.04; top.rotation.y = ang + Math.sin(time * 0.9 + seed) * 0.025; line.scale.y = tall * (0.42 + 0.1 * Math.sin(time * 0.7 + seed)); });
}

/** Paving at the end of the job: a paver lays the mat and a roller follows it. */
function pavers(S: Stage, g: THREE.Group, x0: number, x1: number, z0: number, z1: number, a: number, b: number, seed: number) {
  if (!S.live || S.lite) return;
  const pv = machine(g, '#c9772b', 'screed'), rl = machine(g, '#d9a520', 'drum');
  S.rig(pv, a, b + 0.004, (time, p) => { const u = time * 0.16 + seed; pv.position.set(x0 + (x1 - x0) * ease(span(p, a, b)) + 0.02, 0.004, z0 + 0.04 + ping(u) * Math.max(0.02, z1 - z0 - 0.08)); pv.rotation.y = back(u) ? Math.PI : 0; });
  S.rig(rl, a + 0.005, b + 0.008, (time, p) => { const u = time * 0.21 + seed + 0.7; rl.position.set(Math.max(x0 + 0.03, x0 + (x1 - x0) * ease(span(p, a, b)) - 0.07), 0.004, z0 + 0.04 + ping(u) * Math.max(0.02, z1 - z0 - 0.08)); rl.rotation.y = back(u) ? Math.PI : 0; });
}

const monumentCache = new Map<string, THREE.Texture>();
/** A monument sign at the drive: the owner across the top, the tenants (or the leasing pitch) below. */
function monument(g: THREE.Object3D, x: number, z: number, firm: string, lines: string[], vacant: boolean, scale = 1) {
  const key = [firm, vacant, ...lines].join('|');
  let t = monumentCache.get(key);
  if (!t) {
    t = canvasTex(256, 128, (c) => {
      c.fillStyle = vacant ? '#fbf6e9' : '#26323c'; c.fillRect(0, 0, 256, 128);
      c.fillStyle = '#d9622b'; c.fillRect(0, 0, 256, 30);
      c.textAlign = 'center'; c.textBaseline = 'middle';
      if (firm) { c.fillStyle = '#ffffff'; c.font = "700 20px 'Barlow Condensed', 'Arial Narrow', sans-serif"; c.fillText(firm.toUpperCase().slice(0, 30), 128, 16, 244); }
      c.fillStyle = vacant ? '#b3402e' : '#f3ead2';
      const n = Math.min(3, lines.length), size = n === 1 ? 44 : n === 2 ? 34 : 26;
      lines.slice(0, 3).forEach((l, i) => { c.font = `700 ${size}px 'Barlow Condensed', 'Arial Narrow', sans-serif`; c.fillText(l, 128, 30 + (98 / (n + 1)) * (i + 1), 240); });
    });
    monumentCache.set(key, t);
  }
  const w = 0.2 * scale, h = 0.1 * scale, side = mat('#3a4650'), face = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
  box(g, w + 0.024, 0.02 * scale, 0.034, x, 0, z, mat('#9c9484'));
  const m = new THREE.Mesh(UNIT, [side, side, side, side, face, face]); m.scale.set(w, h, 0.014); m.position.set(x, 0.02 * scale + h / 2, z); m.castShadow = true; g.add(m);
  box(g, w + 0.012, 0.006, 0.022, x, 0.02 * scale + h, z, mat('#26323c'));
}
/** A vinyl banner on a wall or fence, facing the street. */
function banner(g: THREE.Object3D, x: number, y: number, z: number, w: number, text: string) {
  const b = new THREE.Mesh(UNIT, [mat('#b3402e'), mat('#b3402e'), mat('#b3402e'), mat('#b3402e'), new THREE.MeshStandardMaterial({ map: signTex([text], '#b3402e', '#ffffff'), roughness: 0.8 }), mat('#b3402e')]);
  b.scale.set(w, w * 0.2, 0.004); b.position.set(x, y, z); g.add(b);
}
/** What the monument says. */
function signLines(type: string, tenants: string[], leased: number, name: string): { lines: string[]; vacant: boolean } {
  if (type === 'mf') return leased >= 0.999 ? { lines: [name.toUpperCase().slice(0, 20), 'APARTMENTS'], vacant: false } : { lines: [name.toUpperCase().slice(0, 20), `${Math.round(leased * 94)}% OCCUPIED`], vacant: false };
  if (!tenants.length) return { lines: [type === 'ios' ? 'YARD FOR LEASE' : 'FOR LEASE', name.toUpperCase().slice(0, 20)], vacant: true };
  return { lines: [...tenants.slice(0, 2).map(short2), ...(leased < 0.999 ? ['SPACE AVAILABLE'] : [])], vacant: false };
}

// ---------- storage yards ----------

function yard(S: Stage, g: THREE.Group, w: number, h: number, d: { ios: Deal['ios'] }, leased: number, tenants: string[], seed: number, name: string, firm: string) {
  const t = tex(), m = 0.03, yw = w - m * 2, yh = h - m * 2, premium = d.ios.security === 'premium', paved = d.ios.surface === 'paved';
  const G0 = 0.26, S0 = paved ? 0.52 : 0.38, S1 = 0.78; // grading done, surfacing starts, surfacing done
  prep(S, g, w, h, seed, 0, G0);
  utilities(S, g, w * 0.3, h - m, h * 0.5, G0 - 0.04, 0.38, seed); // storm drain and a culvert at the drive
  if (paved && S.live) { const bm = texMat(t.stabilized, w * 5, h * 5); S.mesh(slab(g, yw, yh, w / 2, h / 2, 0.006, bm), 0.34, S0 + 0.02, 'wipeX', { maps: [bm.map!], out: S1 + 0.02 }); } // treated base under the concrete
  const sm = texMat(t[d.ios.surface], w * 5, h * 5);
  S.mesh(slab(g, yw, yh, w / 2, h / 2, 0.007, sm), S0, S1, 'wipeX', { maps: [sm.map!] });
  if (S.live && !S.lite) {
    // trucks tip rock, a grader spreads it, a roller follows. Paved yards get a paver instead of the grader.
    const lead = machine(g, paved ? '#c9772b' : '#e0b23f', paved ? 'screed' : 'blade'), roll = machine(g, '#d9a520', 'drum');
    S.rig(lead, S0, S1 + 0.004, (time, p) => { const u = time * 0.18 + seed; lead.position.set(m + yw * ease(span(p, S0, S1)) + 0.02, 0.004, m + 0.07 + ping(u) * (yh - 0.14)); lead.rotation.y = back(u) ? Math.PI : 0; });
    S.rig(roll, S0 + 0.01, S1 + 0.01, (time, p) => { const u = time * 0.23 + seed + 0.6; roll.position.set(Math.max(m + 0.04, m + yw * ease(span(p, S0, S1)) - 0.08), 0.004, m + 0.07 + ping(u) * (yh - 0.14)); roll.rotation.y = back(u) ? Math.PI : 0; });
    dust(S, g, S0, S1, lead);
    truck(S, w - 0.14, h - 0.16, 1.2, true, seed, 0.3, S1);
    for (let i = 0; i < 5; i++) S.ball(w - 0.12 - hash(seed, i, 31) * 0.1, 0, 0.1 + i * 0.035, 0.06, 0.02 + hash(seed, i, 32) * 0.02, 0.05, paved ? '#b6ad9a' : '#9c978c', 0.3 + i * 0.02, 0.33 + i * 0.02, 'pop', { out: S1 - 0.2 + i * 0.045 });
  }

  // fence: posts first, then fabric a side at a time, then the gate. Premium is taller, with barbed wire, a guard shack and cameras.
  const F0 = 0.78, F1 = 0.9, fh = premium ? 0.042 : 0.03, gate = 0.14, half = (yw - gate) / 2, post = '#6d747a';
  const perim: number[][] = [];
  for (let x = m; x <= w - m + 0.001; x += yw / Math.round(yw / 0.1)) perim.push([x, m]);
  for (let z = m; z <= h - m + 0.001; z += yh / Math.round(yh / 0.1)) perim.push([w - m, z]);
  for (let x = w - m; x >= m - 0.001; x -= yw / Math.round(yw / 0.1)) if (Math.abs(x - w / 2) > gate / 2) perim.push([x, h - m]);
  for (let z = h - m; z >= m - 0.001; z -= yh / Math.round(yh / 0.1)) perim.push([m, z]);
  perim.forEach(([x, z], i) => S.box(x, 0, z, 0.005, fh + 0.006, 0.005, post, F0 + ((F1 - F0) * 0.6 * i) / perim.length, F0 + ((F1 - F0) * 0.6 * i) / perim.length + 0.008, 'rise'));
  const side = (len: number, x: number, z: number, rot: number, a: number) => {
    const f = new THREE.Mesh(VPLANE, texMat(t.fence, len * 40, fh * 53, { transparent: true })); f.scale.set(len, fh, 1); f.position.set(x, fh / 2 + 0.004, z); f.rotation.y = rot; g.add(f); S.mesh(f, a);
    if (premium) S.box(x, fh + 0.006, z, rot ? 0.003 : len, 0.003, rot ? len : 0.003, '#aeb4b9', a + 0.01);
  };
  side(yw, w / 2, m, 0, F0 + 0.03); side(yh, w - m, h / 2, Math.PI / 2, F0 + 0.05); side(yh, m, h / 2, Math.PI / 2, F0 + 0.09);
  side(half, m + half / 2, h - m, 0, F0 + 0.08); side(half, w - m - half / 2, h - m, 0, F0 + 0.07);
  for (const sx of [-1, 1]) S.box(w / 2 + (sx * gate) / 2, 0, h - m, 0.012, fh + 0.016, 0.012, '#3d4248', F1 - 0.02, F1, 'rise');
  S.box(w / 2 + gate * 0.9, 0.004, h - m + 0.004, gate, fh - 0.004, 0.004, '#8a9198', F1, F1 + 0.02, 'wipeX', { dir: -1 }); // the gate leaf, rolled open
  if (premium) {
    S.box(w / 2 - 0.13, 0.004, h - m - 0.04, 0.04, 0.03, 0.04, '#e9e3d5', F1, F1 + 0.02, 'rise'); S.box(w / 2 - 0.13, 0.034, h - m - 0.04, 0.046, 0.004, 0.046, '#55606a', F1 + 0.02); // guard shack
    S.box(w / 2 - 0.085, 0, h - m + 0.02, 0.004, 0.02, 0.004, '#3d4248', F1 + 0.02); S.box(w / 2 - 0.085, 0.02, h - m + 0.02, 0.01, 0.008, 0.006, '#f0c040', F1 + 0.02); // keypad
    S.box(w / 2 - 0.02, 0.012, h - m + 0.012, gate * 0.9, 0.004, 0.004, '#c9302c', F1 + 0.03); // gate arm
  }
  // lighting
  const L0 = 0.9;
  const poles: number[][] = premium ? [[m + 0.04, m + 0.04], [w - m - 0.04, m + 0.04], [m + 0.04, h - m - 0.04], [w - m - 0.04, h - m - 0.04], [w / 2, m + 0.04], [w / 2, h / 2]] : [[m + 0.04, h - m - 0.04], [w - m - 0.04, m + 0.04]];
  poles.forEach(([x, z], i) => {
    const a = L0 + (0.06 * i) / poles.length;
    S.box(x, 0, z, 0.006, 0.11, 0.006, '#4a4f55', a, a + 0.015, 'rise'); S.box(x, 0.108, z, 0.03, 0.006, 0.012, '#3a3d40', a + 0.015, a + 0.015, 'pop', { r: 0.6 }); S.glow(x + 0.008, 0.103, z, 0.024, 0.004, 0.012, a + 0.02, a + 0.02, { r: 0.6 });
    if (premium) S.box(x, 0.085, z, 0.01, 0.008, 0.014, '#e9e4d8', a + 0.02, a + 0.02, 'pop', { r: i }); // camera
  });
  const sg = new THREE.Group(); g.add(sg);
  const sl = signLines('ios', tenants, leased, name); monument(sg, w / 2 + 0.24, h - 0.014, firm, sl.lines, sl.vacant, 0.8);
  if (leased < 0.999) banner(sg, w / 2 - gate / 2 - Math.min(half * 0.5, 0.16), fh * 0.6 + 0.004, h - m + 0.003, Math.min(0.2, half * 0.8), 'NOW LEASING');
  S.rig(sg, 0.975);

  if (!S.live && leased > 0) {
    // rows of trailers, some containers, a few pieces of yellow iron, pickups by the gate: as full as the yard is leased
    const tenant = tenants[0] ?? null, kind = tenant ? hash(tenant.length, tenant.charCodeAt(0), 3) : 0.5, fill = 0.82 * Math.min(1, leased);
    let i = 0;
    for (let z = m + 0.09; z < h - m - 0.16; z += 0.15) for (let x = m + 0.05; x < w - m - 0.04; x += 0.034) {
      i++;
      if (hash(seed, i, 41) > fill) continue;
      if (kind < 0.33 && hash(seed, i, 42) < 0.5) { const hh = hash(seed, i, 43) < 0.4 ? 2 : 1; for (let s = 0; s < hh; s++) S.box(x, 0.002 + s * 0.026, z, 0.024, 0.026, 0.06 + (i % 2) * 0.05, ['#c9502f', '#3f6f8f', '#e0b23f', '#5c8a5a', '#7d4b8f'][Math.floor(hash(seed, i, 44 + s) * 5)]); }
      else if (kind > 0.66 && hash(seed, i, 45) < 0.3) { S.box(x, 0.004, z, 0.03, 0.022, 0.05, '#e0b23f'); S.box(x, 0.026, z - 0.008, 0.02, 0.018, 0.022, '#2f3336'); S.box(x, 0.03, z + 0.035, 0.008, 0.008, 0.06, '#d9a520', -1, -1, 'pop', { r: 0.2 }); }
      else truck(S, x, z, 0, hash(seed, i, 46) < 0.25, seed + i);
    }
    for (let k = 0; k < Math.ceil(4 * leased); k++) S.box(w / 2 - 0.2 - k * 0.035, 0.003, h - m - 0.045, 0.02, 0.014, 0.04, ['#f4f1ea', '#b3402e', '#3d4248', '#2f5f8a'][k]);
  }
}

// ---------- industrial buildings ----------

function spec(S: Stage, g: THREE.Group, w: number, h: number, design: { coverage: number; clear: number; extras: boolean }, leased: number, seed: number, accent: string, tenants: string[], name = '', firm = '') {
  const t = tex(), m = 0.04, y0 = 0.008;
  const lotW = w > 1 ? 0.24 : 0.14; // car lot and office at the east end
  const cov = design.coverage >= 0.4 ? 2 : design.coverage >= 0.35 ? 1 : 0;
  // what the design choices look like: coverage is the footprint (and so the depth of the truck court), clear height is the wall, extras are more doors and trailer stalls
  const bw = (w - m * 2 - lotW) * [0.8, 0.9, 1][cov], bd = (h - m * 2) * [0.4, 0.46, 0.52][cov], bh = 0.085 + ((design.clear - 28) / 8) * 0.05;
  const bx = m + bw / 2, bz = m + 0.02 + bd / 2, south = bz + bd / 2, docks = Math.max(4, Math.round(bw * (design.extras ? 19 : 14)));
  const SKIN = 0.8;

  prep(S, g, w, h, seed, 0, 0.1);
  utilities(S, g, bx - bw * 0.25, h - m, south, 0.08, 0.17, seed);
  // forms, then the slab is poured from one end
  for (const [x, z, fw, fd] of [[bx, bz - bd / 2 - 0.008, bw + 0.02, 0.004], [bx, bz + bd / 2 + 0.008, bw + 0.02, 0.004], [bx - bw / 2 - 0.008, bz, 0.004, bd + 0.02], [bx + bw / 2 + 0.008, bz, 0.004, bd + 0.02]]) S.temp(x, 0.004, z, fw, 0.01, fd, '#b98a55', 0.15, 0.27);
  S.box(bx, 0.004, bz, bw + 0.012, 0.006, bd + 0.012, '#c9c5bb', 0.17, 0.25, 'wipeX');
  if (S.live && !S.lite) { const mixer = new THREE.Group(); g.add(mixer); box(mixer, 0.024, 0.02, 0.07, 0, 0.004, 0, mat('#e9e4d8')); box(mixer, 0.022, 0.022, 0.034, 0, 0.024, -0.008, mat('#c9502f')); box(mixer, 0.004, 0.004, 0.09, 0, 0.05, -0.05, mat('#8a9198')); mixer.rotation.y = Math.PI; S.rig(mixer, 0.17, 0.255, (_t, p) => { mixer.position.set(bx - bw / 2 + bw * ease(span(p, 0.17, 0.25)), 0, south + 0.07); }); }

  // tilt-wall: every panel is cast flat on the slab, then stood up one at a time and braced
  const pw = 0.075, nx = Math.max(2, Math.round(bw / pw)), nz = Math.max(2, Math.round(bd / pw));
  const spots: [number, number, number, 'tiltX' | 'tiltZ', number][] = [];
  for (let i = 0; i < nx; i++) spots.push([bx - bw / 2 + (i + 0.5) * (bw / nx), bz - bd / 2, bw / nx, 'tiltX', 1]);
  for (let i = 0; i < nz; i++) { spots.push([bx - bw / 2, bz - bd / 2 + (i + 0.5) * (bd / nz), bd / nz, 'tiltZ', 1]); spots.push([bx + bw / 2, bz - bd / 2 + (i + 0.5) * (bd / nz), bd / nz, 'tiltZ', -1]); }
  for (let i = 0; i < nx; i++) spots.push([bx - bw / 2 + (i + 0.5) * (bw / nx), bz + bd / 2, bw / nx, 'tiltX', -1]);
  const N = spots.length, L0 = 0.33, L1 = 0.66, step = (L1 - L0) / N;
  if (S.live) spots.forEach(([x, z, len, kind, dir], i) => {
    const a = L0 + step * i, b = a + step * 1.7, tx = kind === 'tiltX';
    S.temp(x, y0 + (i % 4) * 0.0005, z, tx ? len * 0.95 : 0.008, bh, tx ? 0.008 : len * 0.95, i % 2 ? '#d9d4c8' : '#cfc9bc', a, SKIN, b, kind, { dir, from: 0.25 + (0.08 * i) / N });
    S.temp(x + (tx ? 0 : dir * 0.028), y0, z + (tx ? dir * 0.028 : 0), 0.004, bh * 0.7, 0.004, '#8a6d3b', b, 0.74);
  });
  // roof steel, then the deck
  const nj = Math.max(3, Math.round(bw / 0.06));
  for (let i = 0; i < nj; i++) S.temp(bx - bw / 2 + ((i + 0.5) * bw) / nj, y0 + bh - 0.006, bz, 0.005, 0.006, bd, '#b3402e', 0.62 + (0.09 * i) / nj, SKIN, 0.635 + (0.09 * i) / nj, 'drop');
  S.temp(bx, y0 + bh, bz, bw, 0.003, bd, '#f1eee6', 0.7, SKIN, 0.79, 'wipeX');
  crane(S, g, Math.min(w - m - 0.1, bx + bw / 2 + 0.07), south + 0.09, seed, 0.25, 0.82, 0.26, (p, pt) => { if (p < L0 || p > 0.72) return false; const s = spots[Math.min(N - 1, Math.floor((p - L0) / step))]; pt.x = s[0]; pt.z = s[1]; return p < L1 + 0.02; });

  // paint, dock doors and roofing: the finished shell
  S.zone = true; S.slots.push({ kind: 'ware', x: bx, z: bz, w: bw, h: bh, d: bd, r: 0 });
  const side = (rep: number) => texMat(t.wall, rep, 1), roof = texMat(t.roof, Math.round(bw * 6), Math.round(bd * 6));
  S.mesh(box(g, bw, bh, bd, bx, y0, bz, [side(Math.round(bd * 12)), side(Math.round(bd * 12)), roof, roof, texMat(t.dock, docks, 1), side(Math.round(bw * 12))]), SKIN);
  S.box(bx, y0 + bh * 0.8, bz, bw + 0.004, 0.008, bd + 0.004, accent, SKIN, 0.84, 'wipeX'); // color band
  S.box(bx, y0 + bh, bz, bw + 0.006, 0.004, bd + 0.006, '#d8d3c7', SKIN); // parapet cap
  const nr = Math.round(bw * 5);
  for (let i = 0; i < nr; i++) S.box(bx - bw / 2 + 0.08 + (i * (bw - 0.16)) / Math.max(1, nr - 1), y0 + 0.004 + bh, bz - bd * 0.2 + (i % 2) * bd * 0.4, 0.028, 0.012, 0.022, '#aab1b6', 0.81 + (0.04 * i) / nr, 0.83 + (0.04 * i) / nr, 'drop'); // rooftop units
  const nl = Math.round(bw * 6);
  for (let i = 0; i < nl; i++) S.glow(bx - bw / 2 + 0.05 + i * ((bw - 0.1) / Math.max(1, nl - 1)), y0 + bh * 0.72, bz + bd / 2 + 0.004, 0.016, 0.005, 0.006, 0.86); // wall packs over the docks
  // glass office corner with an entry canopy
  const gl = litGlass(3, 2, '#ffffff', 1, S.live ? 0 : leased);
  S.mesh(box(g, 0.07, bh * 0.62, 0.09, bx + bw / 2 + 0.02, y0, bz + bd / 2 - 0.06, gl), SKIN, 0.86, 'rise', { maps: [gl.map!, gl.emissiveMap!] });
  S.box(bx + bw / 2 + 0.03, y0 + bh * 0.3, bz + bd / 2, 0.085, 0.004, 0.05, accent, 0.86);
  S.zone = false;

  // sitework: truck court, trailer stalls, car lot, landscaping
  const cm = texMat(t.paved, w * 4, 2), lm = texMat(t.asphalt, Math.max(1, Math.round(lotW * 8)), 1);
  S.mesh(slab(g, w - m * 2, h - m - south, w / 2, (south + h - m) / 2, 0.006, cm), 0.84, 0.91, 'wipeX', { maps: [cm.map!] });
  S.mesh(slab(g, lotW - 0.02, bd, w - m - lotW / 2 + 0.01, bz, 0.0065, lm), 0.88, 0.94, 'wipeX', { maps: [lm.map!] });
  const stalls = design.extras ? w - m * 2 - 0.04 : (w - m * 2) * 0.45; // extra trailer parking along the south line
  { const sm = texMat(t.asphalt, Math.max(2, Math.round(stalls * 9)), 1); S.mesh(slab(g, stalls, 0.125, m + 0.02 + stalls / 2, h - m - 0.068, 0.0068, sm), 0.87, 0.93, 'wipeX', { maps: [sm.map!] }); }
  pavers(S, g, m, w - m, south, h - m, 0.84, 0.93, seed);
  let ti = 0;
  for (let x = m + 0.05; x < w - m; x += 0.11) tree(S, x, h - 0.022, 0.8, 0.92 + 0.004 * (ti++ % 10));
  for (let z = m + 0.05; z < h - m; z += 0.11) tree(S, w - 0.022, z, 0.8, 0.93 + 0.004 * (ti++ % 10));
  for (let i = 0; i < 3; i++) { const x = m + 0.1 + i * ((w - m * 2 - 0.2) / 2); S.box(x, 0, h - m - 0.005, 0.006, 0.1, 0.006, '#4a4f55', 0.94 + i * 0.008, 0.955 + i * 0.008, 'rise'); S.glow(x, 0.095, h - m - 0.012, 0.022, 0.004, 0.014, 0.96 + i * 0.008); } // court lights

  const sg = new THREE.Group(); g.add(sg);
  if (name || tenants.length) { const sl = signLines('spec', tenants, leased, name); monument(sg, w - m - 0.1, h - 0.016, firm, sl.lines, sl.vacant, 0.9); }
  if (leased < 0.999 && name) banner(sg, bx + bw * (leased > 0 ? 0.25 : 0), y0 + bh * 0.62, south + 0.003, 0.2, 'NOW LEASING');
  S.rig(sg, 0.975);

  if (!S.live) {
    // trucks at the docks, trailers in the stalls and cars in the lot, as busy as the building is leased
    for (let i = 0; i < docks; i++) if (i < docks * leased && hash(seed, i, 71) < 0.62) truck(S, bx - bw / 2 + (i + 0.5) * (bw / docks), south + 0.058, 0, hash(seed, i, 72) < 0.4, seed + i);
    for (let x = m + 0.05; x < m + stalls; x += 0.036) if (hash(seed, Math.round(x * 100), 73) < 0.8 * leased) truck(S, x, h - m - 0.07, 0, false, seed + Math.round(x * 50));
    for (let i = 0; i < Math.round(lotW * 30); i++) if (hash(seed, i, 74) < 0.08 + leased * 0.72) S.box(w - m - lotW + 0.035 + (i % 4) * ((lotW - 0.05) / 4), 0.004, bz - bd / 2 + 0.04 + Math.floor(i / 4) * 0.05, 0.02, 0.013, 0.036, CARS[Math.floor(hash(seed, i, 75) * 6)]);
  }
}

// ---------- shopping centers, office buildings and apartments ----------

function commercial(S: Stage, g: THREE.Group, w: number, h: number, type: 'retail' | 'office' | 'mf', premium: boolean, leased: number, seed: number, accent: string, tenants: string[], name: string, firm: string) {
  const t = tex(), m = 0.04, y0 = 0.008, FL = 0.036, occ = S.live ? 0 : leased;
  const glass = (rx: number, ry: number, tint = '#ffffff') => litGlass(rx, ry, tint, type === 'office' ? 1 : 1.3, occ);

  // building volumes: [center x, center z, width, depth, height]
  const vols: number[][] = [];
  let lot: number[]; // parking: x0, z0, x1, z1
  if (type === 'retail') {
    const bd = 0.17, bw = w - m * 2 - 0.02;
    vols.push([m + 0.01 + bw * 0.36, m + 0.02 + bd / 2, bw * 0.72, bd, 0.05], [m + 0.01 + bw * 0.86, m + 0.02 + (bd + 0.05) / 2, bw * 0.28, bd + 0.05, 0.078]);
    lot = [m + 0.02, m + bd + 0.09, w - m - 0.02, h - m - 0.06];
  } else if (type === 'office') {
    const bw = w > 1 ? 0.5 : 0.34, bd = 0.24, floors = (w > 1 ? 6 : 5) + (premium ? 1 : 0);
    vols.push([m + 0.05 + bw / 2, m + 0.05 + bd / 2, bw, bd, floors * FL]);
    if (w > 1) vols.push([w - m - 0.3, m + 0.04 + 0.12, 0.42, 0.24, 0.07]); // parking deck
    lot = [m + 0.02, m + bd + 0.13, w - m - 0.02, h - m - 0.05];
  } else {
    const n = w > 1 ? 4 : 2, bw = (w - m * 2 - 0.06 - (n - 1) * 0.05) / n, top = 0.108 + (premium ? FL : 0);
    for (let i = 0; i < n; i++) vols.push([m + 0.03 + bw / 2 + i * (bw + 0.05), m + 0.03 + 0.085, bw, 0.17, top]);
    for (let i = 0; i < n; i += 2) vols.push([n === 2 ? m + 0.01 + (w - m * 2 - 0.3) / 2 : m + 0.03 + bw + 0.025 + i * (bw + 0.05), h - m - 0.2, n === 2 ? w - m * 2 - 0.3 : bw * 1.4, 0.13, top]);
    lot = [m + 0.02, m + 0.24, w - m - 0.02, h - m - 0.3];
  }
  const v0 = vols[0];

  prep(S, g, w, h, seed, 0, 0.1);
  utilities(S, g, v0[0] - v0[2] * 0.2, h - m, v0[1] + v0[3] / 2, 0.08, 0.17, seed);
  for (const [x, z, bw, bd] of vols) {
    for (const [fx, fz, fw, fd] of [[x, z - bd / 2 - 0.008, bw + 0.02, 0.004], [x, z + bd / 2 + 0.008, bw + 0.02, 0.004], [x - bw / 2 - 0.008, z, 0.004, bd + 0.02], [x + bw / 2 + 0.008, z, 0.004, bd + 0.02]]) S.temp(fx, 0.004, fz, fw, 0.01, fd, '#b98a55', 0.15, 0.27);
    S.box(x, 0.004, z, bw + 0.012, 0.006, bd + 0.012, '#c9c5bb', 0.17, 0.25, 'wipeX');
  }

  let top = { x: v0[0], z: v0[1] }; // where the crane is working
  vols.forEach(([x, z, bw, bd, bh], i) => {
    S.zone = !(type === 'office' && i); // the parking deck stays as it is
    if (type === 'retail') { const n = i ? 1 : Math.max(2, Math.round(bw / 0.1)); for (let b = 0; b < n; b++) S.slots.push({ kind: 'shop', x: x - bw / 2 + (b + 0.5) * (bw / n), z, w: bw / n, h: bh, d: bd, r: 0 }); }
    else if (S.zone) S.slots.push({ kind: type === 'office' ? 'tower' : 'mid', x, z, w: bw, h: bh, d: bd, r: 0 });
    if (type === 'retail') {
      // steel columns and joists, block walls up around them, then storefront glass a bay at a time
      const nx = Math.max(2, Math.round(bw / 0.085)), wall = mat(i ? '#d9cdb8' : '#e6ddca');
      for (let c = 0; c <= nx; c++) {
        for (const sz of [-1, 1]) S.temp(x - bw / 2 + 0.004 + (c * (bw - 0.008)) / nx, y0, z + sz * (bd / 2 - 0.006), 0.006, bh, 0.006, '#9aa0a4', 0.25 + (0.14 * c) / nx, 0.68, 0.28 + (0.14 * c) / nx, 'rise');
        S.temp(x - bw / 2 + 0.004 + (c * (bw - 0.008)) / nx, y0 + bh - 0.005, z, 0.005, 0.005, bd, '#b3402e', 0.4 + (0.1 * c) / nx, 0.68, 0.42 + (0.1 * c) / nx, 'drop');
      }
      S.mesh(box(g, bw, bh, bd, x, y0, z, [wall, wall, texMat(t.roof, 4, 2), wall, wall, wall]), 0.5, 0.66, 'rise');
      const gm = glass(Math.max(2, Math.round(bw * 14)), 1), store = box(g, bw * 0.95, bh * 0.62, 0.004, x, y0 + 0.002, z + bd / 2 + 0.0012, gm, false);
      S.mesh(store, 0.66, 0.78, 'wipeX', { maps: [gm.map!, gm.emissiveMap!] });
      S.box(x, y0 + bh, z, bw + 0.006, 0.012, bd + 0.006, i ? accent : '#cfc4ae', 0.78, 0.8, 'rise'); // parapet
      const bays = Math.max(2, Math.round(bw / 0.085));
      if (!i) for (let b = 0; b < bays; b++) S.box(x - bw / 2 + (b + 0.5) * (bw / bays), y0 + bh * 0.66, z + bd / 2 + 0.012, (bw / bays) * 0.82, 0.006, 0.03, b < Math.ceil(bays * leased) ? ['#b3402e', '#2f6f73', '#c98a2b', '#3f5f8a', '#6c5a9c'][b % 5] : '#bdb6a6', 0.8 + (0.05 * b) / bays); // awnings: colored where a shop is open
      else S.box(x, y0 + bh * 0.72, z + bd / 2 + 0.014, bw * 0.7, 0.008, 0.034, leased > 0.4 ? accent : '#bdb6a6', 0.84);
      if (premium && i) { S.box(x - bw * 0.3, y0 + bh, z + bd * 0.3, 0.05, 0.05, 0.05, '#e6ddca', 0.8, 0.84, 'rise'); S.box(x - bw * 0.3, y0 + bh + 0.05, z + bd * 0.3, 0.058, 0.008, 0.058, accent, 0.84, 0.86, 'drop'); } // a tower feature on the anchor
      for (let c = 0; c < bays; c++) S.glow(x - bw / 2 + (c + 0.5) * (bw / bays), y0 + bh * 0.58, z + bd / 2 + 0.006, (bw / bays) * 0.5, 0.004, 0.004, 0.86);
    } else if (type === 'office' && i) {
      // parking deck, a level at a time
      const lv = 3;
      for (let k = 0; k < lv; k++) { const a = 0.3 + 0.1 * k; S.box(x, y0 + k * (bh / lv), z, bw, 0.006, bd, '#bdb8ad', a, a + 0.04, 'wipeX'); for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) S.box(x + sx * (bw / 2 - 0.01), y0 + k * (bh / lv), z + sz * (bd / 2 - 0.01), 0.012, bh / lv, 0.012, '#a9a498', a + 0.04, a + 0.07, 'rise'); }
      S.box(x, y0 + bh, z, bw, 0.006, bd, '#c9c5bb', 0.6, 0.64, 'wipeX');
      if (!S.live) carLot(S, x - bw / 2, z - bd / 2, x + bw / 2, z + bd / 2, 0.1 + leased * 0.65, seed + 5, y0 + bh + 0.008);
    } else if (type === 'office') {
      // steel frame a floor at a time, with the curtain wall following a few floors behind
      const fl = Math.round(bh / FL), nc = Math.max(2, Math.round(bw / 0.08)), F0 = 0.25, FS = 0.37 / fl;
      S.box(x, y0 - 0.002, z, bw + 0.006, 0.004, bd + 0.006, '#ece7db', F0);
      for (let k = 0; k < fl; k++) {
        const a = F0 + FS * k;
        for (let c = 0; c <= nc; c++) for (const sz of [-1, 1]) S.temp(x - bw / 2 + 0.005 + (c * (bw - 0.01)) / nc, y0 + k * FL, z + sz * (bd / 2 - 0.005), 0.005, FL, 0.005, '#8f979c', a, 0.84, a + FS * 0.55, 'rise');
        S.box(x, y0 + (k + 1) * FL - 0.002, z, bw + 0.006, 0.004, bd + 0.006, '#ece7db', a + FS * 0.55, a + FS, 'wipeX'); // the deck, which becomes the spandrel line
      }
      const tint = premium ? '#bfe0ea' : '#ffffff', gm = glass(Math.max(3, Math.round(bw * 16)), fl, tint), gs = glass(Math.max(3, Math.round(bd * 16)), fl, tint);
      S.mesh(box(g, bw, bh, bd, x, y0, z, [gs, gs, texMat(t.roof, 3, 3), gs, gm, gm]), 0.45, 0.82, 'rise', { maps: [gm.map!, gm.emissiveMap!, gs.map!, gs.emissiveMap!] });
      S.box(x - bw * 0.2, y0 + 0.002 + bh, z, bw * 0.3, 0.02, bd * 0.4, '#aab1b6', 0.82, 0.85, 'drop'); S.box(x + bw * 0.25, y0 + 0.002 + bh, z - bd * 0.15, 0.04, 0.03, 0.04, '#8f979c', 0.84, 0.87, 'drop');
      S.box(x, y0 + 0.04, z + bd / 2 + 0.03, bw * 0.34, 0.005, 0.06, accent, 0.87); for (const sx of [-1, 1]) S.box(x + sx * bw * 0.15, y0, z + bd / 2 + 0.055, 0.006, 0.04, 0.006, '#8a9198', 0.86, 0.87, 'rise');
      top = { x, z };
    } else {
      // wood framing a floor at a time, then house wrap, then siding and windows
      const fl = Math.round(bh / FL), cols = Math.max(2, Math.round(bw / 0.06)), ns = cols * 2, F0 = 0.25, FS = 0.3 / fl, wallC = ['#e3d2b8', '#d8b99a', '#cfd2c4', '#e6dccb'][(i + (seed % 4)) % 4], lag = i * 0.012;
      for (let k = 0; k < fl; k++) {
        const a = F0 + FS * k + lag;
        for (let c = 0; c <= ns; c++) for (const sz of [-1, 1]) S.temp(x - bw / 2 + 0.002 + (c * (bw - 0.004)) / ns, y0 + k * FL, z + sz * (bd / 2 - 0.003), 0.003, FL, 0.003, '#d9b77c', a, 0.64, a + FS * 0.55, 'rise');
        S.temp(x, y0 + (k + 1) * FL - 0.003, z, bw, 0.003, bd, '#c8a66a', a + FS * 0.55, 0.78, a + FS, 'wipeX');
      }
      S.temp(x, y0, z, bw - 0.001, bh, bd - 0.001, '#e9eef0', 0.45 + lag, 0.79, 0.62 + lag, 'rise'); // house wrap
      S.box(x, y0, z, bw, bh, bd, wallC, 0.6 + lag, 0.76 + lag, 'rise'); // siding
      S.box(x, y0 + bh, z, bw + 0.014, 0.01, bd + 0.014, premium ? '#4b5560' : '#7a5a45', 0.56 + lag, 0.61 + lag, 'drop'); // roof trusses and shingles
      for (let k = 0; k < fl; k++) for (let c = 0; c < cols; c++) for (const sz of [-1, 1]) {
        const cx = x - bw / 2 + (c + 0.5) * (bw / cols), lit = hash(seed, i * 97 + k * 13 + c, sz + 3) < leased, a = 0.72 + lag + (0.08 * k) / fl;
        S.box(cx, y0 + 0.006 + k * FL, z + sz * (bd / 2 + 0.001), (bw / cols) * 0.5, 0.018, 0.003, lit ? '#7fa9c0' : '#5e6a72', a);
        if (!S.live && lit && hash(seed + 3, i * 31 + k * 7 + c, sz + 9) < 0.38) S.glow(cx, y0 + 0.007 + k * FL, z + sz * (bd / 2 + 0.0035), (bw / cols) * 0.44, 0.015, 0.002);
        if (k > 0) S.box(cx, y0 + k * FL, z + sz * (bd / 2 + 0.01), (bw / cols) * 0.62, 0.003, 0.02, '#f1ece0', 0.8 + lag + (0.04 * k) / fl); // balconies
      }
      if (i === 0) top = { x, z };
    }
    S.zone = false;
  });
  crane(S, g, Math.min(w - m - 0.08, v0[0] + v0[2] / 2 + 0.07), Math.min(h - m - 0.12, v0[1] + v0[3] / 2 + 0.1), seed, 0.25, 0.84, type === 'office' ? 0.36 : 0.26, (p, pt) => { pt.x = top.x + Math.sin(p * 90) * v0[2] * 0.3; pt.z = top.z; return p < 0.8; });

  // sitework: parking, landscaping, lights
  const lm = texMat(t.asphalt, Math.max(1, Math.round((lot[2] - lot[0]) * 8)), Math.max(1, Math.round((lot[3] - lot[1]) * 6)));
  S.mesh(slab(g, lot[2] - lot[0], Math.max(0.05, lot[3] - lot[1]), (lot[0] + lot[2]) / 2, (lot[1] + lot[3]) / 2, 0.0065, lm), 0.84, 0.92, 'wipeX', { maps: [lm.map!] });
  pavers(S, g, lot[0], lot[2], lot[1], Math.max(lot[1] + 0.05, lot[3]), 0.84, 0.92, seed);
  let ti = 0; const ta = () => 0.92 + 0.004 * (ti++ % 12);
  if (type === 'mf') {
    // courtyard: pool, deck and clubhouse
    const cx = w > 1 ? w / 2 : w * 0.8, cz = h - m - 0.2;
    S.mesh(slab(g, 0.16, 0.11, cx, cz, 0.0075, mat('#d8cfbc')), 0.9); S.mesh(slab(g, 0.1, 0.055, cx, cz, 0.009, mat('#49b6d6', { rough: 0.15 })), 0.95);
    if (w > 1) { S.box(cx, 0.006, cz - 0.1, 0.12, 0.03, 0.05, '#e6ddca', 0.86, 0.9, 'rise'); S.box(cx, 0.036, cz - 0.1, 0.13, 0.006, 0.06, '#7a5a45', 0.9, 0.92, 'drop'); }
    for (let i = 0; i < 14 * w; i++) tree(S, m + 0.03 + hash(seed, i, 91) * (w - 0.14), h - m - 0.3 + hash(seed, i, 92) * 0.27, 0.8 + hash(seed, i, 93) * 0.5, ta());
  } else if (type === 'office') {
    for (let i = 0; i < 6; i++) tree(S, v0[0] - v0[2] / 2 + i * (v0[2] / 5), v0[1] + v0[3] / 2 + 0.09, 0.9, ta());
    S.mesh(slab(g, v0[2], 0.05, v0[0], v0[1] + v0[3] / 2 + 0.045, 0.007, mat('#d8cfbc')), 0.9);
  } else {
    for (let x = lot[0] + 0.1; x < lot[2]; x += 0.22) tree(S, x, (lot[1] + lot[3]) / 2 + 0.03, 0.7, ta());
    S.box(m + 0.07, 0, h - 0.035, 0.014, 0.13, 0.014, '#5c6166', 0.95, 0.965, 'rise'); S.box(m + 0.07, 0.1, h - 0.035, 0.075, 0.05, 0.012, accent, 0.965); // pylon sign by the road
  }
  for (let x = m + 0.05; x < w - m; x += 0.11) tree(S, x, h - 0.022, 0.8, ta());
  for (let z = m + 0.05; z < h - m; z += 0.11) tree(S, w - 0.022, z, 0.8, ta());
  let li = 0;
  for (let x = lot[0] + 0.12; x < lot[2] - 0.05; x += 0.26) for (let z = lot[1] + 0.06; z < lot[3]; z += 0.2) { const a = 0.93 + 0.004 * (li++ % 8); S.box(x, 0, z, 0.005, 0.085, 0.005, '#4a4f55', a, a + 0.012, 'rise'); S.glow(x, 0.083, z, 0.022, 0.004, 0.022, a + 0.015); }

  const sg = new THREE.Group(); g.add(sg);
  const sl = signLines(type, tenants, leased, name); monument(sg, w - m - 0.13, h - 0.018, firm, sl.lines, sl.vacant, 1.15);
  if (leased < 0.999) { const v = type === 'mf' ? vols[vols.length - 1] : v0; banner(sg, v[0], y0 + Math.min(v[4] * 0.8, v[4] - 0.012), v[1] + v[3] / 2 + 0.004, Math.min(0.22, v[2] * 0.7), 'NOW LEASING'); }
  S.rig(sg, 0.975);
  if (!S.live) carLot(S, lot[0], lot[1], lot[2], lot[3], type === 'retail' ? 0.06 + leased * 0.62 : 0.08 + leased * 0.68, seed);
}

// ---------- people, forklifts and the ribbon ----------

/** Small figures that walk back and forth inside a rectangle of the site: crews during construction, visitors once it is open. */
function people(g: THREE.Group, n: number, x0: number, z0: number, x1: number, z1: number, seed: number, cols: string[], hardhat = false): (time: number) => void {
  const body = new THREE.InstancedMesh(UNIT, mat('#ffffff'), n), head = new THREE.InstancedMesh(UNIT, mat('#ffffff'), n), o = new THREE.Object3D(), col = new THREE.Color();
  const path = Array.from({ length: n }, (_, i) => ({ ax: x0 + hash(seed, i, 11) * (x1 - x0), az: z0 + hash(seed, i, 12) * (z1 - z0), bx: x0 + hash(seed, i, 13) * (x1 - x0), bz: z0 + hash(seed, i, 14) * (z1 - z0), sp: 0.05 + hash(seed, i, 15) * 0.05, ph: hash(seed, i, 16) * 9 }));
  for (let i = 0; i < n; i++) { body.setColorAt(i, col.set(cols[Math.floor(hash(seed, i, 17) * cols.length)])); head.setColorAt(i, col.set(hardhat ? (i % 3 ? '#f4f1ea' : '#f2c230') : ['#e0b08a', '#c68e62', '#8d5a3b', '#f0c9a4'][i % 4])); }
  body.castShadow = true; body.frustumCulled = head.frustumCulled = false; g.add(body, head);
  return (time) => {
    for (let i = 0; i < n; i++) {
      const p = path[i], len = Math.hypot(p.bx - p.ax, p.bz - p.az) || 1, u = (time * p.sp) / len + p.ph, f = Math.abs(((u % 2) + 2) % 2 - 1), e = Math.min(1, Math.max(0, f * 1.3 - 0.15)), walking = e > 0 && e < 1;
      const x = p.ax + (p.bx - p.ax) * e, z = p.az + (p.bz - p.az) * e, bob = walking ? Math.abs(Math.sin(time * 9 + i)) * 0.0012 : 0;
      o.rotation.set(0, Math.atan2(p.bx - p.ax, p.bz - p.az), 0);
      o.position.set(x, 0.013 + bob, z); o.scale.set(0.007, 0.014, 0.005); o.updateMatrix(); body.setMatrixAt(i, o.matrix);
      o.position.set(x, 0.0235 + bob, z); o.scale.set(0.0055, 0.0055, 0.0055); o.updateMatrix(); head.setMatrixAt(i, o.matrix);
    }
    body.instanceMatrix.needsUpdate = head.instanceMatrix.needsUpdate = true;
  };
}
/** A forklift shuttling along a line in a working yard or truck court. */
function forklift(g: THREE.Group, ax: number, az: number, bx: number, bz: number, seed: number): (time: number) => void {
  const f = new THREE.Group(); g.add(f);
  box(f, 0.018, 0.014, 0.026, 0, 0.004, 0, mat('#e0b23f')); box(f, 0.016, 0.014, 0.012, 0, 0.018, -0.005, mat('#2f3336')); box(f, 0.003, 0.034, 0.003, 0.006, 0.004, 0.014, mat('#3a3d40')); box(f, 0.003, 0.034, 0.003, -0.006, 0.004, 0.014, mat('#3a3d40')); box(f, 0.02, 0.012, 0.016, 0, 0.012, 0.024, mat('#b98a55'));
  const ang = Math.atan2(bx - ax, bz - az), len = Math.hypot(bx - ax, bz - az) || 1;
  return (time) => { const u = (time * 0.07) / len + seed, k = Math.abs(((u % 2) + 2) % 2 - 1), e = k * k * (3 - 2 * k); f.position.set(ax + (bx - ax) * e, 0, az + (bz - az) * e); f.rotation.y = ang + (Math.floor(u) % 2 ? Math.PI : 0); };
}
/** Opening day: a ribbon across the drive, balloons, and a small crowd. Stays up for a month. */
function ribbon(g: THREE.Group, w: number, h: number, seed: number): (time: number) => void {
  const x = w / 2, z = h - 0.03, span2 = 0.2;
  for (const sx of [-1, 1]) box(g, 0.006, 0.04, 0.006, x + (sx * span2) / 2, 0, z, mat('#e9e4d8'));
  box(g, span2, 0.007, 0.002, x, 0.028, z, mat('#c9302c'), false);
  const cols = ['#c9302c', '#f2c230', '#2f6fb5', '#f4f1ea', '#d9622b', '#3d8a5a'], n = 8, im = new THREE.InstancedMesh(BALL, mat('#ffffff', { rough: 0.4 }), n), o = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < n; i++) im.setColorAt(i, c.set(cols[i % cols.length]));
  im.frustumCulled = false; g.add(im);
  const crowd = people(g, 9, x - 0.14, z - 0.1, x + 0.14, z - 0.02, seed + 9, STREET);
  return (time) => {
    for (let i = 0; i < n; i++) { const sx = i < n / 2 ? -1 : 1, k = i % (n / 2); o.position.set(x + (sx * span2) / 2 + Math.sin(time * 1.3 + i) * 0.004 + (k - 1.5) * 0.006, 0.055 + k * 0.012 + Math.sin(time * 1.7 + i * 2) * 0.003, z + Math.cos(time * 1.1 + i) * 0.004); o.scale.set(0.02, 0.024, 0.02); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }
    im.instanceMatrix.needsUpdate = true; crowd(time);
  };
}

// ---------- the site at its current stage ----------

const MATS = () => ({ box: mat('#ffffff'), ball: mat('#ffffff', { rough: 1 }), glow: GLOW as THREE.Material });
const GEOMS = { box: UNIT as THREE.BufferGeometry, ball: BALL as THREE.BufferGeometry, glow: UNIT as THREE.BufferGeometry };

/** The model for a site at its current stage, plus the people and machines moving on it. */
export function buildSite(p: Parcel, d: Deal | undefined, o: SiteOpts = {}): SiteModel {
  const g = new THREE.Group(), w = p.tile.w, h = p.tile.h, t = tex(), firm = o.firm ?? '', lite = !!o.lite;
  g.position.set(p.tile.x, 0, p.tile.y);
  const seed = p.tile.x * 131 + p.tile.y * 17, short = p.name.replace(/ \(.*\)/, ''), anims: ((time: number) => void)[] = [];
  const done = (S: Stage): SiteModel => {
    const mats: ReturnType<typeof MATS> & { sbox?: THREE.Material; sglow?: THREE.Material } = MATS();
    if (S.swapping && o.swap) { const sw = o.swap; mats.sbox = sw(mats.box); mats.sglow = sw(GLOW); for (const m of S.swapMeshes) m.material = Array.isArray(m.material) ? m.material.map(sw) : sw(m.material); }
    S.attach(g, mats, GEOMS);
    if (S.swapping && o.swap) for (const m of [S.swapped('sbox'), ...S.swapMeshes]) if (m) m.customDepthMaterial = DEPTH_OUT; // and they stop casting shadows where a kit building has taken over
    if (S.moving) anims.push((time) => S.anim(time));
    return { group: g, slots: S.swapping && S.slots.length ? S.slots : undefined, anim: anims.length ? (time) => { for (const a of anims) a(time); } : undefined, setProgress: S.live ? (q) => S.set(q) : undefined };
  };

  if (p.status === 'rival') {
    // a rival firm's project: the same buildings the player would put up, in the rival's colours, going up on their schedule
    const rv = o.rival ?? { type: 'spec' as DealType, prog: 1, leased: 1 }, live = rv.prog < 1, S = new Stage(live, lite), RIVAL = '#4f6f8a';
    S.swapping = !live && !!o.swap;
    const who = rv.leased >= 0.999 ? ['Fully leased'] : [], owner = rv.firm ?? ''; // their name is on the monument sign, not yours
    if (rv.type === 'ios') yard(S, g, w, h, { ios: { surface: 'stabilized', security: 'basic' } }, rv.leased, who, seed, short, owner);
    else if (rv.type === 'spec') spec(S, g, w, h, { coverage: 0.35, clear: 32, extras: false }, rv.leased, seed, RIVAL, who, short, owner);
    else commercial(S, g, w, h, rv.type, false, rv.leased, seed, RIVAL, who, short, owner);
    if (live && !lite) anims.push(people(g, Math.round(5 * w), 0.08, 0.08, w - 0.08, h - 0.1, seed, HIVIS, true));
    return done(S);
  }

  const pre = !d || ['dd', 'entitlement', 'predev'].includes(d.phase);
  if (pre && p.existing) {
    // an existing property is already standing: show it as built, with a sale sign out front
    const ex = p.existing, ls = ex.type === 'mf' ? Math.min(1, (ex.occ ?? 0) / 0.94) : Math.min(1, ex.leases.reduce((a, l) => a + l.share, 0));
    const who = ex.leases.map((l) => l.tenant), tired = ex.cond === 'tired', S = new Stage(false, lite), owner = '';
    if (ex.type === 'ios') yard(S, g, w, h, { ios: { surface: tired ? 'gravel' : 'stabilized', security: 'basic' } }, ls, who, seed, short, owner);
    else if (ex.type === 'spec') spec(S, g, w, h, { coverage: 0.35, clear: tired ? 28 : 32, extras: false }, ls, seed, tired ? '#8d8676' : '#3f6f8f', who, short, owner);
    else commercial(S, g, w, h, ex.type, false, ls, seed, tired ? '#8d8676' : '#3f6f8f', who, short, owner);
    sign(g, w * 0.28, h - 0.05, d ? ['UNDER CONTRACT'] : ['FOR SALE', ex.type === 'ios' ? `${p.acres} ACRES` : ex.type === 'mf' ? `${Math.round(ex.sf / 900)} UNITS` : `${Math.round(ex.sf / 1000)}K SF`], d ? '#d9622b' : '#fbf6e9', d ? '#ffffff' : '#b3402e', 1.7);
    if (ls > 0.05 && !lite) {
      if (ex.type === 'ios') { anims.push(forklift(g, w * 0.25, h * 0.55, w * 0.75, h * 0.7, seed % 7)); anims.push(people(g, 3, 0.1, h * 0.6, w - 0.1, h - 0.1, seed, HIVIS, true)); }
      else if (ex.type === 'spec') { anims.push(forklift(g, w * 0.2, h - 0.2, w * 0.7, h - 0.16, seed % 7)); anims.push(people(g, 4, 0.1, h - 0.24, w - 0.1, h - 0.08, seed, HIVIS, true)); }
      else anims.push(people(g, Math.round((ex.type === 'retail' ? 14 : 9) * w * Math.min(1, ls + 0.2)), 0.08, ex.type === 'mf' ? h - 0.3 : h * 0.34, w - 0.08, h - 0.07, seed, STREET));
    }
    return done(S);
  }
  if (pre) {
    const S = new Stage(false, lite);
    slab(g, w - 0.04, h - 0.04, w / 2, h / 2, 0.004, texMat(t.vacant, w * 2, h * 2));
    if (p.floodPct > 0) slab(g, (w - 0.04) * p.floodPct, h - 0.04, w - 0.02 - ((w - 0.04) * p.floodPct) / 2, h / 2, 0.006, mat('#4f8fb5', { opacity: 0.45, rough: 0.3 }));
    for (const [x, z] of [[0.02, 0.02], [w - 0.02, 0.02], [w - 0.02, h - 0.02], [0.02, h - 0.02]]) S.box(x, 0, z, 0.01, 0.035, 0.01, '#e8e0cc');
    for (let i = 0; i < 5 + w * 3; i++) tree(S, 0.1 + hash(seed, i, 1) * (w - 0.2), 0.08 + hash(seed, i, 2) * (h - 0.4), 1.1 + hash(seed, i, 3) * 0.9);
    for (let i = 0; i < 26 * w; i++) S.ball(0.05 + hash(seed, i, 4) * (w - 0.1), 0, 0.05 + hash(seed, i, 5) * (h - 0.1), 0.02 + hash(seed, i, 6) * 0.02, 0.012, 0.02 + hash(seed, i, 7) * 0.02, i % 2 ? '#8a9a52' : '#a39a5c'); // scrub and tall grass
    if (!d) {
      sign(g, w * 0.5, h - 0.08, p.offMarket ? ['OFF MARKET', `${p.acres} ACRES`] : ['FOR SALE', `${p.acres} ACRES`], p.offMarket ? '#5f4a94' : '#fbf6e9', p.offMarket ? '#ffffff' : '#b3402e', 1.5);
    } else {
      sign(g, w * 0.5, h - 0.08, d.phase === 'dd' ? ['UNDER CONTRACT'] : d.phase === 'entitlement' ? ['ZONING CASE', 'PUBLIC HEARING'] : ['COMING SOON', COMING[d.type]], '#d9622b', '#ffffff', 1.5);
      // survey stakes with flagging, and the consultant's truck
      for (let i = 0; i < 6 + w * 4; i++) { const x = 0.06 + hash(seed, i, 11) * (w - 0.12), z = 0.06 + hash(seed, i, 12) * (h - 0.12); S.box(x, 0, z, 0.004, 0.03, 0.004, '#6b4f35'); S.box(x + 0.008, 0.022, z, 0.016, 0.009, 0.002, '#f06a2a'); }
      S.box(w * 0.3, 0.004, h - 0.16, 0.03, 0.02, 0.06, '#f4f1ea', -1, -1, 'pop', { r: 0.3 }); S.box(w * 0.3, 0, h - 0.16, 0.028, 0.008, 0.05, '#2a2c2e', -1, -1, 'pop', { r: 0.3 });
      if (!lite) anims.push(people(g, 2, w * 0.2, h * 0.3, w * 0.8, h * 0.8, seed, HIVIS, true)); // surveyors
    }
    return done(S);
  }

  const dd = d!, building = dd.phase === 'construction' && !!dd.con, live = building && !dd.acq; // a purchased property stays standing while it is renovated
  const leased = dd.type === 'mf' ? Math.min(1, dd.occ / 0.94) : Math.min(1, dd.leases.reduce((s, l) => s + l.share, 0));
  const tenants = dd.leases.map((l) => l.tenant), S = new Stage(live, lite);
  if (dd.type === 'ios') yard(S, g, w, h, dd, leased, tenants, seed, short, firm);
  else if (dd.type === 'spec') spec(S, g, w, h, dd.spec, leased, seed, '#d9622b', tenants, short, firm);
  else commercial(S, g, w, h, dd.type, dd.spec.extras || dd.reno === 'reposition', leased, seed, '#d9622b', tenants, short, firm);
  if (building && dd.acq) { for (let i = 0; i < 5; i++) S.box(0.1 + i * 0.05, 0.004, h - 0.1, 0.03, 0.02 + (i % 2) * 0.012, 0.03, i % 2 ? '#e0b23f' : '#c8a66a'); S.box(w - 0.2, 0.004, h - 0.1, 0.1, 0.03, 0.035, '#f4f1ea'); } // renovation: scaffold, dumpsters and a job trailer

  const open = ['leasing', 'operations', 'sold'].includes(dd.phase), occ = dd.type === 'mf' ? dd.occ : dd.leases.reduce((a, l) => a + l.share, 0);
  if (building && !lite) anims.push(people(g, Math.round(7 * w), 0.08, 0.08, w - 0.08, h - 0.1, seed, HIVIS, true));
  else if (open && occ > 0.05 && !lite) {
    if (dd.type === 'ios') { anims.push(forklift(g, w * 0.25, h * 0.55, w * 0.75, h * 0.7, seed % 7)); anims.push(people(g, 3, 0.1, h * 0.6, w - 0.1, h - 0.1, seed, HIVIS, true)); }
    else if (dd.type === 'spec') { anims.push(forklift(g, w * 0.2, h - 0.2, w * 0.7, h - 0.16, seed % 7)); anims.push(people(g, 4, 0.1, h - 0.24, w - 0.1, h - 0.08, seed, HIVIS, true)); }
    else anims.push(people(g, Math.round((dd.type === 'retail' ? 14 : 9) * w * Math.min(1, occ + 0.2)), 0.08, dd.type === 'mf' ? h - 0.3 : h * 0.34, w - 0.08, h - 0.07, seed, STREET));
  }
  if (justOpened(dd, o.day)) anims.push(ribbon(g, w, h, seed));
  return done(S);
}
