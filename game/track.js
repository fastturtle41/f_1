// A circuit: its shape, what lies beside the road, how fast each metre can be driven, and the pit lane.
// Positions along the lap are `s` (metres from the start line), sideways offsets are `d` (metres, + = left).
const Track = (() => {
  const G = 9.81;
  const SURFACE = { GRASS: 0, GRAVEL: 1, TARMAC: 2, ROAD: 3, KERB: 4 };
  const APRON = 4.2, STRIP = .8; // metres of tarmac between the white line and the stones, or the grass

  const INFO = {
    monza: {
      name: 'Monza', full: 'Autodromo Nazionale Monza', record: 'Lando Norris, McLaren', turns: 11, spawn: [5380, 74], aero: { cl: 4.0, cd: 1.0, clX: 2.5, cdX: .66 },
      corners: [['Rettifilo', 638], ['Curva Grande', 1128], ['Roggia', 1856], ['Lesmo 1', 2252], ['Lesmo 2', 2572], ['Ascari', 3741], ['Parabolica', 4890]],
      pit: { side: -1, in: 5290, limitIn: 5490, limitOut: 170, out: 430, off: 19, mergeA: 5410, mergeB: 260 },
    },
    spa: {
      name: 'Spa', full: 'Circuit de Spa-Francorchamps', turns: 19, spawn: [6775, 42], aero: { cl: 4.7, cd: 1.12, clX: 2.9, cdX: .72 },
      corners: [['La Source', 260], ['Eau Rouge', 940], ['Raidillon', 1080], ['Les Combes', 2325], ['Malmedy', 2516], ['Bruxelles', 2936], ['Pouhon', 3800], ['Fagnes', 4450], ['Stavelot', 4816], ['Paul Frère', 5044], ['Blanchimont', 5900], ['Bus Stop', 6638]],
      pit: { side: -1, in: 6400, via: [[6500, -20], [6660, -30], [6700, -24]], limitIn: 6515, limitOut: 340, out: 470, off: 20, mergeA: 6745, mergeB: 100 },
    },
    singapore: {
      name: 'Singapore', full: 'Marina Bay Street Circuit', turns: 19, spawn: [4735, 46], aero: { cl: 5.4, cd: 1.36, clX: 3.5, cdX: .92 },
      corners: [['Sheares', 298], ['Turn 3', 444], ['Turn 5', 848], ['Memorial', 1672], ['Turn 8', 1884], ['Turn 9', 2080], ['Turn 10', 2600], ['Anderson Bridge', 2790], ['Turn 13', 2935], ['Turn 14', 3483], ['Turn 16', 4240], ['Turn 18', 4575]],
      pit: { side: 1, in: 4450, via: [[4520, 12], [4640, 17]], limitIn: 4560, limitOut: 190, out: 405, off: 18, mergeA: 4755, mergeB: 170 },
    },
  };

  class Track {
    constructor(data) {
      Object.assign(this, INFO[data.id]);
      this.id = data.id; this.data = data; this.ground = data.ground;
      const N = this.N = Math.round(data.length), L = this.length = data.length, ds = this.ds = L / N, n = data.n;
      const cubic = a => { // baked points → one value per metre, smooth and closed
        const o = new Float64Array(N);
        for (let i = 0; i < N; i++) {
          const f = i / N * n, k = Math.floor(f), u = f - k, p0 = a[(k - 1 + n) % n], p1 = a[k % n], p2 = a[(k + 1) % n], p3 = a[(k + 2) % n];
          o[i] = p1 + .5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
        }
        return o;
      };
      const flags = str => { const o = new Uint8Array(N); for (let i = 0; i < N; i++) o[i] = +str[Math.round(i / N * n) % n]; return o; };
      this.X = cubic(data.x); this.Z = cubic(data.z); this.Y = cubic(data.h); this.W = cubic(data.half); this.LINE = cubic(data.line);
      this.WL = cubic(data.wallL); this.WR = cubic(data.wallR);
      this.SL = flags(data.sideL); this.SR = flags(data.sideR); this.KL = flags(data.kerbL); this.KR = flags(data.kerbR);
      this.H = new Float64Array(N); this.K = new Float64Array(N); this.SLOPE = new Float64Array(N); this.KV = new Float64Array(N);
      const at = (a, i) => a[(i + N) % N];
      for (let i = 0; i < N; i++) this.H[i] = Math.atan2(at(this.X, i + 1) - at(this.X, i - 1), at(this.Z, i + 1) - at(this.Z, i - 1));
      for (let i = 0; i < N; i++) {
        this.K[i] = wrapPi(at(this.H, i + 3) - at(this.H, i - 3)) / (6 * ds);
        this.SLOPE[i] = (at(this.Y, i + 3) - at(this.Y, i - 3)) / (6 * ds);
        this.KV[i] = (at(this.Y, i + 8) - 2 * at(this.Y, i) + at(this.Y, i - 8)) / (64 * ds * ds);
      }
      // the racing line as a path of its own
      const LX = new Float64Array(N), LZ = new Float64Array(N), LH = this.LH = new Float64Array(N), LK = this.LK = new Float64Array(N), LR = this.LR = new Float64Array(N);
      for (let i = 0; i < N; i++) { LX[i] = this.X[i] + Math.cos(this.H[i]) * this.LINE[i]; LZ[i] = this.Z[i] - Math.sin(this.H[i]) * this.LINE[i]; }
      for (let i = 0; i < N; i++) { const dx = at(LX, i + 1) - at(LX, i - 1), dz = at(LZ, i + 1) - at(LZ, i - 1); LH[i] = Math.atan2(dx, dz); LR[i] = Math.hypot(dx, dz) / (2 * ds); }
      for (let i = 0; i < N; i++) LK[i] = wrapPi(at(LH, i + 5) - at(LH, i - 5)) / (10 * ds * LR[i]);
      this.LX = LX; this.LZ = LZ;
      this.wings = this.findStraights();
      this.pit = Object.assign({}, this.pit); this.buildPit();
    }

    wrap(s) { s %= this.length; return s < 0 ? s + this.length : s; }
    idx(s) { return Math.floor(this.wrap(s) / this.ds) % this.N; }
    val(a, s) { const f = this.wrap(s) / this.ds, i = Math.floor(f) % this.N, u = f - Math.floor(f); return a[i] + (a[(i + 1) % this.N] - a[i]) * u; }
    heading(s) { const f = this.wrap(s) / this.ds, i = Math.floor(f) % this.N, u = f - Math.floor(f), a = this.H[i]; return a + wrapPi(this.H[(i + 1) % this.N] - a) * u; }
    /** World position of a point on the lap. */
    at(s, d = 0) { const h = this.heading(s); return { x: this.val(this.X, s) + Math.cos(h) * d, z: this.val(this.Z, s) - Math.sin(h) * d, y: this.val(this.Y, s), h }; }
    /** Signed distance from a to b the short way round. */
    delta(a, b) { let d = (b - a) % this.length; if (d > this.length / 2) d -= this.length; if (d < -this.length / 2) d += this.length; return d; }

    /** Nearest point of the lap. `hint` is the last known s; without it the whole lap is searched. */
    project(x, z, hint) {
      const N = this.N, X = this.X, Z = this.Z, dist = i => { const a = X[i] - x, b = Z[i] - z; return a * a + b * b; };
      let best = 0, bd = Infinity;
      if (hint === undefined) { for (let i = 0; i < N; i += 2) { const d = dist(i); if (d < bd) { bd = d; best = i; } } }
      else best = this.idx(hint);
      bd = dist(best);
      for (const dir of [1, -1]) for (let k = 0; k < 60; k++) { const j = (best + dir + N) % N, d = dist(j); if (d >= bd) break; best = j; bd = d; }
      const h = this.H[best], along = (x - X[best]) * Math.sin(h) + (z - Z[best]) * Math.cos(h), s = this.wrap(best * this.ds + along), h2 = this.heading(s);
      return { s, d: (x - this.val(X, s)) * Math.cos(h2) - (z - this.val(Z, s)) * Math.sin(h2) };
    }

    /** What a wheel at (s, d) stands on. */
    surface(s, d) {
      const i = this.idx(s), w = this.W[i], a = Math.abs(d);
      if (a <= w) return SURFACE.ROAD;
      if (a <= w + 1.15 && (d > 0 ? this.KL[i] : this.KR[i])) return SURFACE.KERB;
      const kind = d > 0 ? this.SL[i] : this.SR[i];
      return kind === SURFACE.GRAVEL && a <= w + APRON || kind === SURFACE.GRASS && a <= w + STRIP ? SURFACE.TARMAC : kind;
    }
    wall(s, side) {
      const i = this.idx(s);
      return side > 0 ? this.WL[i] : this.WR[i];
    }

    findStraights() {
      // where the moving wings may lie flat: at least 330 m without a real bend, and not over the sharp crests
      const N = this.N, out = [], calm = i => Math.abs(this.LK[(i + N) % N]) < 1 / 430;
      let first = 0; while (first < N && calm(first)) first++;
      for (let k = 0, run = 0; k <= N; k++) {
        const i = first + k;
        if (k < N && calm(i)) run++;
        else { if (run * this.ds > 330) out.push([this.wrap((i - run + 25) * this.ds), this.wrap((i - 1) * this.ds)]); run = 0; }
      }
      return out;
    }
    inWingZone(s) { return this.wings.some(([a, b]) => (a < b ? s >= a && s <= b : s >= a || s <= b)); }

    /** Speed for every metre of the racing line, given the car's limits. Also used to colour the driving line. */
    profile({ mu, mass, cl, cd, force, brakeG = 1, rho = 1.2 }) {
      const N = this.N, v = new Float64Array(N), VMAX = 103, down = .5 * rho * cl / mass, drag = .5 * rho * cd / mass;
      for (let i = 0; i < N; i++) { const q = Math.abs(this.LK[i]) - mu * (down + this.KV[i]); v[i] = q > 1e-5 ? Math.min(VMAX, Math.sqrt(mu * G / q)) : VMAX; }
      const step = i => this.ds * this.LR[i];
      const spare = (i, u) => { const cap = mu * Math.max(2, G + u * u * (down + this.KV[i])), lat = u * u * Math.abs(this.LK[i]); return Math.sqrt(Math.max(0, cap * cap - lat * lat)); };
      for (let pass = 0; pass < 2; pass++) for (let i = N - 1; i >= 0; i--) {
        const n = v[(i + 1) % N], a = Math.min(spare(i, n), 5.6 * G) * brakeG + drag * n * n + G * this.SLOPE[i];
        v[i] = Math.min(v[i], Math.sqrt(n * n + 2 * a * step(i)));
      }
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N; i++) {
        const p = v[(i - 1 + N) % N], open = this.inWingZone(i * this.ds) ? .70 : 1;
        const a = Math.min(force(p) / mass, spare(i, p) * .62) - drag * open * p * p - G * this.SLOPE[i];
        v[i] = Math.min(v[i], Math.sqrt(Math.max(1, p * p + 2 * a * step(i))));
      }
      return v;
    }
    lapTime(v) { let t = 0; for (let i = 0; i < this.N; i++) t += this.ds * this.LR[i] / v[i]; return t; }

    // ---------- pit lane ----------
    // A path of its own, one point per metre: leaves the road edge, runs parallel to the start straight, comes back.
    buildPit() {
      const p = this.pit, L = this.length, side = p.side, edge = s => side * (this.val(this.W, s) - 1.2), pts = [];
      const from = p.mergeA, to = L + p.mergeB;
      const A = { ...this.at(p.in, edge(p.in)) }, B = this.at(from, side * p.off), C = this.at(to, side * p.off), D = this.at(p.out, edge(p.out));
      const curve = (a, b) => {
        const dist = Math.hypot(b.x - a.x, b.z - a.z), turn = Math.abs(wrapPi(b.h - a.h)), k = dist * (1 + turn * .55), n = 60;
        for (let i = 0; i < n; i++) {
          const u = i / n, h0 = 2 * u ** 3 - 3 * u * u + 1, h1 = u ** 3 - 2 * u * u + u, h2 = -2 * u ** 3 + 3 * u * u, h3 = u ** 3 - u * u;
          pts.push([h0 * a.x + h1 * k * Math.sin(a.h) + h2 * b.x + h3 * k * Math.sin(b.h), h0 * a.z + h1 * k * Math.cos(a.h) + h2 * b.z + h3 * k * Math.cos(b.h)]);
        }
      };
      // some entries need a way round a corner: points it must pass, as [s, d]
      const stops = [A, ...(p.via || []).map(([s, d]) => this.at(s, d)), B];
      for (let i = 1; i < stops.length - 1; i++) stops[i].h = Math.atan2(stops[i + 1].x - stops[i - 1].x, stops[i + 1].z - stops[i - 1].z);
      for (let i = 0; i < stops.length - 1; i++) curve(stops[i], stops[i + 1]);
      for (let s = from; s < to; s += 6) { const q = this.at(s, side * p.off); pts.push([q.x, q.z]); }
      curve(C, D); pts.push([D.x, D.z]);
      // even spacing
      const X = [], Z = []; let acc = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az);
        while (acc < l) { X.push(ax + (bx - ax) * acc / l); Z.push(az + (bz - az) * acc / l); acc += 1; } acc -= l;
      }
      const n = p.n = X.length, H = [], S = [], Y = [], span = L - p.in + p.out;
      for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); H.push(Math.atan2(X[b] - X[a], Z[b] - Z[a])); }
      // Which metre of the lap is each point level with? The lane may cut inside a hairpin, where "nearest" jumps from
      // one leg to the other: search the whole stretch, never go backwards, then share the jump out evenly.
      const run = []; let far = 0;
      for (let i = 0; i < n; i++) {
        let best = far, bd = Infinity; for (let u = 0; u <= span; u += 2) { const k = this.idx(p.in + u), dx = this.X[k] - X[i], dz = this.Z[k] - Z[i], d = dx * dx + dz * dz; if (d < bd) { bd = d; best = u; } }
        far = Math.max(far, best); run.push(far);
      }
      run[0] = 0; run[n - 1] = span;
      for (let r = 0; r < 60; r++) { let prev = run[0]; for (let i = 1; i < n - 1; i++) { const v = (prev + 2 * run[i] + run[i + 1]) / 4; prev = run[i]; run[i] = v; } }
      for (let i = 0; i < n; i++) S.push(this.wrap(p.in + run[i]));
      // height: follow the road at both ends, and straight in between when it leaves the road's side
      for (let i = 0; i < n; i++) Y.push(this.val(this.Y, S[i]));
      for (let r = 0; r < 40; r++) for (let i = 1; i < n - 1; i++) Y[i] = (Y[i - 1] + 2 * Y[i] + Y[i + 1]) / 4;
      // how fast the lane's own bends allow, braking in time for each
      const V = H.map((_, i) => { const a = Math.max(0, i - 4), b = Math.min(n - 1, i + 4), k = Math.abs(wrapPi(H[b] - H[a])) / (b - a); return Math.min(76, Math.sqrt(16 / Math.max(k, 1e-4))); });
      for (let i = n - 2; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] ** 2 + 2 * 22));
      Object.assign(p, { X, Z, H, S, Y, V });
      // the pit wall: closer to the track than the usual barrier, so the lane has its own room behind it
      const wall = side > 0 ? this.WL : this.WR, near0 = p.off - 6.6;
      for (let s = from - 10; s <= to + 10; s++) { const i = this.idx(s), u = Math.min(1, Math.min(s - from + 10, to + 10 - s) / 40); if (wall[i] > near0) wall[i] += (Math.max(near0, this.W[i] + 1.4) - wall[i]) * u * u * (3 - 2 * u); }
      const near = s => { let b = 0, bd = 1e9; for (let i = 0; i < n; i++) { const d = Math.abs(this.delta(S[i], s)); if (d < bd) { bd = d; b = i; } } return b; };
      p.from = near(p.limitIn); p.to = near(p.limitOut);
      // boxes: 11 teams between the straight's ends, first team furthest down the lane
      const first = Math.max(near(from) + 24, p.from + 30), last = Math.min(near(p.mergeB) - 24, p.to - 30); // inside the speed-limited part
      p.box = Array.from({ length: 11 }, (_, i) => Math.round(last - (last - first) * i / 10));
    }
    /** Is s inside the stretch where the pit lane runs beside the track? */
    besidePit(s) { const a = this.pit.in, b = this.pit.out; return s >= a || s <= b; }
  }

  function wrapPi(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
  Track.wrapPi = wrapPi; Track.SURFACE = SURFACE; Track.APRON = APRON; Track.STRIP = STRIP; Track.INFO = INFO;
  return Track;
})();
if (typeof module !== 'undefined') module.exports = Track;
