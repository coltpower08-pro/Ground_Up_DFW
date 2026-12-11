// Build 10 phase 4: trains that work the intermodal yards, crossing gates, and planes that keep to the runway heading.
import { describe, expect, it } from 'vitest';
import { GLOSSARY } from '../src/content/glossary';
import '../src/content/world';
import * as S from '../src/engine/sim';
import { botPlay } from './helpers/bot';
import { AIRPORTS, INTERMODALS, RAILS } from '../src/render/layout';
import { CAR_GAP, LINE_SPEED, ON_GROUND, RUNWAYS, TURN, flight, gatesDown, runTrain, strip, type Fix, type Train } from '../src/render/life';
import { graph } from '../src/render/traffic';

const train = (stops: number[]): Train => ({ rail: 0, d: 0, v: LINE_SPEED, hold: 0, next: stops.length ? 0 : -1, stops, total: 40, cars: 12 });

describe('trains', () => {
  it('slow into a yard, stand there, and pull out again', () => {
    const tr = train([12, 30]), dt = 1 / 30;
    let stood = 0, at = -1, slowest = 9, fastestNear = 0, t = 0;
    for (; t < 400 && tr.next < 1; t += dt) {
      const before = tr.v; runTrain(tr, dt, 10);
      expect(tr.v - before).toBeLessThanOrEqual(0.05 * dt + 1e-9); // never lurches forward
      if (tr.hold > 0) { stood += dt; at = tr.d; }
      if (tr.d > 11.6 && tr.d < 12 && tr.hold === 0) fastestNear = Math.max(fastestNear, tr.v);
      slowest = Math.min(slowest, tr.v);
    }
    expect(at).toBeGreaterThan(11.95); expect(at).toBeLessThanOrEqual(12.001); // stopped at the yard, not past it
    expect(stood).toBeGreaterThan(9.5); expect(stood).toBeLessThan(10.5);
    expect(fastestNear).toBeLessThan(LINE_SPEED); expect(slowest).toBe(0);
    // away again, up to line speed, and on to the next yard
    let top = 0; for (let k = 0; k < 20 / dt; k++) { runTrain(tr, dt, 10); top = Math.max(top, tr.v); }
    expect(top).toBeCloseTo(LINE_SPEED, 5); expect(tr.d).toBeGreaterThan(13);
    for (let k = 0; k < 120 / dt && tr.hold === 0; k++) runTrain(tr, dt, 10);
    expect(tr.d).toBeCloseTo(30, 1);
  });
  it('run off the map and come back in at the other end', () => {
    const tr = train([]), dt = 1 / 30; let wrapped = false, last = 0;
    for (let k = 0; k < 400 / dt; k++) { last = tr.d; runTrain(tr, dt, 10); if (tr.d < last) { wrapped = true; expect(last).toBeGreaterThan(40 + 12 * CAR_GAP); expect(tr.d).toBeLessThan(0); } } // the whole train was off the map first
    expect(wrapped).toBe(true);
  });
  it('have a stop where a line passes an intermodal yard', () => {
    // the same rule the map uses: a yard within a tile and a half of the track
    let served = 0;
    for (const [ix, iz] of INTERMODALS) for (const r of RAILS) for (let k = 0; k < r.length - 1; k++) {
      const ax = r[k][0], az = r[k][1], dx = r[k + 1][0] - ax, dz = r[k + 1][1] - az, f = Math.max(0, Math.min(1, ((ix - ax) * dx + (iz - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(ax + dx * f - ix, az + dz * f - iz) < 1.6) { served++; break; }
    }
    expect(served).toBeGreaterThanOrEqual(INTERMODALS.length);
  });
  it('bring the gates down before they reach a crossing and let them up once the last car is clear', () => {
    const tr = train([]), dt = 1 / 30, X = 20; let down = 0, first = -1, lastDown = -1;
    for (let t = 0; t < 110; t += dt) {
      runTrain(tr, dt, 10);
      const shut = gatesDown(tr, X);
      if (shut) { down += dt; if (first < 0) first = tr.d; lastDown = tr.d; }
      if (tr.d >= X && tr.d - tr.cars * CAR_GAP <= X) expect(shut).toBe(true); // never open with a train on the crossing
    }
    expect(first).toBeLessThan(X - 1); expect(X - first).toBeLessThan(2.5); // a few seconds' warning, not minutes
    expect(lastDown - tr.cars * CAR_GAP).toBeGreaterThan(X); expect(lastDown - tr.cars * CAR_GAP).toBeLessThan(X + 0.4);
    expect(down).toBeLessThan(15);
    // a train standing in a yard just short of the crossing keeps them down
    const held = train([19.8]); for (let t = 0; t < 80 && held.hold === 0; t += dt) runTrain(held, dt, 10);
    expect(held.hold).toBeGreaterThan(0); expect(gatesDown(held, X)).toBe(true);
  });
  it('have crossings to close: every one the traffic knows about is on a real line', () => {
    const xs = graph().crossings; expect(xs.length).toBeGreaterThan(10);
    for (const x of xs) { expect(RAILS[x.rail]).toBeTruthy(); expect(x.d).toBeGreaterThanOrEqual(0); }
  });
});

describe('planes', () => {
  const fix: Fix = { x: 0, y: 0, z: 0, hx: 0, hz: 0, pitch: 0, vis: false };
  it('use the real runway headings', () => {
    expect(RUNWAYS['DFW Airport'].hdg).toBeGreaterThan(170); expect(RUNWAYS['DFW Airport'].hdg).toBeLessThan(185); // 17/35 and 18/36
    expect(RUNWAYS['Love Field'].hdg).toBeGreaterThan(125); expect(RUNWAYS['Love Field'].hdg).toBeLessThan(140); // 13/31
    expect(RUNWAYS['Alliance Airport'].hdg).toBeGreaterThan(155); expect(RUNWAYS['Alliance Airport'].hdg).toBeLessThan(170); // 16/34
    for (const a of AIRPORTS) expect(RUNWAYS[a.name]).toBeTruthy();
  });
  it('keep every runway, taxiway and gate inside its airport', () => {
    for (const a of AIRPORTS) RUNWAYS[a.name].strips.forEach((_, k) => {
      const s = strip(a.x, a.y, a.name, k)!;
      for (const [x, z] of [[s.x0, s.z0], [s.x0 + s.ux * s.len, s.z0 + s.uz * s.len], [s.gx, s.gz]]) { expect(x).toBeGreaterThan(a.x - 0.05); expect(x).toBeLessThan(a.x + a.w + 0.05); expect(z).toBeGreaterThan(a.y - 0.05); expect(z).toBeLessThan(a.y + a.h + 0.05); }
    });
  });
  it('land and take off straight down the runway, and stay on the ground in between', () => {
    for (const a of AIRPORTS) RUNWAYS[a.name].strips.forEach((_, k) => {
      const s = strip(a.x, a.y, a.name, k)!, off = (f: Fix) => Math.abs((f.x - s.x0) * -s.uz + (f.z - s.z0) * s.ux), along = (f: Fix) => (f.x - s.x0) * s.ux + (f.z - s.z0) * s.uz;
      let lastY = 99, lastAlong = -99;
      for (let u = 0; u < 16; u += 0.1) { const f = flight(u, s, fix); expect(off(f)).toBeLessThan(1e-6); expect(f.y).toBeLessThanOrEqual(lastY + 1e-9); expect(along(f)).toBeGreaterThanOrEqual(lastAlong - 1e-9); lastY = f.y; lastAlong = along(f); expect(f.hx).toBeCloseTo(s.ux, 9); } // approach and roll-out
      expect(flight(11, s, fix).y).toBeCloseTo(ON_GROUND, 6); expect(along(flight(11, s, fix))).toBeGreaterThan(0); expect(along(flight(15.9, s, fix))).toBeLessThan(s.len); // touches down on the runway and stops on it
      for (let u = 16; u < 53; u += 0.1) expect(flight(u, s, fix).y).toBe(ON_GROUND); // taxiing
      expect(flight(30, s, fix).x).toBeCloseTo(s.gx, 9); expect(flight(30, s, fix).z).toBeCloseTo(s.gz, 9); // at the gate
      lastY = 0; lastAlong = -99;
      for (let u = 46; u < 62; u += 0.1) { const f = flight(u, s, fix); expect(off(f)).toBeLessThan(1e-6); expect(f.y).toBeGreaterThanOrEqual(lastY - 1e-9); expect(along(f)).toBeGreaterThanOrEqual(lastAlong - 1e-9); lastY = f.y; lastAlong = along(f); } // take-off roll and climb
      expect(along(flight(52.9, s, fix))).toBeLessThan(s.len); expect(flight(61.9, s, fix).y).toBeGreaterThan(1.5); // off the ground before the end, and well up by the time it goes
      expect(flight(63, s, fix).vis).toBe(false);
    });
  });
  it('never jump from one place to another', () => {
    const a = AIRPORTS[0], s = strip(a.x, a.y, a.name, 0)!; let px = 0, pz = 0, py = 0, first = true;
    for (let u = 0; u < 62; u += 1 / 60) { const f = flight(u, s, { ...fix }); if (!first) expect(Math.hypot(f.x - px, f.z - pz, f.y - py)).toBeLessThan(0.06); px = f.x; pz = f.z; py = f.y; first = false; }
    expect(TURN).toBeGreaterThan(62);
  });
});

describe('teaching', () => {
  it('explains truck trips and at-grade crossings once an industrial tenant comes looking', () => {
    const keys = GLOSSARY.map((t) => t.key);
    expect(keys).toContain('tripgen'); expect(keys).toContain('atgrade'); expect(new Set(keys).size).toBe(keys.length);
    const fresh = S.newGame(3); expect(fresh.almanac).not.toContain('tripgen');
    const g = botPlay(S.newGame(3), 6);
    expect(g.deals.some((d) => d.leases.length > 0)).toBe(true);
    expect(g.almanac).toContain('tripgen'); expect(g.almanac).toContain('atgrade');
  });
});
