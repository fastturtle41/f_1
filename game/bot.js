// Drives a Vehicle with the same pedals and wheel a player has. Used by the tests and behind the menu.
const Bot = (() => {
  const TrackRef = typeof Track !== 'undefined' ? Track : require('./track.js'), VehicleRef = typeof Vehicle !== 'undefined' ? Vehicle : require('./vehicle.js');
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  class Bot {
    constructor(car, grip = 1) { this.car = car; this.v = car.track.profile(VehicleRef.limits(car.track, { tyre: car.tyre, fuel: car.fuel, grip })); this.steer = 0; }
    /** others: [{ gap, d, v }] of nearby cars, so it does not drive into the one in front. */
    controls(others) {
      const c = this.car, t = c.track, v = Math.max(c.speed, 3), look = 5 + v * .20, i = t.idx(c.s + look);
      // aim at a point on the racing line ahead
      let aim = t.LINE[i]; for (const o of others || []) if (Math.abs(o.gap) < 6.5 && Math.abs(o.d - c.d) < 4.5) aim = o.d > c.d ? Math.min(aim, o.d - 2.6) : Math.max(aim, o.d + 2.6);
      aim = clamp(aim, -t.W[i] + 1, t.W[i] - 1); const ch = Math.cos(t.H[i]), sh = Math.sin(t.H[i]), dx = t.X[i] + ch * aim - c.x, dz = t.Z[i] - sh * aim - c.z, dist = Math.hypot(dx, dz), a = TrackRef.wrapPi(Math.atan2(dx, dz) - c.h);
      const S = VehicleRef.SPEC, L = S.a + S.b, kap = 2 * Math.sin(a) / dist, down = .6 * v * v * t.aero.cl / c.mass, ayMax = VehicleRef.TYRES[c.tyre].mu * (9.81 + down);
      const use = clamp(kap * v * v / ayMax, -1, 1), under = use * Math.abs(use) * .030;
      const flow = Math.atan2(c.vy, Math.max(c.vx, 3));
      // which stick position gives the wheel angle wanted?
      const angle = Math.atan(kap * L) + under + flow * .5 - (c.r - kap * v) * .05; let lo = -1, hi = 1;
      for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; VehicleRef.angleFor(m, v, ayMax) < angle ? lo = m : hi = m; }
      this.steer = (lo + hi) / 2;
      const fit = Math.sqrt(Math.min(1, Math.min(c.health(0), c.health(1), c.health(2), c.health(3)) / .98)), now = this.v[t.idx(c.s + v * .03)], soon = this.v[t.idx(c.s + v * .10 + 1)], follow = (others || []).reduce((m, o) => o.gap > 0 && o.gap < 6 + v * 1.1 && Math.abs(o.d - c.d) < 2.3 ? Math.min(m, o.v + Math.max(-4, (o.gap - 8) * .55)) : m, 1e3), target = Math.min(now, soon, 1e3) * fit, e = Math.min(target, follow) - v;
      return { steer: this.steer, throttle: e > 0 ? clamp(.25 + e * .7, 0, 1) : 0, brake: e < -.35 ? clamp(-e * .42, 0, 1) : 0 };
    }
  }
  /** Braking help for beginners: lifts and brakes when the car arrives faster than the corner allows. `v` is a speed table. */
  Bot.brakeHelp = (car, v, c) => {
    const s = car.speed; if (s < 14 || car.reverse) return c; const t = car.track, want = Math.min(v[t.idx(car.s + s * .10)], v[t.idx(car.s + s * .22)]), over = s - want;
    return over > .4 ? { ...c, throttle: 0, brake: Math.max(c.brake, clamp(over * .28, 0, 1)), boost: false } : over > -.8 ? { ...c, throttle: Math.min(c.throttle, .45) } : c;
  };
  return Bot;
})();
if (typeof module !== 'undefined') module.exports = Bot;
