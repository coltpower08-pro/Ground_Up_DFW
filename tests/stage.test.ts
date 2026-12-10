// Build 10 phase 2: the construction timeline that site models are built on, and the key that decides when a site is rebuilt.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { askPrice } from '../src/engine/proforma';
import * as S from '../src/engine/sim';
import { siteKey } from '../src/render/sites3d';
import { Stage } from '../src/render/stage';

const UNIT = new THREE.BoxGeometry(1, 1, 1), M = new THREE.MeshBasicMaterial();
const mats = { box: M, ball: M, glow: M }, geoms = { box: UNIT, ball: UNIT, glow: UNIT };
function read(st: Stage, parent: THREE.Group, i: number) {
  const im = parent.children.find((c) => (c as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh, m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  im.getMatrixAt(i, m);
  // a part that is not on site is a zero matrix, which three.js will not decompose
  if (m.elements[0] === 0 && m.elements[5] === 0 && m.elements[10] === 0 && m.elements[1] === 0 && m.elements[6] === 0) s.set(0, 0, 0); else m.decompose(p, q, s);
  void st; return { p, q, s, e: new THREE.Euler().setFromQuaternion(q) };
}

describe('the construction timeline', () => {
  it('keeps a part off site until its stage starts, grows it through the stage, then leaves it alone', () => {
    const st = new Stage(true), g = new THREE.Group();
    st.box(1, 0, 2, 0.4, 0.2, 0.6, '#fff', 0.3, 0.5, 'rise');
    st.attach(g, mats, geoms);
    expect(read(st, g, 0).s.length()).toBe(0); // progress 0
    st.set(0.29); expect(read(st, g, 0).s.length()).toBe(0);
    st.set(0.4); const mid = read(st, g, 0);
    expect(mid.s.y).toBeCloseTo(0.1, 5); expect(mid.s.x).toBeCloseTo(0.4, 5); expect(mid.p.y).toBeCloseTo(0.05, 5); // half height, standing on the ground
    st.set(0.5); const done = read(st, g, 0); expect(done.s.y).toBeCloseTo(0.2, 5); expect(done.p.y).toBeCloseTo(0.1, 5);
    st.set(0.9); expect(read(st, g, 0).s.y).toBeCloseTo(0.2, 5);
    st.set(0.1); expect(read(st, g, 0).s.length()).toBe(0); // and it runs backwards too, for a save loaded mid-job
  });
  it('tilts a wall panel up from flat on the slab to standing', () => {
    const st = new Stage(true), g = new THREE.Group();
    st.box(0, 0, 0, 1, 0.5, 0.02, '#fff', 0.4, 0.6, 'tiltX', { dir: 1, from: 0.25 });
    st.attach(g, mats, geoms);
    st.set(0.2); expect(read(st, g, 0).s.length()).toBe(0); // not cast yet
    st.set(0.3); const flat = read(st, g, 0);
    expect(Math.abs(flat.e.x)).toBeGreaterThan(1.5); expect(flat.p.y).toBeLessThan(0.02); expect(flat.p.z).toBeCloseTo(0.25, 2); // lying inside the building
    st.set(0.5); const half = read(st, g, 0); expect(half.p.y).toBeGreaterThan(0.1); expect(half.p.y).toBeLessThan(0.25);
    st.set(0.6); const up = read(st, g, 0);
    expect(up.e.x).toBeCloseTo(0, 5); expect(up.p.y).toBeCloseTo(0.25, 5); expect(up.p.z).toBeCloseTo(0, 5);
  });
  it('wipes a slab across from its starting edge', () => {
    const st = new Stage(true), g = new THREE.Group();
    st.box(5, 0, 0, 2, 0.1, 1, '#fff', 0, 1, 'wipeX'); st.box(5, 0, 0, 2, 0.1, 1, '#fff', 0, 1, 'wipeX', { dir: -1 });
    st.attach(g, mats, geoms); st.set(0.5);
    const a = read(st, g, 0), b = read(st, g, 1);
    expect(a.s.x).toBeCloseTo(1, 5); expect(a.p.x - a.s.x / 2).toBeCloseTo(4, 5); // west edge stays put
    expect(b.p.x + b.s.x / 2).toBeCloseTo(6, 5); // east edge stays put
  });
  it('takes temporary works away again, and a finished site never has them', () => {
    const live = new Stage(true), g = new THREE.Group();
    live.temp(0, 0, 0, 1, 1, 1, '#fff', 0.1, 0.6); live.box(0, 0, 0, 1, 1, 1, '#fff', 0.5);
    live.attach(g, mats, geoms);
    live.set(0.3); expect(read(live, g, 0).s.x).toBeCloseTo(1, 5); expect(read(live, g, 1).s.length()).toBe(0);
    live.set(0.7); expect(read(live, g, 0).s.length()).toBe(0); expect(read(live, g, 1).s.x).toBeCloseTo(1, 5);
    const fin = new Stage(false), h = new THREE.Group();
    fin.temp(0, 0, 0, 1, 1, 1, '#fff', 0.1, 0.6); fin.box(0, 0, 0, 1, 1, 1, '#fff', 0.5, 0.8, 'rise'); fin.box(0, 0, 0, 1, 1, 1, '#fff', 0.2, 0.2, 'pop', { out: 0.9 });
    fin.attach(h, mats, geoms);
    const im = h.children[0] as THREE.InstancedMesh;
    expect(im.count).toBe(1); expect(read(fin, h, 0).s.y).toBeCloseTo(1, 5); // only the permanent part, at full size
  });
  it('shows and hides meshes and machines on schedule, and follows a rise with the texture', () => {
    const st = new Stage(true), g = new THREE.Group(), tex = new THREE.Texture(); tex.repeat.set(4, 6);
    const tower = new THREE.Mesh(UNIT, M); tower.scale.set(1, 2, 1); tower.position.set(0, 1, 0); g.add(tower);
    const rig = new THREE.Group(); g.add(rig); let calls = 0;
    st.mesh(tower, 0.4, 0.8, 'rise', { maps: [tex] }); st.rig(rig, 0.2, 0.5, () => { calls++; });
    st.attach(g, mats, geoms);
    expect(tower.visible).toBe(false); expect(rig.visible).toBe(false);
    st.set(0.3); st.anim(1); expect(rig.visible).toBe(true); expect(calls).toBe(1); expect(tower.visible).toBe(false);
    st.set(0.6); st.anim(2); expect(rig.visible).toBe(false); expect(calls).toBe(1); // the machine has left and is no longer driven
    expect(tower.visible).toBe(true); expect(tower.scale.y).toBeCloseTo(1, 5); expect(tower.position.y).toBeCloseTo(0.5, 5); expect(tex.repeat.y).toBeCloseTo(3, 5); // half built: windows keep their size
    st.set(1); expect(tower.scale.y).toBeCloseTo(2, 5); expect(tower.position.y).toBeCloseTo(1, 5); expect(tex.repeat.y).toBeCloseTo(6, 5);
  });
  it('touches nothing when a step changes nothing', () => {
    const st = new Stage(true), g = new THREE.Group();
    st.box(0, 0, 0, 1, 1, 1, '#fff', 0.1, 0.2, 'rise'); st.box(0, 0, 0, 1, 1, 1, '#fff', 0.8, 0.9, 'rise');
    st.attach(g, mats, geoms); st.set(0.5);
    const im = g.children[0] as THREE.InstancedMesh, v = im.instanceMatrix.version;
    st.set(0.55); expect(im.instanceMatrix.version).toBe(v); // one part long finished, the other not started
    st.set(0.85); expect(im.instanceMatrix.version).toBeGreaterThan(v);
  });
});

describe('when a site model is rebuilt', () => {
  it('not for construction progress, but at completion, when a lease is signed, and when the ribbon comes down', () => {
    const g = S.newGame(5), p = g.parcels.find((x) => x.id === 'bluemound')!;
    let r = S.makeOffer(g, 'bluemound', 'ios', askPrice(g, p)); for (let i = 0; i < 40 && !r.ok; i++) r = S.makeOffer(g, 'bluemound', 'ios', askPrice(g, p));
    const d = g.deals[0]; expect(d).toBeTruthy();
    g.day = 400;
    d.phase = 'construction'; d.con = { daysTotal: 200, daysDone: 10, delayDays: 0, paidFrac: 0, hardBudget: 1, contingencyLeft: 0, overrun: 0, surprisesDone: true, doneDay: 0 };
    const early = siteKey(p, d, g.day); d.con.daysDone = 150; expect(siteKey(p, d, g.day)).toBe(early);
    d.phase = 'leasing'; d.con.daysDone = 200; d.con.doneDay = g.day;
    const opened = siteKey(p, d, g.day); expect(opened).not.toBe(early); expect(opened).toContain('new');
    expect(siteKey(p, d, g.day + 29)).toBe(opened); expect(siteKey(p, d, g.day + 31)).not.toBe(opened); // the ribbon stays up a month
    const vacant = siteKey(p, d, g.day + 40);
    d.leases.push({ tenant: 'Test Tenant', share: 1 } as never); expect(siteKey(p, d, g.day + 40)).not.toBe(vacant);
    const basic = siteKey(p, d, g.day + 40); d.ios.security = 'premium'; expect(siteKey(p, d, g.day + 40)).not.toBe(basic);
  });
});
