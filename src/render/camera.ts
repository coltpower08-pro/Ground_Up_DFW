// How the map camera moves. The camera has a pose it is at and a pose it is heading for: buttons, keys and the wheel move
// the goal and the camera eases after it; a finger or mouse on the map moves both together, so the ground stays under the
// hand, and carries on gliding for a moment after letting go; a jump to a site is flown, easing out of the start and into
// the finish. Nothing here knows about three.js, and nothing is allocated while it runs.

/** Where the camera looks (tx, tz, in tiles), how far back it sits, its compass angle and its tilt from overhead. */
export interface Pose { tx: number; tz: number; dist: number; az: number; pol: number }

export const MIN_DIST = 1.5, MAX_DIST = 140, MIN_POL = 0.2, MAX_POL = 1.3;
/** How quickly the camera closes on its goal (per second), and how quickly a glide dies away. */
const RATE = 12, GLIDE = 4.2;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export class Rig {
  readonly cam: Pose; readonly goal: Pose;
  /** True while a finger or button is down on the map: the glide waits. */
  held = false;
  private vx = 0; private vz = 0; private va = 0;
  private f = { on: false, t: 0, dur: 1, fx: 0, fz: 0, fd: 1, fp: 0, tx: 0, tz: 0, td: 1, tp: 0, hump: 0 };

  constructor(private w: number, private h: number, start: Pose) { this.cam = { ...start }; this.goal = { ...start }; }

  /** True while a flight to somewhere is under way. */
  get flying() { return this.f.on; }
  /** True while the camera is still catching up, flying or gliding. */
  get moving() {
    const c = this.cam, g = this.goal;
    return this.f.on || this.vx !== 0 || this.vz !== 0 || this.va !== 0 || Math.abs(c.tx - g.tx) + Math.abs(c.tz - g.tz) > c.dist * 1e-3 || Math.abs(c.dist - g.dist) > c.dist * 1e-3 || Math.abs(c.az - g.az) + Math.abs(c.pol - g.pol) > 1e-3;
  }
  /** Put the camera somewhere at once, with no motion left over. */
  snap(p: Partial<Pose>) { Object.assign(this.goal, p); this.limit(this.goal); Object.assign(this.cam, this.goal); this.stop(); }
  /** The player has taken hold: drop any flight or glide. */
  stop() { this.f.on = false; this.vx = this.vz = this.va = 0; }

  // ----- a hand on the map: the camera follows at once and remembers how fast it was going -----
  /** Slide the ground by (dx, dz) tiles; seconds is the time since the last movement. */
  pan(dx: number, dz: number, seconds: number) {
    this.cam.tx += dx; this.cam.tz += dz; this.goal.tx += dx; this.goal.tz += dz;
    const s = Math.max(0.004, seconds), cap = this.cam.dist * 5;
    this.vx = clamp(this.vx * 0.4 + (dx / s) * 0.6, -cap, cap); this.vz = clamp(this.vz * 0.4 + (dz / s) * 0.6, -cap, cap);
  }
  /** Swing round by daz and tip by dpol (radians). */
  turn(daz: number, dpol: number, seconds: number) {
    this.cam.az += daz; this.goal.az += daz; this.cam.pol += dpol; this.goal.pol += dpol;
    this.va = clamp(this.va * 0.4 + (daz / Math.max(0.004, seconds)) * 0.6, -6, 6);
  }
  /** Two fingers: scale the distance and twist, with no glide afterwards. */
  pinch(scale: number, daz: number) {
    this.cam.dist = this.goal.dist = clamp(this.cam.dist * scale, MIN_DIST, MAX_DIST); this.cam.az += daz; this.goal.az = this.cam.az;
    this.vx = this.vz = this.va = 0;
  }
  /** Let go. idle is the seconds since the hand last moved: a hand that had stopped leaves the map where it is. */
  release(idle: number) { this.held = false; if (idle > 0.09) this.vx = this.vz = this.va = 0; }

  // ----- buttons, keys and the wheel: only the goal moves, and the camera eases after it -----
  /**
   * Zoom by a factor (above 1 pulls back) about a point on the ground, given as its offset from where the camera looks,
   * divided by the camera's distance. That point stays under the cursor all the way through the zoom.
   */
  zoomAt(factor: number, ox = 0, oz = 0) {
    const g = this.goal, ax = g.tx + g.dist * ox, az = g.tz + g.dist * oz;
    g.dist = clamp(g.dist * factor, MIN_DIST, MAX_DIST); g.tx = ax - g.dist * ox; g.tz = az - g.dist * oz;
    this.f.on = false;
  }
  rotate(r: number) { this.goal.az += r; }
  tilt(r: number) { this.goal.pol += r; }
  /** Head for a point without changing the zoom (dragging on the mini-map). */
  moveTo(tx: number, tz: number) { this.f.on = false; this.vx = this.vz = 0; this.goal.tx = tx; this.goal.tz = tz; }

  /**
   * Fly to a point, easing out of the start and into the finish. A long hop pulls back in the middle so the ground does
   * not streak past. Leave seconds out and the flight takes as long as the distance deserves.
   */
  flyTo(tx: number, tz: number, dist = this.goal.dist, pol = this.goal.pol, seconds = 0) {
    const c = this.cam, f = this.f;
    f.fx = c.tx; f.fz = c.tz; f.fd = c.dist; f.fp = c.pol;
    f.tx = clamp(tx, 0, this.w); f.tz = clamp(tz, 0, this.h); f.td = clamp(dist, MIN_DIST, MAX_DIST); f.tp = clamp(pol, MIN_POL, MAX_POL);
    const far = Math.hypot(f.tx - f.fx, f.tz - f.fz) / Math.max(f.fd, f.td), zoom = Math.abs(Math.log2(f.td / f.fd));
    f.hump = clamp((Math.hypot(f.tx - f.fx, f.tz - f.fz) * 0.3) / Math.sqrt(f.fd * f.td) - 1, 0, 8); // at the top of the hop the camera is back about a third of the way it has to go
    f.dur = seconds > 0 ? seconds : clamp(0.45 + Math.log2(1 + far) * 0.28 + zoom * 0.12, 0.45, 1.8);
    f.t = 0; f.on = true; this.vx = this.vz = this.va = 0;
  }

  /** Advance by dt seconds. */
  step(dt: number) {
    const c = this.cam, g = this.goal, f = this.f;
    if (f.on) {
      f.t += dt;
      const u = Math.min(1, f.t / f.dur), k = u * u * u * (u * (6 * u - 15) + 10);
      g.tx = c.tx = f.fx + (f.tx - f.fx) * k; g.tz = c.tz = f.fz + (f.tz - f.fz) * k; g.pol = c.pol = f.fp + (f.tp - f.fp) * k;
      g.dist = c.dist = f.fd * Math.pow(f.td / f.fd, k) * (1 + f.hump * Math.sin(Math.PI * k));
      if (u >= 1) f.on = false;
    } else if (!this.held) {
      // carry on the way the hand was going, slowing to a stop
      if (this.vx !== 0 || this.vz !== 0) {
        const mx = this.vx * dt, mz = this.vz * dt, d = Math.exp(-dt * GLIDE);
        g.tx += mx; g.tz += mz; c.tx += mx; c.tz += mz; this.vx *= d; this.vz *= d;
        if (Math.abs(this.vx) + Math.abs(this.vz) < c.dist * 0.03 || g.tx <= 0 || g.tx >= this.w || g.tz <= 0 || g.tz >= this.h) this.vx = this.vz = 0;
      }
      if (this.va !== 0) { const m = this.va * dt; g.az += m; c.az += m; this.va *= Math.exp(-dt * GLIDE); if (Math.abs(this.va) < 0.03) this.va = 0; }
    }
    this.limit(g);
    const k = 1 - Math.exp(-dt * RATE);
    c.tx += (g.tx - c.tx) * k; c.tz += (g.tz - c.tz) * k; c.dist += (g.dist - c.dist) * k; c.az += (g.az - c.az) * k; c.pol += (g.pol - c.pol) * k;
    this.limit(c);
  }
  private limit(p: Pose) { p.tx = clamp(p.tx, 0, this.w); p.tz = clamp(p.tz, 0, this.h); p.dist = clamp(p.dist, MIN_DIST, MAX_DIST); p.pol = clamp(p.pol, MIN_POL, MAX_POL); }
}
