// Build 10 phase 3: signals, streetlights and corner retail are laid out from the road network by rule.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { roadNet } from '../src/content/roads';
import '../src/content/world';
import { DEPTH_IN, DEPTH_OUT, RING, fade, fadeOutCopy, mark } from '../src/render/fade';
import { GROUND, H, W, blockAt, industry, isTaken, urbanity } from '../src/render/layout';
import { Stage } from '../src/render/stage';
import { CYCLE, inCorner, nodeKey, signalFor, signalPhase, streets } from '../src/render/streets';

describe('traffic signals', () => {
  const st = streets(), net = roadNet();
  const eh = (x: number, y: number) => (x >= 0 && x < W ? net.hEdge[y * W + x] : 0), ev = (x: number, y: number) => (y >= 0 && y < H ? net.vEdge[y * (W + 1) + x] : 0);
  it('stand only where an arterial meets another main road, never on a plain bend', () => {
    expect(st.signals.length).toBeGreaterThan(300);
    for (const s of st.signals) {
      const legs = [eh(s.x - 1, s.z), eh(s.x, s.z), ev(s.x, s.z - 1), ev(s.x, s.z)];
      expect(legs.filter((c) => c === 3).length).toBeGreaterThanOrEqual(2);
      expect(legs.filter((c) => c >= 2).length).toBeGreaterThanOrEqual(3);
      expect(st.signalAt.get(nodeKey(s.x, s.z))).toBe(s);
    }
  });
  it('never show green both ways, and give each direction a green, a yellow and a red every cycle', () => {
    for (const off of [0, 7, 23]) {
      const seen = { ns: new Set<number>(), ew: new Set<number>() };
      for (let t = 0; t < CYCLE; t += 0.25) {
        const ph = signalPhase(off, t), ns = signalFor(ph, true), ew = signalFor(ph, false);
        expect(ns === 2 || ew === 2).toBe(true); // one direction is always held on red
        seen.ns.add(ns); seen.ew.add(ew);
      }
      expect([...seen.ns].sort()).toEqual([0, 1, 2]); expect([...seen.ew].sort()).toEqual([0, 1, 2]);
    }
  });
  it('go green to yellow to red, never straight from green to red, and repeat every cycle', () => {
    let prev = signalFor(signalPhase(0, 0), true);
    for (let t = 0.1; t < CYCLE * 2; t += 0.1) { const now = signalFor(signalPhase(0, t), true); if (prev === 0 && now !== 0) expect(now).toBe(1); if (prev === 1 && now !== 1) expect(now).toBe(2); prev = now; }
    expect(signalPhase(5, 3)).toBe(signalPhase(5, 3 + CYCLE)); expect(signalPhase(5, -1)).toBe(signalPhase(5, CYCLE - 1));
    // neighbouring signals are not all in step
    expect(new Set(st.signals.slice(0, 40).map((s) => s.off)).size).toBeGreaterThan(8);
  });
});

describe('streetlights', () => {
  const st = streets(), net = roadNet();
  it('line the arterials and frontage roads, off the pavement, inside the map', () => {
    expect(st.lights.length).toBeGreaterThan(1000);
    let onArterial = 0;
    for (const l of st.lights) {
      expect(l.x).toBeGreaterThan(0); expect(l.z).toBeGreaterThan(0); expect(l.x).toBeLessThan(W); expect(l.z).toBeLessThan(H);
      const dz = Math.abs(l.z - Math.round(l.z)), dx = Math.abs(l.x - Math.round(l.x));
      if ((dz > 0.04 && dz < 0.07 && net.hEdge[Math.round(l.z) * W + Math.floor(l.x)] === 3) || (dx > 0.04 && dx < 0.07 && net.vEdge[Math.floor(l.z) * (W + 1) + Math.round(l.x)] === 3)) onArterial++;
    }
    expect(onArterial).toBeGreaterThan(st.lights.length * 0.5);
    expect([...st.lightsBy.values()].reduce((a, v) => a + v.length, 0)).toBe(st.lights.length);
  });
});

describe('corner retail', () => {
  const st = streets();
  it('goes only on signalized corners in built-up areas, on open ground', () => {
    expect(st.corners.length).toBeGreaterThan(150);
    for (const c of st.corners) {
      const tx = c.x + (c.sx < 0 ? -1 : 0), tz = c.z + (c.sz < 0 ? -1 : 0);
      expect(st.signalAt.has(nodeKey(c.x, c.z))).toBe(true);
      expect(blockAt(tx, tz)).toBe(0); expect(isTaken(tx, tz)).toBe(false); // never on a site, a freeway, a lake or an airport
      expect(GROUND[tz * W + tx]).not.toBe(3); expect(industry(tx, tz)).toBe(0); // downtown has towers and industrial parks have warehouses
      expect(urbanity(tx, tz)).toBeGreaterThan(0.25); expect(c.u).toBeCloseTo(urbanity(tx, tz), 6);
    }
  });
  it('builds out more corners where it is busier', () => {
    const share = (lo: number, hi: number) => { const sig = st.signals.flatMap((s) => [[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([dx, dz]) => [s.x + dx, s.z + dz])).filter(([x, z]) => x >= 0 && z >= 0 && x < W && z < H && blockAt(x, z) === 0 && !isTaken(x, z) && GROUND[z * W + x] !== 3 && industry(x, z) === 0 && urbanity(x, z) > lo && urbanity(x, z) <= hi); return st.corners.filter((c) => c.u > lo && c.u <= hi).length / Math.max(1, sig.length); };
    expect(share(0.6, 1)).toBeGreaterThan(share(0.25, 0.45));
  });
  it('clears houses out of its own quarter of the tile and no further', () => {
    const c = st.corners[0];
    expect(inCorner(c, c.x + c.sx * 0.2, c.z + c.sz * 0.2)).toBe(true);
    expect(inCorner(c, c.x - c.sx * 0.2, c.z + c.sz * 0.2)).toBe(false); // across the street
    expect(inCorner(c, c.x + c.sx * 0.8, c.z + c.sz * 0.2)).toBe(false); // the far half of the tile keeps its houses
  });
});

describe('the hand-over between far-view shapes and kit models', () => {
  it('patches a material once, keys its program by mode, and gives the same far-view copy every time', () => {
    const m = new THREE.MeshStandardMaterial(), a = fade(m.clone(), 'in'), b = fade(m.clone(), 'out'), w = fade(m.clone(), 'in', true);
    expect(new Set([a.customProgramCacheKey(), b.customProgramCacheKey(), w.customProgramCacheKey(), m.customProgramCacheKey()]).size).toBe(4);
    m.userData.night = 1.3;
    const c1 = fadeOutCopy(m), c2 = fadeOutCopy(m);
    expect(c1).toBe(c2); expect(c1).not.toBe(m); expect(c1.userData.night).toBe(1.3);
    expect(RING.value.z).toBeLessThan(0); // off until the map turns it on
  });
  it('marks an object for the shadow and ambient-occlusion passes', () => {
    const o = mark(new THREE.Mesh(), 'out'), i = mark(new THREE.Mesh(), 'in');
    expect(o.customDepthMaterial).toBe(DEPTH_OUT); expect(i.customDepthMaterial).toBe(DEPTH_IN);
    expect(o.position.y).toBeGreaterThan(0); expect(i.position.y).toBeGreaterThan(o.position.y); expect(i.position.y).toBeLessThan(0.001);
  });
  it('keeps a replaceable building in draw calls of its own only when asked to', () => {
    const UNIT = new THREE.BoxGeometry(1, 1, 1), M = new THREE.MeshBasicMaterial(), SM = new THREE.MeshBasicMaterial();
    const build = (swapping: boolean) => { const s = new Stage(false), g = new THREE.Group(); s.swapping = swapping; s.box(0, 0, 0, 1, 1, 1, '#fff'); s.zone = true; s.box(1, 0, 0, 1, 1, 1, '#fff'); s.box(2, 0, 0, 1, 1, 1, '#fff'); s.slots.push({ kind: 'ware', x: 1, z: 0, w: 2, h: 1, d: 1, r: 0 }); s.zone = false; s.attach(g, { box: M, ball: M, glow: M, sbox: SM }, { box: UNIT, ball: UNIT, glow: UNIT }); return { s, g }; };
    const plain = build(false), swap = build(true);
    expect(plain.g.children.length).toBe(1); expect((plain.g.children[0] as THREE.InstancedMesh).count).toBe(3); expect(plain.s.swapped('sbox')).toBeUndefined();
    expect(swap.g.children.length).toBe(2); expect(swap.s.swapped('sbox')!.count).toBe(2); expect(swap.s.swapped('sbox')!.material).toBe(SM);
  });
});
