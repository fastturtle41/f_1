{
  const $ = id => document.getElementById(id), stage = $('stage'), wrap = $('frame');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const state = { team: 0, driver: 0, view: 'show', track: 'spa', style: 'pick', yaw: .66, pitch: .105, speed: 0, scroll: 0, aero: 0 };
  const worlds = {}; let renderer, car, world, dragging = null, idle = 0, last = 0, w = 0, h = 0, visible = true, t = 0;
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 1300);

  // ---------- controls ----------
  const VIEWS = [['show', 'Showroom'], ['chase', 'Chase'], ['onboard', 'Onboard']], TRACKS = [['spa', 'Spa'], ['monza', 'Monza'], ['singapore', 'Singapore']], PIX = [['chunky', 'Too pixel'], ['pick', 'My pick'], ['real', 'Too real']];
  const group = (id, list, key) => {
    $(id).innerHTML = list.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join('');
    $(id).onclick = e => { const b = e.target.closest('button'); if (b) set({ [key]: b.dataset.v }); };
  };
  group('views', VIEWS, 'view'); group('tracks', TRACKS, 'track'); group('pix', PIX, 'style');
  $('teams').innerHTML = TEAMS.map((x, i) => `<button type="button" data-v="${i}" title="${x.name}" aria-label="${x.name}"><i style="background:linear-gradient(135deg,${x.swatch[0]} 0 58%,${x.swatch[1]} 58%)"></i></button>`).join('');
  $('teams').onclick = e => { const b = e.target.closest('button'); if (b) set({ team: +b.dataset.v, driver: 0 }); };
  $('drivers').onclick = e => { const b = e.target.closest('button'); if (b) set({ driver: +b.dataset.v }); };

  function set(change) {
    const before = { ...state }; Object.assign(state, change);
    const T = TEAMS[state.team];
    for (const [id, key] of [['views', 'view'], ['tracks', 'track'], ['pix', 'style'], ['teams', 'team']]) for (const b of $(id).children) b.setAttribute('aria-pressed', b.dataset.v === String(state[key]));
    $('team').textContent = T.name;
    $('drivers').innerHTML = T.drivers.map(([n, k], i) => `<button type="button" data-v="${i}" aria-pressed="${i === state.driver}"><b>${k}</b> ${n}</button>`).join('');
    $('hud').hidden = state.view === 'show'; $('hint').hidden = state.view !== 'show';
    if (!renderer) return;
    if (!world || before.track !== state.track) { world = worlds[state.track] ||= World.build(state.track, renderer); car && world.scene.add(car); }
    if (!car || before.team !== state.team || before.driver !== state.driver) { swap(); if (before.team !== state.team || !shots) compare(); }
    else if (before.track !== state.track) compare();
    if (before.view === 'show' && state.view !== 'show') state.speed = 78;
    if (still) { state.speed = state.view === 'show' ? 0 : 40; }
    size();
  }
  function swap() {
    if (car) { car.parent.remove(car); car.userData.dispose(); }
    car = Car.build(TEAMS[state.team], { driver: state.driver }); world.scene.add(car);
  }

  // ---------- framing ----------
  function size() {
    const r = wrap.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, W = Math.round(r.width * dpr), H = Math.round(r.height * dpr), lines = Look.STYLES[state.style].lines;
    // one art pixel covers a whole number of screen pixels
    const k = Math.max(1, Math.round(Math.min(H / lines, W / (lines * 1.35))));
    w = Math.ceil(W / k); h = Math.ceil(H / k);
    if (w * h > 1.6e6) { const f = Math.sqrt(1.6e6 / (w * h)); w = Math.floor(w * f); h = Math.floor(h * f); stage.style.width = stage.style.height = '100%'; }
    else { stage.style.width = w * k / dpr + 'px'; stage.style.height = h * k / dpr + 'px'; }
    stage.style.imageRendering = state.style === 'real' ? 'auto' : 'pixelated';
  }
  function frame(view, aspect, yaw, pitch, out = camera) {
    const fit = (vf, need) => { const hv = Math.tan(vf * Math.PI / 360), k = need / aspect; return Math.atan(Math.max(hv, k)) * 360 / Math.PI; };
    if (view === 'show') {
      const d = 9.2, y = .5 + Math.sin(pitch) * d, r = Math.cos(pitch) * d;
      out.position.set(Math.sin(yaw) * r, Math.max(.25, y), Math.cos(yaw) * r + .1); out.fov = fit(20.5 + Math.max(0, pitch - .12) * 12, .315); out.up.set(0, 1, 0); out.lookAt(0, .60 - pitch * .4, .18);
    } else if (view === 'chase') {
      const j = Math.sin(t * 31) * .004 + Math.sin(t * 47) * .003;
      out.position.set(state.lean * -.5, 1.62 + j, -5.35); out.fov = fit(50, .60); out.up.set(state.lean * -.03, 1, 0); out.lookAt(state.lean * 1.4, .92 + j, 6);
    } else {
      const j = Math.sin(t * 39) * .003;
      out.position.set(.0, 1.17 + j, -.62); out.fov = fit(62, .8); out.up.set(state.lean * -.05, 1, 0); out.lookAt(state.lean * .9, .62 + j, 5);
    }
  }
  state.lean = 0;

  // ---------- stills ----------
  let shots = 0;
  const cam2 = new THREE.PerspectiveCamera(30, 1, .1, 1300);
  function pose(on) { World.uni.uGrid.value = on ? 1 : state.view === 'show' ? 1 : 0; if (on) { World.uni.uScroll.value = 0; World.uni.uCurve.value = World.uni.uHill.value = World.uni.uBlur.value = 0; car.userData.aero(0); car.userData.steer(.0); } }
  // Size a still so each art pixel is a whole number of screen pixels.
  function fitArt(c, want) {
    const dpr = window.devicePixelRatio || 1, full = Math.min(1200, c.parentNode.clientWidth * dpr), k = Math.max(1, Math.round(full / want)), W = Math.floor(full / k);
    c.style.width = W * k / dpr + 'px'; return W;
  }
  function compare() {
    shots = 1; pose(true);
    for (const [key] of PIX) {
      const c = $('cmp-' + key), W = fitArt(c, key === 'chunky' ? 86 : key === 'pick' ? 250 : 9999), H = Math.round(W * 3 / 4);
      frame('show', W / H, .62, .15, cam2); cam2.fov *= .86; cam2.lookAt(.35, .45, .75); Look.draw(c, world.scene, cam2, W, H, key, world.mood); c.style.imageRendering = key === 'real' ? 'auto' : 'pixelated';
    }
  }
  function grid() {
    $('cars').insertAdjacentHTML('beforeend', TEAMS.map((x, i) => `<button type="button" data-v="${i}"><canvas width="300" height="112" role="img" aria-label="${x.name} car"></canvas><strong>${x.name}</strong><span>${x.drivers.map(([n, k]) => `<span><b>${k}</b> ${n}</span>`).join('')}</span></button>`).join(''));
    $('cars').onclick = e => { const b = e.target.closest('button'); if (b) { set({ team: +b.dataset.v, driver: 0, view: 'show' }); wrap.scrollIntoView({ behavior: still ? 'auto' : 'smooth' }); } };
    // a plain studio, so the liveries can be compared
    const st = new THREE.Scene(), src = worlds.spa.scene; st.environment = src.environment; st.background = null;
    const sun = new THREE.DirectionalLight('#fff6e6', 2.4); sun.position.set(6, 9, 5); st.add(sun, new THREE.HemisphereLight('#dfe8f0', '#5a5a58', 1.4));
    let i = 0;
    const next = () => {
      if (i >= TEAMS.length) { document.body.dataset.ready = 1; return; }
      const one = Car.build(TEAMS[i]), c = $('cars').children[i + 1].firstChild, W = fitArt(c, 270), H = Math.round(W * .374); st.add(one);
      cam2.position.set(13, 3.1, 3.4); cam2.up.set(0, 1, 0); cam2.fov = 8.9; cam2.lookAt(0, .46, .20);
      Look.draw(c, st, cam2, W, H, 'pick', { ...World.MOODS.spa, exposure: .86 }); knock(c);
      st.remove(one); one.userData.dispose(); i++; setTimeout(next, 30);
    };
    next();
  }
  // Clear the empty backdrop so each car sits on the page's own colour.
  function knock(c) {
    const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height), W = c.width, H = c.height, q = [], seen = new Uint8Array(W * H);
    for (let x = 0; x < W; x++) q.push(x, x + (H - 1) * W); for (let y = 0; y < H; y++) q.push(y * W, y * W + W - 1);
    while (q.length) { const p = q.pop(); if (seen[p]) continue; const k = p * 4; if (d.data[k] + d.data[k + 1] + d.data[k + 2] > 6) continue; seen[p] = 1; d.data[k + 3] = 0; const x = p % W; if (x) q.push(p - 1); if (x < W - 1) q.push(p + 1); if (p >= W) q.push(p - W); if (p < W * (H - 1)) q.push(p + W); }
    g.putImageData(d, 0, 0);
  }

  // ---------- running ----------
  let slow = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    const raw = (now - last) / 1000 || 0, dt = Math.min(.05, raw); last = now;
    if (!visible || !car) return;
    // ease off on slower machines: fewer samples per pixel, same picture size
    slow = raw > .030 && raw < .5 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 45 && !state.hold) { Look.STYLES.pick.ss = Look.STYLES.real.ss = Math.max(1, Look.STYLES.pick.ss - 1); slow = 0; }
    const drive = state.view !== 'show';
    if (!still) t += dt;
    const lap = t % 26, corner = lap > 9 && lap < 15, target = drive ? (corner ? 47 : 88) : 0; // m/s
    if (!still) state.speed = drive ? state.speed + (target - state.speed) * dt * (corner ? 1.5 : .42) : 0;
    if (!still) state.scroll += state.speed * dt;
    const bendTo = drive ? (corner ? .0026 : .00035 * Math.sin(t * .3)) : 0;
    World.uni.uCurve.value += (bendTo - World.uni.uCurve.value) * Math.min(1, dt * 1.6); if (!drive) World.uni.uCurve.value = 0;
    World.uni.uHill.value = drive && state.track === 'spa' ? .00022 * (1 + Math.sin(t * .23)) : 0;
    World.uni.uScroll.value = drive ? state.scroll : 0; World.uni.uBlur.value = drive ? Math.min(1, state.speed / 80) : 0; World.uni.uGrid.value = drive ? 0 : 1;
    state.lean = World.uni.uCurve.value / .0026;
    car.userData.steer(state.lean * .11 + (drive ? 0 : 0)); car.rotation.set(0, state.lean * .035, state.lean * .010); car.position.y = drive && !still ? Math.sin(t * 43) * .003 : 0;
    if (!still) car.userData.spin(state.speed * dt / .354);
    const straight = drive && !corner && state.speed > 62; state.aero += ((straight ? 1 : 0) - state.aero) * Math.min(1, dt * 7); car.userData.aero(state.aero);
    car.userData.lamp(!drive || !straight || Math.floor(t * 6) % 2);
    if (!drive && !still && !dragging && now - idle > 2500) state.yaw += dt * .10;
    frame(state.view, w / h, state.yaw, state.pitch);
    Look.draw(stage, world.scene, camera, w, h, state.style, world.mood);
    if (drive) hud(straight);
  }
  function hud(straight) {
    const kmh = Math.round(state.speed * 3.6), gear = Math.max(1, Math.min(8, Math.ceil(kmh / 41))), rev = (kmh / 41) % 1 || 1;
    $('kmh').textContent = kmh; $('gear').textContent = gear; $('aero').textContent = straight ? 'Straight mode' : 'Corner mode'; $('aero').className = straight ? 'on' : '';
    const n = gear === 8 ? 9 : Math.round(rev * 12); [...$('revs').children].forEach((e, i) => { e.className = i < n ? 'on' : ''; });
    $('ers').style.width = Math.round(58 + 30 * Math.sin(t * .24)) + '%';
    const T = TEAMS[state.team], code = n => n.split(' ').pop().normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(), me = T.drivers[state.driver][0];
    const rows = [['Oscar Piastri', '#ff8000', 'Leader'], ['Charles Leclerc', '#d3121f', '+1.204'], [me, /^#[ef]/.test(T.swatch[0]) && T.id !== 'mclaren' ? T.swatch[1] : T.swatch[0], '+2.918'], ['George Russell', '#c3c9cf', '+3.655']].filter((r, i) => i === 2 || r[0] !== me);
    const html = rows.map(([n, c, g], i) => `<li${n === me ? ' class="me"' : ''}><b>${i + 1}</b><i style="background:${c}"></i>${code(n)}<span>${g}</span></li>`).join('');
    if ($('tower').dataset.h !== html) { $('tower').innerHTML = html; $('tower').dataset.h = html; }
  }

  // drag to turn
  stage.onpointerdown = e => { if (state.view !== 'show') return; dragging = [e.clientX, e.clientY]; stage.setPointerCapture(e.pointerId); };
  stage.onpointermove = e => { if (!dragging) return; state.yaw -= (e.clientX - dragging[0]) * .008; state.pitch = Math.max(-.01, Math.min(1.35, state.pitch + (e.clientY - dragging[1]) * .005)); dragging = [e.clientX, e.clientY]; };
  stage.onpointerup = stage.onpointercancel = () => { dragging = null; idle = performance.now(); };
  stage.onkeydown = e => { const k = { ArrowLeft: [.12, 0], ArrowRight: [-.12, 0], ArrowUp: [0, .06], ArrowDown: [0, -.06] }[e.key]; if (k && state.view === 'show') { state.yaw += k[0]; state.pitch = Math.max(-.01, Math.min(1.35, state.pitch + k[1])); idle = performance.now(); e.preventDefault(); } };

  $('revs').innerHTML = '<i></i>'.repeat(12);
  const start = async () => {
    set({});
    await Promise.race([Promise.all([document.fonts.load('italic 900 40px "Barlow Condensed"'), document.fonts.load('900 40px "Barlow Condensed"')]), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
    try { renderer = Look.init(); } catch (e) { $('fail').hidden = false; $('hint').hidden = true; return; }
    set({});
    const ro = new ResizeObserver(size); ro.observe(wrap);
    const io = new IntersectionObserver(e => { visible = e[0].isIntersecting; }); io.observe(wrap);
    requestAnimationFrame(tick); setTimeout(grid, 400);
  };
  window.demo = { state, set };
  start();
}
