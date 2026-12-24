// The other 21 cars. Each follows the racing line as fast as its driver, tyres and the traffic allow,
// moves off line to pass or defend, and stops for tyres. Same power, drag and grip limits as the player's car.
const Rivals = (() => {
  const TrackRef = typeof Track !== 'undefined' ? Track : require('./track.js'), VehicleRef = typeof Vehicle !== 'undefined' ? Vehicle : require('./vehicle.js');
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x, G = 9.81;
  const LEVELS = { rookie: { grip: .74, power: .90, label: 'Rookie' }, amateur: { grip: .83, power: .95, label: 'Amateur' }, pro: { grip: .915, power: 1, label: 'Pro' }, legend: { grip: .985, power: 1.01, label: 'Legend' } };
  // small differences between drivers, on top of the level: share of grip
  const FORM = { VER: .020, NOR: .018, PIA: .016, RUS: .016, ANT: .014, LEC: .015, HAM: .010, HAD: .006, ALO: .004, SAI: .005, ALB: .004, GAS: .002, BEA: .002, OCO: 0, HUL: .001, LAW: .001, LIN: 0, BOR: -.001, COL: -.004, STR: -.006, PER: -.006, BOT: -.005 };
  const CAR = { L: 5.2, W: 1.95 };

  /** Speed tables for a few grip levels; anything between is blended. */
  class Pace {
    constructor(track, power) {
      this.grips = [.60, .70, .80, .90, 1.0, 1.06]; this.track = track;
      this.tables = this.grips.map(g => { const l = VehicleRef.limits(track, { tyre: 'medium', grip: g }), f = l.force; l.force = v => f(v) * power; return track.profile(l); });
      const l = VehicleRef.limits(track, {}); this.force = v => l.force(v) * power / l.mass; this.drag = .6 * l.cd / l.mass; this.dragX = .6 * track.aero.cdX / l.mass; this.down = .6 * l.cl / l.mass;
    }
    at(i, grip) { const G = this.grips; let k = 0; while (k < G.length - 2 && grip > G[k + 1]) k++; const u = clamp((grip - G[k]) / (G[k + 1] - G[k]), 0, 1); return this.tables[k][i] * (1 - u) + this.tables[k + 1][i] * u; }
  }

  class Rival {
    constructor(track, pace, info, { grip, rnd }) {
      Object.assign(this, info); this.track = track; this.pace = pace; this.rnd = rnd; this.base = grip + (FORM[info.code] || 0) * 1.2;
      this.v = 0; this.dv = 0; this.shift = 0; this.side = 0; this.hold = 0; this.wear = 0; this.mood = 0; this.react = .16 + rnd() * .22; this.knock = 0; this.brake = 0; this.wing = 0; this.pit = null; this.yaw = 0; this.steer = 0; this.stops = 0;
    }
    place(s, d) { this.s = this.track.wrap(s); this.d = d; this.shift = d - this.track.val(this.track.LINE, s); this.pose(); }
    get grip() { const w = this.wear, t = VehicleRef.TYRES[this.tyre].mu / VehicleRef.TYRES.medium.mu; return (this.base + this.mood) * t * (1 - .055 * Math.min(w, .7) / .7 - (w > .7 ? (w - .7) * .55 : 0)); }

    /** ahead: list of nearby cars { gap (m between centres, + = ahead), d, v, wide } */
    step(dt, near, go) {
      const T = this.track, P = this.pace;
      if (!go) { this.v = 0; this.pose(); return 0; }
      const i = T.idx(this.s), W = T.W[i], line = T.val(T.LINE, this.s), v0 = this.v;
      const at = this.grip, cruise = Math.min(P.at(i, at), P.at(T.idx(this.s + 4), at));
      const off = Math.abs(this.d - line); let limit = cruise * (1 - .011 * Math.min(off, 5));

      // --- traffic ---
      // near: { gap: metres between centres (+ = ahead of me), d, v, dv: sideways speed, brake, me: the player }
      const soon = P.at(T.idx(this.s + this.v * 1.1 + 6), at), cornerSoon = soon < this.v * .88 || Math.abs(T.LK[i]) > 1 / 260;
      let block = null, left = false, right = false, tow = 0, lo = -W + 1.0, hi = W - 1.0;
      for (const o of near) {
        const lat = o.d - this.d, need = o.me ? 2.75 : 2.35;
        if (o.gap > 5 && o.gap < 40 && Math.abs(lat) < 1.8) tow = Math.max(tow, 1 - o.gap / 40);
        if (Math.abs(o.gap) < CAR.L + 1.2 && Math.abs(lat) < 4.2 && (Math.abs(lat) > 1.2 || Math.abs(o.gap) < 4)) {
          // side by side: leave a car's width, and if there is no room, whoever is behind gives way
          const s = lat > 0 || (lat === 0 && this.d < 0) ? 1 : -1; if (s > 0) { left = true; hi = Math.min(hi, o.d - need); } else { right = true; lo = Math.max(lo, o.d + need); }
          const squeezed = s > 0 ? hi < -W + 1.0 : lo > W - 1.0, closing = (o.dv || 0) * -s > .5 && Math.abs(lat) < need + .7;
          if (o.gap > -1.5 && (squeezed || closing || cornerSoon && o.gap > 1.2) && Math.abs(lat) < 3.4) limit = Math.min(limit, o.v - (o.me ? 3.5 : 2));
          else if (o.me && closing && o.gap > -3.6) limit = Math.min(limit, o.v - 1.5);
        } else if (o.gap > 0 && Math.abs(lat) < (o.me ? 2.5 : 2.25) && o.gap < 14 + this.v * 1.1 + Math.max(0, this.v - o.v) * 2.4 && (!block || o.gap < block.gap)) block = o;
      }
      this.hold = Math.max(0, this.hold - dt);
      if (block) {
        const o = block, room = o.gap - CAR.L - (o.me ? 1.5 : .8), closing = this.v - o.v, slowCar = o.v < 14 && cruise > o.v + 6;
        // go round only when quicker, with road to spare, and not when the corner has already begun
        if (this.hold === 0 && (cruise > o.v + .5 || closing > 1.5) && room < 15 + closing * 1.6 && (!cornerSoon || slowCar)) {
          const gapNeed = o.me ? 2.8 : 2.4, l = W - 1.05 - (o.d + gapNeed), r = (o.d - gapNeed) + W - 1.05, next = T.val(T.LINE, this.s + clamp(this.v * 1.8, 25, 140)), sl = left ? -9 : l + (next > o.d ? 1.2 : 0), sr = right ? -9 : r + (next < o.d ? 1.2 : 0);
          if (Math.max(l * (left ? 0 : 1), r * (right ? 0 : 1)) > .1 && Math.max(sl, sr) > .2) { this.side = sl >= sr ? 1 : -1; this.target = o.d + this.side * (gapNeed + .1); this.hold = 1.5 + this.rnd() * 1.2; }
        }
        // never drive into the car in front: keep a gap that also covers it braking hard
        const cover = o.brake ? .10 * this.v : 0, k = room - cover; limit = Math.min(limit, k > 0 ? o.v + k * .85 : o.v - Math.min(6, 1.2 - k * 1.2));
      }
      if (this.hold > 0 && this.target !== undefined && cornerSoon && !left && !right && block && block.gap > CAR.L + 1) { this.hold = 0; } // too late for this one, fall in line
      let want = this.hold > 0 && this.target !== undefined ? this.target : line;
      if (this.hold === 0) this.target = undefined;
      want = lo > hi ? (lo + hi) / 2 : clamp(want, lo, hi); want = clamp(want, -W + 1.0, W - 1.0);

      // --- sideways: a damped spring, never quicker than a real car could ---
      const reach = clamp(this.v * .075, this.target !== undefined ? 1.1 : .25, 4.2), wantDv = clamp((want - this.d) * 1.5, -reach, reach), lineDv = (T.val(T.LINE, this.s + this.v * .1 + .5) - T.val(T.LINE, this.s)) / .1 * (this.v > 1 ? 1 : 0) * (this.target === undefined && off < .8 && want === line ? 1 : 0);
      this.knock *= Math.exp(-dt * 3); this.dv += clamp((lineDv || wantDv) + (lineDv ? (line - this.d) * 2 : 0) - this.dv, -14 * dt, 14 * dt); this.d += (this.dv + this.knock) * dt; this.d = clamp(this.d, -T.WR[i] + 1.1, T.WL[i] - 1.1);

      // --- speed ---
      const open = T.inWingZone(this.s) && this.v > 45; this.wing += clamp((open ? 1 : 0) - this.wing, -dt * 5, dt * 4);
      let a = Math.min(P.force(Math.max(this.v, 8)), (G + this.v * this.v * P.down) * .98 * at * .92) - (P.drag + (P.dragX - P.drag) * this.wing) * this.v * this.v * (1 - .28 * tow) - G * T.SLOPE[i];
      if (this.v > limit) a = -Math.min((2.6 + this.v * .042) * G, (this.v - limit) / dt * .5 + 1);
      else if (this.v + a * dt > limit) a = (limit - this.v) / dt;
      this.brake = a < -6 ? clamp(-a / 40, .15, 1) : 0; this.v = Math.max(0, this.v + a * dt); this.accel = a;
      const ds = this.v * dt / Math.max(.3, 1 - T.K[i] * this.d); // the inside of a bend is shorter
      this.s = T.wrap(this.s + ds); this.yawIn = dt; this.pose(); return ds;
    }

    pose() {
      const T = this.track, q = T.at(this.s, this.d), v = Math.max(this.v, 4), k = T.val(T.LK, this.s);
      this.x = q.x; this.z = q.z; this.y = q.y; this.slope = T.val(T.SLOPE, this.s);
      const drift = Math.atan2(this.dv + this.knock, v); this.yaw += (drift - this.yaw) * .12; this.h = q.h + this.yaw + clamp(k * v * v * .0009, -.05, .05);
      this.steer = clamp(k * 3.4 + this.yaw * .2, -.3, .3);
    }
    /** Bumped by the player: sideways shove in m/s and a change of speed. */
    shove(side, dv) { this.knock = clamp(this.knock + side, -5, 5); this.v = Math.max(0, this.v + dv); }
  }
  return { Rival, Pace, LEVELS, FORM, CAR };
})();
if (typeof module !== 'undefined') module.exports = Rivals;
