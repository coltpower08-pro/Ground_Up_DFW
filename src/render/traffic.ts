// Traffic for the 3D map. Vehicles drive a lane graph built from the road network: every surface street is a pair of
// one-way links, every freeway a chain of links with exits and entrances where a main street crosses it. Each vehicle
// follows the one ahead (speeding up, slowing down, keeping its distance), stops for red lights and lowered crossing
// gates, picks a way on at every intersection and turns. Trucks can be sent to a site and back out again.
// There is no three.js in here and nothing is allocated while it runs: all state is in typed arrays sized up front.
import { roadNet } from '../content/roads';
import { H, RAILS, ROADS, W, type XY } from './layout';
import { nodeKey, signalFor, signalPhase, streets } from './streets';

export const FREEWAY = 0, HIGHWAY = 1, ARTERIAL = 2, COLLECTOR = 3, LOCAL = 4, RAMP = 5, DRIVE = 6;
/** Cruising speed by kind of road, in tiles a second, and how far right of the centre line its lane runs. */
export const SPEED = [0.8, 0.62, 0.42, 0.32, 0.2, 0.34, 0.09], LANE = [0.058, 0.035, 0.0175, 0.0115, 0.008, 0, 0];
const INNER_LANE = 0.028, RAMP_BACK = 0.45, STOP_LINE = 0.075, MAX_SITES = 16;
/** Bumper-to-bumper length of a car and of a tractor-trailer, in tiles. */
export const CAR_LEN = 0.05, TRUCK_LEN = 0.17;
const ACC = 0.55, BRAKE = 0.9, GAP0 = 0.022, HEADWAY = 0.32, TURN_SPEED = 0.17;

export interface Crossing { x: number; z: number; rail: number; /** distance along the rail line */ d: number; /** true if the road runs north-south */ ns: boolean }
/** Somewhere trucks call: the driveway on the street, a point inside the site where they stop, and trips per minute. */
export interface SiteSpot { id: string; x: number; z: number; ix: number; iz: number; rate: number }

interface Build { nx: number[]; nz: number[]; la: number[]; lb: number[]; kind: number[]; lane: number[]; pts: number[][] }

export interface Graph {
  nodes: number; links: number; staticLinks: number; staticNodes: number;
  nx: Float32Array; nz: Float32Array; sig: Int16Array; edge: Uint8Array;
  la: Int32Array; lb: Int32Array; kind: Uint8Array; lane: Float32Array; len: Float32Array; ns: Uint8Array; rev: Int32Array;
  ps: Int32Array; pn: Int32Array; px: Float32Array; pz: Float32Array; pc: Float32Array;
  outS: Int32Array; outL: Int32Array; inS: Int32Array; inL: Int32Array;
  crossAt: Float32Array; crossId: Int16Array; crossings: Crossing[];
  /** Links worth starting a trip on, repeated in proportion to how busy they should be. */
  pick: Int32Array;
}

function cumulative(pts: XY[]): number[] { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return c; }
function pointAt(pts: XY[], cum: number[], d: number): XY {
  d = Math.max(0, Math.min(cum[cum.length - 1], d));
  for (let i = 1; i < pts.length; i++) if (d <= cum[i] || i === pts.length - 1) { const f = (d - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]; }
  return pts[0];
}
/** The stretch of a polyline between two distances along it, as flat x,z pairs, in the direction asked for. */
function slice(pts: XY[], cum: number[], d0: number, d1: number): number[] {
  const lo = Math.min(d0, d1), hi = Math.max(d0, d1), out: XY[] = [pointAt(pts, cum, lo)];
  for (let i = 1; i < pts.length - 1; i++) if (cum[i] > lo + 1e-4 && cum[i] < hi - 1e-4) out.push(pts[i]);
  out.push(pointAt(pts, cum, hi));
  if (d0 > d1) out.reverse();
  return out.flat();
}

let cached: Graph | null = null;
/** The lane graph, built once from the road network. */
export function graph(): Graph {
  if (cached) return cached;
  const net = roadNet(), st = streets(), b: Build = { nx: [], nz: [], la: [], lb: [], kind: [], lane: [], pts: [] };
  const GN = (W + 1) * (H + 1);
  for (let z = 0; z <= H; z++) for (let x = 0; x <= W; x++) { b.nx.push(x); b.nz.push(z); }
  const node = (x: number, z: number) => { b.nx.push(x); b.nz.push(z); return b.nx.length - 1; };
  const link = (a: number, c: number, kind: number, lane: number, pts: number[]) => { b.la.push(a); b.lb.push(c); b.kind.push(kind); b.lane.push(lane); b.pts.push(pts); return b.la.length - 1; };
  const eh = (x: number, y: number) => (x >= 0 && x < W && y >= 0 && y <= H ? net.hEdge[y * W + x] : 0), ev = (x: number, y: number) => (x >= 0 && x <= W && y >= 0 && y < H ? net.vEdge[y * (W + 1) + x] : 0);
  const CLS = [0, LOCAL, COLLECTOR, ARTERIAL];

  // surface streets: two one-way links for every block of road
  for (let y = 0; y <= H; y++) for (let x = 0; x < W; x++) { const c = eh(x, y); if (!c) continue; const p = nodeKey(x, y), q = nodeKey(x + 1, y); link(p, q, CLS[c], LANE[CLS[c]], [x, y, x + 1, y]); link(q, p, CLS[c], LANE[CLS[c]], [x + 1, y, x, y]); }
  for (let y = 0; y < H; y++) for (let x = 0; x <= W; x++) { const c = ev(x, y); if (!c) continue; const p = nodeKey(x, y), q = nodeKey(x, y + 1); link(p, q, CLS[c], LANE[CLS[c]], [x, y, x, y + 1]); link(q, p, CLS[c], LANE[CLS[c]], [x, y + 1, x, y]); }
  const gridLinks = b.la.length, hasRoad = new Uint8Array(GN);
  for (let i = 0; i < gridLinks; i++) hasRoad[b.la[i]] = 1;

  // freeways, highways and the named diagonal roads: a through lane each way, and on the outside a lane with an exit
  // before and an entrance after every main street it crosses
  const ends: { n: number; x: number; z: number; start: boolean; road: number; dx: number; dz: number }[] = [];
  const edgeNode: number[] = [];
  ROADS.forEach((r, ri) => {
    const pts = r.pts, cum = cumulative(pts), total = cum[cum.length - 1], kind = r.kind === 'interstate' ? FREEWAY : r.kind === 'highway' ? HIGHWAY : ARTERIAL;
    if (total < 2) return;
    const cross: { d: number; p: number; q: number }[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], seg = cum[i + 1] - cum[i];
      for (let k = Math.ceil(Math.min(ax, bx)); k <= Math.floor(Math.max(ax, bx)); k++) { if (Math.abs(bx - ax) < 1e-6) break; const f = (k - ax) / (bx - ax), z = az + (bz - az) * f, j = Math.floor(z); if (f > 0 && f < 1 && ev(k, j) >= 2) cross.push({ d: cum[i] + seg * f, p: nodeKey(k, j), q: nodeKey(k, j + 1) }); }
      for (let k = Math.ceil(Math.min(az, bz)); k <= Math.floor(Math.max(az, bz)); k++) { if (Math.abs(bz - az) < 1e-6) break; const f = (k - az) / (bz - az), x = ax + (bx - ax) * f, j = Math.floor(x); if (f > 0 && f < 1 && eh(j, k) >= 2) cross.push({ d: cum[i] + seg * f, p: nodeKey(j, k), q: nodeKey(j + 1, k) }); }
    }
    cross.sort((a, c) => a.d - c.d);
    // interchanges need room between them: keep a crossing only if it is well clear of the last one kept and of both ends
    const ic: typeof cross = []; for (const c of cross) if (c.d > 1 && c.d < total - 1 && (!ic.length || c.d - ic[ic.length - 1].d > 1.3)) ic.push(c);
    const atEdge = (p: XY) => p[0] < 1 || p[1] < 1 || p[0] > W - 1 || p[1] > H - 1;
    for (const dir of [1, -1]) {
      const from = dir > 0 ? 0 : total, to = dir > 0 ? total : 0, p0 = pointAt(pts, cum, from), p1 = pointAt(pts, cum, to);
      const n0 = node(p0[0], p0[1]), n1 = node(p1[0], p1[1]);
      const t0 = pointAt(pts, cum, from + dir * 0.4), t1 = pointAt(pts, cum, to - dir * 0.4);
      ends.push({ n: n0, x: p0[0], z: p0[1], start: true, road: ri, dx: t0[0] - p0[0], dz: t0[1] - p0[1] }, { n: n1, x: p1[0], z: p1[1], start: false, road: ri, dx: p1[0] - t1[0], dz: p1[1] - t1[1] });
      if (atEdge(p0)) edgeNode.push(n0); if (atEdge(p1)) edgeNode.push(n1);
      if (kind === FREEWAY) link(n0, n1, kind, INNER_LANE, slice(pts, cum, from, to)); // the through lane
      let prev = n0, at = from;
      for (const c of dir > 0 ? ic : [...ic].reverse()) {
        const dE = c.d - dir * RAMP_BACK, dN = c.d + dir * RAMP_BACK, pe = pointAt(pts, cum, dE), pn = pointAt(pts, cum, dN), pc = pointAt(pts, cum, c.d);
        const tx = (pn[0] - pe[0]) / (2 * RAMP_BACK), tz = (pn[1] - pe[1]) / (2 * RAMP_BACK), rx = -tz, rz = tx; // travel direction and the right-hand side
        // the cross street's corner on our right is where the ramps meet it
        const gp = [b.nx[c.p], b.nz[c.p]], g = (gp[0] - pc[0]) * rx + (gp[1] - pc[1]) * rz > 0 ? c.p : c.q, gx = b.nx[g], gz = b.nz[g];
        const e = node(pe[0], pe[1]), n = node(pn[0], pn[1]);
        link(prev, e, kind, LANE[kind], slice(pts, cum, at, dE));
        link(e, n, kind, LANE[kind], slice(pts, cum, dE, dN));
        if (hasRoad[g]) {
          const L = LANE[kind];
          link(e, g, RAMP, 0, [pe[0] + rx * L, pe[1] + rz * L, pe[0] + tx * 0.2 + rx * (L + 0.07), pe[1] + tz * 0.2 + rz * (L + 0.07), gx - tx * 0.08, gz - tz * 0.08, gx, gz]);
          link(g, n, RAMP, 0, [gx, gz, gx + tx * 0.08, gz + tz * 0.08, pn[0] - tx * 0.2 + rx * (L + 0.07), pn[1] - tz * 0.2 + rz * (L + 0.07), pn[0] + rx * L, pn[1] + rz * L]);
        }
        prev = n; at = dN;
      }
      link(prev, n1, kind, LANE[kind], slice(pts, cum, at, to));
    }
  });
  // where a road ends inside the map it runs on into the nearest road that starts there, or turns back the way it came
  for (const e of ends) {
    if (e.start || edgeNode.includes(e.n)) continue;
    let best = -1, bd = 1.2;
    for (const o of ends) { if (!o.start || o.n === e.n) continue; const d = Math.hypot(o.x - e.x, o.z - e.z), same = o.road === e.road && o.dx * e.dx + o.dz * e.dz < 0; if (d + (same ? 0.6 : 0) < bd) { bd = d + (same ? 0.6 : 0); best = ends.indexOf(o); } }
    if (best >= 0) { const o = ends[best], dl = Math.hypot(e.dx, e.dz) || 1; link(e.n, o.n, RAMP, 0, [e.x, e.z, (e.x + o.x) / 2 + (e.dx / dl) * 0.07, (e.z + o.z) / 2 + (e.dz / dl) * 0.07, o.x, o.z]); } // a short run-on, so the link has some length even where two roads start at the same point
  }

  const staticNodes = b.nx.length, staticLinks = b.la.length, nodes = staticNodes + MAX_SITES, links = staticLinks + MAX_SITES * 4;
  const g: Graph = {
    nodes, links, staticLinks, staticNodes,
    nx: new Float32Array(nodes), nz: new Float32Array(nodes), sig: new Int16Array(nodes).fill(-1), edge: new Uint8Array(nodes),
    la: new Int32Array(links).fill(-1), lb: new Int32Array(links).fill(-1), kind: new Uint8Array(links), lane: new Float32Array(links), len: new Float32Array(links), ns: new Uint8Array(links), rev: new Int32Array(links).fill(-1),
    ps: new Int32Array(links), pn: new Int32Array(links), px: new Float32Array(0), pz: new Float32Array(0), pc: new Float32Array(0),
    outS: new Int32Array(nodes + 1), outL: new Int32Array(staticLinks), inS: new Int32Array(nodes + 1), inL: new Int32Array(staticLinks),
    crossAt: new Float32Array(links).fill(-1), crossId: new Int16Array(links).fill(-1), crossings: [], pick: new Int32Array(0),
  };
  g.nx.set(b.nx); g.nz.set(b.nz);
  for (const s of st.signals) g.sig[nodeKey(s.x, s.z)] = s.off;
  for (const n of edgeNode) g.edge[n] = 1;
  for (let n = 0; n < GN; n++) { const x = n % (W + 1), z = Math.floor(n / (W + 1)); if (hasRoad[n] && (x === 0 || z === 0 || x === W || z === H)) g.edge[n] = 1; }
  // polylines, with room at the end for the driveways of up to MAX_SITES sites (three points each)
  const np = b.pts.reduce((a, p) => a + p.length / 2, 0) + MAX_SITES * 4 * 3;
  g.px = new Float32Array(np); g.pz = new Float32Array(np); g.pc = new Float32Array(np);
  let at = 0;
  for (let i = 0; i < staticLinks; i++) { g.la[i] = b.la[i]; g.lb[i] = b.lb[i]; g.kind[i] = b.kind[i]; g.lane[i] = b.lane[i]; at = setLine(g, i, at, b.pts[i]); }
  for (let i = 0; i < gridLinks; i += 2) { g.rev[i] = i + 1; g.rev[i + 1] = i; }
  for (let i = staticLinks; i < links; i++) { g.ps[i] = at; at += 3; g.kind[i] = DRIVE; }
  // adjacency both ways
  for (const [S, L, key] of [[g.outS, g.outL, g.la], [g.inS, g.inL, g.lb]] as [Int32Array, Int32Array, Int32Array][]) {
    for (let i = 0; i < staticLinks; i++) S[key[i] + 1]++;
    for (let n = 0; n < nodes; n++) S[n + 1] += S[n];
    const fill = S.slice(0, nodes);
    for (let i = 0; i < staticLinks; i++) L[fill[key[i]]++] = i;
  }
  // rail crossings: where a rail line crosses a surface street at grade
  RAILS.forEach((r, ri) => {
    const cum = cumulative(r);
    for (let i = 0; i < r.length - 1; i++) {
      const [ax, az] = r[i], [bx, bz] = r[i + 1], seg = cum[i + 1] - cum[i];
      const add = (x: number, z: number, f: number, a: number, c: number, sAlong: number, ns: boolean) => {
        const id = g.crossings.length; if (id > 32000) return;
        let hit = false;
        for (let k = g.outS[a]; k < g.outS[a + 1]; k++) { const l = g.outL[k]; if (g.lb[l] === c && g.kind[l] >= ARTERIAL && g.kind[l] <= LOCAL && g.crossId[l] < 0) { g.crossAt[l] = sAlong; g.crossId[l] = id; hit = true; } }
        for (let k = g.outS[c]; k < g.outS[c + 1]; k++) { const l = g.outL[k]; if (g.lb[l] === a && g.kind[l] >= ARTERIAL && g.kind[l] <= LOCAL && g.crossId[l] < 0) { g.crossAt[l] = 1 - sAlong; g.crossId[l] = id; hit = true; } }
        if (hit) g.crossings.push({ x, z, rail: ri, d: cum[i] + seg * f, ns });
      };
      if (Math.abs(bx - ax) > 1e-6) for (let k = Math.ceil(Math.min(ax, bx)); k <= Math.floor(Math.max(ax, bx)); k++) { const f = (k - ax) / (bx - ax), z = az + (bz - az) * f, j = Math.floor(z); if (f > 0 && f < 1 && z - j > 0.12 && z - j < 0.88 && ev(k, j) > 0) add(k, z, f, nodeKey(k, j), nodeKey(k, j + 1), z - j, true); }
      if (Math.abs(bz - az) > 1e-6) for (let k = Math.ceil(Math.min(az, bz)); k <= Math.floor(Math.max(az, bz)); k++) { const f = (k - az) / (bz - az), x = ax + (bx - ax) * f, j = Math.floor(x); if (f > 0 && f < 1 && x - j > 0.12 && x - j < 0.88 && eh(j, k) > 0) add(x, k, f, nodeKey(j, k), nodeKey(j + 1, k), x - j, false); }
    }
  });
  const WEIGHT = [13, 5, 2.2, 1, 0, 0, 0], pick: number[] = [];
  for (let i = 0; i < staticLinks; i++) { const n = Math.round(g.len[i] * WEIGHT[g.kind[i]]); for (let k = 0; k < n; k++) pick.push(i); }
  g.pick = Int32Array.from(pick);
  return (cached = g);
}
/** Store a link's centre line (flat x,z pairs) starting at slot `at`; returns the next free slot. */
function setLine(g: Graph, l: number, at: number, pts: number[]): number {
  const n = pts.length / 2; g.ps[l] = at; g.pn[l] = n;
  let c = 0;
  for (let i = 0; i < n; i++) { if (i) c += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]); g.px[at + i] = pts[i * 2]; g.pz[at + i] = pts[i * 2 + 1]; g.pc[at + i] = c; }
  g.len[l] = Math.max(0.02, c);
  g.ns[l] = Math.abs(pts[n * 2 - 1] - pts[n * 2 - 3]) > Math.abs(pts[n * 2 - 2] - pts[n * 2 - 4]) ? 1 : 0; // which way it is heading when it reaches the far end
  return at + n;
}

/** How busy the roads are by the hour, 0 to 1: two rush hours, a steady midday, a quiet night. */
export function density(hour: number): number {
  const bump = (c: number, w: number) => Math.exp(-((hour - c) * (hour - c)) / (2 * w * w));
  const day = Math.max(0, Math.min(1, (hour - 5) / 2)) * Math.max(0, Math.min(1, (22.5 - hour) / 2.5));
  return Math.min(1, 0.2 + 0.42 * day + 0.42 * Math.max(bump(8, 1.1), bump(17.4, 1.3)));
}

export class Traffic {
  readonly g = graph();
  readonly cap: number;
  // vehicles
  readonly on: Uint8Array; readonly truck: Uint8Array; readonly link: Int32Array; readonly s: Float32Array; readonly v: Float32Array;
  readonly x: Float32Array; readonly z: Float32Array; readonly h: Float32Array; readonly full: Uint8Array;
  /** Which site a truck is bound for (-1 none), and whether it is stopped at one. */
  readonly goal: Int8Array; readonly parked: Uint8Array;
  private nl: Int32Array; private ahead: Int32Array; private behind: Int32Array; private vf: Float32Array; private seg: Int32Array; private wait: Float32Array; private fresh: Uint8Array; private stuck: Float32Array;
  // links and nodes
  private first: Int32Array; private last: Int32Array; private holdL: Int32Array; private holdT: Float32Array;
  /** Set by whoever runs the trains: 1 while a crossing's gates are down. */
  readonly closed: Uint8Array;
  // sites
  private spots: (SiteSpot | null)[] = new Array(MAX_SITES).fill(null);
  private via: Int32Array[] = []; private far: Int32Array[] = []; private farN = new Int32Array(MAX_SITES); private siteAt: Int8Array; private timer = new Float32Array(MAX_SITES); private calls = new Int16Array(MAX_SITES);
  private queue: Int32Array; private depth: Int16Array;
  active = 0; target = 0; arrivals = 0;
  private rs: number;

  constructor(cap: number, seed = 7) {
    const g = this.g; this.cap = cap; this.rs = (seed | 0) || 7;
    this.on = new Uint8Array(cap); this.truck = new Uint8Array(cap); this.link = new Int32Array(cap).fill(-1); this.s = new Float32Array(cap); this.v = new Float32Array(cap);
    this.x = new Float32Array(cap); this.z = new Float32Array(cap); this.h = new Float32Array(cap); this.full = new Uint8Array(cap);
    this.goal = new Int8Array(cap).fill(-1); this.parked = new Uint8Array(cap);
    this.nl = new Int32Array(cap).fill(-1); this.ahead = new Int32Array(cap).fill(-1); this.behind = new Int32Array(cap).fill(-1); this.vf = new Float32Array(cap).fill(1); this.seg = new Int32Array(cap); this.wait = new Float32Array(cap); this.fresh = new Uint8Array(cap); this.stuck = new Float32Array(cap);
    this.first = new Int32Array(g.links).fill(-1); this.last = new Int32Array(g.links).fill(-1); this.holdL = new Int32Array(g.nodes).fill(-1); this.holdT = new Float32Array(g.nodes);
    this.closed = new Uint8Array(Math.max(1, g.crossings.length));
    this.siteAt = new Int8Array(g.nodes).fill(-1); this.queue = new Int32Array(g.nodes); this.depth = new Int16Array(g.nodes);
  }
  private rnd() { let r = this.rs; r ^= r << 13; r ^= r >>> 17; r ^= r << 5; this.rs = r; return (r >>> 0) / 4294967296; }
  length(i: number) { return this.truck[i] ? TRUCK_LEN : CAR_LEN; }

  // ----- lists of vehicles along each link, front to back -----
  private enter(i: number, l: number, s: number): boolean {
    // find the vehicle that will be directly ahead: walk forward from the back of the queue
    let back = -1, front = this.last[l];
    while (front >= 0 && this.s[front] < s) { back = front; front = this.ahead[front]; }
    const need = this.length(i) + GAP0;
    if (front >= 0 && this.s[front] - this.length(front) - s < GAP0) return false;
    if (back >= 0 && s - this.s[back] < need) return false;
    this.ahead[i] = front; this.behind[i] = back;
    if (front >= 0) this.behind[front] = i; else this.first[l] = i;
    if (back >= 0) this.ahead[back] = i; else this.last[l] = i;
    this.link[i] = l; this.s[i] = s; this.seg[i] = 0;
    return true;
  }
  private leave(i: number) {
    const l = this.link[i], a = this.ahead[i], b = this.behind[i];
    if (l < 0) return;
    if (a >= 0) this.behind[a] = b; else this.first[l] = b;
    if (b >= 0) this.ahead[b] = a; else this.last[l] = a;
    this.ahead[i] = this.behind[i] = -1; this.link[i] = -1;
  }
  private remove(i: number) { if (!this.on[i]) return; if (this.goal[i] >= 0) this.calls[this.goal[i]]--; this.leave(i); this.on[i] = 0; this.goal[i] = -1; this.parked[i] = 0; this.active--; }
  private free(): number { for (let k = 0; k < 6; k++) { const i = Math.floor(this.rnd() * this.cap); if (!this.on[i]) return i; } for (let i = 0; i < this.cap; i++) if (!this.on[i]) return i; return -1; }

  /** Pick the way on from the end of link l. Trucks bound for a site follow the directions to it. */
  private choose(i: number, l: number): number {
    const g = this.g, n = g.lb[l], goal = this.goal[i];
    if (goal >= 0) {
      if (this.siteAt[n] === goal) { const base = g.staticLinks + goal * 4; return g.la[base] === n ? base : base + 1; }
      const way = this.via[goal][n]; if (way >= 0) return way;
    }
    if (n >= g.staticNodes) { const base = g.staticLinks + (n - g.staticNodes) * 4; return base + 2 + (this.rnd() < 0.5 ? 0 : 1); } // leaving a site: either way up the street
    const a = g.outS[n], e = g.outS[n + 1], back = g.rev[l], k = g.kind[l], truck = this.truck[i];
    let total = 0;
    for (let q = a; q < e; q++) total += this.weight(g.outL[q], back, k, l, truck);
    if (total <= 0) return e > a ? g.outL[a] : -1;
    let r = this.rnd() * total;
    for (let q = a; q < e; q++) { r -= this.weight(g.outL[q], back, k, l, truck); if (r <= 0) return g.outL[q]; }
    return g.outL[e - 1];
  }
  private weight(o: number, back: number, k: number, l: number, truck: number): number {
    if (o === back) return 0.001; // a U-turn only when there is no other way
    const g = this.g, ko = g.kind[o];
    let w = ko === FREEWAY || ko === HIGHWAY ? 9 : ko === ARTERIAL ? 5 : ko === COLLECTOR ? 2 : ko === LOCAL ? (truck ? 0.03 : 0.2) : ko === RAMP ? (k === FREEWAY || k === HIGHWAY ? 1.1 : truck ? 3 : 1.6) : 0;
    if (k >= ARTERIAL && k <= LOCAL && ko >= ARTERIAL && ko <= LOCAL && g.ns[o] === g.ns[l]) w *= 2.4; // most traffic goes straight on
    return w;
  }

  /** Put a vehicle on the road. Returns its index, or -1 if there was no room where it was asked for. */
  private spawn(l: number, s: number, truck: boolean, goal = -1): number {
    const i = this.free(); if (i < 0) return -1;
    this.truck[i] = truck ? 1 : 0;
    if (!this.enter(i, l, s)) return -1;
    this.on[i] = 1; this.active++; this.v[i] = SPEED[this.g.kind[l]] * 0.7; this.vf[i] = (truck ? 0.78 : 0.86) + this.rnd() * 0.26; this.goal[i] = goal; this.parked[i] = 0; this.wait[i] = 0; this.fresh[i] = 1; this.stuck[i] = 0;
    if (goal >= 0) this.calls[goal]++;
    this.nl[i] = this.choose(i, l);
    return i;
  }
  /** Fill the roads to the level asked for, anywhere on the map. Used once at the start. */
  fill(target: number) {
    this.target = Math.min(this.cap, target);
    const g = this.g; let tries = this.target * 6;
    while (this.active < this.target && tries-- > 0 && g.pick.length) { const l = g.pick[Math.floor(this.rnd() * g.pick.length)]; this.spawn(l, this.rnd() * g.len[l], g.kind[l] <= HIGHWAY ? this.rnd() < 0.22 : this.rnd() < 0.05); }
  }

  // ----- sites that trucks serve -----
  /** Tell the traffic which sites take trucks. Driveways are added and removed to match. */
  setSites(list: SiteSpot[]) {
    const g = this.g;
    for (let k = 0; k < MAX_SITES; k++) {
      const cur = this.spots[k];
      if (cur && !list.some((s) => s.id === cur.id && s.x === cur.x && s.z === cur.z)) {
        // gone: clear its driveway of anything on it
        for (let i = 0; i < this.cap; i++) if (this.on[i] && (this.goal[i] === k || this.link[i] >= g.staticLinks + k * 4 && this.link[i] < g.staticLinks + k * 4 + 4)) this.remove(i);
        for (let n = 0; n < g.nodes; n++) if (this.siteAt[n] === k) this.siteAt[n] = -1;
        this.spots[k] = null; this.calls[k] = 0;
      }
    }
    for (const s of list) {
      const have = this.spots.findIndex((c) => c?.id === s.id);
      if (have >= 0) { this.spots[have]!.rate = s.rate; continue; }
      const k = this.spots.indexOf(null); if (k < 0) break;
      // the two street corners either side of the driveway
      const onH = Math.abs(s.z - Math.round(s.z)) < Math.abs(s.x - Math.round(s.x));
      const a = onH ? nodeKey(Math.floor(s.x), Math.round(s.z)) : nodeKey(Math.round(s.x), Math.floor(s.z)), c = onH ? nodeKey(Math.floor(s.x) + 1, Math.round(s.z)) : nodeKey(Math.round(s.x), Math.floor(s.z) + 1);
      if (g.outS[a + 1] === g.outS[a] && g.outS[c + 1] === g.outS[c]) continue; // no street to reach it by
      const inside = g.staticNodes + k, base = g.staticLinks + k * 4;
      g.nx[inside] = s.ix; g.nz[inside] = s.iz;
      const line = (l: number, from: number, to: number, pts: number[]) => { g.la[l] = from; g.lb[l] = to; g.kind[l] = DRIVE; g.lane[l] = 0; setLine(g, l, g.ps[l], pts); };
      line(base, a, inside, [g.nx[a], g.nz[a], s.x, s.z, s.ix, s.iz]); line(base + 1, c, inside, [g.nx[c], g.nz[c], s.x, s.z, s.ix, s.iz]);
      line(base + 2, inside, a, [s.ix, s.iz, s.x, s.z, g.nx[a], g.nz[a]]); line(base + 3, inside, c, [s.ix, s.iz, s.x, s.z, g.nx[c], g.nz[c]]);
      this.spots[k] = { ...s }; this.siteAt[a] = this.siteAt[c] = k; this.timer[k] = this.rnd() * 0.4; this.calls[k] = 0;
      this.route(k, a, c);
    }
  }
  /** Directions to a site from everywhere within a dozen blocks: a breadth-first search backwards from its two corners. Trucks set out from six blocks away or more. */
  private route(k: number, a: number, c: number) {
    const g = this.g, via = (this.via[k] ??= new Int32Array(g.nodes)), far = (this.far[k] ??= new Int32Array(48)), q = this.queue, depth = this.depth;
    via.fill(-1); depth.fill(-1);
    let head = 0, tail = 0, nf = 0;
    for (const n of [a, c]) if (depth[n] < 0) { depth[n] = 0; q[tail++] = n; }
    while (head < tail) {
      const n = q[head++], d = depth[n];
      if (d >= 6 && nf < far.length && tail % 3 === 0 && g.outS[n + 1] > g.outS[n]) far[nf++] = n; // a good way off, and not all in the one direction
      if (d >= 14) continue;
      for (let e = g.inS[n]; e < g.inS[n + 1]; e++) { const l = g.inL[e], m = g.la[l]; if (depth[m] >= 0 || g.kind[l] === LOCAL && d > 2) continue; depth[m] = d + 1; via[m] = l; q[tail++] = m; }
    }
    this.farN[k] = nf;
  }

  /**
   * Move everything on by dt seconds. t is the clock the signals run on. Vehicles within simR tiles of (cx, cz) get the
   * full treatment; the rest just keep moving. New trips never start within avoid tiles of (cx, cz), where they would be seen appearing.
   * Give keep and the traffic gathers where the camera is: trips start only within keep tiles, and end once they stray much beyond it.
   */
  step(dt: number, t: number, cx: number, cz: number, simR: number, avoid: number, keep = 1e9) {
    const g = this.g, lerpP = 1 - Math.exp(-dt * 13), lerpH = 1 - Math.exp(-dt * 8);
    for (let i = 0; i < this.cap; i++) {
      if (!this.on[i]) continue;
      let l = this.link[i]; const kind = g.kind[l];
      if (this.goal[i] < 0 && !this.parked[i] && !this.fresh[i] && (Math.abs(this.x[i] - cx) > keep + 2 || Math.abs(this.z[i] - cz) > keep + 2)) { this.remove(i); continue; }
      const full = Math.abs(this.x[i] - cx) < simR && Math.abs(this.z[i] - cz) < simR ? 1 : 0;
      this.full[i] = full;
      let v = this.v[i], v0 = SPEED[kind] * this.vf[i], pulledOut = false;
      const rem = g.len[l] - this.s[i], a = this.ahead[i], next = this.nl[i], end = g.lb[l];
      if (this.parked[i]) {
        // stopped at the dock or in the yard: wait, then head back out
        this.wait[i] -= dt; v = 0;
        if (this.wait[i] <= 0) { const out = this.choose(i, l); this.leave(i); if (out >= 0 && this.enter(i, out, 0)) { this.parked[i] = 0; this.nl[i] = this.choose(i, out); l = out; pulledOut = true; } else { this.remove(i); continue; } }
      } else if (full) {
        let gap = 1e9, vl = 0, stop = -1;
        // what would make it stop short of the end of this road: the end of a driveway, a red light, or cross traffic already in the intersection
        if (kind === DRIVE && end >= g.staticNodes) stop = 0;
        else if (g.sig[end] >= 0 && kind !== FREEWAY && kind !== HIGHWAY) { const lamp = signalFor(signalPhase(g.sig[end], t), g.ns[l] === 1); if (lamp === 2 || (lamp === 1 && rem - STOP_LINE > (v * v) / (2 * BRAKE))) stop = STOP_LINE; }
        else if (a < 0 && kind >= ARTERIAL && rem < 0.11 && this.holdT[end] > t && this.holdL[end] !== l && this.holdL[end] !== g.rev[l]) stop = 0.05;
        const held = stop >= 0 && rem > stop - 0.02;
        if (a >= 0) { gap = this.s[a] - this.length(a) - this.s[i]; vl = this.v[a]; }
        else if (!held && next >= 0) { const tail = this.last[next]; if (tail >= 0) { gap = rem + this.s[tail] - this.length(tail); vl = this.v[tail]; } }
        if (held && rem - stop < gap) { gap = rem - stop; vl = 0; }
        if (a < 0 && kind >= ARTERIAL && rem < 0.07 && g.sig[end] < 0 && !held) { this.holdL[end] = l; this.holdT[end] = t + 0.32; }
        if (g.crossId[l] >= 0 && this.closed[g.crossId[l]]) { const cg = g.crossAt[l] * g.len[l] - 0.055 - this.s[i]; if (cg > -0.03 && cg < gap) { gap = cg; vl = 0; } } // gates down
        // ease off for a slower road or a turn ahead
        const vn = next < 0 ? 0.12 : kind >= ARTERIAL && kind <= LOCAL && g.kind[next] >= ARTERIAL && g.kind[next] <= LOCAL && g.ns[next] !== g.ns[l] ? TURN_SPEED : SPEED[g.kind[next]] * this.vf[i];
        if (vn < v0) v0 = Math.min(v0, Math.sqrt(vn * vn + 2 * BRAKE * 0.7 * Math.max(0, rem)));
        const want = GAP0 + Math.max(0, v * HEADWAY + (v * (v - vl)) / (2 * Math.sqrt(ACC * BRAKE))), r = v / Math.max(0.05, v0), g2 = want / Math.max(0.004, gap);
        v += ACC * (this.truck[i] ? 0.6 : 1) * (1 - r * r * r * r - g2 * g2) * dt;
        if (gap < 0.004) v = 0;
      } else { v += (v0 - v) * Math.min(1, dt * 2); if (a >= 0 && this.s[i] + v * dt > this.s[a] - this.length(a) - GAP0) v = 0; }
      if (!(v > 0)) v = 0; if (v > v0 * 1.4) v = v0 * 1.4;
      this.v[i] = v; this.s[i] += v * dt;
      // a jam that will not clear (a ring of cars each waiting on the next) is broken by taking one out, out of sight
      if (v < 0.01 && !this.parked[i]) { this.stuck[i] += dt; if (this.stuck[i] > 30 && this.goal[i] < 0 && !(Math.abs(this.x[i] - cx) < avoid && Math.abs(this.z[i] - cz) < avoid)) { this.remove(i); continue; } } else this.stuck[i] = 0;
      if (a >= 0 && this.s[i] > this.s[a] - this.length(a)) this.s[i] = this.s[a] - this.length(a); // never through the one ahead

      const docking = kind === DRIVE && end >= g.staticNodes && !pulledOut;
      if (this.s[i] >= g.len[l] - (docking ? 0.04 : 0) && !this.parked[i]) {
        if (docking) { this.s[i] = g.len[l]; this.v[i] = 0; this.parked[i] = 1; this.wait[i] = 12 + this.rnd() * 16; this.arrivals++; if (this.goal[i] >= 0) { this.calls[this.goal[i]]--; this.goal[i] = -1; } }
        else {
          // onto the next road, or off the map
          const over = this.s[i] - g.len[l], out = next >= 0 ? next : -1, seen = Math.abs(g.nx[end] - cx) < avoid && Math.abs(g.nz[end] - cz) < avoid;
          if (out < 0 || (g.edge[end] && this.goal[i] < 0) || (this.active > this.target && !seen && this.goal[i] < 0)) { this.remove(i); continue; }
          const tail = this.last[out];
          if (tail >= 0 && this.s[tail] - this.length(tail) < over + GAP0) { this.s[i] = g.len[l]; this.v[i] = 0; } // no room yet: wait at the line
          else { this.leave(i); this.enter(i, out, Math.max(0, over)); this.nl[i] = this.choose(i, out); l = out; }
        }
      }
      // where it is, on the right-hand side of its road
      const p0 = g.ps[l], n = g.pn[l], s = this.s[i]; let sg = this.seg[i];
      if (sg > n - 2) sg = 0;
      while (sg < n - 2 && g.pc[p0 + sg + 1] < s) sg++;
      while (sg > 0 && g.pc[p0 + sg] > s) sg--;
      this.seg[i] = sg;
      const ax = g.px[p0 + sg], az = g.pz[p0 + sg], bx = g.px[p0 + sg + 1], bz = g.pz[p0 + sg + 1], sl = Math.max(1e-6, g.pc[p0 + sg + 1] - g.pc[p0 + sg]), f = Math.min(1, Math.max(0, (s - g.pc[p0 + sg]) / sl));
      const dx = (bx - ax) / sl, dz = (bz - az) / sl, lane = g.lane[l], tx = ax + (bx - ax) * f - dz * lane, tz = az + (bz - az) * f + dx * lane, th = Math.atan2(dx, dz);
      if (full && !this.fresh[i]) {
        // the picture trails the true position a little, which rounds the corners and swings the nose through a turn
        this.x[i] += (tx - this.x[i]) * lerpP; this.z[i] += (tz - this.z[i]) * lerpP;
        let dh = th - this.h[i]; if (dh > Math.PI) dh -= 2 * Math.PI; else if (dh < -Math.PI) dh += 2 * Math.PI;
        this.h[i] += dh * lerpH;
      } else { this.x[i] = tx; this.z[i] = tz; this.h[i] = th; this.fresh[i] = 0; }
    }
    // keep the roads as busy as the hour calls for: new trips start out of sight
    for (let k = 0, made = 0; k < (keep < 1e8 ? 40 : 6) && made < 6 && this.active < this.target && g.pick.length; k++) {
      const l = g.pick[Math.floor(this.rnd() * g.pick.length)], s = this.rnd() * g.len[l], p0 = g.ps[l], p1 = p0 + g.pn[l] - 1;
      const ox = Math.abs(g.px[p0] - cx), oz = Math.abs(g.pz[p0] - cz), ex = Math.abs(g.px[p1] - cx), ez = Math.abs(g.pz[p1] - cz);
      if ((ox < avoid && oz < avoid) || (ex < avoid && ez < avoid) || ox > keep || oz > keep || ex > keep || ez > keep) continue;
      made++;
      this.spawn(l, s, g.kind[l] <= HIGHWAY ? this.rnd() < 0.22 : this.rnd() < 0.05);
    }
    // send trucks to the sites that are due one
    for (let k = 0; k < MAX_SITES; k++) {
      const sp = this.spots[k]; if (!sp || sp.rate <= 0) continue;
      this.timer[k] -= (dt * sp.rate) / 60;
      if (this.timer[k] > 0) continue;
      this.timer[k] = 0.6 + this.rnd() * 0.8;
      if (this.calls[k] >= 4 || this.farN[k] === 0) continue;
      // start a few blocks away, out of sight if possible, already pointed the right way
      for (let tries = 0; tries < 6; tries++) { const n = this.far[k][Math.floor(this.rnd() * this.farN[k])], l = this.via[k][n]; if (l < 0 || (tries < 4 && Math.abs(g.nx[n] - cx) < avoid && Math.abs(g.nz[n] - cz) < avoid)) continue; if (this.spawn(l, 0, true, k) >= 0) break; }
    }
  }
}
