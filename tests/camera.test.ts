// Build 10 phase 4: how the map camera moves. Eased, never jumping, and the ground stays under the cursor.
import { describe, expect, it } from 'vitest';
import { MAX_DIST, MIN_DIST, Rig } from '../src/render/camera';

const start = { tx: 40, tz: 30, dist: 20, az: 0, pol: 0.8 };
const rig = () => new Rig(96, 76, start);
/** Run for a while at 60 frames a second, and report the biggest single-frame move of the look-at point, in camera distances. */
function run(r: Rig, seconds: number, each?: () => void) {
  let worst = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) { const x = r.cam.tx, z = r.cam.tz; r.step(1 / 60); worst = Math.max(worst, Math.hypot(r.cam.tx - x, r.cam.tz - z) / r.cam.dist); each?.(); }
  return worst;
}

describe('the map camera', () => {
  it('eases after its goal: no jump, no overshoot, and it gets there', () => {
    const r = rig(); r.rotate(1); r.tilt(0.3); r.zoomAt(0.25);
    expect(r.cam.az).toBe(0); expect(r.cam.dist).toBe(20); // nothing has moved yet
    let last = r.cam.dist, lastAz = 0;
    run(r, 1.2, () => { expect(r.cam.dist).toBeLessThanOrEqual(last + 1e-9); expect(r.cam.az).toBeGreaterThanOrEqual(lastAz - 1e-9); expect(r.cam.az).toBeLessThanOrEqual(1 + 1e-9); last = r.cam.dist; lastAz = r.cam.az; });
    expect(r.cam.dist).toBeCloseTo(5, 2); expect(r.cam.az).toBeCloseTo(1, 3); expect(r.cam.pol).toBeCloseTo(1.1, 3); expect(r.moving).toBe(false);
  });
  it('takes the first step of a zoom gently however hard the wheel is spun', () => {
    const r = rig(); for (let i = 0; i < 6; i++) r.zoomAt(0.6);
    r.step(1 / 60);
    expect(r.cam.dist).toBeGreaterThan(20 * 0.8); // a fifth of the way at most in one frame
  });
  it('keeps the ground under the cursor fixed all the way through a wheel zoom', () => {
    const r = rig(), ox = 0.31, oz = -0.22, px = r.cam.tx + r.cam.dist * ox, pz = r.cam.tz + r.cam.dist * oz;
    r.zoomAt(0.5, ox, oz); r.zoomAt(0.5, ox, oz);
    run(r, 1, () => { expect(r.cam.tx + r.cam.dist * ox).toBeCloseTo(px, 6); expect(r.cam.tz + r.cam.dist * oz).toBeCloseTo(pz, 6); });
    expect(r.cam.dist).toBeCloseTo(5, 2);
  });
  it('stays inside its limits', () => {
    const r = rig(); for (let i = 0; i < 40; i++) r.zoomAt(0.5); run(r, 2); expect(r.cam.dist).toBeCloseTo(MIN_DIST, 3);
    for (let i = 0; i < 40; i++) r.zoomAt(2); r.tilt(9); run(r, 2); expect(r.cam.dist).toBeCloseTo(MAX_DIST, 2); expect(r.cam.pol).toBeLessThanOrEqual(1.3);
    r.moveTo(-50, 900); run(r, 2); expect(r.cam.tx).toBeCloseTo(0, 3); expect(r.cam.tz).toBeCloseTo(76, 3);
  });
  it('follows a dragging hand exactly, then glides to a stop after a flick', () => {
    const r = rig(); r.stop(); r.held = true;
    for (let i = 0; i < 10; i++) { r.pan(0.2, 0.1, 1 / 60); r.step(1 / 60); }
    expect(r.cam.tx).toBeCloseTo(42, 6); expect(r.cam.tz).toBeCloseTo(31, 6); // under the hand, with no lag
    r.release(0.01);
    const x0 = r.cam.tx; let lastStep = Infinity, x = x0;
    run(r, 3, () => { const d = r.cam.tx - x; expect(d).toBeGreaterThanOrEqual(-1e-9); expect(d).toBeLessThanOrEqual(lastStep + 1e-9); lastStep = d; x = r.cam.tx; });
    expect(r.cam.tx - x0).toBeGreaterThan(0.5); expect(r.cam.tx - x0).toBeLessThan(6); // carried on, but not far
    expect(r.moving).toBe(false);
  });
  it('stays put when the hand had stopped before letting go, and stops gliding when grabbed', () => {
    const a = rig(); a.held = true; for (let i = 0; i < 10; i++) a.pan(0.2, 0, 1 / 60); a.release(0.4);
    const ax = a.cam.tx; run(a, 1); expect(a.cam.tx).toBeCloseTo(ax, 6);
    const b = rig(); b.held = true; for (let i = 0; i < 10; i++) b.pan(0.2, 0, 1 / 60); b.release(0); run(b, 0.2);
    b.stop(); b.held = true; const bx = b.cam.tx; run(b, 1); expect(b.cam.tx).toBeCloseTo(bx, 6);
  });
  it('glides round after a spin as well', () => {
    const r = rig(); r.held = true; for (let i = 0; i < 10; i++) { r.turn(0.03, 0, 1 / 60); r.step(1 / 60); }
    expect(r.cam.az).toBeCloseTo(0.3, 6); r.release(0);
    run(r, 3); expect(r.cam.az).toBeGreaterThan(0.4); expect(r.cam.az).toBeLessThan(1.2); expect(r.moving).toBe(false);
  });
  it('flies to a site: starts and ends gently and lands exactly', () => {
    const r = rig(); r.flyTo(44, 33, 6, 0.95);
    expect(r.flying).toBe(true);
    const steps: number[] = []; let x = r.cam.tx, z = r.cam.tz;
    run(r, 2, () => { steps.push(Math.hypot(r.cam.tx - x, r.cam.tz - z)); x = r.cam.tx; z = r.cam.tz; });
    expect(r.flying).toBe(false);
    expect(r.cam.tx).toBeCloseTo(44, 6); expect(r.cam.tz).toBeCloseTo(33, 6); expect(r.cam.dist).toBeCloseTo(6, 6); expect(r.cam.pol).toBeCloseTo(0.95, 6);
    const peak = Math.max(...steps), moving = steps.filter((s) => s > 1e-9);
    expect(steps[0]).toBeLessThan(peak * 0.1); expect(moving[moving.length - 1]).toBeLessThan(peak * 0.1); // slow away, slow in
    expect(moving.length).toBeGreaterThan(25); expect(moving.length).toBeLessThan(110); // between about half a second and two
  });
  it('pulls back in the middle of a long hop, and takes longer over it than a short one', () => {
    const far = rig(); far.snap({ tx: 10, tz: 10, dist: 5 }); far.flyTo(85, 60, 5);
    let high = 0, n = 0; run(far, 3, () => { high = Math.max(high, far.cam.dist); if (far.flying) n++; });
    expect(high).toBeGreaterThan(5 * 1.5); expect(far.cam.dist).toBeCloseTo(5, 6);
    const near = rig(); near.snap({ tx: 10, tz: 10, dist: 5 }); near.flyTo(12, 11, 5);
    let m = 0, top = 0; run(near, 3, () => { if (near.flying) m++; top = Math.max(top, near.cam.dist); });
    expect(top).toBeCloseTo(5, 6); expect(n).toBeGreaterThan(m);
  });
  it('drops a flight the moment the player takes hold', () => {
    const r = rig(); r.flyTo(80, 60, 6); run(r, 0.3); r.stop(); r.held = true;
    const x = r.cam.tx, d = r.cam.dist; run(r, 1);
    expect(r.cam.tx).toBeCloseTo(x, 6); expect(r.cam.dist).toBeCloseTo(d, 6);
  });
  it('a snap leaves nothing still moving', () => {
    const r = rig(); r.flyTo(80, 60, 6); run(r, 0.2); r.snap({ tx: 20, tz: 20, dist: 8 });
    expect(r.moving).toBe(false); run(r, 0.5); expect(r.cam.tx).toBe(20); expect(r.cam.dist).toBe(8);
  });
});
