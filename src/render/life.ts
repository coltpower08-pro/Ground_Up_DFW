// The trains and the planes: how a train runs its line and stops at the intermodal yards, when the crossing gates are
// down, and the path a plane flies in and out of an airport. No three.js here, so the rules can be tested.

/** Runways as they really lie: the compass heading planes land and take off on, each runway's centre (in tiles from the airport's corner) and length, and where the terminal's gates are. */
export const RUNWAYS: Record<string, { hdg: number; strips: [number, number, number][]; gate: [number, number] }> = {
  'DFW Airport': { hdg: 176, strips: [[0.45, 2, 3.5], [2.6, 2, 3.5]], gate: [1.5, 2.32] },
  'Alliance Airport': { hdg: 164, strips: [[0.24, 1, 1.5]], gate: [0.62, 1.26] },
  'Love Field': { hdg: 130, strips: [[0.6, 0.72, 1]], gate: [0.95, 0.42] },
};

// ----- trains -----
/** A train: how far its engine is along the line (tiles), its speed, how long it has left to stand, and the stops ahead. */
export interface Train { rail: number; d: number; v: number; hold: number; next: number; stops: number[]; total: number; cars: number }
/** Car spacing along the track, line speed, and how hard a train pulls away and brakes (tiles and seconds). */
export const CAR_GAP = 0.078, LINE_SPEED = 0.3, PULL = 0.05, BRAKING = 0.05;

/** Move a train on by dt seconds: cruise, brake on the way into a yard, stand there, pull out. wait is how long to stand at the stop it has just reached. */
export function runTrain(tr: Train, dt: number, wait: number) {
  const stop = tr.next >= 0 && tr.next < tr.stops.length ? tr.stops[tr.next] : -1, to = stop >= 0 ? stop - tr.d : 1e9;
  if (tr.hold > 0) { tr.hold -= dt; tr.v = 0; if (tr.hold <= 0) { tr.hold = 0; tr.next++; } }
  else if (stop >= 0 && to < 0.02) { tr.hold = wait; tr.v = 0; }
  else {
    // the fastest it can be going and still stop in the distance left
    const want = Math.min(LINE_SPEED, Math.sqrt(Math.max(0, 2 * BRAKING * to)) + 0.02);
    tr.v = tr.v > want ? want : Math.min(want, tr.v + PULL * dt);
  }
  tr.d += tr.v * dt;
  // gone off one edge of the map: the next one comes in at the other
  if (tr.d > tr.total + tr.cars * CAR_GAP + 1.5) { tr.d = -0.5; tr.next = tr.stops.length ? 0 : -1; tr.v = LINE_SPEED; }
}
/** True while the gates at a crossing d tiles along the line should be down: from a few seconds before the engine gets there until the last car is clear. */
export const gatesDown = (tr: Train, d: number) => tr.d > d - 0.9 - tr.v * 2.5 && tr.d - tr.cars * CAR_GAP < d + 0.25;

// ----- planes -----
/** One runway's traffic: the runway's direction (unit vector), where it starts, its length, and the gate its plane uses. */
export interface Strip { ux: number; uz: number; x0: number; z0: number; len: number; gx: number; gz: number }
export interface Fix { x: number; y: number; z: number; /** the way the nose points */ hx: number; hz: number; pitch: number; vis: boolean }
/** Seconds for a plane to land, taxi in, stand at the gate, taxi out and take off again. */
export const TURN = 64;
/** Height of a plane standing on its wheels. */
export const ON_GROUND = 0.035;
export function strip(ax: number, ay: number, name: string, k: number): Strip | null {
  const rw = RUNWAYS[name]; if (!rw || !rw.strips[k]) return null;
  const th = (rw.hdg * Math.PI) / 180, ux = Math.sin(th), uz = -Math.cos(th), [rx, rz, len] = rw.strips[k];
  return { ux, uz, x0: ax + rx - (ux * len) / 2, z0: ay + rz - (uz * len) / 2, len, gx: ax + rw.gate[0] + (k - (rw.strips.length - 1) / 2) * 0.3, gz: ay + rw.gate[1] - 0.02 };
}
/** Where a plane is u seconds into its turn: down the approach, along the runway, off to the gate, back out, and away on the same heading. */
export function flight(u: number, p: Strip, out: Fix): Fix {
  const ex = p.x0 + p.ux * p.len * 0.82, ez = p.z0 + p.uz * p.len * 0.82, sx = p.x0 + p.ux * p.len * 0.06, sz = p.z0 + p.uz * p.len * 0.06;
  let x = 0, y = ON_GROUND, z = 0, hx = p.ux, hz = p.uz, pitch = 0, vis = true;
  if (u < 11) { const q = u / 11, back = (1 - q) * (1 - q) * 7 + (1 - q) * 1.2; x = p.x0 + p.ux * (p.len * 0.15 - back); z = p.z0 + p.uz * (p.len * 0.15 - back); y = ON_GROUND + (1 - q) * (1 - q) * 1.3 + (1 - q) * 0.25; pitch = 0.05; } // final approach
  else if (u < 16) { const q = (u - 11) / 5, f = 0.15 + (0.82 - 0.15) * (1 - (1 - q) * (1 - q)); x = p.x0 + p.ux * p.len * f; z = p.z0 + p.uz * p.len * f; } // rolling out
  else if (u < 24) { const q = (u - 16) / 8, k = q * q * (3 - 2 * q); x = ex + (p.gx - ex) * k; z = ez + (p.gz - ez) * k; hx = p.gx - ex; hz = p.gz - ez; } // taxi in
  else if (u < 34) { x = p.gx; z = p.gz; hx = 0; hz = -1; } // at the gate
  else if (u < 43) { const q = (u - 34) / 9, k = q * q * (3 - 2 * q); x = p.gx + (sx - p.gx) * k; z = p.gz + (sz - p.gz) * k; hx = sx - p.gx; hz = sz - p.gz; } // taxi out
  else if (u < 46) { x = sx; z = sz; } // lined up
  else if (u < 53) { const q = (u - 46) / 7; x = sx + p.ux * p.len * 0.7 * q * q; z = sz + p.uz * p.len * 0.7 * q * q; } // take-off roll
  else if (u < 62) { const q = (u - 53) / 9, run = p.len * 0.7 + q * 1.6 + q * q * 7; x = sx + p.ux * run; z = sz + p.uz * run; y = ON_GROUND + q * 0.5 + q * q * 2.4; pitch = 0.22; } // climbing away
  else vis = false;
  out.x = x; out.y = y; out.z = z; out.hx = hx; out.hz = hz; out.pitch = pitch; out.vis = vis;
  return out;
}
