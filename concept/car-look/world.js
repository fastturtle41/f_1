// The road and the scenery behind the car. Everything loops past the car, which stays at the origin.
// Three moods: Spa under cloud, Monza in late sun, Singapore under floodlights.
const World = (() => {
  const LOOP = 420, BACK = 60;
  const MOODS = {
    spa: {
      label: 'SPA-FRANCORCHAMPS', sky: ['#7f9cb4', '#a9bcc8', '#d3dbdd'], cloud: ['#e9eef0', '#c2ced6', '#9fb0bd'], hills: ['#6f8b8c', '#4f6f62', '#35543f'],
      fog: '#b9c7cc', fogFar: 330, sun: ['#fff6e6', 2.3, [5, 8, 4]], hemi: ['#cfe0ee', '#4b5a48', 1.25], env: ['#b9cede', '#eef3f5', '#4c5349'], panels: 5,
      road: '#54565b', side: ['#4c7a35', '#3c672c'], kerb: ['#d8202a', '#f2f0ea'], wall: 11.5, exposure: .86, shade: '#8d95b8', light: '#fffaf0',
      tree: ['#16301f', '#214a2b', '#2f6337', '#4b8246'], pine: true, trees: 190,
    },
    monza: {
      label: 'MONZA', sky: ['#4b83bf', '#9bbbd0', '#ffdca6'], cloud: ['#fff3da', '#f7cf9c', '#d3a389'], hills: ['#a9a58c', '#7d8a5c', '#56703f'],
      fog: '#eecfa0', fogFar: 380, sun: ['#ffd18a', 3.3, [6.5, 4.2, 2.5]], hemi: ['#b9d2ec', '#6b5a3a', .95], env: ['#79a7d6', '#ffe2b0', '#5c5138'], panels: 4,
      road: '#5c5a5c', side: ['#7a9a3c', '#668732'], kerb: ['#d8202a', '#f2f0ea'], wall: 12.5, exposure: .84, shade: '#8a84bb', light: '#fff4d8',
      tree: ['#2a3a1a', '#456026', '#6c8630', '#a7ac45'], pine: false, trees: 170,
    },
    singapore: {
      label: 'SINGAPORE', sky: ['#070a1c', '#14163a', '#3a2a5c'], cloud: ['#2b2450', '#211d45', '#191838'], hills: ['#1b1c40', '#12142e', '#0c0e20'],
      fog: '#1f1c40', fogFar: 420, sun: ['#f3f6ff', 3.0, [2.5, 9, 3.5]], hemi: ['#8f9fe0', '#2a2748', .55], env: ['#0d1130', '#4b4478', '#3b3b46'], panels: 14,
      road: '#3b3c46', side: ['#34353f', '#2f303a'], kerb: ['#d8202a', '#f2f0ea'], wall: 9.2, exposure: .92, shade: '#7a7fd0', light: '#f4f6ff',
      tree: ['#0e2422', '#16393a', '#23554a', '#3f7d5c'], pine: false, trees: 60,
    },
  };

  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  const tex = (c, near = true) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = near ? THREE.NearestFilter : THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };

  const uni = { uScroll: { value: 0 }, uCurve: { value: 0 }, uHill: { value: 0 }, uBlur: { value: 0 }, uGrid: { value: 1 } };
  const BEND = `uniform float uScroll, uCurve, uHill;
    vec4 bend(vec4 p){ float d = max(p.z, 0.); p.x += uCurve * d * d; p.y += uHill * d * d * smoothstep(0., 60., d); return p; }\n`;

  // Patch a stock material: loop along the road, bend with it, and mark it as "not car" for the outline pass.
  function patch(m, { sprite = false } = {}) {
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, uni);
      s.vertexShader = BEND + (sprite ? 'attribute float aVar;\n' : '') + s.vertexShader.replace('#include <project_vertex>', `
        vec4 wp = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          float base = instanceMatrix[3].z, slid = mod(base - uScroll, ${LOOP}.) - ${BACK}.;
          ${sprite ? `wp = bend(vec4(instanceMatrix[3].x, instanceMatrix[3].y, slid, 1.));
          vec3 right = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0]));
          wp.xyz += right * position.x * instanceMatrix[0][0] + vec3(0., position.y * instanceMatrix[1][1], 0.);`
          : 'wp = instanceMatrix * wp; wp.z += slid - base; wp = bend(wp);'}
        #else
          wp = bend(modelMatrix * wp);
        #endif
        vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;`);
      if (sprite) s.vertexShader = s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv.x = (vMapUv.x + aVar) / 4.;');
      s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;');
    };
    m.customProgramCacheKey = () => 'world' + sprite;
    return m;
  }

  function roadMaterial(M) {
    const m = new THREE.MeshStandardMaterial({ roughness: M === MOODS.singapore ? .62 : .86, metalness: 0 });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, uni);
      const v = h => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };
      s.vertexShader = BEND + 'varying vec3 vW;\n' + s.vertexShader.replace('#include <project_vertex>', `
        vec4 wp = modelMatrix * vec4(transformed, 1.); vW = wp.xyz; wp = bend(wp);
        vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;`);
      s.fragmentShader = `varying vec3 vW; uniform float uScroll, uBlur, uGrid;
        float h2(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.3); }
        float grain(vec2 p, float size){ vec2 q = p / size; float f = max(fwidth(q.x), fwidth(q.y)); return (h2(floor(q)) - .5) * clamp(1.4 - f, 0., 1.); }
        float soft(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + 1.), f.x), f.y); }
        ` + s.fragmentShader.replace('#include <map_fragment>', `
        float z = vW.z + uScroll, x = vW.x, ax = abs(x), stretch = 1. + uBlur * 26.; vec2 g = vec2(x, z / stretch);
        vec3 road = ${v(M.road)};
        road *= 1. + grain(g, .035) * .34 + grain(g + 7., .11) * .16;
        road *= .90 + .2 * soft(vec2(x * .7, z * .06));
        road *= 1. - .20 * exp(-pow((ax - .78) / .30, 2.)) - .12 * exp(-pow(x / 2.4, 2.));   // rubbered-in line
        road *= 1. - .22 * step(abs(fract(x / 4.33 + .5) - .5) * 4.33, .015);                  // paving seams
        float gridZ = 2.98;                                                                       // starting box
        float box = max(step(abs(vW.z - gridZ), .07) * step(ax, 1.25), step(abs(ax - 1.18), .07) * step(vW.z, gridZ) * step(gridZ - .95, vW.z));
        vec3 paint = vec3(.82) * (1. + grain(g, .05) * .3);
        road = mix(road, paint, box * uGrid);
        vec3 side = mix(${v(M.side[0])}, ${v(M.side[1])}, step(.5, fract(z / 14.)));
        side *= 1. + grain(g, .07) * .7 + grain(g + 3., .25) * .35;
        vec3 kerb = mix(${v(M.kerb[0])}, ${v(M.kerb[1])}, step(.5, fract(z / 2.4)));
        kerb = mix(kerb, (${v(M.kerb[0])} + ${v(M.kerb[1])}) * .5, clamp(fwidth(z) * .9 + uBlur * smoothstep(9., 0., vW.z) * .85, 0., 1.));
        kerb *= .92 + grain(g, .06) * .3;
        vec3 c = road; float pool = 1.;
        ${M === MOODS.singapore ? 'float pz = (fract(z / 30.) - .5) * 30.; pool = .42 + .85 * exp(-pz * pz / 70.) * exp(-pow((ax - 6.) / 7., 2.) * .6) + .18 * soft(vec2(x * .4, z * .1));' : ''}
        c = mix(c, paint, step(6.3, ax) * step(ax, 6.5));
        c = mix(c, kerb, step(6.5, ax) * step(ax, 7.5));
        c = mix(c, side, step(7.5, ax));
        diffuseColor.rgb = c * pool;`).replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;');
    };
    return m;
  }

  function skyTexture(M, night) {
    const W = 1024, H = 192, [c, g] = cv(W, H), put = (col, x, y, w = 1, h = 1) => { g.fillStyle = col; g.fillRect(x | 0, y | 0, w, h); };
    const grd = g.createLinearGradient(0, 0, 0, H * .82); M.sky.forEach((s, i) => grd.addColorStop(i / 2, s)); g.fillStyle = grd; g.fillRect(0, 0, W, H);
    if (night) for (let i = 0; i < 160; i++) put(rnd() < .3 ? '#8f93c9' : '#4b4d86', rnd() * W, rnd() * H * .5);
    // clouds: stacked flat runs, lit from above
    for (let i = 0; i < (night ? 16 : 34); i++) {
      const cx = rnd() * W, cy = 22 + rnd() * 78, len = 30 + rnd() * 90, rows = 4 + rnd() * 7;
      for (let r = 0; r < rows; r++) {
        const k = r / rows, w = len * (.35 + .65 * Math.sin((k * .75 + .2) * Math.PI)), col = M.cloud[k < .4 ? 0 : k < .75 ? 1 : 2];
        for (const o of [-W, 0, W]) put(col, cx - w / 2 + Math.sin(r * 2.1 + i) * 7 + o, cy + r * 2, w, 2);
      }
    }
    // ridgelines
    M.hills.forEach((col, k) => {
      const base = H * .80 - 16 + k * 9, amp = night ? 3 : 13 - k * 3;
      for (let x = 0; x < W; x += 1) {
        const a = x / W * Math.PI * 2, y = base - amp * (Math.sin(a * (3 + k) + k * 2) + .5 * Math.sin(a * (8 + k * 3) + k)) - (night ? 0 : (h1(x * 1.7 + k * 91) * 4));
        put(col, x, y, 1, H);
      }
    });
    if (night) { // skyline
      for (let i = 0; i < 90; i++) {
        const w = 8 + rnd() * 16 | 0, h = 14 + rnd() * rnd() * 72 | 0, x = rnd() * W | 0, y = H * .80 - h | 0, body = ['#1a1c44', '#15173a', '#22245a'][i % 3], lit = ['#ffd98a', '#9fd4ff', '#ffb36b', '#c9b8ff'][i % 4];
        put(body, x, y, w, h + 12);
        for (let yy = y + 2; yy < y + h; yy += 3) for (let xx = x + 1; xx < x + w - 1; xx += 2) if (rnd() < .4) put(lit, xx, yy);
      }
      // the three towers with the long deck across the top
      const x0 = 540, y0 = H * .80 - 66;
      for (let t = 0; t < 3; t++) { put('#2a2c66', x0 + t * 26, y0, 15, 70); for (let yy = 3; yy < 64; yy += 3) for (let xx = 1; xx < 14; xx += 2) if (rnd() < .62) put('#ffe3a4', x0 + t * 26 + xx, y0 + yy); }
      put('#c9d4ff', x0 - 7, y0 - 5, 84, 3); put('#5b5fa8', x0 - 4, y0 - 2, 76, 2);
    }
    const t = tex(c); t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    return t;
  }
  const h1 = x => { const s = Math.sin(x * 127.1) * 43758.5; return s - Math.floor(s); };

  // Four trees side by side, built from leaf dabs shaded by where the light would fall.
  function treeTexture(M) {
    const w = 56, h = 96, [c, g] = cv(w * 4, h);
    for (let v = 0; v < 4; v++) {
      const ox = v * w + w / 2; g.fillStyle = '#2b211a'; g.fillRect(ox - 2, h - 18, 4, 18);
      const n = M.pine ? 900 : 1100;
      for (let i = 0; i < n; i++) {
        let x, y, k;
        if (M.pine) {
          const t = Math.pow(rnd(), .62), tier = (t * 8.2 + v * .3) % 1, half = (3 + t * 19) * (.55 + .45 * tier);
          x = (rnd() * 2 - 1) * half; y = 2 + t * (h - 12); k = .62 - tier * .62 - x / half * .28 + (rnd() - .5) * .42;
          if (tier > .84) k -= .3;
        } else {
          const lobe = i % 7, a = lobe * 2.4 + v, r = 12 + (lobe * 5 + v * 3) % 6, lx = Math.cos(a) * 12, ly = 34 + Math.sin(a) * 15 + (lobe % 3) * 4, q = rnd() * 6.283, d = Math.sqrt(rnd()) * r;
          x = lx + Math.cos(q) * d; y = ly + Math.sin(q) * d * .9; k = .5 - (y - ly) / r * .5 - (x - lx) / r * .28 + (rnd() - .5) * .35 - (y - 34) / 90;
        }
        g.fillStyle = M.tree[Math.max(0, Math.min(3, Math.floor(k * 4)))];
        g.fillRect(Math.round(ox + x), Math.round(y), 2 + (rnd() < .4), 1 + (rnd() < .5));
      }
    }
    return tex(c);
  }

  function boardTexture(night) {
    const names = ['PIT WALL', 'APEX', 'SECTOR 2', 'BOX BOX', 'FULL PUSH', 'LIGHTS OUT'], cols = ['#d8202a', '#f2f0ea', '#1747b8', '#f7c81e', '#14161a', '#0d7a55'], [c, g] = cv(6 * 128, 24);
    names.forEach((n, i) => {
      g.fillStyle = cols[i]; g.fillRect(i * 128, 0, 128, 24); g.fillStyle = i === 1 || i === 3 ? '#14161a' : '#f6f4ee';
      g.font = 'italic 900 20px "Barlow Condensed", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, i * 128 + 64, 13);
    });
    return tex(c, false);
  }

  function build(name, renderer) {
    const M = MOODS[name], night = name === 'singapore', scene = new THREE.Scene(); seed = 11;
    scene.fog = new THREE.Fog(M.fog, 40, M.fogFar);
    const inst = (geo, mat, list, sprite) => {
      const m = new THREE.InstancedMesh(geo, patch(mat, { sprite }), list.length), o = new THREE.Object3D();
      list.forEach((p, i) => { o.position.set(p[0], p[1], p[2]); o.scale.set(p[3] || 1, p[4] || 1, 1); o.rotation.y = sprite ? 0 : p[5] || 0; o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
      m.frustumCulled = false; scene.add(m); return m;
    };
    const lam = o => new THREE.MeshLambertMaterial(o), run = (step, f) => { const l = []; for (let z = 0; z < LOOP; z += step) for (const s of [1, -1]) l.push(f(z, s)); return l; };

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 560, 60, 280), roadMaterial(M)); ground.rotation.x = -Math.PI / 2; ground.position.z = 200; ground.receiveShadow = true; ground.frustumCulled = false; scene.add(ground);
    const sky = new THREE.Mesh(new THREE.CylinderGeometry(600, 600, 420, 48, 1, true), patch(new THREE.MeshBasicMaterial({ map: skyTexture(M, night), side: THREE.BackSide, fog: false })));
    sky.material.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;'); }; sky.material.customProgramCacheKey = () => 'sky';
    sky.position.y = 126; sky.frustumCulled = false; sky.rotation.y = Math.PI; scene.add(sky);
    const lid = new THREE.Mesh(new THREE.CircleGeometry(620, 32), new THREE.MeshBasicMaterial({ color: M.sky[0], side: THREE.DoubleSide, fog: false }));
    lid.material.onBeforeCompile = sky.material.onBeforeCompile; lid.material.customProgramCacheKey = () => 'lid'; lid.rotation.x = Math.PI / 2; lid.position.y = 335; lid.frustumCulled = false; scene.add(lid);

    // barriers and boards
    const W = M.wall;
    if (night) {
      inst(new THREE.BoxGeometry(.4, 1.05, 5.96), lam({ color: '#8f93a8' }), run(6, (z, s) => [s * W, .52, z]));
      inst(new THREE.BoxGeometry(.05, .10, 6), lam({ color: '#d8202a' }), run(6, (z, s) => [s * (W - .21), .95, z]));
      inst(new THREE.BoxGeometry(.08, 3.2, .08), lam({ color: '#8a8fa6' }), run(6, (z, s) => [s * (W + .1), 2.5, z]));
      inst(new THREE.BoxGeometry(.03, .03, 6), lam({ color: '#777c96' }), [1.6, 2.2, 2.8, 3.4, 4].flatMap(y => run(6, (z, s) => [s * (W + .1), y, z])));
      // floodlight arms reaching over the track
      inst(new THREE.BoxGeometry(.28, 11, .28), lam({ color: '#5d6282' }), run(30, (z, s) => [s * (W + 1.3), 5.5, z]));
      inst(new THREE.BoxGeometry(3.4, .22, .22), lam({ color: '#5d6282' }), run(30, (z, s) => [s * (W - .2), 10.9, z]));
      inst(new THREE.BoxGeometry(2.6, .34, .9), new THREE.MeshBasicMaterial({ color: '#ffffff' }), run(30, (z, s) => [s * (W - .8), 10.6, z]));
    } else {
      for (const y of [.42, .74, 1.06]) inst(new THREE.BoxGeometry(.10, .24, 6), lam({ color: '#c4cacf' }), run(6, (z, s) => [s * W, y, z]));
      inst(new THREE.BoxGeometry(.12, 1.25, .12), lam({ color: '#80868c' }), run(6, (z, s) => [s * (W + .12), .62, z]));
      inst(new THREE.BoxGeometry(.06, 3.4, .06), lam({ color: '#8d949a' }), run(6, (z, s) => [s * (W + 1.2), 1.7, z]));
      inst(new THREE.BoxGeometry(.03, .025, 6), lam({ color: '#9aa1a6' }), [1.5, 2.1, 2.7, 3.3].flatMap(y => run(6, (z, s) => [s * (W + 1.2), y, z])));
    }
    const boards = boardTexture(night);
    for (let k = 0; k < 6; k++) {
      const g = new THREE.PlaneGeometry(5.6, .95), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setX(i, (uv.getX(i) + k) / 6);
      const l = []; for (let z = k * 6; z < LOOP; z += 36) for (const s of [1, -1]) if ((Math.floor(z / 72) + (s > 0 ? 0 : 1)) % 2 === 0) l.push([s * (W - .24), .72, z, 1, 1, -s * Math.PI / 2]);
      inst(g, night ? new THREE.MeshBasicMaterial({ map: boards }) : lam({ map: boards }), l);
    }

    // trees
    const q = new THREE.PlaneGeometry(1, 1); q.translate(0, .5, 0);
    const list = []; for (let i = 0; i < M.trees; i++) { const s = i % 2 ? 1 : -1, d = W + 4 + rnd() * rnd() * 34, hgt = (M.pine ? 13 : 10) + rnd() * 6; list.push([s * d, 0, rnd() * LOOP, hgt * .58, hgt]); }
    list.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
    q.setAttribute('aVar', new THREE.InstancedBufferAttribute(new Float32Array(list.map(() => Math.floor(rnd() * 4))), 1));
    inst(q, new THREE.MeshBasicMaterial({ map: treeTexture(M), alphaTest: .5, side: THREE.DoubleSide, color: night ? '#9aa4d8' : '#ffffff' }), list, true);

    // start gantry with the circuit's name
    const [gc, gg] = cv(512, 40); gg.fillStyle = '#14161a'; gg.fillRect(0, 0, 512, 40); gg.fillStyle = '#d8202a'; gg.fillRect(0, 34, 512, 6);
    gg.fillStyle = '#f6f4ee'; gg.font = 'italic 900 30px "Barlow Condensed", Arial'; gg.textAlign = 'center'; gg.textBaseline = 'middle'; gg.fillText(M.label, 256, 18);
    inst(new THREE.BoxGeometry(2 * W + 2, 1.7, .6), lam({ color: '#2a2d34' }), [[0, 7.2, 210]]);
    inst(new THREE.PlaneGeometry(2 * W, 1.6), new THREE.MeshBasicMaterial({ map: tex(gc, false) }), [[0, 7.2, 209.65, 1, 1, Math.PI]]);
    inst(new THREE.BoxGeometry(.5, 7, .5), lam({ color: '#2a2d34' }), [[W + .6, 3.5, 210], [-W - .6, 3.5, 210]]);

    // light
    const sun = new THREE.DirectionalLight(M.sun[0], M.sun[1]); sun.position.set(...M.sun[2]).multiplyScalar(1.6); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 30 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .012; sun.shadow.radius = 2;
    scene.add(sun, new THREE.HemisphereLight(...M.hemi));
    if (night) { const r = new THREE.DirectionalLight('#8fb0ff', 1.1); r.position.set(-5, 5, -4); scene.add(r); }

    // what the paint reflects
    const es = new THREE.Scene(), [ec, eg] = cv(16, 128), gr = eg.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, M.env[0]); gr.addColorStop(.47, M.env[1]); gr.addColorStop(.5, M.env[2]); gr.addColorStop(1, M.env[2]); eg.fillStyle = gr; eg.fillRect(0, 0, 16, 128);
    es.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 24), new THREE.MeshBasicMaterial({ map: tex(ec, false), side: THREE.BackSide })));
    for (let i = 0; i < M.panels; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(night ? 3 : 7, night ? .9 : 1.6), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(night ? 14 : 2.6), side: THREE.DoubleSide }));
      p.position.set((i % 2 ? 1 : -1) * (night ? 5 : 8), 7 + (i % 3), (i - M.panels / 2) * (night ? 2.6 : 6)); p.lookAt(0, 0, 0); es.add(p);
    }
    const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(es, .01).texture; pm.dispose();
    scene.environment = env;
    return { scene, mood: M };
  }
  return { MOODS, build, uni };
})();
