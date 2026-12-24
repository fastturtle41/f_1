// Drives a Vehicle with the same pedals and wheel a player has. Used by the tests and behind the menu.
const Bot = (() => {
  const TrackRef = typeof Track !== 'undefined' ? Track : require('./track.js'), VehicleRef = typeof Vehicle !== 'undefined' ? Vehicle : require('./vehicle.js');
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  class Bot {
    constructor(car, grip = 1) { this.car = car; this.v = car.track.profile(VehicleRef.limits(car.track, { tyre: car.tyre, fuel: car.fuel, grip })); this.steer = 0; }
    controls() {
      const c = this.car, t = c.track, v = Math.max(c.speed, 3), look = 5 + v * .20, i = t.idx(c.s + look);
      // aim at a point on the racing line ahead
      const dx = t.LX[i] - c.x, dz = t.LZ[i] - c.z, dist = Math.hypot(dx, dz), a = TrackRef.wrapPi(Math.atan2(dx, dz) - c.h);
      const S = VehicleRef.SPEC, L = S.a + S.b, kap = 2 * Math.sin(a) / dist, down = .6 * v * v * t.aero.cl / c.mass, ayMax = VehicleRef.TYRES[c.tyre].mu * (9.81 + down);
      const use = clamp(kap * v * v / ayMax, -1, 1), under = use * Math.abs(use) * .030;
      const flow = Math.atan2(c.vy, Math.max(c.vx, 3));
      // which stick position gives the wheel angle wanted?
      const angle = Math.atan(kap * L) + under + flow * .5 - (c.r - kap * v) * .05; let lo = -1, hi = 1;
      for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; VehicleRef.angleFor(m, v, ayMax) < angle ? lo = m : hi = m; }
      this.steer = (lo + hi) / 2;
      const fit = Math.sqrt(Math.min(1, Math.min(c.health(0), c.health(1), c.health(2), c.health(3)) / .98)), now = this.v[t.idx(c.s + v * .03)], soon = this.v[t.idx(c.s + v * .10 + 1)], target = Math.min(now, soon) * fit, e = target - v;
      return { steer: this.steer, throttle: e > 0 ? clamp(.25 + e * .7, 0, 1) : 0, brake: e < -.35 ? clamp(-e * .42, 0, 1) : 0 };
    }
  }
  return Bot;
})();
if (typeof module !== 'undefined') module.exports = Bot;
