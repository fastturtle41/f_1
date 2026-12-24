// The player's car: four tyres, each with its own load, slip and grip.
// Body axes: x forward, y left. Yaw grows turning left. Runs at a fixed 240 steps a second.
//
// controls = { steer: -1..1 (+ = left), throttle: 0..1, brake: 0..1, up, down (gear presses), boost, wing (press) }
const Vehicle = (() => {
  const TrackRef = typeof Track !== 'undefined' ? Track : require('./track.js');
  const { SURFACE, wrapPi } = TrackRef, G = 9.81, RHO = 1.2;
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

  // 2026 rules: 768 kg with driver, 3.4 m wheelbase, about 400 kW engine + 350 kW electric.
  const SPEC = {
    mass: 768, a: 1.86, b: 1.54, cg: .29, trackF: 1.62, trackR: 1.525, inertia: 1080, R: .355, wheelJ: 1.15,
    ice: 400e3, ers: 350e3, battery: 4e6, aeroFront: .435, rollFront: .56,
    alphaF: .108, alphaR: .098, kappa: .105, lock: .37,
    brake: 47e3, brakeFront: .565,
    gears: [27, 39, 50.5, 61.5, 72.5, 83.5, 94.5, 105], redline: 12000, shiftUp: 11700,
    // corners of the body, for touching walls: [forward, left]
    hull: [[2.75, .9], [2.75, -.9], [-2.35, .95], [-2.35, -.95]],
  };
  const TYRES = {
    soft: { mu: 1.88, wear: 1.75, label: 'Soft', short: 'S', color: '#e5202b' },
    medium: { mu: 1.825, wear: 1.15, label: 'Medium', short: 'M', color: '#f7d120' },
    hard: { mu: 1.77, wear: .78, label: 'Hard', short: 'H', color: '#f2f2f2' },
  };
  const GROUND = { // grip, rolling drag (share of weight), roughness
    [SURFACE.ROAD]: [1, .012, 0], [SURFACE.KERB]: [.96, .016, 1], [SURFACE.TARMAC]: [.94, .02, .12],
    [SURFACE.GRASS]: [.46, .10, .8], [SURFACE.GRAVEL]: [.52, .34, 1.3],
  };
  // Tyre curve: rises to a peak at 1, then lets go gently to about 81%.
  const curve = r => Math.sin(1.4 * Math.atan(2.08 * r)), uncurve = f => Math.tan(Math.asin(clamp(f, 0, 1)) / 1.4) / 2.08;
  /** Wheel angle for a steering input u (-1..1), so that cornering force follows the stick: half stick, half the grip. */
  const angleFor = (u, v, ayMax) => clamp((SPEC.a + SPEC.b) * u * ayMax / Math.max(v * v, 1) + Math.sign(u) * .045 * uncurve(Math.abs(u)), -SPEC.lock, SPEC.lock);

  const ASSISTS = {
    easy: { tc: 1, abs: 1, stability: 1, slipLimit: .92, catch: 1.8, gears: 'auto', wings: 'auto', brakeHelp: 1 },
    normal: { tc: .8, abs: 1, stability: .5, slipLimit: 1.0, catch: 1.1, gears: 'auto', wings: 'auto', brakeHelp: 0 },
    pro: { tc: 0, abs: 0, stability: 0, slipLimit: 1.7, catch: 0, gears: 'manual', wings: 'manual', brakeHelp: 0 },
  };

  class Vehicle {
    constructor(track, { tyre = 'soft', assist = 'normal', wearRate = 1, fuel = 12, pace = 1 } = {}) {
      Object.assign(this, { track, wearRate, fuel, pace, assist: { ...ASSISTS[assist] || assist } });
      this.w = [0, 0, 0, 0]; // wheel speeds, rad/s: front left, front right, rear left, rear right
      this.load = [2000, 2000, 2000, 2000]; this.slip = [0, 0, 0, 0]; this.long = [0, 0, 0, 0]; this.ground = [3, 3, 3, 3];
      this.soc = .8; this.draft = 0; this.dirty = 0; this.time = 0;
      this.fit(tyre); this.place(0, 0);
    }
    fit(tyre) { this.tyre = tyre; this.temp = [88, 88, 88, 88]; this.wear = [0, 0, 0, 0]; }

    /** Put the car on the lap at s, sideways offset d, rolling at v. */
    place(s, d = 0, v = 0) {
      const q = this.track.at(s, d);
      this.x = q.x; this.z = q.z; this.h = q.h; this.vx = v; this.vy = 0; this.r = 0; this.s = this.track.wrap(s); this.d = d;
      this.w.fill(v / SPEC.R); this.delta = 0; this.ax = this.ay = this.fax = this.fay = 0; this.wing = 0; this.wingWant = false;
      this.gear = 1; while (this.gear < 8 && v > SPEC.gears[this.gear - 1] * .95) this.gear++;
      this.shift = 0; this.rpm = 5000; this.tcCut = 0; this.hit = 0; this.rumble = 0; this.pitch = this.roll = this.heave = 0; this.power = 0; this.regen = 0; this.lock = 0; this.spinUp = 0; this.scrub = 0; this.stopped = 0; this.reverse = false;
    }
    get speed() { return Math.hypot(this.vx, this.vy); }
    get mass() { return SPEC.mass + this.fuel; }
    get worn() { return (this.wear[0] + this.wear[1] + this.wear[2] + this.wear[3]) / 4; }

    /** Grip left in a tyre from heat and wear. */
    health(i) {
      const t = this.temp[i], w = this.wear[i], cold = t < 82 ? (82 - t) * .0022 : 0, hot = t > 112 ? (t - 112) * .0030 : 0;
      return (1 - Math.min(.16, cold + hot)) * (1 - .055 * Math.min(w, .7) / .7 - (w > .7 ? (w - .7) * .55 : 0));
    }

    /** What the speed profile needs to know, so the driving line and rivals match this car. */
    static limits(track, { tyre = 'medium', fuel = 12, grip = 1 } = {}) {
      const A = track.aero, mass = SPEC.mass + fuel;
      return { mu: TYRES[tyre].mu * .955 * grip, mass, cl: A.cl, cd: A.cd, force: v => Math.min(9800, (SPEC.ice * .96 + 235e3 * clamp((97 - v) / 20, 0, 1)) / Math.max(v, 12)) };
    }

    step(dt, c) {
      const S = SPEC, T = this.track, A = this.assist, m = this.mass, vx = this.vx, vy = this.vy, r = this.r, speed = Math.hypot(vx, vy);
      this.time += dt; this.hit *= Math.exp(-dt * 6);
      // stopped with the brake held: after a moment the car creeps backwards, to get out of trouble
      this.stopped = speed < 1 && c.brake > .5 && c.throttle < .05 ? this.stopped + dt : 0;
      if (this.stopped > .5) this.reverse = true; if (c.throttle > .05 || (c.brake < .05 && speed < .5)) this.reverse = false;
      if (this.reverse) c = { ...c, brake: vx > .3 ? 1 : 0, throttle: 0, boost: false };
      const s = this.s, i0 = T.idx(s), rel = wrapPi(this.h - T.heading(s)), cosR = Math.cos(rel), sinR = Math.sin(rel);

      // --- wings: flat on straights, up for corners ---
      const zone = T.inWingZone(s) && speed > 40 && c.brake < .05 && this.d < T.W[i0] && this.d > -T.W[i0];
      if (A.wings === 'auto') this.wingWant = zone && c.throttle > .6; else { if (c.wing && zone) this.wingWant = !this.wingWant; if (!zone) this.wingWant = false; }
      this.canWing = zone;
      this.wing += clamp((this.wingWant ? 1 : 0) - this.wing, -dt * 5, dt * 4);

      // --- air ---
      const q = .5 * RHO * vx * Math.abs(vx), aero = T.aero, u = Math.abs(q);
      const down = u * (aero.cl + (aero.clX - aero.cl) * this.wing) * (1 - .13 * this.dirty);
      const drag = u * (aero.cd + (aero.cdX - aero.cd) * this.wing) * (1 - .30 * this.draft);
      const slope = T.SLOPE[i0], vlap = vx * cosR - vy * sinR, press = Math.max(1.5, G + T.KV[i0] * vlap * vlap);

      // --- weight on each wheel ---
      const L = S.a + S.b, longT = m * this.fax * S.cg / L, latT = m * this.fay * S.cg;
      const front = m * press * S.b / L - longT + down * S.aeroFront, rear = m * press * S.a / L + longT + down * (1 - S.aeroFront);
      const lf = latT * S.rollFront / S.trackF, lr = latT * (1 - S.rollFront) / S.trackR;
      const N = this.load;
      N[0] = Math.max(0, front / 2 - lf); N[1] = Math.max(0, front / 2 + lf); N[2] = Math.max(0, rear / 2 - lr); N[3] = Math.max(0, rear / 2 + lr);

      // --- steering ---
      // Full stick asks for the tightest turn this speed allows; the slip limit then keeps the front tyres near their best angle.
      const mu0 = TYRES[this.tyre].mu, ayMax = mu0 * (press + down / m);
      let want = angleFor(clamp(c.steer, -1, 1), speed, ayMax);
      if (vx > 5) {
        const flow = Math.atan2(vy + S.a * r, vx), lim = S.alphaF * A.slipLimit;
        // when the rear lets go, good hands stop asking the front for more turn and start to steer into the slide
        const back = (vy - S.b * r) / vx / S.alphaR, slide = A.catch * Math.max(0, Math.abs(back) - 1), ease = clamp(1 - slide, -1, 1);
        want = clamp(want, flow - (back > 0 ? lim * ease : lim), flow + (back < 0 ? lim * ease : lim));
      }
      want = clamp(want, -S.lock, S.lock);
      this.delta += clamp(want - this.delta, -dt * 3.2, dt * 3.2);
      const cd = Math.cos(this.delta), sd = Math.sin(this.delta);

      // --- engine, gearbox, battery ---
      const wr = (this.w[2] + this.w[3]) / 2, ratio = i => S.redline / (S.gears[i - 1] / S.R * 9.5493);
      const rpmWheel = wr * 9.5493 * ratio(this.gear);
      this.shift = Math.max(0, this.shift - dt);
      if (this.shift === 0) {
        const auto = A.gears === 'auto', up = auto ? rpmWheel > S.shiftUp && c.throttle > .2 : c.up, dn = auto ? this.gear > 1 && wr * 9.5493 * ratio(this.gear - 1) < 10300 : c.down;
        if (up && this.gear < 8) { this.gear++; this.shift = .045; this.shifted = 1; }
        else if (dn && this.gear > 1 && wr * 9.5493 * ratio(this.gear - 1) < S.redline * 1.03) { this.gear--; this.shift = .05; this.shifted = -1; }
      }
      const clutch = this.gear === 1 && rpmWheel < 7000;
      const target = clamp(clutch ? 4200 + c.throttle * 5000 : rpmWheel, 4200, 12400);
      this.rpm += (target - this.rpm) * Math.min(1, dt * 40);
      const band = clamp(this.rpm < 9500 ? .30 + .70 * Math.pow(clamp((this.rpm - 3000) / 6500, 0, 1), .8) : this.rpm > 11900 ? 1 - (this.rpm - 11900) / 500 : 1, 0, 1);
      let power = S.ice * .96 * band * c.throttle * (this.shift > 0 ? .1 : 1) * this.pace;
      // battery: careful by default, everything on the boost button; fades out at very high speed as the rules demand
      const fade = c.boost ? clamp((99 - vx) / 6, 0, 1) : clamp((97 - vx) / 20, 0, 1);
      const plan = c.boost ? 1 : clamp(.18 + this.soc * .85, 0, .75) * (vx > 25 ? 1 : .8);
      let elec = c.throttle > .55 && this.soc > .004 ? S.ers * plan * fade * c.throttle : 0;
      if (this.shift > 0) elec *= .3;
      this.boosting = !!c.boost && elec > 1000;
      this.soc = clamp(this.soc - elec * dt / S.battery, 0, 1);
      power += elec; this.power = power;

      // drivers' helpers: ease the throttle when the rear tyres are past their best
      const rearSlip = Math.max(this.slip[2], this.slip[3]), spin = Math.max(this.long[2], this.long[3]) / S.kappa;
      const cutT = A.tc && c.throttle > 0 && vx > 1 ? clamp((Math.max(spin, rearSlip * .92) - (1.02 - .10 * A.tc)) * 3.2, 0, .97) * A.tc : 0;
      this.tcCut += (cutT - this.tcCut) * Math.min(1, dt * 60);
      let drive = Math.min(power / Math.max(wr, 14), 4300 + 900 * (this.gear < 3 ? 1 : 0)) * (1 - this.tcCut);
      if (this.reverse) drive = vx > -7 ? -900 : 0;
      if (c.throttle < .05 && vx > 4) drive -= 260 + 330 * clamp(this.rpm / 12000, 0, 1); // engine braking
      const locking = clamp((this.w[2] - this.w[3]) * 95, -900, 900); // limited-slip differential

      // --- tyres ---
      const pos = [[S.a, S.trackF / 2], [S.a, -S.trackF / 2], [-S.b, S.trackR / 2], [-S.b, -S.trackR / 2]];
      const pedal = c.brake * S.brake * S.R;
      let Fx = 0, Fy = 0, Mz = 0, rough = 0, lockMax = 0, spinMax = 0, regen = 0, scrub = 0;
      for (let i = 0; i < 4; i++) {
        const [px, py] = pos[i], isF = i < 2, dw = this.d + py * cosR + px * sinR, sw = s + px * cosR - py * sinR;
        const g = this.ground[i] = T.surface(sw, dw), [grip, drag0, bump] = GROUND[g], roll = g < 2 ? drag0 * clamp(.22 + speed / 20, 0, 1) : drag0; // soft ground drags hard at speed, but lets a slow car crawl out
        const wx0 = vx - r * py, wy0 = vy + r * px;
        const wx = isF ? wx0 * cd + wy0 * sd : wx0, wy = isF ? -wx0 * sd + wy0 * cd : wy0;
        const n = N[i], load = n * (bump ? 1 - Math.min(.35, bump * .22) * Math.abs(Math.sin(this.time * 97 + i * 1.7 + s * 2.6)) : 1);
        const mu = mu0 * (isF ? .985 : 1.02) * (1 - .034 * (n / 4000 - 1)) * grip * this.health(i);
        const den = Math.max(Math.abs(wx), 3.5), kap = (this.w[i] * S.R - wx) / den, alp = wy / den;
        const sx = kap / S.kappa, sy = alp / (isF ? S.alphaF : S.alphaR), rho = Math.hypot(sx, sy) + 1e-6, F = mu * load * curve(rho);
        const fx = F * sx / rho, fy = -F * sy / rho;
        this.slip[i] = Math.abs(sy) > rho * .2 ? rho : rho; this.long[i] = kap;

        // wheel spin, solved a step ahead so it stays calm at low speed
        let brake = pedal * (isF ? S.brakeFront : 1 - S.brakeFront) / 2;
        if (A.abs && vx > 3) brake *= clamp(1 - (Math.max(-sx, rho * .97 * (sx < 0 ? 1 : 0)) - .93) * 4.5, .04, 1);
        const torque = (isF ? 0 : drive / 2 + (i === 2 ? -locking : locking)) - fx * S.R - roll * load * S.R * .25;
        const stiff = mu * load * 2.9 / S.kappa * S.R / den * S.R / (1 + rho * rho), J = S.wheelJ * (isF ? 1 : 1.5);
        let w1 = this.w[i] + dt * torque / (J + dt * stiff);
        const stop = dt * brake / (J + dt * stiff);
        w1 = Math.abs(w1) <= stop ? 0 : w1 - Math.sign(w1) * stop;
        this.w[i] = w1;
        if (!isF && c.brake > .02 && vx > 8) regen += Math.min(S.ers / 2, Math.max(0, -fx) * vx);

        const slide = Math.hypot(this.w[i] * S.R - wx, wy);
        const gx = -roll * load * clamp(wx / 2, -1, 1);
        const bx = isF ? (fx + gx) * cd - fy * sd : fx + gx, by = isF ? (fx + gx) * sd + fy * cd : fy;
        Fx += bx; Fy += by; Mz += px * by - py * bx;
        rough = Math.max(rough, bump * clamp(speed / 25, 0, 1)); if (wx > 6 && kap < -.4) lockMax = Math.max(lockMax, -kap); if (kap > .16 && c.throttle > .1) spinMax = Math.max(spinMax, kap);
        scrub = Math.max(scrub, rho > 1.12 && speed > 8 ? Math.min(1, (rho - 1.12) * .9 + slide * .02) : 0);

        // heat drifts to where this kind of use would settle; wear follows sliding work
        const use = Math.min(rho, 2.2), settle = 66 + 40 * use + (rho > 1.1 ? 22 * (rho - 1.1) : 0) + n * .0018;
        this.temp[i] += (settle - this.temp[i]) * dt / (settle > this.temp[i] ? 7 : 11);
        this.wear[i] = Math.min(1, this.wear[i] + dt * TYRES[this.tyre].wear * this.wearRate * 1.05e-4 * (n / 3000) * (.12 + use * use) * Math.min(speed, 80) / 40);
      }
      this.regen = regen; this.soc = clamp(this.soc + regen * 1.9 * dt / S.battery + (c.throttle < .05 && vx > 40 ? 60e3 * dt / S.battery : 0), 0, 1);
      this.lock = lockMax; this.spinUp = spinMax; this.scrub = scrub; this.rumble = rough;
      this.fuel = Math.max(1, this.fuel - power * dt * 2.6e-8 * this.fuelRate());

      // stability helper: gently steers the yaw rate towards what the front wheels ask for
      if (A.stability && speed > 8) {
        const ask = clamp(vx * Math.tan(this.delta) / (L * (1 + vx * vx * .0004)), -ayMax / speed, ayMax / speed);
        Mz += -(r - ask) * 9000 * A.stability;
      }

      // --- move the body ---
      Fx += -drag - m * G * slope * cosR; Fy += m * G * slope * sinR;
      const ax = Fx / m, ay = Fy / m;
      this.vx += (ax + r * vy) * dt; this.vy += (ay - r * vx) * dt; this.r += Mz / S.inertia * dt;
      if (speed < .6 && c.throttle < .05 && !this.reverse) { const k = Math.exp(-dt * (c.brake > .05 ? 30 : 3)); this.vx *= k; this.vy *= k; this.r *= k; if (c.brake > .05) this.w.fill(0); }
      if (Math.abs(this.r) > 6) this.r = Math.sign(this.r) * 6;
      this.fax += (ax - this.fax) * Math.min(1, dt * 22); this.fay += (ay - this.fay) * Math.min(1, dt * 26); this.ax = ax; this.ay = ay;
      const ch = Math.cos(this.h), sh = Math.sin(this.h);
      this.x += (this.vx * sh + this.vy * ch) * dt; this.z += (this.vx * ch - this.vy * sh) * dt; this.h = wrapPi(this.h + this.r * dt);

      const p = T.project(this.x, this.z, s); this.s = p.s; this.d = p.d;
      this.touchWalls();
      // small body movements, for the eye
      const spring = (v, want, k) => v + (want - v) * Math.min(1, dt * k);
      this.pitch = spring(this.pitch, clamp(-this.fax * .00075, -.03, .03), 14); this.roll = spring(this.roll, clamp(this.fay * .00070, -.03, .03), 14);
      this.heave = spring(this.heave, -clamp(down / 26000, 0, 1) * .022 + (rough ? Math.sin(this.time * 90) * .010 * rough : 0), 30);
    }
    fuelRate() { return 1; }

    touchWalls() {
      const T = this.track, S = SPEC, rel = wrapPi(this.h - T.heading(this.s)), c = Math.cos(rel), n = Math.sin(rel);
      for (const [px, py] of S.hull) {
        const d = this.d + px * n + py * c, side = d > 0 ? 1 : -1, over = Math.abs(d) - T.wall(this.s + px * c - py * n, side);
        if (over <= 0) continue;
        // push back inside, then bounce with friction at the corner that touched
        const h = T.heading(this.s), nx = -side * Math.cos(h), nz = side * Math.sin(h);
        this.x += nx * over; this.z += nz * over; this.d -= side * over;
        this.impulse(px, py, nx, nz, .12, .30);
      }
    }
    /** Bounce at body point (px, py) against a surface with world normal (nx, nz) pointing at the car. Returns the hit in m/s.
     *  share: part of the hit this car takes (1 = a wall, .5 = another car). twist: how much of it turns the car. */
    impulse(px, py, nx, nz, bounce, friction, other = 0, share = 1, twist = 1) {
      const S = SPEC, m = this.mass, ch = Math.cos(this.h), sh = Math.sin(this.h);
      const bx = nx * sh + nz * ch, by = nx * ch - nz * sh; // normal in body axes
      const ux = this.vx - this.r * py, uy = this.vy + this.r * px, vn = ux * bx + uy * by - other;
      if (vn >= 0) return 0;
      const arm = (px * by - py * bx) * twist, j = -(1 + bounce) * vn * share / (1 / m + arm * arm / S.inertia);
      const tx = -by, ty = bx, vt = ux * tx + uy * ty, armT = (px * ty - py * tx) * twist, jt = clamp(-vt / (1 / m + armT * armT / S.inertia), -friction * j, friction * j);
      this.vx += (j * bx + jt * tx) / m; this.vy += (j * by + jt * ty) / m; this.r += (arm * j + armT * jt) / S.inertia;
      this.hit = Math.max(this.hit, -vn);
      return -vn;
    }
  }
  Vehicle.SPEC = SPEC; Vehicle.TYRES = TYRES; Vehicle.ASSISTS = ASSISTS; Vehicle.angleFor = angleFor;
  return Vehicle;
})();
if (typeof module !== 'undefined') module.exports = Vehicle;
