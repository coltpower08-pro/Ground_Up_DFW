// Where the street furniture and the corner shopping centres go, and how the traffic signals cycle. All of it is worked
// out once from the road network, with no three.js in it, so the rules can be tested and the traffic can share them.
import { roadNet } from '../content/roads';
import { GROUND, H, W, blockAt, hash, industry, isTaken, urbanity } from './layout';

/** A signalised intersection: two arterials crossing, one ending at another, or a collector meeting an arterial in town. */
export interface Signal { x: number; z: number; /** seconds this signal runs ahead of the metro clock */ off: number }
/** A streetlight: where the pole stands and which way its arm reaches (radians about the vertical, toward the road). */
export interface Light { x: number; z: number; rot: number }
/** One quadrant of a signalised corner given over to shops. (x, z) is the intersection; sx and sz point into the tile. */
export interface Corner { x: number; z: number; sx: 1 | -1; sz: 1 | -1; /** how built-up the tile is, 0 to 1 */ u: number; /** a second building out by the street */ pad: boolean; /** storefronts in the strip */ bays: number }
export interface Streets { signals: Signal[]; signalAt: Map<number, Signal>; lights: Light[]; lightsBy: Map<number, Light[]>; corners: Corner[]; cornersBy: Map<number, Corner[]> }

/** Seconds for a signal to go all the way round. */
export const CYCLE = 24;
/** Where a signal is in its cycle: 0 north-south green, 1 north-south yellow, 2 all red, 3 east-west green, 4 east-west yellow, 5 all red. */
export function signalPhase(off: number, t: number): number {
  const u = (((t + off) % CYCLE) + CYCLE) % CYCLE;
  return u < 9 ? 0 : u < 11 ? 1 : u < 12 ? 2 : u < 21 ? 3 : u < 23 ? 4 : 5;
}
/** What a driver sees: 0 green, 1 yellow, 2 red. ns is true for traffic heading north or south. */
export const signalFor = (phase: number, ns: boolean): 0 | 1 | 2 => (ns ? (phase === 0 ? 0 : phase === 1 ? 1 : 2) : phase === 3 ? 0 : phase === 4 ? 1 : 2);
/** Key for an intersection (grid corner), for looking signals up. */
export const nodeKey = (x: number, z: number) => z * (W + 1) + x;

/** Half the paved width of an arterial, and how far back from the centre line a light pole stands. */
export const ART_HALF = 0.035, POLE_OFF = 0.052, LIGHT_GAP = 0.5;

let cache: Streets | null = null;
export function streets(): Streets {
  if (cache) return cache;
  const net = roadNet();
  const eh = (x: number, y: number) => (x >= 0 && x < W && y >= 0 && y <= H ? net.hEdge[y * W + x] : 0), ev = (x: number, y: number) => (x >= 0 && x <= W && y >= 0 && y < H ? net.vEdge[y * (W + 1) + x] : 0);
  const built = (tx: number, tz: number) => tx >= 0 && tz >= 0 && tx < W && tz < H && (urbanity(tx, tz) > 0.2 || GROUND[tz * W + tx] >= 3 || industry(tx, tz) > 0.2);

  // signals where arterials meet, and where a collector meets an arterial in town; a plain bend in the road gets none
  const signals: Signal[] = [], signalAt = new Map<number, Signal>();
  for (let z = 1; z < H; z++) for (let x = 1; x < W; x++) {
    const legs = [eh(x - 1, z), eh(x, z), ev(x, z - 1), ev(x, z)], art = legs.filter((c) => c === 3).length, main = legs.filter((c) => c >= 2).length;
    if (art < 2 || main < 3) continue;
    if (art < 3 && !(built(x - 1, z - 1) || built(x, z - 1) || built(x - 1, z) || built(x, z))) continue;
    const s = { x, z, off: Math.floor(hash(x, z, 77) * CYCLE) };
    signals.push(s); signalAt.set(nodeKey(x, z), s);
  }

  // streetlights down both sides of every arterial through a built-up area, staggered, and along the frontage roads
  const lights: Light[] = [], lightsBy = new Map<number, Light[]>();
  const add = (x: number, z: number, rot: number) => {
    if (x < 0.05 || z < 0.05 || x > W - 0.05 || z > H - 0.05) return;
    const l = { x, z, rot }, k = Math.floor(z) * W + Math.floor(x);
    lights.push(l); (lightsBy.get(k) ?? lightsBy.set(k, []).get(k)!).push(l);
  };
  for (let z = 1; z < H; z++) for (let x = 0; x < W; x++) if (eh(x, z) === 3 && (built(x, z - 1) || built(x, z))) { add(x + 0.25, z - POLE_OFF, 0); add(x + 0.75, z + POLE_OFF, Math.PI); }
  for (let z = 0; z < H; z++) for (let x = 1; x < W; x++) if (ev(x, z) === 3 && (built(x - 1, z) || built(x, z))) { add(x - POLE_OFF, z + 0.25, Math.PI / 2); add(x + POLE_OFF, z + 0.75, -Math.PI / 2); }
  for (const f of net.frontage) {
    let acc = LIGHT_GAP / 2;
    for (let i = 0; i < f.length - 1; i++) {
      const [ax, az] = f[i], [bx, bz] = f[i + 1], len = Math.hypot(bx - ax, bz - az); if (len < 1e-6) continue;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      while (acc < len) { const px = ax + ((bx - ax) * acc) / len, pz = az + ((bz - az) * acc) / len; if (built(Math.floor(px), Math.floor(pz))) add(px + nx * 0.03, pz + nz * 0.03, Math.atan2(-nx, -nz)); acc += LIGHT_GAP * 1.4; }
      acc -= len;
    }
  }

  // shops on the corners of signalised intersections: the busier the area, the more corners are built out
  const corners: Corner[] = [], cornersBy = new Map<number, Corner[]>();
  for (const s of signals) for (const sx of [-1, 1] as const) for (const sz of [-1, 1] as const) {
    const tx = s.x + (sx < 0 ? -1 : 0), tz = s.z + (sz < 0 ? -1 : 0);
    if (tx < 0 || tz < 0 || tx >= W || tz >= H || blockAt(tx, tz) !== 0 || isTaken(tx, tz) || GROUND[tz * W + tx] === 3 || industry(tx, tz) > 0) continue;
    const u = urbanity(tx, tz);
    if (u <= 0.25 || hash(tx, tz, 300 + (sx + 1) + (sz + 1) * 3) > 0.4 + u * 0.6) continue;
    const c: Corner = { x: s.x, z: s.z, sx, sz, u, pad: u > 0.4 && hash(tx, tz, 310 + sx + sz * 3) < 0.6, bays: u > 0.6 ? 4 : 3 }, k = tz * W + tx;
    corners.push(c); (cornersBy.get(k) ?? cornersBy.set(k, []).get(k)!).push(c);
  }
  return (cache = { signals, signalAt, lights, lightsBy, corners, cornersBy });
}
/** True where a corner shopping centre takes the place of houses. */
export const inCorner = (c: Corner, x: number, z: number) => Math.abs(x - c.x) < 0.5 && Math.abs(z - c.z) < 0.47 && (x - c.x) * c.sx > 0 && (z - c.z) * c.sz > 0;
