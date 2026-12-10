// A construction timeline for one site. Every part of a site model is registered with the stretch of the job in which
// it goes up (0 = closing, 1 = finished) and how it arrives: popped in, rising from the ground, lowered by the crane,
// tilted up off the slab, or wiped across the lot. set(p) moves only the parts whose state changed, so a job advances
// smoothly a day at a time instead of jumping between a few fixed pictures.
import * as THREE from 'three';

export type Kind = 'pop' | 'rise' | 'drop' | 'tiltX' | 'tiltZ' | 'wipeX' | 'wipeZ';
export interface PartOpts { /** when it disappears again (forms, braces, machines) */ out?: number; /** turn about the vertical axis */ r?: number; /** which way a wipe runs or a panel lies: +1 or -1 */ dir?: number; /** when it first appears, if earlier than the start of its move */ from?: number }
interface Part { a: number; b: number; out: number; from: number; kind: Kind; x: number; y: number; z: number; w: number; h: number; d: number; r: number; dir: number; color: string }
interface MeshPart { mesh: THREE.Mesh; a: number; b: number; out: number; kind: 'show' | 'rise' | 'wipeX' | 'wipeZ'; dir: number; x: number; y: number; z: number; sx: number; sy: number; sz: number; maps: { t: THREE.Texture; rx: number; ry: number }[] }
interface Rig { g: THREE.Object3D; a: number; out: number; fn?: (time: number, p: number, g: THREE.Object3D) => void }
type Bucket = 'box' | 'ball' | 'glow' | 'sbox' | 'sglow';
const BUCKETS: Bucket[] = ['box', 'ball', 'glow', 'sbox', 'sglow'];
/** A building that a kit model can stand in for up close: what kind, where its footprint is (site coordinates), how tall, and which way it faces. */
export interface Slot { kind: 'ware' | 'shop' | 'mid' | 'tower'; x: number; z: number; w: number; h: number; d: number; r: number }

const ALWAYS = -1, NEVER = 9, DROP = 0.14;
const ease = (k: number) => k * k * (3 - 2 * k);
const span = (p: number, a: number, b: number) => (b <= a ? (p >= a ? 1 : 0) : Math.min(1, Math.max(0, (p - a) / (b - a))));
const o3 = new THREE.Object3D(), col = new THREE.Color(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class Stage {
  p = -1;
  private parts: Record<Bucket, Part[]> = { box: [], ball: [], glow: [], sbox: [], sglow: [] };
  /** Set while the parts being registered belong to a building that kit models can replace. Only matters when swapping is on. */
  zone = false;
  /** Keep the replaceable building in draw calls of its own, so the map can fade it out where kit models take over. */
  swapping = false;
  readonly slots: Slot[] = [];
  readonly swapMeshes: THREE.Mesh[] = [];
  private ims: Partial<Record<Bucket, THREE.InstancedMesh>> = {};
  private meshes: MeshPart[] = [];
  private rigs: Rig[] = [];
  /** live: the job is under way, so temporary works are built and parts keep their timing. lite: skip the extras (Low quality). */
  constructor(readonly live: boolean, readonly lite = false) {}

  private add(bucket: Bucket, x: number, y: number, z: number, w: number, h: number, d: number, color: string, a: number, b: number, kind: Kind, o: PartOpts) {
    const out = o.out ?? NEVER;
    if (!this.live) { if (out <= 1) return; a = b = ALWAYS; } // a finished site has no temporary works and nothing left to animate
    if (this.swapping && this.zone) bucket = bucket === 'box' ? 'sbox' : bucket === 'glow' ? 'sglow' : bucket;
    this.parts[bucket].push({ a, b: Math.max(a, b), out, from: o.from ?? a, kind, x, y, z, w, h, d, r: o.r ?? 0, dir: o.dir ?? 1, color });
  }
  /** A box standing on (x, y, z), w wide, h tall, d deep. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, a = ALWAYS, b = a, kind: Kind = 'pop', o: PartOpts = {}) { this.add('box', x, y, z, w, h, d, color, a, b, kind, o); }
  /** A rounded blob (tree crowns, scrub, spoil heaps). */
  ball(x: number, y: number, z: number, w: number, h: number, d: number, color: string, a = ALWAYS, b = a, kind: Kind = 'pop', o: PartOpts = {}) { this.add('ball', x, y, z, w, h, d, color, a, b, kind, o); }
  /** A light fitting: dark by day, glowing at night. */
  glow(x: number, y: number, z: number, w: number, h: number, d: number, a = ALWAYS, b = a, o: PartOpts = {}) { this.add('glow', x, y, z, w, h, d, '#ffffff', a, b, 'pop', o); }
  /** Something that exists only while the job is under way. */
  temp(x: number, y: number, z: number, w: number, h: number, d: number, color: string, a: number, out: number, b = a, kind: Kind = 'pop', o: PartOpts = {}) { if (this.live) this.add('box', x, y, z, w, h, d, color, a, b, kind, { ...o, out }); }
  /** A textured mesh already placed at full size: shown from a, or grown between a and b. maps are the textures whose repeat should follow a wipe or rise. */
  mesh(mesh: THREE.Mesh, a = ALWAYS, b = a, kind: MeshPart['kind'] = 'show', o: { out?: number; dir?: number; maps?: THREE.Texture[] } = {}) {
    const out = o.out ?? NEVER;
    if (!this.live) { if (out <= 1) mesh.removeFromParent(); else if (this.swapping && this.zone) this.swapMeshes.push(mesh); return; }
    this.meshes.push({ mesh, a, b: Math.max(a, b), out, kind, dir: o.dir ?? 1, x: mesh.position.x, y: mesh.position.y, z: mesh.position.z, sx: mesh.scale.x, sy: mesh.scale.y, sz: mesh.scale.z, maps: (o.maps ?? []).map((t) => ({ t, rx: t.repeat.x, ry: t.repeat.y })) });
  }
  /** A group that is on site from a until out, optionally moved every frame. */
  rig(g: THREE.Object3D, a: number, out = NEVER, fn?: Rig['fn']) {
    if (!this.live) { if (out <= 1) g.removeFromParent(); else if (fn) this.rigs.push({ g, a: ALWAYS, out, fn }); return; }
    this.rigs.push({ g, a, out, fn });
  }

  /** Create the draw calls. Call once, after every part is registered. */
  attach(parent: THREE.Object3D, mats: Partial<Record<Bucket, THREE.Material>> & Record<'box' | 'ball' | 'glow', THREE.Material>, geoms: Record<'box' | 'ball' | 'glow', THREE.BufferGeometry>) {
    for (const k of BUCKETS) {
      const list = this.parts[k]; if (!list.length) continue;
      const base = k === 'sbox' ? 'box' : k === 'sglow' ? 'glow' : k, im = new THREE.InstancedMesh(geoms[base], mats[k] ?? mats[base], list.length);
      if (base !== 'glow') list.forEach((pt, i) => im.setColorAt(i, col.set(pt.color)));
      im.castShadow = base !== 'glow'; im.receiveShadow = base !== 'glow'; im.frustumCulled = false;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.ims[k] = im; parent.add(im);
    }
    this.set(this.live ? 0 : 1);
    if (!this.live) { this.parts = { box: [], ball: [], glow: [], sbox: [], sglow: [] }; this.meshes = []; }
  }

  /** The draw call holding the replaceable building's boxes or lights, if it has any. */
  swapped(k: 'sbox' | 'sglow') { return this.ims[k]; }

  /** Move the job to progress p (0 to 1). */
  set(p: number) {
    const first = this.p < 0, lo = Math.min(this.p, p), hi = Math.max(this.p, p);
    if (!first && Math.abs(p - this.p) < 1e-5) return;
    for (const k of BUCKETS) {
      const im = this.ims[k]; if (!im) continue;
      const list = this.parts[k]; let dirty = false;
      for (let i = 0; i < list.length; i++) {
        const pt = list[i];
        // nothing about this part changed if both ends of the step are before it appears, after it settles, or after it has gone
        if (!first && (hi < pt.from || (lo >= pt.b && hi < pt.out) || lo >= pt.out)) continue;
        dirty = true;
        if (p < pt.from || p >= pt.out) { im.setMatrixAt(i, ZERO); continue; }
        const e = ease(span(p, pt.a, pt.b));
        o3.rotation.set(0, pt.r, 0);
        if (pt.kind === 'pop') { if (e <= 0) { im.setMatrixAt(i, ZERO); continue; } o3.position.set(pt.x, pt.y + (pt.h * e) / 2, pt.z); o3.scale.set(pt.w * e, pt.h * e, pt.d * e); }
        else if (pt.kind === 'rise') { if (e <= 0) { im.setMatrixAt(i, ZERO); continue; } o3.position.set(pt.x, pt.y + (pt.h * e) / 2, pt.z); o3.scale.set(pt.w, pt.h * e, pt.d); }
        else if (pt.kind === 'drop') { if (e <= 0) { im.setMatrixAt(i, ZERO); continue; } o3.position.set(pt.x, pt.y + pt.h / 2 + (1 - e) * DROP, pt.z); o3.scale.set(pt.w, pt.h, pt.d); }
        else if (pt.kind === 'wipeX') { if (e <= 0) { im.setMatrixAt(i, ZERO); continue; } o3.position.set(pt.x - (pt.dir * pt.w * (1 - e)) / 2, pt.y + pt.h / 2, pt.z); o3.scale.set(pt.w * e, pt.h, pt.d); }
        else if (pt.kind === 'wipeZ') { if (e <= 0) { im.setMatrixAt(i, ZERO); continue; } o3.position.set(pt.x, pt.y + pt.h / 2, pt.z - (pt.dir * pt.d * (1 - e)) / 2); o3.scale.set(pt.w, pt.h, pt.d * e); }
        else {
          // a wall panel cast flat on the slab, then tilted up about its bottom edge
          const th = (1 - e) * (Math.PI / 2) * 0.985, s = Math.sin(th), c = Math.cos(th), lift = 0.002 * (1 - e);
          if (pt.kind === 'tiltX') { o3.rotation.set(th * pt.dir, 0, 0); o3.position.set(pt.x, pt.y + (pt.h / 2) * c + lift, pt.z + (pt.h / 2) * s * pt.dir); }
          else { o3.rotation.set(0, 0, -th * pt.dir); o3.position.set(pt.x + (pt.h / 2) * s * pt.dir, pt.y + (pt.h / 2) * c + lift, pt.z); }
          o3.scale.set(pt.w, pt.h, pt.d);
        }
        o3.updateMatrix(); im.setMatrixAt(i, o3.matrix);
      }
      if (dirty) im.instanceMatrix.needsUpdate = true;
    }
    for (const m of this.meshes) {
      if (!first && (hi < m.a || (lo >= m.b && hi < m.out) || lo >= m.out)) continue;
      const e = ease(span(p, m.a, m.b)), on = p >= m.a && p < m.out && e > 0;
      m.mesh.visible = on; if (!on) continue;
      if (m.kind === 'rise') { m.mesh.scale.y = m.sy * e; m.mesh.position.y = m.y - (m.sy * (1 - e)) / 2; for (const t of m.maps) t.t.repeat.y = Math.max(0.05, t.ry * e); }
      else if (m.kind === 'wipeX') { m.mesh.scale.x = m.sx * e; m.mesh.position.x = m.x - (m.dir * m.sx * (1 - e)) / 2; for (const t of m.maps) t.t.repeat.x = Math.max(0.05, t.rx * e); }
      else if (m.kind === 'wipeZ') { m.mesh.scale.z = m.sz * e; m.mesh.position.z = m.z - (m.dir * m.sz * (1 - e)) / 2; for (const t of m.maps) t.t.repeat.y = Math.max(0.05, t.ry * e); }
    }
    for (const r of this.rigs) r.g.visible = p >= r.a && p < r.out;
    this.p = p;
  }

  /** Move the machines and anything else that runs on the clock rather than on progress. */
  anim(time: number) { for (const r of this.rigs) if (r.fn && r.g.visible) r.fn(time, this.p, r.g); }
  get moving() { return this.rigs.some((r) => r.fn); }
}
