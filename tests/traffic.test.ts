// Build 10 phase 4: the lane graph vehicles drive on, and how they behave on it.
import { describe, expect, it } from 'vitest';
import { roadNet } from '../src/content/roads';
import '../src/content/world';
import { H, W } from '../src/render/layout';
import { CYCLE, nodeKey, signalFor, signalPhase, streets } from '../src/render/streets';
import { ARTERIAL, CAR_LEN, COLLECTOR, DRIVE, FREEWAY, HIGHWAY, LOCAL, RAMP, SPEED, TRUCK_LEN, Traffic, density, graph } from '../src/render/traffic';

const g = graph();
const run = (tr: Traffic, seconds: number, t0 = 0, cx = 48, cz = 38, simR = 200, each?: (t: number) => void) => { const dt = 1 / 30; for (let t = t0; t < t0 + seconds; t += dt) { tr.step(dt, t, cx, cz, simR, 0); each?.(t); } return t0 + seconds; };

describe('the lane graph', () => {
  it('has a pair of one-way links for every block of surface road, each the reverse of the other', () => {
    const net = roadNet(), blocks = net.hEdge.reduce((a, c) => a + (c ? 1 : 0), 0) + net.vEdge.reduce((a, c) => a + (c ? 1 : 0), 0);
    let grid = 0;
    for (let l = 0; l < g.staticLinks; l++) if (g.kind[l] >= ARTERIAL && g.kind[l] <= LOCAL && g.rev[l] >= 0) { grid++; expect(g.la[g.rev[l]]).toBe(g.lb[l]); expect(g.lb[g.rev[l]]).toBe(g.la[l]); expect(g.len[l]).toBeCloseTo(1, 5); }
    expect(grid).toBe(blocks * 2);
  });
  it('gives every link a length, a line to follow and two ends', () => {
    for (let l = 0; l < g.staticLinks; l++) {
      expect(g.len[l]).toBeGreaterThanOrEqual(0.0199); expect(g.pn[l]).toBeGreaterThanOrEqual(2); expect(g.la[l]).toBeGreaterThanOrEqual(0); expect(g.lb[l]).toBeGreaterThanOrEqual(0);
      expect(g.pc[g.ps[l] + g.pn[l] - 1]).toBeCloseTo(g.len[l], 3);
      // it starts and ends at its nodes (ramps join the freeway a lane's width to the side)
      const p = g.ps[l], q = p + g.pn[l] - 1;
      expect(Math.hypot(g.px[p] - g.nx[g.la[l]], g.pz[p] - g.nz[g.la[l]])).toBeLessThan(0.08); expect(Math.hypot(g.px[q] - g.nx[g.lb[l]], g.pz[q] - g.nz[g.lb[l]])).toBeLessThan(0.08);
    }
  });
  it('has exits and entrances joining the freeways to the streets, and no way to get stuck', () => {
    const kinds = new Array(7).fill(0); for (let l = 0; l < g.staticLinks; l++) kinds[g.kind[l]]++;
    expect(kinds[FREEWAY]).toBeGreaterThan(50); expect(kinds[HIGHWAY]).toBeGreaterThan(20); expect(kinds[RAMP]).toBeGreaterThan(100);
    let off = 0, on = 0;
    for (let l = 0; l < g.staticLinks; l++) if (g.kind[l] === RAMP) { const a = g.la[l] < (W + 1) * (H + 1), b = g.lb[l] < (W + 1) * (H + 1); if (!a && b) off++; if (a && !b) on++; }
    expect(off).toBeGreaterThan(50); expect(Math.abs(off - on)).toBeLessThan(3);
    // every link leads somewhere, unless it runs off the edge of the map
    let dead = 0;
    for (let l = 0; l < g.staticLinks; l++) { const n = g.lb[l]; if (g.outS[n + 1] === g.outS[n] && !g.edge[n]) dead++; }
    expect(dead).toBe(0);
  });
  it('knows where the rails cross the streets', () => {
    expect(g.crossings.length).toBeGreaterThan(20);
    let marked = 0; for (let l = 0; l < g.staticLinks; l++) if (g.crossId[l] >= 0) { marked++; expect(g.crossAt[l]).toBeGreaterThan(0.1); expect(g.crossAt[l]).toBeLessThan(0.9); expect(g.kind[l]).toBeGreaterThanOrEqual(ARTERIAL); }
    expect(marked).toBeGreaterThanOrEqual(g.crossings.length);
  });
});

describe('traffic', () => {
  it('fills the roads, keeps moving, and never puts two vehicles in the same place', () => {
    const tr = new Traffic(700, 3); tr.fill(600);
    expect(tr.active).toBeGreaterThan(540);
    run(tr, 60);
    expect(tr.active).toBeGreaterThan(450);
    let moving = 0, turned = 0;
    const byLink = new Map<number, number[]>();
    for (let i = 0; i < tr.cap; i++) if (tr.on[i]) { expect(Number.isFinite(tr.x[i]) && Number.isFinite(tr.z[i]) && Number.isFinite(tr.h[i])).toBe(true); expect(tr.x[i]).toBeGreaterThan(-1); expect(tr.x[i]).toBeLessThan(W + 1); expect(tr.v[i]).toBeLessThanOrEqual(SPEED[FREEWAY] * 1.6); if (tr.v[i] > 0.05) moving++; if (g.kind[tr.link[i]] !== FREEWAY) turned++; (byLink.get(tr.link[i]) ?? byLink.set(tr.link[i], []).get(tr.link[i])!).push(i); }
    expect(moving).toBeGreaterThan(tr.active * 0.5); expect(turned).toBeGreaterThan(50);
    for (const list of byLink.values()) { list.sort((a, b) => tr.s[a] - tr.s[b]); for (let k = 1; k < list.length; k++) expect(tr.s[list[k]] - tr.s[list[k - 1]], 'bumper to bumper at least').toBeGreaterThanOrEqual(tr.length(list[k]) - 1e-4); }
    expect(TRUCK_LEN).toBeGreaterThan(CAR_LEN);
  });
  it('replays the same from the same seed, and differently from another', () => {
    const a = new Traffic(300, 5), b = new Traffic(300, 5), c = new Traffic(300, 6);
    for (const t of [a, b, c]) { t.fill(250); run(t, 10); }
    expect(Array.from(a.x)).toEqual(Array.from(b.x)); expect(Array.from(a.x)).not.toEqual(Array.from(c.x));
  });
  it('stops for a red light and goes on green', () => {
    const tr = new Traffic(900, 11); tr.fill(850);
    // watch every vehicle approaching a signal: does it cross the stop line while its light is red?
    const LINE = 0.055, remBefore = new Float32Array(tr.cap), linkBefore = new Int32Array(tr.cap).fill(-1);
    let ranRed = 0, wentGreen = 0, waited = 0, tPrev = 0;
    run(tr, 75, 0, 48, 38, 200, (t) => {
      for (let i = 0; i < tr.cap; i++) {
        const l = tr.on[i] ? tr.link[i] : -1;
        if (l < 0 || !(g.kind[l] >= ARTERIAL && g.kind[l] <= LOCAL) || g.sig[g.lb[l]] < 0) { linkBefore[i] = -1; continue; }
        const rem = g.len[l] - tr.s[i], red = (at: number) => signalFor(signalPhase(g.sig[g.lb[l]], at), g.ns[l] === 1) === 2;
        if (linkBefore[i] === l && remBefore[i] >= LINE && rem < LINE) { if (red(tPrev) && red(t)) ranRed++; else wentGreen++; }
        if (red(t) && tr.v[i] < 0.005 && rem < 0.25) waited++;
        remBefore[i] = rem; linkBefore[i] = l;
      }
      tPrev = t;
    });
    expect(wentGreen).toBeGreaterThan(100); expect(waited).toBeGreaterThan(100);
    expect(ranRed).toBe(0);
    expect(CYCLE).toBeGreaterThan(10);
  });
  it('is busier at rush hour than at midday, and quiet at night', () => {
    expect(density(8)).toBeGreaterThan(density(12.5)); expect(density(17.5)).toBeGreaterThan(density(12.5)); expect(density(12.5)).toBeGreaterThan(density(2) * 2);
    for (let h = 0; h < 24; h += 0.5) { expect(density(h)).toBeGreaterThan(0.15); expect(density(h)).toBeLessThanOrEqual(1); }
    const tr = new Traffic(600, 4); tr.fill(500);
    tr.target = 150; run(tr, 90);
    expect(tr.active).toBeLessThan(260); // trips end as vehicles reach an intersection and are not replaced
    tr.target = 500; run(tr, 20, 90);
    expect(tr.active).toBeGreaterThan(420);
  });
  it('only simulates in full near the camera, and starts no trip where it would be seen', () => {
    const tr = new Traffic(600, 9); tr.fill(500); tr.step(1 / 30, 0, 65, 45, 8, 6);
    const seen = new Uint8Array(tr.cap); for (let i = 0; i < tr.cap; i++) seen[i] = tr.on[i];
    const dt = 1 / 30;
    for (let t = dt; t < 30; t += dt) {
      tr.step(dt, t, 65, 45, 8, 6);
      for (let i = 0; i < tr.cap; i++) { if (tr.on[i] && !seen[i]) expect(Math.abs(tr.x[i] - 65) < 5 && Math.abs(tr.z[i] - 45) < 5, 'a vehicle appeared in view').toBe(false); seen[i] = tr.on[i]; }
    }
    let near = 0, far = 0; for (let i = 0; i < tr.cap; i++) if (tr.on[i]) { if (tr.full[i]) near++; else far++; }
    expect(near).toBeGreaterThan(0); expect(far).toBeGreaterThan(near);
  });
  it('gathers where the camera is looking, and follows when it moves', () => {
    const tr = new Traffic(600, 5); tr.fill(300);
    const dt = 1 / 30, near = (cx: number, cz: number, r: number) => { let n = 0; for (let i = 0; i < tr.cap; i++) if (tr.on[i] && Math.abs(tr.x[i] - cx) <= r && Math.abs(tr.z[i] - cz) <= r) n++; return n; };
    const spread = near(65, 45, 14);
    tr.target = 300;
    for (let t = 0; t < 20; t += dt) tr.step(dt, t, 65, 45, 10, 9, 12);
    expect(tr.active).toBeGreaterThan(240); expect(near(65, 45, 14.5)).toBe(tr.active); // all of it within reach of the view
    expect(near(65, 45, 14)).toBeGreaterThan(spread * 3);
    // new trips started outside the view and drove in
    let fresh = 0; const was = Uint8Array.from(tr.on);
    for (let t = 20; t < 30; t += dt) { tr.step(dt, t, 65, 45, 10, 9, 12); for (let i = 0; i < tr.cap; i++) { if (tr.on[i] && !was[i]) { fresh++; expect(Math.max(Math.abs(tr.x[i] - 65), Math.abs(tr.z[i] - 45))).toBeGreaterThan(8.9); } was[i] = tr.on[i]; } }
    expect(fresh).toBeGreaterThan(0);
    // the camera goes to Fort Worth: the traffic is there within moments
    for (let t = 30; t < 33; t += dt) tr.step(dt, t, 25, 47, 10, 0, 12);
    expect(near(65, 45, 14)).toBe(0); expect(near(25, 47, 14.5)).toBeGreaterThan(200);
  });
  it('stops at a rail crossing while the gates are down', () => {
    const tr = new Traffic(900, 13); tr.fill(850);
    tr.closed.fill(1);
    const side = new Int8Array(tr.cap), on = new Int32Array(tr.cap).fill(-1); let crossed = 0, held = 0;
    run(tr, 40, 0, 48, 38, 200, () => {
      for (let i = 0; i < tr.cap; i++) {
        const l = tr.on[i] ? tr.link[i] : -1;
        if (l >= 0 && g.crossId[l] >= 0) { const s = tr.s[i] < g.crossAt[l] * g.len[l] - 0.04 ? -1 : 1; if (on[i] === l && side[i] === -1 && s === 1) crossed++; if (s === -1 && tr.v[i] < 0.005 && g.crossAt[l] * g.len[l] - tr.s[i] < 0.12) held++; side[i] = s; on[i] = l; } else on[i] = -1;
      }
    });
    expect(held).toBeGreaterThan(20); expect(crossed).toBe(0);
    tr.closed.fill(0); let after = 0;
    run(tr, 20, 40, 48, 38, 200, () => { for (let i = 0; i < tr.cap; i++) { const l = tr.on[i] ? tr.link[i] : -1; if (l >= 0 && g.crossId[l] >= 0) { const s = tr.s[i] < g.crossAt[l] * g.len[l] - 0.04 ? -1 : 1; if (on[i] === l && side[i] === -1 && s === 1) after++; side[i] = s; on[i] = l; } else on[i] = -1; } });
    expect(after).toBeGreaterThan(5);
  });
  it('sends trucks to a site, lets them stop there, and sends them back out', () => {
    const net = roadNet(), id = 'bluemound', r = net.site[id], tr = new Traffic(400, 21);
    tr.fill(200);
    const ix = r.drive[0] + (r.side === 'W' ? 0.4 : r.side === 'E' ? -0.4 : 0), iz = r.drive[1] + (r.side === 'S' ? -0.4 : r.side === 'N' ? 0.4 : 0);
    tr.setSites([{ id, x: r.drive[0], z: r.drive[1], ix, iz, rate: 6 }]);
    let parkedSeen = 0, inbound = 0;
    const t = run(tr, 150, 0, 48, 38, 200, () => { for (let i = 0; i < tr.cap; i++) if (tr.on[i]) { if (tr.parked[i]) { parkedSeen++; expect(Math.hypot(tr.x[i] - ix, tr.z[i] - iz)).toBeLessThan(0.12); expect(tr.truck[i]).toBe(1); } if (tr.goal[i] === 0) inbound++; } });
    expect(inbound).toBeGreaterThan(0); expect(tr.arrivals).toBeGreaterThanOrEqual(3); expect(parkedSeen).toBeGreaterThan(60);
    // they leave again: after the calls stop, the driveway empties
    tr.setSites([{ id, x: r.drive[0], z: r.drive[1], ix, iz, rate: 0 }]);
    run(tr, 180, t); // trucks already on their way still arrive, unload and go
    let left = 0; for (let i = 0; i < tr.cap; i++) if (tr.on[i] && (tr.parked[i] || g.kind[tr.link[i]] === DRIVE)) left++;
    expect(left).toBe(0);
    // and a site that is sold or gone takes its driveway with it
    tr.setSites([{ id, x: r.drive[0], z: r.drive[1], ix, iz, rate: 6 }]); run(tr, 40, t + 180); tr.setSites([]);
    for (let i = 0; i < tr.cap; i++) if (tr.on[i]) { expect(tr.goal[i]).toBe(-1); expect(g.kind[tr.link[i]]).not.toBe(DRIVE); }
    expect(nodeKey(1, 1)).toBe(W + 2); expect(streets().signals.length).toBeGreaterThan(0); expect(COLLECTOR).toBe(3);
  });
});
