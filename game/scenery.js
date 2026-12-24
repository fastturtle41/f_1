// Everything around the car: road, kerbs, run-off, barriers, hills, trees, stands, pit lane, floodlights and sky.
const Scenery = (() => {
  const MOODS = {
    spa: {
      sky: ['#7f9cb4', '#a9bcc8', '#d3dbdd'], cloud: ['#e9eef0', '#c2ced6', '#9fb0bd'], hills: ['#7f9a9b', '#5d7d72', '#3f6048'],
      fog: '#b4c4ca', fogNear: 120, fogFar: 1100, sun: ['#fff6e6', 2.3, [5, 8, 4]], hemi: ['#cfe0ee', '#4b5a48', 1.25], env: ['#b9cede', '#eef3f5', '#4c5349'], panels: 5,
      road: '#54565b', grass: ['#4c7a35', '#3c672c'], land: '#3d6330', gravel: '#b9a988', apron: '#66686d', kerb: ['#d8202a', '#f2f0ea'], exposure: .86, shade: '#8d95b8', light: '#fffaf0',
      tree: ['#16301f', '#214a2b', '#2f6337', '#4b8246'], pine: true, trees: 3400, spread: 120,
    },
    monza: {
      sky: ['#4b83bf', '#9bbbd0', '#ffdca6'], cloud: ['#fff3da', '#f7cf9c', '#d3a389'], hills: ['#a9a58c', '#7d8a5c', '#56703f'],
      fog: '#e6cda6', fogNear: 160, fogFar: 1300, sun: ['#ffd18a', 3.3, [6.5, 4.2, 2.5]], hemi: ['#b9d2ec', '#6b5a3a', .95], env: ['#79a7d6', '#ffe2b0', '#5c5138'], panels: 4,
      road: '#5c5a5c', grass: ['#7a9a3c', '#668732'], land: '#5d7c33', gravel: '#c6b087', apron: '#706c6a', kerb: ['#d8202a', '#f2f0ea'], exposure: .84, shade: '#8a84bb', light: '#fff4d8',
      tree: ['#2a3a1a', '#456026', '#6c8630', '#a7ac45'], pine: false, trees: 2600, spread: 90,
    },
    singapore: {
      sky: ['#070a1c', '#14163a', '#3a2a5c'], cloud: ['#2b2450', '#211d45', '#191838'], hills: ['#1b1c40', '#12142e', '#0c0e20'], night: true,
      fog: '#1f1c40', fogNear: 140, fogFar: 1500, sun: ['#f3f6ff', 3.0, [2.5, 9, 3.5]], hemi: ['#8f9fe0', '#2a2748', .55], env: ['#0d1130', '#4b4478', '#3b3b46'], panels: 14,
      road: '#3f404a', grass: ['#2c4a34', '#27402f'], land: '#23242f', gravel: '#4b4c58', apron: '#3a3b45', kerb: ['#d8202a', '#f2f0ea'], exposure: .92, shade: '#7a7fd0', light: '#f4f6ff',
      tree: ['#0e2422', '#16393a', '#23554a', '#3f7d5c'], pine: false, trees: 520, spread: 40,
    },
  };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  const tex = (c, near = true, repeat = false) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = near ? THREE.NearestFilter : THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; if (repeat) t.wrapS = THREE.RepeatWrapping; return t; };
  const h1 = x => { const s = Math.sin(x * 127.1) * 43758.5; return s - Math.floor(s); };
  const vec = h => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

  // Alpha 0 tells the pixel pass "this is scenery": no dark outlines.
  function plain(m, key = 'plain') { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;'); }; m.customProgramCacheKey = () => key; return m; }

  const NOISE = `
    float h2(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.3); }
    float grain(vec2 p, float size){ vec2 q = p / size; float f = max(fwidth(q.x), fwidth(q.y)); return (h2(floor(q)) - .5) * clamp(1.4 - f, 0., 1.); }
    float soft(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + 1.), f.x), f.y); }
  `;

  class World {
    constructor(track, renderer) {
      this.track = track; this.mood = MOODS[track.id]; this.scene = new THREE.Scene(); this.junk = []; seed = 11;
      this.uni = { uSpeed: { value: 0 }, uCar: { value: new THREE.Vector2() }, uTime: { value: 0 }, uLineOn: { value: 0 }, uV: { value: 0 }, uS: { value: 0 } };
      const M = this.mood; this.scene.fog = new THREE.Fog(M.fog, M.fogNear, M.fogFar);
      this.blocked = []; // circles kept free of trees: [x, z, r]
      this.road(); this.land(); this.pitLane(); this.stands(); this.barriers(); this.signs(); this.gantry(); this.trees(); if (track.id === 'singapore') this.city(); if (track.id === 'monza') this.banking();
      this.sky(); this.lights(renderer); this.drivingLine();
    }
    add(geo, mat, cull = true) { const m = new THREE.Mesh(geo, mat); m.frustumCulled = cull; m.matrixAutoUpdate = false; m.updateMatrix(); this.scene.add(m); this.junk.push(geo, mat); return m; }
    dispose() { for (const o of this.junk) { o.map && o.map.dispose(); o.dispose && o.dispose(); } this.scene.traverse(o => { o.geometry && o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); o.material && o.material.dispose(); }); this.sun.shadow.map && this.sun.shadow.map.dispose(); this.env && this.env.dispose(); }

    // One strip along the lap, cut into chunks so what is behind the camera is skipped.
    // cols(i) → list of [d, lift]; attrs(i, d, j) → array of 4+4 numbers for the shader.
    strip(cols, mat, { step = 3, chunk = 150, attrs, uv, shadow = false, keep } = {}) {
      const T = this.track, N = T.N, per = Math.round(chunk / step);
      for (let c0 = 0; c0 < N; c0 += per * step) {
        const pos = [], A = [], B = [], U = [], idx = []; let rows = 0, w = 0, open = false;
        for (let k = 0; k <= per; k++) {
          const raw = Math.min(c0 + k * step, N), i = raw % N, ok = !keep || keep(i);
          if (!ok) { open = false; if (raw === N) break; continue; }
          const list = cols(i), h = T.H[i], ch = Math.cos(h), sh = Math.sin(h); w = list.length;
          list.forEach(([d, y, extra], j) => {
            pos.push(T.X[i] + ch * d, T.Y[i] + y, T.Z[i] - sh * d);
            if (attrs) { const a = attrs(i, d, j, raw); A.push(a[0], a[1], a[2], a[3]); B.push(a[4], a[5], a[6], a[7]); }
            if (uv) U.push(...uv(raw, d, j));
          });
          if (open) for (let j = 0; j < w - 1; j++) { const a = (rows - 1) * w + j, b = a + w; idx.push(a, b, a + 1, a + 1, b, b + 1); }
          rows++; open = true; if (raw === N) break;
        }
        if (!idx.length) continue;
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        if (attrs) { g.setAttribute('aA', new THREE.Float32BufferAttribute(A, 4)); g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 4)); }
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv ? U : new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
        const m = this.add(g, mat); m.receiveShadow = shadow;
      }
    }

    road() {
      const T = this.track, M = this.mood, night = M.night;
      // how hard the field brakes here: that is where the rubber goes down
      const v = this.ideal = T.profile(Vehicle.limits(T, { tyre: 'soft' })), heavy = new Float64Array(T.N);
      for (let i = 0; i < T.N; i++) { const a = (v[(i + 12) % T.N] ** 2 - v[i] ** 2) / 24; heavy[i] = clamp(-a / 30, 0, 1); }
      const mat = this.roadMat = new THREE.MeshStandardMaterial({ roughness: night ? .62 : .86, metalness: 0 });
      mat.onBeforeCompile = s => {
        Object.assign(s.uniforms, this.uni);
        s.vertexShader = 'attribute vec4 aA, aB; varying vec4 vA, vB; varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vA = aA; vB = aB; vW = position;');
        s.fragmentShader = `varying vec4 vA, vB; varying vec3 vW; uniform float uSpeed, uTime; uniform vec2 uCar;\n${NOISE}` + s.fragmentShader.replace('#include <map_fragment>', `
          float sLap = vA.x, d = vA.y, w = vA.z, lineAt = vA.w, brakeHere = vB.w, ax = abs(d);
          float near = 1. - smoothstep(4., 26., distance(vW.xz, uCar)), blur = uSpeed * near;
          vec2 g = vec2(d, sLap / (1. + blur * 26.));
          vec3 road = ${vec(M.road)};
          road *= 1. + grain(g, .035) * .34 + grain(g + 7., .11) * .16;
          road *= .86 + .28 * soft(vec2(d * .5, sLap * .045));
          float off = d - lineAt;
          road *= 1. - (.13 + .20 * brakeHere) * (exp(-pow((abs(off) - .78) / .34, 2.)) + .55 * exp(-pow(off / 1.9, 2.)));
          road *= 1. - .16 * step(abs(fract(d / 4.1 + .5) - .5) * 4.1, .014);
          road *= 1. - .10 * step(fract(sLap / 61.), .0035);
          vec3 white = vec3(.82) * (1. + grain(g, .05) * .3);
          // start line and grid boxes
          float toLine = ${T.length.toFixed(1)} - sLap;
          road = mix(road, mix(vec3(.05), vec3(.85), mod(floor(d / .5) + floor(sLap / .5), 2.)), step(sLap, 1.));
          if (toLine < 186. && toLine > 4.) { float slot = floor((toLine - 5.) / 8.), at = (toLine - 5.) - slot * 8., row = mod(slot, 2.) < .5 ? 2.7 : -2.7, dx = abs(d - row);
            if (slot < 22.) road = mix(road, white, max(step(abs(at - .35), .09) * step(dx, 1.25), step(abs(dx - 1.18), .07) * step(at, 1.25) * step(.3, at))); }
          road = mix(road, white, step(w - .32, ax) * step(ax, w - .14));
          float side = step(0., d), kind = mix(vB.y, vB.x, side), kerbOn = floor(vB.z + .001); kerbOn = d > 0. ? mod(kerbOn, 2.) : step(1.5, kerbOn);
          vec3 stripes = mix(${vec(M.kerb[0])}, ${vec(M.kerb[1])}, step(.5, fract(sLap / 2.4)));
          stripes = mix(stripes, (${vec(M.kerb[0])} + ${vec(M.kerb[1])}) * .5, clamp(fwidth(sLap) * .9 + blur * .45, 0., 1.)) * (.92 + grain(g, .06) * .3);
          vec3 grass = mix(${vec(M.grass[0])}, ${vec(M.grass[1])}, step(.5, fract(sLap / 14.))); grass *= 1. + grain(g, .07) * .7 + grain(g + 3., .25) * .35;
          vec3 stones = ${vec(M.gravel)} * (1. + grain(g, .06) * .5 + grain(g + 5., .2) * .25) * (.92 + .16 * step(.5, fract((ax + soft(g * .4) * 1.5) / 1.6)));
          vec3 apron = ${vec(M.apron)} * (1. + grain(g, .05) * .25) * (.9 + .2 * soft(vec2(d * .4, sLap * .05)));
          float strip = ${night ? '.0' : '1.6'};
          vec3 run = kind > 1.5 ? apron : kind > .5 ? (ax < w + 2.6 + strip ? apron : stones) : grass;
          ${night ? '' : 'if (kind < .5 && ax < w + .5) run = mix(run, apron, .6);'}
          vec3 col = road;
          if (ax > w) col = (ax < w + 1.15 && kerbOn > .5) ? stripes : run;
          float pool = 1.;
          ${night ? 'float pz = (fract(sLap / 40.) - .5) * 40.; pool = .40 + .80 * exp(-pz * pz / 130.) + .16 * soft(vec2(d * .4, sLap * .1));' : `pool = 1. - .30 * smoothstep(.52, .66, soft(vec2(sLap * .055, floor(side) * 9. + d * .035))) * smoothstep(${T.id === 'monza' ? '.10, .5' : '.30, .75'}, soft(vec2(sLap * .006, 3.)));`}
          diffuseColor.rgb = col * pool;`).replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;');
      };
      mat.customProgramCacheKey = () => 'road-' + T.id;
      const cols = i => { const w = T.W[i], l = T.WL[i], r = T.WR[i]; return [[-r, 0], [-(w + r) / 2, 0], [-w - 1.15, 0], [-w - .5, .035], [-w, 0], [-w / 2, 0], [0, 0], [w / 2, 0], [w, 0], [w + .5, .035], [w + 1.15, 0], [(w + l) / 2, 0], [l, 0]]; };
      this.strip(cols, mat, { shadow: true, attrs: (i, d, j, raw) => [raw === T.N ? T.length : i * T.ds, d, T.W[i], T.LINE[i], T.SL[i], T.SR[i], T.KL[i] + 2 * T.KR[i], heavy[i]] });
    }

    /** Height of the land at any point, joined smoothly to the road. */
    landY(x, z) {
      const T = this.track, G = T.ground, fx = clamp((x - G.x) / G.cell, 0, G.nx - 1.001), fz = clamp((z - G.z) / G.cell, 0, G.nz - 1.001), i = Math.floor(fx), k = Math.floor(fz), u = fx - i, v = fz - k, at = (a, b) => G.h[b * G.nx + a];
      const far = (at(i, k) * (1 - u) + at(i + 1, k) * u) * (1 - v) + (at(i, k + 1) * (1 - u) + at(i + 1, k + 1) * u) * v;
      const n = this.nearest(x, z);
      // well below the road where the road covers it, just below at the barriers, natural further out
      const near = n.y - .5 - 1.6 * smooth((3 - n.gap) / 9); return { y: near + (far - near) * smooth((n.gap - 24) / 130), gap: n.gap };
    }
    nearest(x, z) { // coarse search over every 12th metre is plenty for landscape
      const T = this.track; let b = 0, bd = 1e12;
      for (let i = 0; i < T.N; i += 12) { const a = T.X[i] - x, c = T.Z[i] - z, d = a * a + c * c; if (d < bd) { bd = d; b = i; } }
      const side = (x - T.X[b]) * Math.cos(T.H[b]) - (z - T.Z[b]) * Math.sin(T.H[b]);
      const s = T.wrap(b * T.ds + (x - T.X[b]) * Math.sin(T.H[b]) + (z - T.Z[b]) * Math.cos(T.H[b]));
      return { i: b, y: T.val(T.Y, s), dist: Math.sqrt(bd), gap: Math.sqrt(bd) - (side > 0 ? T.WL[b] : T.WR[b]) };
    }
    land() {
      const T = this.track, M = this.mood, G = T.ground, cell = 15, W = (G.nx - 1) * G.cell, D = (G.nz - 1) * G.cell, nx = Math.floor(W / cell), nz = Math.floor(D / cell), pos = [], idx = [];
      for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) { const x = G.x + i * cell, z = G.z + k * cell; pos.push(x, this.landY(x, z).y, z); }
      for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const a = k * (nx + 1) + i, b = a + nx + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.MeshLambertMaterial(); m.onBeforeCompile = s => {
        s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vW = position;');
        s.fragmentShader = `varying vec3 vW;\n${NOISE}` + s.fragmentShader.replace('#include <map_fragment>', `vec3 c = ${vec(M.land)}; c *= .82 + .36 * soft(vW.xz * .035) + grain(vW.xz, .22) * .4 + grain(vW.xz + 9., .9) * .2; diffuseColor.rgb = c;`).replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;');
      }; m.customProgramCacheKey = () => 'land-' + T.id; this.add(g, m, false);
    }

    // Upright band following a wall line. Pieces where the pit road crosses are left open.
    crossed(i, side) {
      const T = this.track, p = T.pit; if (side !== p.side) return false;
      if (!this.gaps) { this.gaps = new Uint8Array(T.N); for (let k = 0; k < p.n; k++) { const q = T.project(p.X[k], p.Z[k], p.S[k]); if (Math.abs(Math.abs(q.d) - T.wall(q.s, side)) < 3.6) for (let j = -5; j <= 5; j++) this.gaps[(T.idx(q.s) + j + T.N) % T.N] = 1; } }
      return !!this.gaps[i];
    }
    barriers() {
      const T = this.track, M = this.mood, night = M.night;
      const [rc, rg] = cv(48, 16);
      if (night) { rg.fillStyle = '#9498ac'; rg.fillRect(0, 0, 48, 16); rg.fillStyle = '#d8202a'; rg.fillRect(0, 0, 48, 2); rg.fillStyle = '#7b7f94'; rg.fillRect(0, 2, 1, 14); rg.fillStyle = '#a4a8bb'; rg.fillRect(1, 2, 47, 2); }
      else { for (const y of [0, 5, 10]) { rg.fillStyle = '#d4d9dc'; rg.fillRect(0, y, 48, 1); rg.fillStyle = '#b3babf'; rg.fillRect(0, y + 1, 48, 2); rg.fillStyle = '#868d93'; rg.fillRect(0, y + 3, 48, 1); } rg.fillStyle = '#6d7378'; for (const x of [0, 24]) rg.fillRect(x, 0, 2, 16); }
      const rail = plain(new THREE.MeshLambertMaterial({ map: tex(rc, true, true), alphaTest: .5, side: THREE.DoubleSide }), 'rail');
      const [fc, fg] = cv(64, 32); fg.strokeStyle = night ? '#777c96' : '#939aa0'; fg.fillStyle = night ? '#8a8fa6' : '#888f95';
      for (let y = 3; y < 32; y += 7) fg.fillRect(0, y, 64, 1); fg.fillRect(0, 0, 2, 32); fg.fillRect(32, 0, 1, 32);
      const fence = plain(new THREE.MeshLambertMaterial({ map: tex(fc, true, true), alphaTest: .35, side: THREE.DoubleSide }), 'fence');
      const [tc, tg] = cv(16, 16); tg.fillStyle = '#17181a'; tg.fillRect(0, 0, 16, 16); for (let y = 0; y < 16; y += 4) { tg.fillStyle = '#2c2d31'; tg.fillRect(0, y, 16, 1); } tg.fillStyle = '#d9d7d0'; tg.fillRect(0, 5, 8, 3); tg.fillStyle = '#c8202a'; tg.fillRect(8, 5, 8, 3);
      const tyres = plain(new THREE.MeshLambertMaterial({ map: tex(tc, true, true), side: THREE.DoubleSide }), 'tyres');
      for (const side of [1, -1]) {
        const W = side > 0 ? T.WL : T.WR, keep = i => !this.crossed(i, side), uv = len => (raw, d, j) => [raw / len, j];
        this.strip(i => [[side * W[i], 0], [side * W[i], 1.12]], rail, { keep, uv: uv(6) });
        this.strip(i => [[side * (W[i] + (night ? .1 : 1)), 1.0], [side * (W[i] + (night ? .1 : 1)), 3.9]], fence, { keep, uv: uv(6) });
        // tyre stacks where cars leave the road at speed
        const wide = i => W[i] - T.W[i] > (night ? 5.4 : 19) && keep(i);
        this.strip(i => [[side * (W[i] - .7), 0], [side * (W[i] - .7), 1.0], [side * (W[i] - .05), 1.0]], tyres, { keep: wide, uv: (raw, d, j) => [raw / 1.6, j === 2 ? 0 : j] });
      }
      this.boards();
    }
    boards() {
      const T = this.track, night = this.mood.night, names = ['PIT WALL', 'APEX', 'SECTOR 2', 'BOX BOX', 'FULL PUSH', 'LIGHTS OUT', T.name.toUpperCase(), 'SLIPSTREAM'], cols = ['#d8202a', '#f2f0ea', '#1747b8', '#f7c81e', '#14161a', '#0d7a55', '#d8202a', '#f2f0ea'], [c, g] = cv(128, 24 * names.length);
      names.forEach((n, i) => { g.fillStyle = cols[i]; g.fillRect(0, i * 24, 128, 24); g.fillStyle = ['#f2f0ea', '#f7c81e'].includes(cols[i]) ? '#14161a' : '#f6f4ee'; g.font = 'italic 900 20px "Barlow Condensed", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 64, i * 24 + 13, 118); });
      const mat = plain(new (night ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial)({ map: tex(c, false), side: THREE.DoubleSide }), 'boards'), pos = [], uv = [], idx = []; let n = 0;
      const flush = () => { if (!pos.length) return; const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); q.setIndex(idx); q.computeVertexNormals(); this.add(q, mat); pos.length = uv.length = idx.length = 0; };
      for (let s = 0; s < T.length - 8; s += 6) {
        if (Math.floor(s / 240) !== Math.floor((s - 6) / 240)) flush();
        const i = T.idx(s + 3), block = Math.floor(s / 54), side = block % 3 === 0 ? 1 : block % 3 === 1 ? -1 : 0; if (!side || Math.abs(T.K[i]) > 1 / 160 || this.crossed(i, side) || this.crossed(T.idx(s + 14), side)) continue;
        const W = side > 0 ? T.WL : T.WR; if (Math.abs(W[T.idx(s)] - W[T.idx(s + 5.6)]) > .8) continue;
        const a = T.at(s, side * (W[T.idx(s)] - .12)), b = T.at(s + 5.6, side * (W[T.idx(s + 5.6)] - .12)), k = n++ % names.length, base = pos.length / 3, v0 = 1 - (k + 1) / names.length, v1 = 1 - k / names.length, l = side > 0;
        pos.push(a.x, a.y + .1, a.z, b.x, b.y + .1, b.z, b.x, b.y + 1.08, b.z, a.x, a.y + 1.08, a.z); uv.push(...(l ? [0, v0, 1, v0, 1, v1, 0, v1] : [1, v0, 0, v0, 0, v1, 1, v1])); idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      flush();
    }

    // distance boards before the big stops, corner names on the way in
    signs() {
      const T = this.track, v = this.ideal, stops = []; this.stops = stops;
      for (let i = 0; i < T.N; i++) { // local slowest points after a big stop
        const w = 40; let low = true; for (let j = -w; j <= w && low; j += 2) if (v[(i + j + T.N) % T.N] < v[i]) low = false; if (!low) continue;
        let j = i, back = 0; while (back < 420 && v[(j - 1 + T.N) % T.N] >= v[j] - .02) { j = (j - 1 + T.N) % T.N; back++; }
        if (v[j] - v[i] > 24 && (!stops.length || T.delta(stops.at(-1).s, i * T.ds) > 60)) stops.push({ s: i * T.ds, from: j * T.ds, drop: v[j] - v[i] });
      }
      const [c, g] = cv(4 * 64, 64); ['200', '150', '100', '50'].forEach((t, i) => { g.fillStyle = '#f4f2ec'; g.fillRect(i * 64, 0, 64, 64); g.fillStyle = '#d8202a'; g.fillRect(i * 64, 54, 64, 10); g.fillStyle = '#14161a'; g.font = '900 38px "Barlow Condensed", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, i * 64 + 32, 28); });
      const mat = plain(new THREE.MeshBasicMaterial({ map: tex(c, false), side: THREE.DoubleSide, color: this.mood.night ? '#ffffff' : '#e8e8e4' }), 'signs'), post = plain(new THREE.MeshLambertMaterial({ color: '#5a5e66' }), 'post');
      for (const st of stops) [200, 150, 100, 50].forEach((m, k) => {
        // the boards count down to the turn-in, about 25 m before the slowest point
        const s = T.wrap(st.s - 25 - m); if (T.delta(st.from, s) < -170) return;
        const out = -Math.sign(T.val(T.LK, st.s)) || 1, W = T.wall(s, out), d = out * Math.min(W - .8, T.val(T.W, s) + 3.2), q = T.at(s, d), pg = new THREE.PlaneGeometry(1.3, 1.3), uv = pg.attributes.uv;
        for (let i = 0; i < 4; i++) uv.setX(i, (uv.getX(i) + k) / 4); pg.rotateY(q.h + Math.PI); pg.translate(q.x, q.y + 1.75, q.z); this.add(pg, mat); const b = new THREE.BoxGeometry(.1, 1.2, .1); b.translate(q.x, q.y + .6, q.z); this.add(b, post);
      });
    }

    gantry() {
      const T = this.track, q = T.at(1), L = T.wall(1, 1) + .8, R = T.wall(1, -1) + .8, dark = plain(new THREE.MeshLambertMaterial({ color: '#2a2d34' }), 'gantry');
      const place = (g, d, y, back = 0) => { g.rotateY(q.h); g.translate(q.x + Math.cos(q.h) * d + Math.sin(q.h) * back, q.y + y, q.z - Math.sin(q.h) * d + Math.cos(q.h) * back); return g; };
      this.add(place(new THREE.BoxGeometry(L + R, 1.6, .7), (L - R) / 2, 7.6), dark); this.add(place(new THREE.BoxGeometry(.5, 8, .5), L, 4), dark); this.add(place(new THREE.BoxGeometry(.5, 8, .5), -R, 4), dark);
      const [c, g] = cv(512, 40); g.fillStyle = '#14161a'; g.fillRect(0, 0, 512, 40); g.fillStyle = '#d8202a'; g.fillRect(0, 34, 512, 6); g.fillStyle = '#f6f4ee'; g.font = 'italic 900 30px "Barlow Condensed", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(T.full.toUpperCase(), 256, 18, 490);
      const pg = new THREE.PlaneGeometry(Math.min(L + R, 22), 1.5); pg.rotateY(Math.PI); this.add(place(pg, (L - R) / 2, 7.6, -.37), plain(new THREE.MeshBasicMaterial({ map: tex(c, false) }), 'gname'));
      // five pairs of start lights under the beam
      this.pods = [0, 1, 2, 3, 4].map(k => { const m = plain(new THREE.MeshBasicMaterial({ color: '#2a0c0e' }), 'pod'), d = (2 - k) * 1.15; this.add(place(new THREE.BoxGeometry(.72, 1.25, .3), d, 6.1), dark);
        for (const y of [6.4, 5.8]) { const s = new THREE.CircleGeometry(.24, 14); s.rotateY(Math.PI); this.add(place(s, d, y, -.17), m); } return m; });
    }
    setLights(n) { this.pods.forEach((m, i) => m.color.set(i < n ? '#ff2a22' : '#2a0c0e')); }

    pitLane() {
      const T = this.track, p = T.pit, M = this.mood, half = 4.6, pos = [], uv = [], idx = [], col = (i, d) => [p.X[i] + Math.cos(p.H[i]) * d, p.Z[i] - Math.sin(p.H[i]) * d];
      let w0 = 2.2;
      for (let i = 0, r = 0; i < p.n; i += 3, r++) {
        const inLane = smooth(Math.min(i - 30, p.n - 30 - i) / 60), far = 2.6 + (half + 1.6 - 2.6) * inLane, near = 2.6 + 3.4 * inLane;
        for (const d of p.side > 0 ? [far, -near] : [near, -far]) { const [x, z] = col(i, d); pos.push(x, p.Y[i] + .04, z); uv.push(d, i); }
        if (r) { const a = (r - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const boxes = p.box.map(b => b.toFixed(1)).join(','), m = new THREE.MeshStandardMaterial({ roughness: .8, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      m.onBeforeCompile = s => {
        s.vertexShader = 'varying vec2 vP;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vP = uv;');
        s.fragmentShader = `varying vec2 vP;\n${NOISE}` + s.fragmentShader.replace('#include <map_fragment>', `
          float d = vP.x * ${(-p.side).toFixed(1)}, s = vP.y; vec3 c = ${vec(M.road)} * .86 * (1. + grain(vP, .05) * .3) * (.9 + .2 * soft(vP * vec2(.5, .06)));
          vec3 white = vec3(.8); float inside = step(${p.from}., s) * step(s, ${p.to}.);
          c = mix(c, white, inside * step(abs(d - .1), .07) * step(.35, fract(s / 6.)));
          c = mix(c, white, step(abs(s - ${p.from}.), .25) + step(abs(s - ${p.to}.), .25));
          float box[11] = float[11](${boxes}); for (int i = 0; i < 11; i++) { float e = abs(s - box[i]); if (d < -.6 && d > -4.4) { if (abs(e - 3.4) < .09) c = white; if (e < 3.4 && abs(d + .7) < .09) c = vec3(.85, .7, .1); if (e < 3. && d < -2.3 && d > -2.7 && e > 2.) c = white; } }
          diffuseColor.rgb = c;`).replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;');
      }; m.customProgramCacheKey = () => 'pit-' + T.id; const mesh = this.add(g, m, false); mesh.receiveShadow = true;

      // garages: one long building beside the boxes, on the far side of the lane
      const far = p.side, i0 = Math.max(0, p.box[10] - 16), i1 = Math.min(p.n - 1, p.box[0] + 16), wall = plain(new THREE.MeshLambertMaterial({ color: M.night ? '#4a4d63' : '#c9ccce', emissive: M.night ? '#0c0d18' : '#3c3d3c', side: THREE.DoubleSide }), 'garage');
      const [gc, gg] = cv(11 * 192, 96), night = M.night;
      TEAMS.forEach((t, k) => {
        const x = k * 192, light = ['#f2f3f6', '#f1f1f1', '#c9ccd0', '#b4bbc3', '#ff8000'].includes(t.swatch[0]), R = (c, a, b, w, h) => { gg.fillStyle = c; gg.fillRect(x + a, b, w, h); };
        R(night ? '#2b2e3b' : '#8f9296', 0, 0, 192, 96); R('#24262d', 10, 28, 172, 68); R('#3a3d47', 14, 32, 164, 40); R('#30333c', 14, 72, 164, 24);
        for (let i = 0; i < 4; i++) R(night ? '#f4f6ff' : '#dfe3e6', 24 + i * 38, 33, 26, 3); // strip lights
        R(t.swatch[0], 14, 44, 164, 5); R('#17181c', 22, 54, 34, 30); R(t.swatch[1], 24, 56, 30, 5); R('#17181c', 132, 54, 38, 30); R('#8b9098', 136, 58, 30, 3); R('#8b9098', 136, 66, 30, 3); R('#8b9098', 136, 74, 30, 3); R('#4a4d57', 66, 66, 58, 18); R('#17181c', 70, 72, 14, 14); R('#17181c', 106, 72, 14, 14);
        R(t.swatch[0], 0, 0, 192, 27); R(t.swatch[1], 0, 25, 192, 3); gg.fillStyle = light ? '#14161a' : '#ffffff'; gg.font = 'italic 900 24px "Barlow Condensed", Arial'; gg.textAlign = 'center'; gg.textBaseline = 'middle'; gg.fillText(t.word, x + 96, 14, 176);
      });
      const doors = plain(new THREE.MeshBasicMaterial({ map: tex(gc, true), side: THREE.DoubleSide, color: night ? '#ffffff' : '#c9c9c6' }), 'doors');
      const band = (mat, a, b, y0, y1, d0, d1, uvs) => { const P = [], U = [], I = []; for (let i = a, r = 0; ; i = Math.min(b, i + 6), r++) { for (const [d, y, v] of [[d0, y0, 0], [d1, y1, 1]]) { const [x, z] = col(i, far * d); P.push(x, p.Y[i] + y, z); U.push(uvs ? uvs(i) : 0, v); } if (r) { const q = (r - 1) * 2; I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } if (i === b) break; } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); q.setIndex(I); q.computeVertexNormals(); this.add(q, mat, false); };
      const face = half + 1.6;
      band(wall, i0, i1, 4.6, 9.2, face, face); band(wall, i0, i1, 9.2, 9.2, face, face + 14); band(wall, i0, i1, 9.2, -1, face + 14, face + 14);
      const [wc, wg] = cv(16, 8); wg.fillStyle = M.night ? '#ffe3a4' : '#5d7486'; wg.fillRect(0, 0, 16, 8); wg.fillStyle = M.night ? '#4a4d63' : '#c9ccce'; wg.fillRect(0, 0, 2, 8); const glass = plain(new (M.night ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial)({ map: tex(wc, true, true), side: THREE.DoubleSide }), 'glass');
      band(glass, i0, i1, 5.6, 8.2, face - .05, face - .05, i => i / 4);
      for (let k = 0; k < 11; k++) { const c = p.box[k], gap = (p.box[0] - p.box[10]) / 10 / 2; band(doors, Math.round(c - gap), Math.round(c + gap), 0, 4.6, face - .03, face - .03, i => { const u = (i - (c - gap)) / (2 * gap); return (k + (far < 0 ? 1 - u : u) * .999) / 11; }); }
      for (const i of [i0, i1]) { const [ax, az] = col(i, far * face), [bx, bz] = col(i, far * (face + 14)), y = p.Y[i], q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([ax, y - 1, az, bx, y - 1, bz, bx, y + 9.2, bz, ax, y + 9.2, az], 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(8, 2)); q.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(8), 2)); q.setIndex([0, 1, 2, 0, 2, 3]); q.computeVertexNormals(); this.add(q, wall); }
      for (let i = 0; i < p.n; i += 8) this.blocked.push([p.X[i], p.Z[i], 14]); for (let i = i0; i < i1; i += 8) { const [x, z] = col(i, far * 14); this.blocked.push([x, z, 14]); }
      // the crew: waiting by their garage, and four at the wheels when your car stops
      const [cc, cg] = cv(11 * 64, 44);
      TEAMS.forEach((t, k) => {
        const x = k * 64, [c0, c1] = t.swatch, R = (c, a, b, w, h) => { cg.fillStyle = c; cg.fillRect(x + a, b, w, h); };
        // standing: helmet, visor, suit with a stripe, arms, boots
        R('#17181c', 12, 1, 9, 9); R(c1, 12, 1, 9, 2); R('#5f7890', 13, 4, 7, 3); R(c0, 9, 11, 15, 14); R(c1, 9, 16, 15, 2); R('#00000040', 20, 11, 4, 14); R(c0, 6, 12, 3, 11); R(c0, 24, 12, 3, 11); R('#17181c', 6, 23, 3, 3); R('#17181c', 24, 23, 3, 3); R('#22242b', 10, 25, 6, 15); R('#22242b', 17, 25, 6, 15); R('#0e0f12', 9, 40, 7, 3); R('#0e0f12', 17, 40, 7, 3);
        // kneeling with a wheel gun
        R('#17181c', 45, 15, 9, 9); R(c1, 45, 15, 9, 2); R('#5f7890', 46, 18, 7, 3); R(c0, 42, 25, 14, 11); R(c1, 42, 28, 14, 2); R('#00000040', 52, 25, 4, 11); R(c0, 38, 27, 5, 4); R('#c9ccd3', 34, 26, 5, 5); R('#17181c', 34, 29, 3, 6); R('#22242b', 41, 36, 17, 4); R('#22242b', 41, 36, 5, 7); R('#0e0f12', 55, 40, 7, 3);
      });
      const crew = plain(new THREE.MeshBasicMaterial({ map: tex(cc), alphaTest: .5, side: THREE.DoubleSide, color: night ? '#e2e6ff' : '#ffffff' }), 'crew');
      const person = (k, kneel, i, d, turn = 0, flipX = false) => { const pg = new THREE.PlaneGeometry(1.32, 1.82), u = pg.attributes.uv, c = clamp(i, 0, p.n - 1), n = Math.floor(c), [x, z] = col(n, far * d); for (let q = 0; q < 4; q++) u.setX(q, ((flipX ? 1 - u.getX(q) : u.getX(q)) * .98 + .01 + k * 2 + (kneel ? 1 : 0)) / 22); pg.rotateY(p.H[n] + Math.PI + turn); pg.translate(x, p.Y[n] + .95, z); return pg; };
      p.box.forEach((b, k) => [[-3.4, 5.35], [-1.9, 5.7], [2.2, 5.5], [3.9, 5.3]].forEach(([o, d], j) => this.add(person(k, false, b + o, d, (j - 1.5) * .35), crew)));
      this.work = k => { // the four at the wheels, only while the car is standing
        if (k === this.working) return; this.working = k; for (const m of this.gang || []) { this.scene.remove(m); m.geometry.dispose(); } this.gang = k === null ? [] : [[1.75, .95], [1.75, 4.05], [-1.7, .95], [-1.7, 4.05]].map(([o, d]) => { const m = new THREE.Mesh(person(k, true, p.box[k] + o, d, 0, (d > 2) === (far > 0)), crew); this.scene.add(m); return m; });
      }; this.working = null;
    }

    stands() {
      const T = this.track, M = this.mood, spots = { monza: [[60, 1, 210], [5480, 1, 200], [560, 1, 60], [2230, 1, 60], [3650, -1, 60], [4850, 1, 120]], spa: [[30, 1, 130], [6860, 1, 90], [240, 1, 50], [1180, 1, 90], [905, 1, 60], [6590, 1, 60], [2330, 1, 60]], singapore: [[30, -1, 180], [4800, -1, 80], [520, -1, 60], [2240, -1, 90], [3860, -1, 140], [4000, -1, 60], [1300, -1, 90]] }[T.id];
      const [c, g] = cv(128, 32); for (let y = 0; y < 32; y += 2) for (let x = 0; x < 128; x++) { const r = rnd(); g.fillStyle = r < .15 ? '#3a3d46' : ['#c8202a', '#e8e4da', '#e8e4da', '#1f3f9a', '#f0861a', '#d9b48a', '#22242a', '#caa27c', '#f7c81e'][Math.floor(rnd() * 9)]; g.fillRect(x, y, 1, 1); g.fillStyle = '#4a4d57'; g.fillRect(x, y + 1, 1, 1); }
      const crowd = plain(new THREE.MeshLambertMaterial({ map: tex(c, true, true), side: THREE.DoubleSide, color: M.night ? '#8f98c8' : '#ffffff' }), 'crowd'), frame = plain(new THREE.MeshLambertMaterial({ color: M.night ? '#34374c' : '#a8adb2', side: THREE.DoubleSide }), 'frame');
      for (const [s0, side, len] of spots) {
        const at = (s, d) => { const q = T.at(s, d); return [q.x, q.z, q.y]; }, base = Math.max(...[0, .25, .5, .75, 1].map(u => T.wall(s0 + len * u, side))) + 5, P = [], U = [], I = [], F = [], FI = []; let clash = false;
        for (let k = 0, r = 0; k <= len; k += 10, r++) {
          const a = at(s0 + k, side * base), b = at(s0 + k, side * (base + 15)), y = a[2];
          if (this.nearest(b[0], b[1]).gap < 9) clash = true;
          P.push(a[0], y + 2, a[1], b[0], y + 11, b[1]); U.push(k / 28, 0, k / 28, 1); F.push(a[0], y - 2, a[1], a[0], y + 2, a[1], b[0], y - 2, b[1], b[0], y + 14, b[1], a[0] * .2 + b[0] * .8, y + 14.6, a[1] * .2 + b[1] * .8, a[0], y + 14, a[1]);
          if (r) { const q = (r - 1) * 2, f = (r - 1) * 6; I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); for (const [m, n] of [[0, 1], [2, 3], [3, 4], [4, 5]]) FI.push(f + m, f + n, f + 6 + m, f + n, f + 6 + n, f + 6 + m); }
        }
        if (clash) continue;
        for (const [pp, uu, ii, mm] of [[P, U, I, crowd], [F, new Float32Array(F.length / 3 * 2), FI, frame]]) { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(uu, 2)); q.setIndex(ii); q.computeVertexNormals(); this.add(q, mm); }
        for (let k = 0; k <= len; k += 10) { const a = at(s0 + k, side * (base + 8)); this.blocked.push([a[0], a[1], 14]); }
      }
    }

    treeTexture() { // four trees side by side, built from leaf dabs shaded by where the light falls
      const M = this.mood, w = 56, h = 96, [c, g] = cv(w * 4, h);
      for (let v = 0; v < 4; v++) {
        const ox = v * w + w / 2; g.fillStyle = '#2b211a'; g.fillRect(ox - 2, h - 18, 4, 18);
        for (let i = 0; i < (M.pine ? 900 : 1100); i++) {
          let x, y, k;
          if (M.pine) { const t = Math.pow(rnd(), .62), tier = (t * 8.2 + v * .3) % 1, half = (3 + t * 19) * (.55 + .45 * tier); x = (rnd() * 2 - 1) * half; y = 2 + t * (h - 12); k = .62 - tier * .62 - x / half * .28 + (rnd() - .5) * .42; if (tier > .84) k -= .3; }
          else { const lobe = i % 7, a = lobe * 2.4 + v, r = 12 + (lobe * 5 + v * 3) % 6, lx = Math.cos(a) * 12, ly = 34 + Math.sin(a) * 15 + (lobe % 3) * 4, q = rnd() * 6.283, d = Math.sqrt(rnd()) * r; x = lx + Math.cos(q) * d; y = ly + Math.sin(q) * d * .9; k = .5 - (y - ly) / r * .5 - (x - lx) / r * .28 + (rnd() - .5) * .35 - (y - 34) / 90; }
          g.fillStyle = M.tree[clamp(Math.floor(k * 4), 0, 3)]; g.fillRect(Math.round(ox + x), Math.round(y), 2 + (rnd() < .4), 1 + (rnd() < .5));
        }
      }
      return tex(c);
    }
    trees() {
      const T = this.track, M = this.mood, list = [], grid = new Map(), key = (x, z) => Math.floor(x / 20) + ',' + Math.floor(z / 20);
      for (const b of this.blocked) { for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const id = key(b[0] + i * 20, b[1] + k * 20); (grid.get(id) || grid.set(id, []).get(id)).push(b); } }
      for (let tries = 0; list.length < M.trees && tries < M.trees * 4; tries++) {
        const s = rnd() * T.length, side = rnd() < .5 ? 1 : -1, d = T.wall(s, side) + 5 + rnd() * rnd() * M.spread, q = T.at(s, side * d), l = this.landY(q.x, q.z); if (l.gap < 4.5) continue;
        if ((grid.get(key(q.x, q.z)) || []).some(b => Math.hypot(b[0] - q.x, b[1] - q.z) < b[2])) continue;
        const h = (M.pine ? 14 : 10) + rnd() * 8; list.push([q.x, l.y - .3, q.z, h * .58, h]);
      }
      const q = new THREE.PlaneGeometry(1, 1); q.translate(0, .5, 0); const im = new THREE.InstancedBufferGeometry(); im.index = q.index; im.attributes = q.attributes; im.instanceCount = list.length;
      im.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(t => t.slice(0, 3))), 3)); im.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(t => [t[3], t[4], Math.floor(rnd() * 4)])), 3));
      const m = new THREE.MeshBasicMaterial({ map: this.treeTexture(), alphaTest: .5, side: THREE.DoubleSide, color: M.night ? '#9aa4d8' : '#ffffff' });
      m.onBeforeCompile = s => {
        s.vertexShader = 'attribute vec3 aAt, aSize;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv.x = (vMapUv.x + aSize.z) / 4.;').replace('#include <project_vertex>', `
          vec3 right = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0])), wp = aAt + right * position.x * aSize.x + vec3(0., position.y * aSize.y, 0.); vec4 mvPosition = viewMatrix * vec4(wp, 1.); gl_Position = projectionMatrix * mvPosition;`);
        s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;');
      }; m.customProgramCacheKey = () => 'trees'; this.add(im, m, false); this.treeCount = list.length;
    }

    city() {
      const T = this.track, M = this.mood, geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, .5, 0);
      const mat = new THREE.MeshLambertMaterial(); mat.onBeforeCompile = s => {
        s.vertexShader = 'varying vec3 vP; varying vec3 vNn; varying float vId;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vNn = normal; vP = (instanceMatrix * vec4(position, 1.)).xyz; vId = instanceMatrix[3].x * .37 + instanceMatrix[3].z;');
        s.fragmentShader = `varying vec3 vP, vNn; varying float vId;\n${NOISE}` + s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb = mix(vec3(.030, .032, .085), vec3(.055, .050, .125), fract(vId * .13));').replace('#include <opaque_fragment>', `
          float along = abs(vNn.x) > .5 ? vP.z : vP.x; vec2 cell = vec2(floor(along / 2.6), floor(vP.y / 3.4)), f = vec2(fract(along / 2.6), fract(vP.y / 3.4));
          float lit = step(h2(cell + floor(vId)), .42) * step(.18, f.x) * step(f.x, .82) * step(.25, f.y) * step(f.y, .78) * step(abs(vNn.y), .5); vec3 warm = mix(vec3(1., .72, .34), vec3(.5, .78, 1.), step(.62, h2(vec2(floor(vId), 3.))));
          outgoingLight += lit * warm * (.35 + .5 * h2(cell + 5.));
          #include <opaque_fragment>`).replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;');
      }; mat.customProgramCacheKey = () => 'city';
      const list = [], bay = (x, z) => x > -420 && x < 980 && z > 250 && z < 900;
      for (let tries = 0; list.length < 330 && tries < 5000; tries++) {
        const s = rnd() * T.length, side = rnd() < .5 ? 1 : -1, d = T.wall(s, side) + 26 + rnd() * rnd() * 230, q = T.at(s, side * d), w = 14 + rnd() * 26, l = 14 + rnd() * 26, n = this.nearest(q.x, q.z), r = Math.hypot(w, l) / 2;
        if (n.gap < r + 7 || bay(q.x, q.z) || this.blocked.some(b => Math.hypot(b[0] - q.x, b[1] - q.z) < b[2] + r) || list.some(b => Math.hypot(b[0] - q.x, b[1] - q.z) < b[5] + r)) continue;
        list.push([q.x, q.z, w, 16 + Math.pow(rnd(), 1.6) * 80 * clamp(n.gap / 60, .5, 1.6), l, r]);
      }
      const im = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D(); list.forEach((b, i) => { o.position.set(b[0], -1, b[1]); o.scale.set(b[2], b[3], b[4]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.frustumCulled = false; this.scene.add(im); this.junk.push(geo, mat);
      // the bay, the hotel with the long deck, and the big wheel by the pits
      const water = new THREE.MeshBasicMaterial({ color: '#141b4a' }); water.onBeforeCompile = s => { Object.assign(s.uniforms, this.uni); s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vW = position;'); s.fragmentShader = `varying vec3 vW; uniform float uTime;\n${NOISE}` + s.fragmentShader.replace('#include <map_fragment>', 'float k = soft(vec2(vW.x * .05, vW.z * .35 + uTime * .3)) * soft(vec2(vW.x * .16, vW.z * .9)); diffuseColor.rgb += step(.42, k) * vec3(.10, .09, .20) + step(.56, k) * vec3(.35, .24, .12);').replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;'); }; water.customProgramCacheKey = () => 'water';
      const wg = new THREE.PlaneGeometry(1360, 620); wg.rotateX(-Math.PI / 2); wg.translate(290, -.15, 580); this.add(wg, water, false);
      const tower = new THREE.InstancedMesh(geo, mat, 3); for (let i = 0; i < 3; i++) { o.position.set(300 + i * 62, -1, 930 - i * 22); o.scale.set(34, 185, 24); o.updateMatrix(); tower.setMatrixAt(i, o.matrix); } tower.frustumCulled = false; this.scene.add(tower);
      const deck = new THREE.BoxGeometry(215, 7, 30); deck.rotateY(.34); deck.translate(362, 189, 908); const glow = plain(new THREE.MeshBasicMaterial({ color: '#c9d4ff', fog: false }), 'glow'); this.add(deck, glow, false);
      const ring = new THREE.Group(), rm = plain(new THREE.MeshBasicMaterial({ color: '#7fb4ff' }), 'ring'), pod = plain(new THREE.MeshBasicMaterial({ color: '#ffe6b0' }), 'pods'), P = [900, 300]; const torus = new THREE.TorusGeometry(74, 1.1, 6, 48); torus.translate(0, 84, 0); ring.add(new THREE.Mesh(torus, rm));
      for (let i = 0; i < 28; i++) { const a = i / 28 * 6.283, b = new THREE.BoxGeometry(3.4, 3.4, 5); b.translate(Math.cos(a) * 77, 84 + Math.sin(a) * 77, 0); ring.add(new THREE.Mesh(b, pod)); if (i % 2) { const sp = new THREE.BoxGeometry(148, .35, .35); sp.rotateZ(a); sp.translate(0, 84, 0); ring.add(new THREE.Mesh(sp, rm)); } }
      for (const x of [-26, 26]) { const leg = new THREE.CylinderGeometry(1.4, 1.8, 92, 6); leg.rotateZ(x > 0 ? .29 : -.29); leg.translate(x / 2, 42, 0); ring.add(new THREE.Mesh(leg, rm)); } ring.position.set(P[0], 0, P[1]); ring.rotation.y = 1.0; this.scene.add(ring);
      // floodlights over the road
      const steel = plain(new THREE.MeshLambertMaterial({ color: '#5d6282' }), 'steel'), lampM = plain(new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }), 'flood'), poles = [], arms = [], lamps = [];
      for (let s = 20; s < T.length; s += 40) { const side = Math.floor(s / 40) % 2 ? 1 : -1; if (T.besidePit(s) && side === T.pit.side) continue; const W = T.wall(s, side), a = T.at(s, side * (W + 1.4)), b = T.at(s, side * (W - 1.2)), c = T.at(s, side * (W - 3)); poles.push([a, .3, 11, .3, 0]); arms.push([b, 5.4, .24, .24, 11]); lamps.push([c, 2.8, .36, 1, 10.7]); }
      for (const [l, m2] of [[poles, steel], [arms, steel], [lamps, lampM]]) { const x = new THREE.InstancedMesh(geo, m2, l.length); l.forEach(([q, sx, sy, sz, y], i) => { o.position.set(q.x, q.y + y, q.z); o.scale.set(sx, sy, sz); o.rotation.set(0, q.h, 0); o.updateMatrix(); x.setMatrixAt(i, o.matrix); }); o.rotation.set(0, 0, 0); x.frustumCulled = false; this.scene.add(x); }
    }

    banking() { // the old high-speed oval crosses above the road on the way to Ascari
      const T = this.track, q = T.at(3180), W = T.wall(3180, 1), V = T.wall(3180, -1), m = plain(new THREE.MeshLambertMaterial({ color: '#a89f92' }), 'bank'), m2 = plain(new THREE.MeshLambertMaterial({ color: '#857d73' }), 'bank2');
      const put = (g, d, y, a = 0) => { g.rotateY(q.h + a); g.translate(q.x + Math.cos(q.h) * d, q.y + y, q.z - Math.sin(q.h) * d); return g; };
      this.add(put(new THREE.BoxGeometry(150, 1.1, 13), 0, 6.6, .25), m); this.add(put(new THREE.BoxGeometry(150, 1.6, .4), 0, 7.6, .25), m2);
      for (const d of [W + 4, -V - 4, W + 24, -V - 24, W + 44, -V - 44]) this.add(put(new THREE.BoxGeometry(2.4, 7.4, 12), d, 3.1, .25), m2);
      for (let d = -80; d <= 80; d += 10) this.blocked.push([q.x + Math.cos(q.h) * d, q.z - Math.sin(q.h) * d, 14]);
    }

    skyTexture() {
      const M = this.mood, night = M.night, W = 1024, H = 192, [c, g] = cv(W, H), put = (col, x, y, w = 1, h = 1) => { g.fillStyle = col; g.fillRect(x | 0, y | 0, w, h); };
      const grd = g.createLinearGradient(0, 0, 0, H * .82); M.sky.forEach((s, i) => grd.addColorStop(i / 2, s)); g.fillStyle = grd; g.fillRect(0, 0, W, H);
      if (night) for (let i = 0; i < 160; i++) put(rnd() < .3 ? '#8f93c9' : '#4b4d86', rnd() * W, rnd() * H * .5);
      for (let i = 0; i < (night ? 16 : 34); i++) { const cx = rnd() * W, cy = 22 + rnd() * 78, len = 30 + rnd() * 90, rows = 4 + rnd() * 7; for (let r = 0; r < rows; r++) { const k = r / rows, w = len * (.35 + .65 * Math.sin((k * .75 + .2) * Math.PI)), col = M.cloud[k < .4 ? 0 : k < .75 ? 1 : 2]; for (const o of [-W, 0, W]) put(col, cx - w / 2 + Math.sin(r * 2.1 + i) * 7 + o, cy + r * 2, w, 2); } }
      M.hills.forEach((col, k) => { const base = H * .80 - 16 + k * 8, amp = night ? 3 : M.pine ? 17 - k * 4 : 7 - k * 2; for (let x = 0; x < W; x++) { const a = x / W * Math.PI * 2, y = base - amp * (Math.sin(a * (3 + k) + k * 2) + .5 * Math.sin(a * (8 + k * 3) + k)) - (night ? 0 : h1(x * 1.7 + k * 91) * 4); put(col, x, y, 1, H); } });
      if (night) for (let i = 0; i < 90; i++) { const w = 6 + rnd() * 12 | 0, h = 8 + rnd() * rnd() * 46 | 0, x = rnd() * W | 0, y = H * .80 - h | 0, body = ['#1a1c44', '#15173a', '#22245a'][i % 3], lit = ['#ffd98a', '#9fd4ff', '#ffb36b', '#c9b8ff'][i % 4]; put(body, x, y, w, h + 12); for (let yy = y + 2; yy < y + h; yy += 3) for (let xx = x + 1; xx < x + w - 1; xx += 2) if (rnd() < .4) put(lit, xx, yy); }
      const t = tex(c); t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; return t;
    }
    sky() {
      const M = this.mood, R = 2400; const s = new THREE.Mesh(new THREE.CylinderGeometry(R, R, R * .7, 48, 1, true), plain(new THREE.MeshBasicMaterial({ map: this.skyTexture(), side: THREE.BackSide, fog: false, depthWrite: false }), 'sky')); s.position.y = R * .21;
      const lid = new THREE.Mesh(new THREE.CircleGeometry(R * 1.02, 32), plain(new THREE.MeshBasicMaterial({ color: M.sky[0], side: THREE.DoubleSide, fog: false, depthWrite: false }), 'lid')); lid.rotation.x = Math.PI / 2; lid.position.y = R * .56;
      const pit = new THREE.Mesh(new THREE.CircleGeometry(R * 1.02, 32), plain(new THREE.MeshBasicMaterial({ color: M.hills[2], side: THREE.DoubleSide, fog: false, depthWrite: false }), 'floor')); pit.rotation.x = Math.PI / 2; pit.position.y = -R * .139;
      this.dome = new THREE.Group(); this.dome.add(s, lid, pit); this.dome.traverse(o => { o.renderOrder = -10; o.frustumCulled = false; }); this.scene.add(this.dome);
    }
    lights(renderer) {
      const M = this.mood, night = M.night, sun = this.sun = new THREE.DirectionalLight(M.sun[0], M.sun[1]); this.sunDir = new THREE.Vector3(...M.sun[2]).normalize(); sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 60 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; sun.shadow.radius = 2;
      this.scene.add(sun, sun.target, new THREE.HemisphereLight(...M.hemi)); if (night) { const r = new THREE.DirectionalLight('#8fb0ff', 1.1); r.position.set(-5, 5, -4); this.scene.add(r); }
      const es = new THREE.Scene(), [ec, eg] = cv(16, 128), gr = eg.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, M.env[0]); gr.addColorStop(.47, M.env[1]); gr.addColorStop(.5, M.env[2]); gr.addColorStop(1, M.env[2]); eg.fillStyle = gr; eg.fillRect(0, 0, 16, 128);
      es.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 24), new THREE.MeshBasicMaterial({ map: tex(ec, false), side: THREE.BackSide })));
      for (let i = 0; i < M.panels; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(night ? 3 : 7, night ? .9 : 1.6), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(night ? 14 : 2.6), side: THREE.DoubleSide })); p.position.set((i % 2 ? 1 : -1) * (night ? 5 : 8), 7 + (i % 3), (i - M.panels / 2) * (night ? 2.6 : 6)); p.lookAt(0, 0, 0); es.add(p); }
      const pm = new THREE.PMREMGenerator(renderer); this.env = pm.fromScene(es, .01); pm.dispose(); es.traverse(o => { if (o.isMesh) { o.material.map && o.material.map.dispose(); o.material.dispose(); o.geometry.dispose(); } }); this.scene.environment = this.env.texture;
    }

    // The driving line helper: green = keep going, yellow = ease off, red = brake.
    drivingLine() {
      const T = this.track, m = this.lineMat = new THREE.MeshBasicMaterial({ color: '#ffffff', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); m.onBeforeCompile = s => {
        Object.assign(s.uniforms, this.uni); s.vertexShader = 'attribute vec4 aA, aB; varying vec4 vA;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vA = aA;');
        s.fragmentShader = `varying vec4 vA; uniform float uV, uS, uLineOn;\n` + s.fragmentShader.replace('#include <map_fragment>', `
          float ahead = mod(vA.x - uS + ${T.length.toFixed(1)}, ${T.length.toFixed(1)}); if (uLineOn < .5 || ahead < 6. || ahead > 190. || fract(vA.x / 4.) > .62) discard;
          float over = uV / vA.z; if (uLineOn < 1.5 && vA.w < .5) discard; diffuseColor.rgb = over > 1.05 ? vec3(.9, .03, .03) : over > .985 ? vec3(.95, .62, .02) : vec3(.05, .62, .16);`).replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;');
      }; m.customProgramCacheKey = () => 'line-' + T.id;
      const v = this.ideal, corner = i => { for (let j = -40; j < 150; j += 10) if (v[(i + j + T.N) % T.N] < v[i] - 6 || Math.abs(T.LK[(i + Math.min(j, 40) + T.N) % T.N]) > 1 / 200) return 1; return 0; };
      this.strip(i => [[T.LINE[i] - .22, .045], [T.LINE[i] + .22, .045]], m, { step: 2, attrs: (i, d, j, raw) => [raw === T.N ? T.length : i * T.ds, d, v[i], corner(i), 0, 0, 0, 0] });
    }

    /** Called every frame with the camera and the car the shadows should follow. */
    follow(camera, x, y, z, speed, dt) {
      this.dome.position.set(camera.position.x, camera.position.y * .9, camera.position.z);
      // move the shadow box in whole texels, so edges don't crawl
      const q = 22 / 2048 * 8; this.sun.target.position.set(Math.round(x / q) * q, y, Math.round(z / q) * q); this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 30); this.sun.target.updateMatrixWorld();
      this.uni.uCar.value.set(x, z); this.uni.uSpeed.value = Math.min(1, speed / 80); this.uni.uTime.value += dt;
    }
  }
  return { World, MOODS };
})();
