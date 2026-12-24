// One outing: alone against the clock, or a race. Owns the clock, lights, laps, gaps, track limits and pit stops.
// Knows nothing about drawing or buttons. Call step(1/240, controls); read `events` for things worth a sound or a message.
const Session = (() => {
  const TrackRef = typeof Track !== 'undefined' ? Track : require('./track.js'), VehicleRef = typeof Vehicle !== 'undefined' ? Vehicle : require('./vehicle.js');
  const R = typeof Rivals !== 'undefined' ? Rivals : require('./rivals.js'), BotRef = typeof Bot !== 'undefined' ? Bot : require('./bot.js');
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x, MARK = 100, LIMIT = 80 / 3.6, NONE = { steer: 0, throttle: 0, brake: .4 };
  const code = name => name.split(' ').pop().normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();

  class Session {
    constructor(track, teams, o) {
      this.o = o = { mode: 'alone', team: 0, driver: 0, tyre: 'soft', laps: 5, level: 'pro', grid: 10, assist: 'normal', seed: 1, ...o };
      Object.assign(this, { track, teams, time: 0, events: [], state: o.mode === 'race' ? 'grid' : 'green', lights: 0, clock: 0, raceTime: 0 });
      let seed = (o.seed * 7919 + 13) % 2147483647; this.rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const race = o.mode === 'race', km = track.length / 1000;
      this.needsStop = race && o.laps >= 5; this.life = this.needsStop ? .42 * o.laps * km : 1.15 * o.laps * km; // km a soft tyre stays good
      const wearRate = race ? .75 / (.00125 * this.life) : 0;
      const car = this.player = new VehicleRef(track, { tyre: o.tyre, assist: o.assist, wearRate, fuel: race ? 14 : 6 });
      const me = this.me = this.entry(o.team, o.driver); me.isPlayer = true; me.car = car; me.tyre = o.tyre; me.used = new Set([o.tyre]);
      this.cars = [me];
      if (race) this.fillGrid();
      else { const [s, v] = track.spawn; car.place(s, track.val(track.LINE, s), v); me.dist = s - track.length; me.lastS = car.s; }
      this.order = this.cars.slice(); this.best = null; this.sort(); this.newLap(me, 0, false);
      this.valid = true; this.offTime = 0; this.warnings = 0; this.penalty = 0; this.autopilot = null; this.call = null;
    }
    entry(team, driver) { const t = this.teams[team], [name, number] = t.drivers[driver]; return { team, driver, name, number, code: code(name), dist: 0, laps: 0, last: null, bestLap: null, marks: new Map(), finish: null, stops: 0, lapStart: 0, sectors: [] }; }

    fillGrid() {
      const T = this.track, o = this.o, lv = R.LEVELS[o.level], pace = new R.Pace(T, lv.power), field = [];
      this.teams.forEach((t, team) => t.drivers.forEach((_, driver) => { if (team !== o.team || driver !== o.driver) field.push(this.entry(team, driver)); }));
      field.sort((a, b) => (R.FORM[b.code] || 0) - (R.FORM[a.code] || 0) + (this.rnd() - .5) * .012);
      const slots = field.slice(); slots.splice(clamp(o.grid, 1, 22) - 1, 0, this.me);
      slots.forEach((e, i) => {
        const s = -(5 + 8 * i + 3.6), d = (i % 2 ? -1 : 1) * 2.7; e.start = i + 1; e.dist = s;
        if (e.isPlayer) { e.car.place(s, d, 0); e.lastS = e.car.s; return; }
        const c = e.car = new R.Rival(T, pace, { code: e.code }, { grip: lv.grip, rnd: this.rnd });
        c.tyre = this.needsStop ? (this.rnd() < .45 ? 'soft' : this.rnd() < .75 ? 'medium' : 'hard') : (this.rnd() < .7 ? 'soft' : 'medium'); c.place(s, d); e.lastS = c.s; e.tyre = c.tyre; e.used = new Set([c.tyre]);
        if (this.needsStop) { const at = { soft: .36, medium: .52, hard: .64 }[c.tyre] + (this.rnd() - .5) * .16; e.plan = { lap: clamp(Math.round(at * o.laps), 1, o.laps - 1), tyre: c.tyre === 'hard' ? 'soft' : c.tyre === 'medium' ? (this.rnd() < .6 ? 'soft' : 'hard') : (this.rnd() < .6 ? 'medium' : 'hard') }; }
        this.cars.push(e);
      });
      this.pace = pace;
    }

    say(type, data = {}) { this.events.push({ type, ...data }); }

    step(dt, controls) {
      this.time += dt; const T = this.track, me = this.me, car = this.player;
      if (this.state === 'grid') { this.clock += dt; if (this.clock > 2.2) { this.state = 'lights'; this.clock = 0; this.waitFor = 5 + .5 + this.rnd() * 1.8; } }
      else if (this.state === 'lights') {
        this.clock += dt; const n = Math.min(5, Math.floor(this.clock) + 1); if (n !== this.lights && this.clock < 5.05) { this.lights = n; this.say('light', { n }); }
        if (this.clock > this.waitFor) { this.state = 'green'; this.lights = 0; this.say('go'); }
      }
      const running = this.state === 'green'; if (running) this.raceTime += dt;

      // --- player ---
      let c = controls;
      if (!running) c = { ...NONE, steer: controls.steer }; else if (this.autopilot === 'finished') c = this.bot.controls();
      if (this.autopilot === 'pit') this.driveLane(me, dt);
      else {
        this.slipstream(); car.step(dt, c); if (!running) { car.rpm = 4200 + controls.throttle * 6800; }
        const T0 = me.lastS; me.dist += T.delta(T0, car.s); me.lastS = car.s; if (running) this.limits(dt);
        if (this.call && running && !this.autopilot && this.passed(T0, car.s, T.pit.in) && me.laps < this.o.laps - (this.o.mode === 'race' ? 0 : -1e9)) this.enterLane(me, this.call);
      }
      // --- rivals, at a quarter of the rate ---
      this.tick4 = (this.tick4 || 0) + 1;
      if (this.cars.length > 1 && this.tick4 % 4 === 0) this.moveRivals(dt * 4, running);
      if (running) for (const e of this.cars) this.timing(e);
      if (this.tick4 % 12 === 0) this.sort();
    }
    passed(a, b, mark) { return this.track.delta(a, mark) >= 0 && this.track.delta(mark, b) >= 0 && this.track.delta(a, b) < 60 && this.track.delta(a, b) > 0; }

    moveRivals(dt, running) {
      const T = this.track, list = this.cars, me = this.me, car = this.player, lane = this.autopilot === 'pit';
      this.meDv = ((this.meDv || 0) * 4 + (car.d - (this.meD ?? car.d)) / dt) / 5; this.meD = car.d; // how fast the player is moving sideways
      // one ring of cars, by position on the lap
      const ring = list.map(e => ({ e, s: e.isPlayer ? car.s : e.car.s, d: e.isPlayer ? car.d : e.car.d, v: e.isPlayer ? Math.max(0, car.vx) : e.car.v, dv: e.isPlayer ? this.meDv || 0 : e.car.dv, brake: e.isPlayer ? car.fax < -12 : e.car.brake > .3, out: e.isPlayer ? lane : !!e.lane })).filter(q => !q.out).sort((a, b) => a.s - b.s), n = ring.length;
      ring.forEach((q, k) => {
        if (q.e.isPlayer) return; const near = [];
        for (const dir of [1, -1]) for (let j = 1; j <= (dir > 0 ? 7 : 4) && j < n; j++) { const o = ring[(k + dir * j + n * 8) % n], gap = T.delta(q.s, o.s); if (Math.sign(gap || dir) !== dir && Math.abs(gap) > 1 || Math.abs(gap) > 230) break; near.push({ gap, d: o.d, v: o.v, dv: o.dv, brake: o.brake, me: o.e.isPlayer }); }
        const r = q.e.car, go = running && this.raceTime > r.react, before = r.s;
        const ds = r.step(dt, near, go); q.e.dist += T.delta(before, r.s);
        r.wear = Math.min(1, r.wear + ds / 1000 * .75 / this.life * VehicleRef.TYRES[r.tyre].wear / 1.75 * (this.needsStop ? 1 : 1)); q.e.wear = r.wear;
        if (q.e.plan && q.e.laps + 1 === q.e.plan.lap + 0 && this.passed(before, r.s, T.pit.in)) { this.enterLane(q.e, q.e.plan.tyre); q.e.plan = null; }
      });
      // rivals never share the same piece of road: ease them apart, the one behind gives way
      for (let k = 0; k < n; k++) for (let j = 1; j <= 3 && j < n; j++) {
        const a = ring[k].e, b = ring[(k + j) % n].e; if (a.isPlayer || b.isPlayer || a.lane || b.lane) continue;
        const gap = T.delta(a.car.s, b.car.s), lat = b.car.d - a.car.d, close = 5.1 - Math.abs(gap), tight = 1.95 - Math.abs(lat); if (close <= 0 || tight <= 0) continue;
        const rear = gap >= 0 ? a.car : b.car, front = gap >= 0 ? b.car : a.car, dir = Math.sign(lat || 1), room = T.W[T.idx(a.car.s)] - .9;
        if (tight < close * .6) { a.car.d = Math.max(-room, a.car.d - dir * tight * .10); b.car.d = Math.min(room, Math.max(-room, b.car.d + dir * tight * .10)); }
        else rear.v = Math.max(0, Math.min(rear.v, front.v) - 6 * dt);
      }
      for (const e of list) if (e.lane && !e.isPlayer) this.driveLane(e, dt);
      if (!lane) this.contact();
    }

    // Cars are three circles nose to tail. Push both apart, and let the player's car feel it properly.
    contact() {
      const car = this.player, Z = [1.75, 0, -1.7], RAD = 1.0;
      for (const e of this.cars) {
        if (e.isPlayer || e.lane) continue; const r = e.car, dx0 = r.x - car.x, dz0 = r.z - car.z; if (dx0 * dx0 + dz0 * dz0 > 40) continue;
        let deep = 0, hit = null;
        for (const a of Z) for (const b of Z) { const ax = car.x + Math.sin(car.h) * a, az = car.z + Math.cos(car.h) * a, dx = r.x + Math.sin(r.h) * b - ax, dz = r.z + Math.cos(r.h) * b - az, l = Math.hypot(dx, dz) || 1e-6, o = 2 * RAD - l; if (o > deep) { deep = o; hit = { a, nx: -dx / l, nz: -dz / l }; } }
        if (!hit) continue;
        const { nx, nz, a } = hit, h = this.track.heading(r.s); car.x += nx * deep * .55; car.z += nz * deep * .55;
        const along = -(nx * Math.sin(h) + nz * Math.cos(h)), across = -(nx * Math.cos(h) - nz * Math.sin(h)); r.d += across * deep * .45; r.s = this.track.wrap(r.s + along * deep * .45);
        const other = (r.v * Math.sin(h)) * nx + (r.v * Math.cos(h)) * nz, bump = car.impulse(a, 0, nx, nz, .1, .12, other, .5, .35);
        if (bump > .05) { r.shove(across * bump * .5, along * bump * .55); if (bump > 1.2) this.say('contact', { force: bump }); }
      }
    }
    slipstream() {
      const car = this.player; let d = 0, dirty = 0;
      for (const e of this.cars) { if (e.isPlayer || e.lane) continue; const gap = this.track.delta(car.s, e.car.s); if (gap > 3 && gap < 55) { const lat = Math.abs(e.car.d - car.d), k = Math.max(0, 1 - lat / 2.6); d = Math.max(d, k * (1 - gap / 55)); dirty = Math.max(dirty, k * (1 - gap / 40)); } }
      car.draft += (d - car.draft) * .05; car.dirty += (Math.max(0, dirty) - car.dirty) * .05;
    }

    /** Lift a stuck car back onto the road, standing still, facing the right way, where there is a gap. */
    recover() {
      if (this.autopilot || this.state !== 'green') return false; const T = this.track, c = this.player; let s = c.s;
      for (let k = 0; k < 20; k++, s -= 8) if (!this.cars.some(e => !e.isPlayer && !e.lane && T.delta(s, e.car.s) > -(12 + e.car.v * 1.4) && T.delta(s, e.car.s) < 10)) break;
      const wear = c.wear, temp = c.temp, soc = c.soc, h0 = this.me.lastS; c.place(s, T.val(T.LINE, s), 0); Object.assign(c, { wear, temp, soc }); this.me.dist += T.delta(h0, c.s); this.me.lastS = c.s; this.valid = false; this.say('recover'); return true;
    }

    // ---------- laps ----------
    timing(e) {
      const L = this.track.length, k = Math.floor(e.dist / MARK); if (e.mark === undefined || k > e.mark) { e.mark = k; e.marks.set(k, this.raceTime); }
      if (e.isPlayer) {
        const part = Math.floor((e.dist - e.laps * L) / (L / 3)); if (part >= 1 && part <= 2 && e.sectors.length === part - 1 && e.dist > 0) { e.sectors.push(this.raceTime - e.lapStart); this.say('sector', { n: part, time: e.sectors[part - 1] - (e.sectors[part - 2] || 0), total: e.sectors[part - 1] }); }
      }
      if (e.dist >= 0 && !e.started) { e.started = true; if (this.o.mode !== 'race') { e.lapStart = this.raceTime; this.newLap(e, this.raceTime, true); } }
      const done = Math.floor(e.dist / L); if (done <= e.laps || !e.started) return;
      e.laps = done; const lap = this.raceTime - e.lapStart; e.last = lap; const ok = !e.isPlayer || this.valid; if (ok && (!e.bestLap || lap < e.bestLap)) e.bestLap = lap;
      if (e.isPlayer) { this.say('lap', { time: lap, valid: this.valid, lap: done, sectors: [...e.sectors, lap] }); this.newLap(e, this.raceTime, true); }
      e.lapStart = this.raceTime;
      if (this.o.mode === 'race' && !e.finish && (done >= this.o.laps || this.flag)) {
        e.finish = { time: this.raceTime, laps: done }; this.flag = this.flag || e;
        if (e.isPlayer) { if (this.needsStop && e.used.size < 2) { this.penalty += 30; this.say('penalty', { seconds: 30, why: 'only one tyre type used' }); } this.autopilot = 'finished'; this.bot = new BotRef(this.player, .8); this.say('finish'); }
      }
    }
    newLap(e, time) { e.sectors = []; e.lapStart = time; this.valid = true; }
    limits(dt) {
      const car = this.player, i = this.track.idx(car.s), out = car.ground.every(g => g < 3) && !this.autopilot; if (!this.me.started && this.o.mode !== 'race') return;
      if (out) { this.offTime += dt; if (this.valid && this.offTime > .08) { this.valid = false; this.say('invalid'); if (this.o.mode === 'race') { this.warnings++; if (this.warnings > 3) { this.penalty += 5; this.say('penalty', { seconds: 5, why: 'track limits' }); } else this.say('warning', { n: this.warnings }); } } }
      else { this.offTime = 0; if (this.o.mode === 'race' && !this.valid && car.ground.every(g => g >= 3)) this.valid = true; }
    }

    // ---------- pit lane ----------
    /** Ask for a stop on this lap. Pass null to cancel. */
    callPit(tyre) { if (this.autopilot) return; this.call = tyre; this.say(tyre ? 'pitcall' : 'pitcancel', { tyre }); }
    enterLane(e, tyre) {
      const p = this.track.pit, c = e.car, v = e.isPlayer ? c.speed : c.v; e.lane = { i: 0, v: Math.max(v, 12), tyre, stage: 'in', wait: 0, box: p.box[e.team], turn: this.laneTurn = (this.laneTurn || 0) + 1, held: 0, blend: 0, x0: c.x, z0: c.z, h0: c.h };
      if (e.isPlayer) { this.autopilot = 'pit'; this.call = null; this.say('pitin', { tyre }); }
    }
    driveLane(e, dt) {
      const T = this.track, p = T.pit, q = e.lane, c = e.car; let want = Math.min(p.V[Math.min(p.n - 1, Math.floor(q.i))], q.i < p.from || q.i > p.to ? 76 : LIMIT);
      const slowTo = (at, v) => Math.sqrt(v * v + 2 * 24 * Math.max(0, at - q.i)); // brake so as to be at speed v by point `at`
      if (q.i < p.from) want = Math.min(want, slowTo(p.from, LIMIT)); 
      if (q.stage === 'in') want = Math.min(want, Math.sqrt(2 * 9 * Math.max(0, q.box - q.i)));
      // one queue in strict order of position, so the car at the very front is always free to go; a dead heat goes to who came in first
      const parked = o => o.lane.stage === 'box' || o.lane.stage === 'in' && o.lane.box - o.lane.i < 9 && o.lane.v < 1.5;
      for (const o of this.cars) {
        if (o === e || !o.lane) continue; const gap = o.lane.i - q.i, mate = o.team === e.team && q.stage === 'in' && o.lane.stage === 'box'; if (gap > 26 || gap < 0 || gap === 0 && o.lane.turn > q.turn || parked(o) && !mate) continue;
        want = Math.min(want, Math.max(0, (gap - 7.5) * 1.2));
      }
      if (q.stage === 'box') {
        want = 0; q.wait -= dt;
        if (!q.done && q.wait < q.total * .35) { q.done = true; if (e.isPlayer) c.fit(q.tyre); else { c.tyre = q.tyre; c.wear = 0; } e.tyre = q.tyre; e.used.add(q.tyre); e.stops++; }
        // hold the car while others are coming past, but not for ever
        const busy = q.wait <= 0 && q.held < 4 && this.cars.some(o => o !== e && o.lane && !parked(o) && o.lane.v > 2 && o.lane.i > q.i - 5 - o.lane.v * 1.1 && o.lane.i < q.i + 6); if (busy) q.held += dt;
        if (q.wait <= 0 && !busy) { q.stage = 'out'; q.turn = this.laneTurn = (this.laneTurn || 0) + 1; if (e.isPlayer) this.say('release', { time: q.total }); }
      }
      if (q.stage === 'in' && q.box - q.i < .7) { q.stage = 'box'; q.i = q.box; q.v = 0; q.total = q.wait = 2.0 + this.rnd() * .7 + (this.rnd() < .08 ? 1.6 : 0); if (e.isPlayer) this.say('boxed'); }
      const a = clamp((want - q.v) / dt, -30, q.stage === 'out' ? 11 : 12); q.v = q.stage === 'box' ? 0 : Math.max(q.stage === 'in' && q.box - q.i < 3 && want > 0 ? .8 : 0, q.v + a * dt); q.i += q.v * dt; q.blend = Math.min(1, q.blend + dt * 1.6);
      const k = Math.min(p.n - 1.001, q.i), i = Math.floor(k), u = k - i, mix = A => A[i] + (A[i + 1] - A[i]) * u, h = p.H[i] + TrackRef.wrapPi(p.H[i + 1] - p.H[i]) * u, stop = clamp(1 - Math.abs(q.box - q.i) / 14, 0, 1) * -p.side;
      // pull over into the box, out again after it
      let x = mix(p.X) - Math.cos(h) * stop * 2.5, z = mix(p.Z) + Math.sin(h) * stop * 2.5; const s = T.wrap(p.S[i] + T.delta(p.S[i], p.S[i + 1]) * u);
      if (q.blend < 1) { const b = q.blend * q.blend * (3 - 2 * q.blend); q.x0 += Math.sin(q.h0) * q.v * dt; q.z0 += Math.cos(q.h0) * q.v * dt; x = q.x0 + (x - q.x0) * b; z = q.z0 + (z - q.z0) * b; }
      const from = e.isPlayer ? e.lastS : c.s; e.dist += T.delta(from, s);
      c.x = x; c.z = z; c.h = h; c.y = mix(p.Y); c.s = s; c.d = p.side * 15; q.y = c.y;
      if (e.isPlayer) { e.lastS = s; c.vx = q.v; c.vy = 0; c.r = 0; c.w.fill(q.v / VehicleRef.SPEC.R); c.delta = 0; c.wing = 0; c.fax = c.fay = 0; c.pitch = c.roll = 0; c.rpm = 4500 + q.v * 160; c.gear = q.v > 12 ? 2 : 1; c.rumble = c.scrub = c.lock = c.spinUp = c.biting = c.soft = 0; c.ground.fill(3); c.canWing = c.boosting = false; }
      else { c.v = q.v; c.yaw = 0; c.dv = 0; c.brake = q.stage === 'in' ? .5 : 0; c.steer = 0; }
      if (q.i >= p.n - 2) {
        e.lane = null; const r = T.project(c.x, c.z, p.out); c.s = r.s; c.d = r.d;
        if (e.isPlayer) { const v = q.v; c.place(r.s, r.d, v); c.h = h; e.lastS = c.s; this.autopilot = e.finish ? 'finished' : null; this.say('pitout'); } else { c.place(r.s, r.d); c.v = q.v; c.hold = 0; }
      }
    }

    // ---------- order and gaps ----------
    sort() {
      this.order = this.cars.slice().sort((a, b) => (b.finish ? 1 : 0) - (a.finish ? 1 : 0) || (a.finish ? b.finish.laps - a.finish.laps || a.finish.time - b.finish.time : b.dist - a.dist));
      this.order.forEach((e, i) => { e.pos = i + 1; });
      const lead = this.order[0]; for (const e of this.order) { const k = e.mark, t = k !== undefined && lead.marks.get(k); e.gap = e === lead ? 0 : e.finish && lead.finish ? e.finish.time - lead.finish.time : t !== undefined && t !== false ? Math.max(0, e.marks.get(k) - t) : e.gap || 0; }
    }
    /** Final classification. Cars still running are placed by how far they have come. */
    results() {
      const L = this.track.length, need = this.o.laps * L, rows = this.cars.map(e => { const left = Math.max(0, need - e.dist), time = (e.finish ? e.finish.time : this.raceTime + left / Math.max(30, e.dist / Math.max(1, this.raceTime))) + (e.isPlayer ? this.penalty : 0); return { e, time, laps: e.finish ? e.finish.laps : Math.floor(e.dist / L), short: this.flag ? Math.max(0, this.o.laps - (e.finish ? e.finish.laps : Math.ceil(e.dist / L))) : 0 }; });
      rows.sort((a, b) => a.short - b.short || a.time - b.time); return rows.map((r, i) => ({ ...r, pos: i + 1, gap: r.time - rows[0].time }));
    }
  }
  Session.code = code;
  /** Turns uneven frames into whole physics steps. A hidden tab or a long hiccup loses time instead of jumping ahead. */
  Session.Clock = class { constructor(step = 1 / 240) { this.dt = step; this.left = 0; } advance(real) { this.left += Math.min(Math.max(real, 0), .1); const n = Math.floor(this.left / this.dt + 1e-9); this.left -= n * this.dt; return n; } };
  return Session;
})();
if (typeof module !== 'undefined') module.exports = Session;
