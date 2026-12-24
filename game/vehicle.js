// The player's car: four tyres, each with its own load, slip and grip, on firm or loose ground.
// Body axes: x forward, y left. Yaw grows turning left. Runs at a fixed 240 steps a second.
// Where the numbers come from, and how the car is checked against them: docs/mechanics.md
//
// controls = { steer: -1..1 (+ = left), throttle: 0..1, brake: 0..1, up, down (gear presses), boost, wing (press) }
const Vehicle = (() => {
  const TrackRef = typeof Track !== 'undefined' ? Track : require('./track.js');
  const { SURFACE, wrapPi } = TrackRef, G = 9.81, RHO = 1.2;
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x, ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

  // 2026 rules: 768 kg with driver, 3.4 m wheelbase, about 400 kW engine + 350 kW electric.
  const SPEC = {
    mass: 768, a: 1.86, b: 1.54, cg: .29, trackF: 1.62, trackR: 1.525, inertia: 1190, R: .355, wheelJ: 1.15,
    ice: 400e3, ers: 350e3, battery: 4e6, aeroFront: .435, rollFront: .56, side: 2.4,
    // slip at which a tyre grips best (front and rear angle, and drive/brake), and the metres it rolls before force builds up
    alphaF: .122, alphaR: .107, kappa: .11, relax: .42, lock: .37,
    brake: 39e3, brakeFront: .565,
    gears: [27, 39, 50.5, 61.5, 72.5, 83.5, 94.5, 105], redline: 12000, shiftUp: 11700,
    // corners of the body, for touching walls: [forward, left]
    hull: [[2.75, .9], [2.75, -.9], [-2.35, .95], [-2.35, -.95]],
  };
  const WHEEL = [[SPEC.a, SPEC.trackF / 2], [SPEC.a, -SPEC.trackF / 2], [-SPEC.b, SPEC.trackR / 2], [-SPEC.b, -SPEC.trackR / 2]];
  const TYRES = {
    soft: { mu: 1.88, wear: 1.75, label: 'Soft', short: 'S', color: '#e5202b' },
    medium: { mu: 1.825, wear: 1.15, label: 'Medium', short: 'M', color: '#f7d120' },
    hard: { mu: 1.77, wear: .78, label: 'Hard', short: 'H', color: '#f2f2f2' },
  };

  // Firm ground: rubber sticks to it. grip = share of the tyre's own grip, roll = rolling drag (share of weight), rough = shaking.
  // Loose ground: there is nothing to stick to, so these are plain friction numbers, the same for any tyre. They act by
  // shearing and pushing the ground: drive and brake; front and rear, sideways; plough, the bow wave of a wheel moving across
  // its own heading. slip, angF, angR: how much slip that takes. A trailing wheel is held by its groove, so it resists early;
  // a steered front wheel climbs over its groove (climb) and ploughs, so turning it does little at speed, until the car goes sideways.
  const GROUND = {
    [SURFACE.ROAD]: { grip: 1, roll: .012, rough: 0 },
    [SURFACE.KERB]: { grip: .95, roll: .018, rough: 1 },
    [SURFACE.TARMAC]: { grip: .95, roll: .016, rough: .10 },
    [SURFACE.GRASS]: { loose: true, drive: .40, brake: .40, front: .37, rear: .40, plough: .06, slip: .20, angF: .19, angR: .17, climb: 0, sink: .80, rough: .75, dirt: .7 },
    [SURFACE.GRAVEL]: { loose: true, drive: .66, brake: .30, front: .58, rear: .58, plough: .74, slip: .40, angF: .24, angR: .22, climb: 1.5, sink: .92, rough: 1.3, dirt: 1 },
  };
  /** Drag of the ground on a wheel rolling straight through it. Gravel: wheels sink and push a wave of stones; above
   *  about 140 km/h they start to skim; at walking pace a driven wheel climbs on top while a coasting one digs in. */
  function rollDrag(kind, speed, gas) {
    if (kind === SURFACE.GRASS) return .045 + .035 * ease(speed / 15);
    const on = clamp(gas * 5, 0, 1), low = .50 - .30 * on; return (low + (.70 - low) * ease((speed - 4.5 - 4.5 * on) / 12.5)) * (1 - .30 * ease((speed - 38) / 45));
  }

  // Tyre curve, slip 1 = best grip: half the force at a quarter of the slip, a rounded peak, then a gentle fall to about 78%.
  const curve = r => { const b = 1.55 * r, q = b + .609 * (b - Math.atan(b)); return Math.sin(1.45 * Math.atan(q)); };
  const INVERSE = Array.from({ length: 65 }, (_, i) => { let lo = 0, hi = 1; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; curve(m) < i / 64 ? lo = m : hi = m; } return (lo + hi) / 2; });
  const uncurve = f => { const x = clamp(f, 0, 1) * 64, i = Math.min(63, Math.floor(x)); return INVERSE[i] + (INVERSE[i + 1] - INVERSE[i]) * (x - i); };
  /** Wheel angle for a steering input u (-1..1), so that cornering force follows the stick: half stick, half the grip. */
  const angleFor = (u, v, ayMax) => { const a = Math.abs(u); return clamp(Math.sign(u) * ((SPEC.a + SPEC.b) * a * ayMax / Math.max(v * v, 1) + SPEC.alphaF * uncurve(a) - SPEC.alphaR * uncurve(.92 * a)), -SPEC.lock, SPEC.lock); };

  // tc, abs: how strongly they act. stability: damps the yaw. catch: steers into a slide. slipLimit: how far past its best
  // angle the front may be turned.
  const ASSISTS = {
    easy: { tc: 1, abs: 1, stability: 1, slipLimit: .95, catch: 1.8, gears: 'auto', wings: 'auto', brakeHelp: 1 },
    normal: { tc: .8, abs: 1, stability: .5, slipLimit: 1.0, catch: 1.1, gears: 'auto', wings: 'auto', brakeHelp: 0 },
    pro: { tc: 0, abs: 0, stability: 0, slipLimit: 1.7, catch: 0, gears: 'manual', wings: 'manual', brakeHelp: 0 },
  };

  class Vehicle {
    constructor(track, { tyre = 'soft', assist = 'normal', wearRate = 1, fuel = 12, pace = 1 } = {}) {
      Object.assign(this, { track, wearRate, fuel, pace, assist: { ...ASSISTS[assist] || assist } });
      this.w = [0, 0, 0, 0]; // wheel speeds, rad/s: front left, front right, rear left, rear right
      this.load = [2000, 2000, 2000, 2000]; this.slip = [0, 0, 0, 0]; this.long = [0, 0, 0, 0]; this.pull = [0, 0, 0, 0]; this.ground = [3, 3, 3, 3]; this.angle = [0, 0, 0, 0]; this.dirt = [0, 0, 0, 0];
      this.soc = .8; this.draft = 0; this.dirty = 0; this.time = 0;
      this.fit(tyre); this.place(0, 0);
    }
    fit(tyre) { this.tyre = tyre; this.temp = [88, 88, 88, 88]; this.wear = [0, 0, 0, 0]; this.dirt.fill(0); }

    /** Put the car on the lap at s, sideways offset d, rolling at v. */
    place(s, d = 0, v = 0) {
      const q = this.track.at(s, d);
      this.x = q.x; this.z = q.z; this.h = q.h; this.vx = v; this.vy = 0; this.r = 0; this.s = this.track.wrap(s); this.d = d;
      this.w.fill(v / SPEC.R); this.angle.fill(0); this.ground.fill(3); this.delta = 0; this.ax = this.ay = this.fax = this.fay = this.dax = this.day = 0; this.wing = 0; this.wingWant = false;
      this.gear = 1; while (this.gear < 8 && v > SPEC.gears[this.gear - 1] * .95) this.gear++;
      this.shift = 0; this.rpm = 5000; this.tcCut = 0; this.hit = 0; this.rumble = 0; this.pitch = this.roll = this.heave = 0; this.power = 0; this.regen = 0; this.lock = 0; this.spinUp = 0; this.scrub = 0; this.biting = 0; this.soft = 0; this.ask = 0; this.hold = 1e5; this.stopped = 0; this.reverse = false;
    }
    get speed() { return Math.hypot(this.vx, this.vy); }
    get mass() { return SPEC.mass + this.fuel; }
    get worn() { return (this.wear[0] + this.wear[1] + this.wear[2] + this.wear[3]) / 4; }

    /** Grip left in a tyre from heat, wear and dirt. */
    health(i) {
      const t = this.temp[i], w = this.wear[i], cold = t < 82 ? (82 - t) * .0022 : 0, hot = t > 112 ? (t - 112) * .0030 : 0;
      return (1 - Math.min(.16, cold + hot)) * (1 - .055 * Math.min(w, .7) / .7 - (w > .7 ? (w - .7) * .55 : 0)) * (1 - .12 * this.dirt[i]);
    }

    /** What the speed profile needs to know, so the driving line and rivals match this car. */
    static limits(track, { tyre = 'medium', fuel = 12, grip = 1 } = {}) {
      const A = track.aero, mass = SPEC.mass + fuel;
      return { mu: TYRES[tyre].mu * .955 * grip, mass, cl: A.cl, cd: A.cd, force: v => Math.min(9800, (SPEC.ice * .96 + 235e3 * clamp((97 - v) / 20, 0, 1)) / Math.max(v, 12)) };
    }

    step(dt, c) {
      const S = SPEC, T = this.track, A = this.assist, m = this.mass, L = S.a + S.b, vx = this.vx, vy = this.vy, r = this.r, speed = Math.hypot(vx, vy);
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

      // --- air: only what flows along the car makes downforce, so a car sideways loses it. Off the road the floor leaks. ---
      const air = .5 * RHO * vx * vx, aero = T.aero;
      const down = air * (aero.cl + (aero.clX - aero.cl) * this.wing) * (1 - .13 * this.dirty) * (1 - .30 * this.soft);
      const drag = air * (aero.cd + (aero.cdX - aero.cd) * this.wing) * (1 - .30 * this.draft) * Math.sign(vx), sideDrag = .5 * RHO * S.side * vy * Math.abs(vy);
      const slope = T.SLOPE[i0], vlap = vx * cosR - vy * sinR, press = Math.max(1.5, G + T.KV[i0] * vlap * vlap);

      // --- weight on each wheel ---
      const longT = m * this.fax * S.cg / L, latT = m * this.fay * S.cg;
      const front = m * press * S.b / L - longT + down * S.aeroFront, rear = m * press * S.a / L + longT + down * (1 - S.aeroFront);
      const lf = latT * S.rollFront / S.trackF, lr = latT * (1 - S.rollFront) / S.trackR, N = this.load;
      N[0] = Math.max(0, front / 2 - lf); N[1] = Math.max(0, front / 2 + lf); N[2] = Math.max(0, rear / 2 - lr); N[3] = Math.max(0, rear / 2 + lr);

      // --- steering ---
      // Full stick asks for the tightest turn this speed allows; the slip limit then keeps the front tyres near their best angle.
      const mu0 = TYRES[this.tyre].mu, ayMax = mu0 * (press + down / m), plough = GROUND[this.ground[0]].loose && GROUND[this.ground[1]].loose;
      const u = clamp(c.steer, -1, 1); let want = angleFor(u, speed, ayMax);
      // the turning rate this stick position should give, arriving as quickly as the tyres can deliver it: what the helpers steer by
      const most0 = Math.min(ayMax, this.hold / m) / Math.max(speed, 6), geo = Math.abs(vx) * .39 / L; this.ask += (clamp(clamp(u * ayMax / Math.max(speed, 6), -geo, geo), -most0, most0) - this.ask) * Math.min(1, dt * 24);
      if (plough) want = clamp(want * 1.7 + (vx > 3 ? Math.atan2(vy + S.a * r, vx) * Math.min(1, A.catch * .8) : 0), -.36, .36); // nothing pushes back, the wheels just turn; helpers steer into a slide
      else if (vx > 5) {
        const flow = Math.atan2(vy + S.a * r, vx), lim = S.alphaF * A.slipLimit;
        // when the rear lets go, good hands stop asking the front for more turn and start to steer into the slide
        const back = (vy - S.b * r) / vx / S.alphaR, slide = A.catch * Math.max(0, Math.abs(back) - 1), off = clamp(1 - slide, -1, 1);
        want = clamp(want, flow - (back > 0 ? lim * off : lim), flow + (back < 0 ? lim * off : lim));
        want -= clamp((r - this.ask) * .035 * A.stability, -.025, .025); // and they hold the wheel firm when something tugs at the car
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
      let elec = this.soc > .004 ? S.ers * plan * fade * c.throttle * ease((c.throttle - .3) / .6) : 0; // comes in smoothly over the upper half of the pedal
      if (this.shift > 0) elec *= .3;
      this.boosting = !!c.boost && elec > 1000;
      this.soc = clamp(this.soc - elec * dt / S.battery, 0, 1);
      power += elec; this.power = power;

      // drivers' helpers: ease the throttle when the rear tyres are past their best
      const P = this.pull, spin = Math.max(P[2], P[3]), rearSlip = Math.max(this.slip[2], this.slip[3]) * (this.soft > .4 ? 0 : .92);
      const cutT = A.tc && c.throttle > 0 && (vx > 1 || this.soft) ? clamp((Math.max(spin, rearSlip) - (1.32 - .40 * A.tc)) * 3.0, 0, .97) : 0;
      this.tcCut += (cutT - this.tcCut) * Math.min(1, dt * 60);
      // half the pedal is half the torque, at any speed
      let drive = Math.min(power / Math.max(wr, 14), (4300 + 900 * (this.gear < 3 ? 1 : 0)) * c.throttle) * (1 - this.tcCut), harvest = 0;
      if (this.reverse) drive = vx > -5 ? -1500 : 0;
      if (c.throttle < .05 && vx > 4) { // lifting off: engine braking plus charging the battery, eased before it can lock the rear wheels
        const hold = clamp(1 - (-Math.min(P[2], P[3]) - .40) * 2.4, 0, 1), charge = c.brake > .05 ? 0 : 1500 * S.R * clamp((vx - 6) / 14, 0, 1) * (this.soc < .995 ? 1 : 0); // under braking the brakes do the charging
        drive -= (260 + 330 * clamp(this.rpm / 12000, 0, 1) + charge) * hold; harvest = charge * hold * wr * .7;
      }
      // limited-slip differential: tight for slow corners, nearly open on fast straights, so one wheel on the grass does not drag the car off
      const tight = 1 - .72 * ease((vx - 22) / 38), locking = clamp((this.w[2] - this.w[3]) * 95 * tight, -900 * tight, 900 * tight);
      // anti-lock: each wheel is released before it locks. With one side on slippery ground the other side holds back too, or the car would spin round.
      const free = [1, 1, 1, 1]; if (A.abs && vx > 3) { for (let i = 0; i < 4; i++) free[i] = clamp(1 - (Math.max(-P[i], this.slip[i] * .97 * (P[i] < 0 ? 1 : 0)) - .93) * 4.5, .04, 1); const [a, b, d, e] = free; free[0] = Math.min(a, b + .22); free[1] = Math.min(b, a + .22); free[2] = Math.min(d, e + .08); free[3] = Math.min(e, d + .08); }
      this.biting = c.brake > .1 && vx > 6 ? 1 - Math.min(...free) : 0; // anti-lock at work, for the controller to report

      // --- tyres ---
      const pedal = c.brake * S.brake * S.R, gas = this.reverse ? 1 : c.throttle;
      let Fx = 0, Fy = 0, Mz = 0, rough = 0, lockMax = 0, spinMax = 0, regen = harvest, scrub = 0, soft = 0, hold = 0;
      for (let i = 0; i < 4; i++) {
        const [px, py] = WHEEL[i], isF = i < 2, dw = this.d + py * cosR + px * sinR, sw = s + px * cosR - py * sinR;
        const kind = this.ground[i] = T.surface(sw, dw), E = GROUND[kind], n = N[i], bump = E.rough;
        const wx0 = vx - r * py, wy0 = vy + r * px, wx = isF ? wx0 * cd + wy0 * sd : wx0, wy = isF ? -wx0 * sd + wy0 * cd : wy0, vel = Math.hypot(wx, wy);
        const load = n * (bump ? 1 - Math.min(.35, bump * .22) * Math.abs(Math.sin(this.time * 97 + i * 1.7 + s * 2.6)) : 1);
        const den = Math.max(Math.abs(wx), 3.5), kap = (this.w[i] * S.R - wx) / den;
        this.angle[i] += (wy / den - this.angle[i]) * Math.min(1, dt * (vel + 2) / S.relax); const alp = this.angle[i];

        let sx, sy, rho, fx, fy, rise, gx, gy = 0, most;
        if (E.loose) {
          soft++; const ne = load * Math.pow(Math.max(load, 200) / 2000, E.sink - 1); // twice the weight digs, it does not double the grip
          sx = kap / E.slip; sy = alp / (isF ? E.angF + E.climb * (.10 + .90 * ease((speed - 5) / 12)) * (1 - ease(Math.abs(alp) / .85)) : E.angR); rho = Math.hypot(sx, sy) + 1e-6;
          const k = 1.6 * rho / Math.sqrt(1 + 2.56 * rho * rho), push = kap > 0 ? E.drive * (1 - .22 * clamp((kap - 1) / 4, 0, 1)) * (1 - .45 * ease((speed - 6) / 30)) : E.brake; // wild wheelspin only digs a hole, and at speed the wheels skim
          fx = push * ne * k * sx / rho; fy = -(isF ? E.front : E.rear) * ne * k * sy / rho; rise = push * ne * 1.6 / E.slip / Math.pow(1 + 2.56 * rho * rho, 1.5);
          const wave = E.plough * ne * Math.abs(wy) / (vel + .5); // the bow wave pushes straight against the way the wheel moves
          gx = -rollDrag(kind, speed, gas) * ne * clamp(wx / 1.2, -1, 1) - wave * wx / (vel + .5); gy = -wave * wy / (vel + .5); most = E.rear * ne;
          this.dirt[i] = Math.min(E.dirt, this.dirt[i] + dt * 2.2 * E.dirt * Math.min(1, vel / 5));
        } else {
          const mu = mu0 * (isF ? .985 : 1.02) * (1 - .034 * (n / 4000 - 1)) * E.grip * this.health(i);
          sx = kap / S.kappa; sy = alp / (isF ? S.alphaF : S.alphaR); rho = Math.hypot(sx, sy) + 1e-6; const F = mu * load * curve(rho);
          fx = F * sx / rho; fy = -F * sy / rho; rise = mu * load * 2.25 / S.kappa / (1 + rho * rho); gx = -E.roll * load * clamp(wx / 2, -1, 1); most = mu * load;
          if (this.dirt[i]) this.dirt[i] = Math.max(0, this.dirt[i] - (this.dirt[i] + .05) * vel * dt / 130);
        }
        this.slip[i] = rho; this.long[i] = kap; P[i] = sx; hold += most;

        // wheel spin, solved a step ahead so it stays calm at low speed
        const brake = pedal * (isF ? S.brakeFront : 1 - S.brakeFront) / 2 * free[i];
        const torque = (isF ? 0 : drive / 2 + (i === 2 ? -locking : locking)) - fx * S.R - (E.loose ? 0 : E.roll * load * S.R * .25);
        const stiff = rise * S.R / den * S.R, J = S.wheelJ * (isF ? 1 : 1.5);
        let w1 = this.w[i] + dt * torque / (J + dt * stiff);
        const stop = dt * brake / (J + dt * stiff);
        w1 = Math.abs(w1) <= stop ? 0 : w1 - Math.sign(w1) * stop;
        this.w[i] = w1;
        if (!isF && c.brake > .02 && vx > 8) regen += Math.min(S.ers / 2, Math.max(0, -fx) * vx);

        const slide = Math.hypot(this.w[i] * S.R - wx, wy), ox = fx + gx, oy = fy + gy;
        const bx = isF ? ox * cd - oy * sd : ox, by = isF ? ox * sd + oy * cd : oy;
        Fx += bx; Fy += by; Mz += px * by - py * bx;
        rough = Math.max(rough, bump * clamp(speed / 25, 0, 1)); if (wx > 6 && kap < -.4) lockMax = Math.max(lockMax, -kap); if (kap > .16 && c.throttle > .1) spinMax = Math.max(spinMax, kap);
        if (!E.loose && speed > 8) scrub = Math.max(scrub, Math.min(1, Math.max(0, rho - .90) * .55 + (rho > 1.12 ? (rho - 1.12) * .6 + slide * .02 : 0))); // the tyres start to talk just before their best, and shout past it

        // heat drifts to where this kind of use would settle; wear follows sliding work
        const use = E.loose ? .3 : Math.min(rho, 2.2), settle = 66 + 40 * use + (use > 1.1 ? 22 * (use - 1.1) : 0) + n * .0018;
        this.temp[i] += (settle - this.temp[i]) * dt / (settle > this.temp[i] ? 7 : 11);
        this.wear[i] = Math.min(1, this.wear[i] + dt * TYRES[this.tyre].wear * this.wearRate * 1.05e-4 * (n / 3000) * (.12 + use * use) * Math.min(speed, 80) / 40);
      }
      this.hold = hold; this.soft = soft / 4; this.regen = regen; this.soc = clamp(this.soc + regen * 1.9 * dt / S.battery, 0, 1);
      this.lock = lockMax; this.spinUp = spinMax; this.scrub = scrub; this.rumble = rough;
      this.fuel = Math.max(1, this.fuel - power * dt * 2.6e-8);

      // Stability helper: brakes single wheels to calm the yaw. It can do no more than the ground allows, and a real spin is a spin.
      if (A.stability && speed > 8) {
        const lost = ease((Math.abs(Math.atan2(vy, Math.max(1, vx))) - .28) / .30), can = hold * .8 * .30;
        Mz += clamp(-(r - this.ask) * 9000 * A.stability, -can, can) * (1 - lost);
      }

      // --- move the body ---
      Fx += -drag - m * G * slope * cosR; Fy += -sideDrag + m * G * slope * sinR;
      const ax = Fx / m, ay = Fy / m;
      this.vx += (ax + r * vy) * dt; this.vy += (ay - r * vx) * dt; this.r += Mz / S.inertia * dt;
      if (speed < .6 && c.throttle < .05 && !this.reverse) { const k = Math.exp(-dt * (c.brake > .05 || soft ? 30 : 3)); this.vx *= k; this.vy *= k; this.r *= k; if (c.brake > .05) this.w.fill(0); }
      if (Math.abs(this.r) > 6) this.r = Math.sign(this.r) * 6;
      // the body leans on its springs before the weight arrives at the wheels: about a twentieth of a second, with a hint of swing
      this.dax += ((ax - this.fax) * 560 - 34 * this.dax) * dt; this.fax += this.dax * dt; this.day += ((ay - this.fay) * 640 - 36 * this.day) * dt; this.fay += this.day * dt; this.ax = ax; this.ay = ay;
      const ch = Math.cos(this.h), sh = Math.sin(this.h);
      this.x += (this.vx * sh + this.vy * ch) * dt; this.z += (this.vx * ch - this.vy * sh) * dt; this.h = wrapPi(this.h + this.r * dt);

      const p = T.project(this.x, this.z, s); this.s = p.s; this.d = p.d;
      this.touchWalls();
      // small body movements, for the eye
      const spring = (v, want, k) => v + (want - v) * Math.min(1, dt * k), shakeY = rough ? Math.sin(this.time * 90) * .010 * rough : 0;
      this.pitch = spring(this.pitch, clamp(-this.fax * .00085, -.035, .035) + (soft ? Math.sin(this.time * 61) * .004 * rough : 0), 14); this.roll = spring(this.roll, clamp(this.fay * .00080, -.035, .035) + (soft ? Math.sin(this.time * 47) * .005 * rough : 0), 14);
      this.heave = spring(this.heave, -clamp(down / 26000, 0, 1) * .022 - (kindIs(this.ground, SURFACE.GRAVEL) ? .045 : 0) + shakeY, 30);
    }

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
  const kindIs = (g, k) => (g[0] === k) + (g[1] === k) + (g[2] === k) + (g[3] === k) > 1;
  Object.assign(Vehicle, { SPEC, TYRES, ASSISTS, GROUND, curve, angleFor });
  return Vehicle;
})();
if (typeof module !== 'undefined') module.exports = Vehicle;
