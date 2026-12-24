// Ties it together: garage menu, the race loop, cameras, HUD, saved best laps.
{
  const $ = id => document.getElementById(id), stage = $('stage'), frameEl = $('frame'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const fmt = t => { if (t === null || t === undefined || !isFinite(t)) return '–:––.–––'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(3).padStart(6, '0')}`; };
  const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem('pixelgp.' + k)); return v ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('pixelgp.' + k, JSON.stringify(v)); } catch (e) { /* private window or full: play on without saving */ } } };

  const loadBest = id => { const b = store.get('best.' + id, null); return b && typeof b === 'object' && b.time > 0 && Array.isArray(b.path) && Array.isArray(b.split) ? b : null; };

  // ---------- choices ----------
  const TRACKS = ['monza', 'spa', 'singapore'], TYRE = ['soft', 'medium', 'hard'], CAMS = ['chase', 'far', 'onboard', 'cockpit'];
  const pick = (vals, names) => vals.map((v, i) => [v, names[i]]);
  const ROWS = [
    { key: 'mode', label: 'Mode', opts: pick(['alone', 'race'], ['Alone', 'Race']), hint: { alone: 'You against the clock, chasing the ghost of your best lap.', race: '22 cars, five red lights, tyres that wear.' } },
    { key: 'track', label: 'Track', opts: pick(TRACKS, ['Monza', 'Spa', 'Singapore']), hint: { monza: 'Long straights, hard braking, late sun.', spa: 'Hills and fast corners in the forest.', singapore: 'A night race between concrete walls.' } },
    { key: 'team', label: 'Team', opts: TEAMS.map((t, i) => [i, t.name]) },
    { key: 'driver', label: 'Driver', opts: () => TEAMS[set.team].drivers.map(([n, k], i) => [i, `${n} ${k}`]) },
    { key: 'tyre', label: 'Tyres', opts: pick(TYRE, ['Soft', 'Medium', 'Hard']), hint: { soft: 'Fastest, wears out first.', medium: 'A bit slower, lasts longer.', hard: 'Slowest, lasts longest.' } },
    { key: 'laps', label: 'Laps', opts: pick([3, 5, 10, 20], ['3', '5', '10', '20']), race: true, hint: v => v >= 5 ? 'One stop needed, for a different type of tyre.' : 'A sprint. No stop needed.' },
    { key: 'level', label: 'Rivals', opts: Object.entries(Rivals.LEVELS).map(([k, l]) => [k, l.label]), race: true, hint: 'How fast the other 21 drivers are.' },
    { key: 'grid', label: 'You start', opts: pick([1, 5, 10, 16, 22], ['1st', '5th', '10th', '16th', 'Last']), race: true },
    { key: 'assist', label: 'Helpers', opts: pick(['easy', 'normal', 'pro'], ['Easy', 'Normal', 'Off']), hint: { easy: 'Helps with braking, slides, gears and wings.', normal: 'Automatic gears and wings, light traction help. You brake.', pro: 'No help. You change gear and open the wings. The car can spin.' } },
    { key: 'feel', label: 'Steering', opts: pick(['calm', 'normal', 'quick'], ['Calm', 'Normal', 'Quick']), hint: { calm: 'Slow hands on the wheel. Forgiving.', normal: 'Turns in the way a real driver does.', quick: 'Reacts at once. Easy to overdo.' } },
    { key: 'line', label: 'Driving line', opts: pick([0, 1, 2], ['Off', 'Corners', 'Full']), hint: 'Green: keep going. Yellow: ease off. Red: brake.' },
    { key: 'cam', label: 'Camera', opts: pick(CAMS, ['Chase', 'Far chase', 'Onboard', 'Cockpit']), hint: 'You can also change it while driving.' },
    { key: 'volume', label: 'Sound', opts: pick([0, .25, .45, .7, 1], ['Off', 'Low', 'Medium', 'Loud', 'Full']) },
    { key: 'rumble', label: 'Rumble', opts: pick([true, false], ['On', 'Off']), hint: 'Controller shakes on kerbs, wheel locks and hits.' },
  ];
  const DEFAULT = { mode: 'alone', track: 'monza', team: 0, driver: 0, tyre: 'soft', laps: 5, level: 'amateur', grid: 10, assist: 'normal', feel: 'normal', line: 1, cam: 'chase', volume: .7, rumble: true };
  const set = { ...DEFAULT }, saved = store.get('settings', {});
  for (const r of ROWS) { const o = r.key === 'driver' ? [[0], [1]] : typeof r.opts === 'function' ? r.opts() : r.opts; if (saved && o.some(([v]) => v === saved[r.key])) set[r.key] = saved[r.key]; } // only values that still exist

  // ---------- state ----------
  let renderer, world, track, session, me, others = [], ghost, fx, state = 'loading', focus = 0, last = 0, w = 0, h = 0, still0 = 0, orbit = .72, t = 0, menuCar, edges = {}, slow = 0, pauseAt = 0, viewCar = null, camH = 0, camY = null, shake = 0, recorded = null, deltaNow = null, resultsAt = 0, listFocus = 0, sway = 0, dragging = false;
  const input = new Input({ target: window }), sound = new Sound(), clock = new Session.Clock(), camera = new THREE.PerspectiveCamera(50, 1, .08, 5200), tracks = {};
  const getTrack = id => tracks[id] ||= new Track(TRACK_DATA[id]);
  window.game = { set, get state() { return state; }, get session() { return session; }, get world() { return world; }, input, go: () => start(), change, Look, camera, get fps() { return slow; } };

  function size() {
    const r = frameEl.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, W = Math.round(r.width * dpr), H = Math.round(r.height * dpr); if (!W || !H) return;
    const lines = Look.STYLES.pick.lines, k = Math.max(1, Math.round(Math.min(H / lines, W / (lines * 1.35)))); w = Math.ceil(W / k); h = Math.ceil(H / k);
    stage.style.width = w * k / dpr + 'px'; stage.style.height = h * k / dpr + 'px';
  }
  const later = f => new Promise(ok => requestAnimationFrame(() => setTimeout(() => ok(f()), 0))); // let the page paint first

  async function loadWorld(id) {
    $('loading').hidden = false; $('loading').textContent = `Building ${Track.INFO[id].name}…`;
    await later(() => {
      if (world) { fx && fx.dispose(); fx = null; if (menuCar) menuCar.root.parent.remove(menuCar.root); world.dispose(); }
      track = getTrack(id); world = new Scenery.World(track, renderer); fx = new Effects(world.scene); if (menuCar) world.scene.add(menuCar.root); drawMap();
    });
    $('loading').hidden = true;
  }

  // ---------- garage ----------
  const options = r => typeof r.opts === 'function' ? r.opts() : r.opts, rows = () => ROWS.filter(r => !r.race || set.mode === 'race');
  function renderMenu() {
    const list = rows(); focus = clamp(focus, 0, list.length);
    $('rows').innerHTML = list.map((r, i) => { const o = options(r), v = o.find(([x]) => x === set[r.key]) || o[0]; return `<div class="row${i === focus ? ' on' : ''}" data-i="${i}"><span>${r.label}</span><button type="button" data-d="-1" aria-label="${r.label}: previous">◀</button><b${r.key === 'tyre' ? ` class="t-${v[0]}"` : ''}>${esc(v[1])}</b><button type="button" data-d="1" aria-label="${r.label}: next">▶</button></div>`; }).join('');
    $('start').className = focus === list.length ? 'on' : ''; $('start').textContent = set.mode === 'race' ? 'Start race' : 'Start driving';
    const r = list[focus], hint = r && (typeof r.hint === 'function' ? r.hint(set[r.key]) : typeof r.hint === 'object' ? r.hint[set[r.key]] : r.hint); $('tip').textContent = hint || (r ? '' : 'Press A, Enter or tap to go.');
    const T = TEAMS[set.team], [n, k] = T.drivers[set.driver], best = loadBest(set.track), info = Track.INFO[set.track];
    $('who').innerHTML = `<b>${k}</b><div><strong>${esc(n)}</strong><span>${esc(T.name)}</span></div>`; $('where').innerHTML = `<strong>${esc(info.full)}</strong><span>${(TRACK_DATA[set.track].length / 1000).toFixed(3)} km · Your best ${best && best.time ? fmt(best.time) : 'not set yet'}</span>`;
    const on = $('rows').children[focus]; if (on) on.scrollIntoView({ block: 'nearest' });
  }
  let trackTimer = 0;
  function change(key, value) {
    const before = { ...set }; set[key] = value; if (key === 'team' && before.team !== value) set.driver = 0; store.set('settings', set);
    if (key === 'team' || key === 'driver') { clearTimeout(change.t); change.t = setTimeout(dressCar, 60); }
    if (key === 'tyre' && menuCar) menuCar.setTyre(set.tyre);
    if (key === 'track' && before.track !== value && state === 'menu') { clearTimeout(trackTimer); trackTimer = setTimeout(async () => { if (state !== 'menu') return; if (track.id !== set.track) await loadWorld(set.track); }, 260); }
    if (key === 'volume') { sound.volume = set.volume; sound.level(); } if (key === 'rumble') input.rumbleOn = set.rumble; if (key === 'feel') input.feel = set.feel; renderMenu();
  }
  function step(row, d) { const o = options(row), i = o.findIndex(([v]) => v === set[row.key]); change(row.key, o[(i + d + o.length) % o.length][0]); sound.beep(d > 0 ? 620 : 520, .05, .06); }
  function dressCar() { if (menuCar) menuCar.dispose(); menuCar = new CarModel.CarView(TEAMS[set.team], set.driver, { player: true }); menuCar.setTyre(set.tyre); world.scene.add(menuCar.root); }

  // ---------- starting and stopping ----------
  async function start() {
    if (state === 'loading') return; sound.wake(); sound.volume = set.volume; sound.level(); input.rumbleOn = set.rumble; input.feel = set.feel; state = 'loading'; clearTimeout(trackTimer);
    if (track.id !== set.track) await loadWorld(set.track); $('loading').hidden = false; $('loading').textContent = set.mode === 'race' ? 'Lining up the grid…' : 'Warming the tyres…';
    clearRace();
    await later(() => {
      session = new Session(track, TEAMS, { mode: set.mode, team: set.team, driver: set.driver, tyre: set.tyre, laps: set.mode === 'race' ? set.laps : 1e9, level: set.level, grid: set.grid, assist: set.assist, seed: Math.floor(Math.random() * 1e6) });
      me = menuCar; me.setTyre(set.tyre); session.help = track.profile(Vehicle.limits(track, { tyre: 'medium', grip: .86 }));
      camH = session.player.h; camY = null; recorded = null; deltaNow = null;
    });
    for (const e of session.cars) if (!e.isPlayer) { if (others.length % 4 === 0) await later(() => {}); const v = new CarModel.CarView(TEAMS[e.team], e.driver); v.setTyre(e.tyre); world.scene.add(v.root); others.push({ e, v }); }
    const best = loadBest(track.id);
    if (set.mode === 'alone' && best && best.path.length > 40) { ghost = { v: new CarModel.CarView(TEAMS[best.team] || TEAMS[0], best.driver === 1 ? 1 : 0, { ghost: true }), best }; world.scene.add(ghost.v.root); ghost.v.root.visible = false; }
    session.best = best; input.clear(); input.lost = false; clock.left = 0; edges = {}; $('loading').hidden = true; show('drive'); $('msg').textContent = ''; $('tower').innerHTML = ''; hudCache.clear(); world.setLights(0); sound.live(true);
    if (set.mode === 'alone') say('Flying lap: the clock starts at the line');
  }
  function clearRace() { for (const o of others) o.v.dispose(); others = []; if (ghost) { ghost.v.dispose(); ghost = null; } session = null; }
  function show(s) {
    if (s === 'drive' && document.activeElement) document.activeElement.blur(); // so Space means boost, not the last button
    state = s; for (const [id, on] of [['menu', s === 'menu'], ['hud', s === 'drive' || s === 'pause' || s === 'results'], ['paused', s === 'pause'], ['results', s === 'results'], ['touch', s === 'drive' && input.touch.on]]) $(id).hidden = !on;
    $('tpit').hidden = set.mode !== 'race'; document.body.dataset.state = s; listFocus = 0; focusList(); size();
  }
  function pause(why) { if (state !== 'drive') return; show('pause'); $('why').textContent = why || ''; sound.live(false); input.clear(); }
  function resume() { input.clear(); input.lost = false; clock.left = 0; show('drive'); sound.live(true); }
  function garage() { sound.live(false); clearRace(); show('menu'); renderMenu(); }
  // the colour that stands for a team on lists and the map; white cars use their second colour
  const teamColor = i => ['racingbulls', 'haas'].includes(TEAMS[i].id) ? TEAMS[i].swatch[1] : TEAMS[i].swatch[0];
  const ACTIONS = { resume, again: () => start(), garage };
  function listEl() { return state === 'pause' ? $('paused') : state === 'results' ? $('results') : null; }
  function focusList() { const el = listEl(); if (!el) return; const b = [...el.querySelectorAll('button')]; listFocus = (listFocus + b.length) % b.length; b.forEach((x, i) => x.classList.toggle('on', i === listFocus)); }

  // ---------- events ----------
  const msgs = []; let msgUntil = 0;
  function say(text, tone = '', secs = 2.6) { msgs.push([text, tone, secs]); if (msgs.length > 3) msgs.shift(); }
  function messages() { if (t < msgUntil) return; const m = msgs.shift(); if (m) { $('msg').textContent = m[0]; $('msg').className = m[1]; msgUntil = t + m[2]; } else if ($('msg').textContent) $('msg').textContent = ''; }
  const name = k => Vehicle.TYRES[k].label.toLowerCase();
  function happen(e) {
    const S = session;
    switch (e.type) {
      case 'light': world.setLights(e.n); sound.beep(440, .16, .16); break;
      case 'go': world.setLights(0); sound.beep(880, .5, .2); say('Go!', 'good', 1.2); break;
      case 'sector': { const b = S.best && S.best.sectors, d = b && b[e.n - 1] ? e.total - b[e.n - 1] : null; if (S.o.mode === 'alone' && d !== null) say(`Sector ${e.n}  ${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(3)}`, d > 0 ? 'bad' : 'good', 2); break; }
      case 'lap': if (S.o.mode === 'alone') finishLap(e); else if (S.o.laps - e.lap === 1) say('Last lap', 'warn'); else if (S.o.laps > e.lap) say(`Lap time ${fmt(e.time)}`); break;
      case 'invalid': if (S.o.mode === 'alone') { say('Off the track: this lap will not count', 'bad'); sound.beep(200, .2, .1); } break;
      case 'warning': say(`Track limits: warning ${e.n} of 3`, 'warn'); sound.beep(240, .2, .1); break;
      case 'penalty': say(`${e.seconds} second penalty: ${e.why}`, 'bad', 3.4); sound.beep(180, .4, .12); break;
      case 'pitcall': say(`Box this lap: ${name(e.tyre)} tyres ready`, 'warn', 1.6); sound.beep(700, .08, .1); break;
      case 'pitcancel': say('Stay out, stay out', '', 1.4); sound.beep(420, .08, .1); break;
      case 'pitin': say('The crew has the car until pit exit', '', 2.4); break;
      case 'boxed': sound.burst(.35, .5, 2600); setTimeout(() => sound.burst(.35, .45, 3000), 900); break;
      case 'release': say(`Stop: ${e.time.toFixed(1)} s`, 'good', 2.2); sound.beep(980, .2, .14); break;
      case 'pitout': say('Your car again. Push!', 'good', 1.6); input.steer = 0; break;
      case 'contact': shake = Math.min(1, shake + e.force * .16); sound.burst(Math.min(.5, .12 + e.force * .06), .16, 700); input.rumble(.8, .5, 160, performance.now()); break;
      case 'recover': say('Back on track. Lap will not count', 'warn', 1.8); break;
      case 'finish': { const p = S.me.pos; say(p === 1 ? 'You win!' : `Finished P${p}`, p <= 3 ? 'good' : '', 4); resultsAt = t + 4.2; sound.beep(660, .12, .16); setTimeout(() => sound.beep(990, .35, .16), 140); break; }
    }
  }
  // Path of the current lap at 10 points a second, for the ghost and the live gap.
  function record() {
    const S = session, m = S.me; if (S.o.mode !== 'alone' || !m.started) return; if (!recorded || recorded.lap !== m.laps) recorded = { lap: m.laps, path: [], split: [] };
    const now = S.raceTime - m.lapStart, c = S.player; while (recorded.path.length <= now * 10) recorded.path.push([+c.x.toFixed(2), +c.z.toFixed(2), +c.h.toFixed(3), Math.round(c.s)]);
    const k = Math.floor((m.dist - m.laps * track.length) / 25); if (k >= 0) while (recorded.split.length <= k) recorded.split.push(+now.toFixed(3));
    const b = S.best && S.best.split; if (b && k >= 1 && k < b.length) deltaNow = now - (b[k - 1] + (b[k] - b[k - 1]) * clamp(((m.dist - m.laps * track.length) / 25 - k) + 1, 0, 2)); else if (!b) deltaNow = null;
  }
  function finishLap(e) {
    const S = session, b = S.best; if (!e.valid) { say(`${fmt(e.time)}  not counted`, 'bad', 3); recorded = null; return; }
    if (!b || !b.time || e.time < b.time) {
      say(b && b.time ? `New best ${fmt(e.time)}  −${(b.time - e.time).toFixed(3)}` : `First lap set ${fmt(e.time)}`, 'good', 3.6); sound.beep(760, .1, .14); setTimeout(() => sound.beep(1140, .25, .14), 120);
      if (recorded && recorded.path.length > 40) { S.best = { time: e.time, sectors: e.sectors, team: S.o.team, driver: S.o.driver, path: recorded.path, split: recorded.split }; store.set('best.' + track.id, S.best); if (ghost) ghost.v.dispose(); ghost = { v: new CarModel.CarView(TEAMS[S.o.team], S.o.driver, { ghost: true }), best: S.best }; world.scene.add(ghost.v.root); }
    } else say(`${fmt(e.time)}  +${(e.time - b.time).toFixed(3)}`, '', 3);
    recorded = null; S.player.soc = Math.max(S.player.soc, .8);
  }

  // ---------- HUD ----------
  const hudCache = new Map(); const put = (id, v, prop = 'textContent') => { const k = id + prop; if (hudCache.get(k) !== v) { hudCache.set(k, v); $(id)[prop] = v; } };
  let mapPath, mapScale;
  function drawMap() {
    const c = $('map'), g = c.getContext('2d'), S = 150, X = track.X, Z = track.Z, x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z), k = (S - 18) / Math.max(x1 - x0, z1 - z0); mapScale = (x, z) => [(x - (x0 + x1) / 2) * k + S / 2, (z - (z0 + z1) / 2) * k + S / 2];
    const m = document.createElement('canvas'); m.width = m.height = S; const q = m.getContext('2d'); for (const [col, lw] of [['#17181c', 6], ['#f2f0ea', 2.5]]) { q.strokeStyle = col; q.lineWidth = lw; q.lineJoin = 'round'; q.beginPath(); for (let i = 0; i <= track.N; i += 12) { const [a, b] = mapScale(X[i % track.N], Z[i % track.N]); i ? q.lineTo(a, b) : q.moveTo(a, b); } q.closePath(); q.stroke(); }
    const [a, b] = mapScale(X[0], Z[0]); q.fillStyle = '#d8202a'; q.fillRect(a - 3, b - 3, 6, 6); mapPath = m; g.clearRect(0, 0, S, S);
  }
  function hud(now) {
    const S = session, c = S.player, m = S.me, race = S.o.mode === 'race', kmh = Math.round(c.speed * 3.6);
    put('kmh', kmh); put('gear', c.reverse ? 'R' : S.state === 'green' ? c.gear : 'N'); const n = Math.round(clamp((c.rpm - 7600) / 4100, 0, 1) * 12), rev = $('revs').children; if (hudCache.get('rev') !== n) { hudCache.set('rev', n); for (let i = 0; i < 12; i++) rev[i].className = i < n ? 'on' : ''; $('revs').className = n >= 12 ? 'flash' : ''; }
    $('ers').style.width = (c.soc * 100).toFixed(0) + '%'; $('ers').className = c.boosting ? 'hot' : ''; $('thr').style.height = (c.lastThrottle || 0) * 100 + '%'; $('brk').style.height = (c.lastBrake || 0) * 100 + '%';
    put('aero', c.wing > .5 ? 'Wings open' : c.canWing ? 'Wings ready' : 'Corner wings'); put('aero', c.wing > .5 ? 'on' : c.canWing ? 'ready' : '', 'className');
    if (now - (hud.at || 0) < 90) return; hud.at = now;
    if (race) {
      put('lap', S.state === 'green' ? `Lap ${clamp(m.laps + 1, 1, S.o.laps)} / ${S.o.laps}` : 'Get ready'); put('pos', `P${m.pos}`);
      const small = input.touch.on && frameEl.clientHeight < 520, o = S.order, i = o.indexOf(m), pick = new Set(small ? [0] : [0, 1, 2]), span = small ? 1 : 3; for (let k = i - span; k <= i + span; k++) if (k >= 0 && k < o.length) pick.add(k); let prev = -1, html = '';
      for (const k of [...pick].sort((a, b) => a - b).slice(0, small ? 5 : 10)) { const e = o[k], y = Vehicle.TYRES[e.tyre], gap = k === 0 ? 'Leader' : e.lane ? 'Pit' : S.raceTime < 4 ? '' : '+' + (e.gap || 0).toFixed(1); html += `<li class="${e.isPlayer ? 'me' : ''}${k - prev > 1 ? ' cut' : ''}"><b>${k + 1}</b><i style="background:${teamColor(e.team)}"></i><span>${e.code}</span><u style="color:${y.color}">${y.short}</u><em>${gap}</em></li>`; prev = k; }
      put('tower', html, 'innerHTML'); put('clock', S.state === 'green' ? fmt(S.raceTime - m.lapStart) : ''); put('delta', m.last ? `Last ${fmt(m.last)}` : ''); put('delta', '', 'className');
    } else {
      put('pos', ''); put('lap', m.started ? `Lap ${m.laps + 1}` : 'Out lap'); put('clock', m.started ? fmt(S.raceTime - m.lapStart) : '0:00.000'); put('delta', !S.valid && m.started ? 'Not counted' : deltaNow === null ? '' : `${deltaNow > 0 ? '+' : '−'}${Math.abs(deltaNow).toFixed(2)}`); put('delta', !S.valid && m.started ? 'bad' : deltaNow > 0 ? 'bad' : 'good', 'className');
      put('tower', `<li><span class="wide">Best</span><em>${fmt(S.best && S.best.time)}</em></li><li><span class="wide">Last</span><em>${fmt(m.last)}</em></li>`, 'innerHTML');
    }
    const T = Vehicle.TYRES[c.tyre]; put('tyre', T.label); $('tyre').style.color = T.color; c.wear.forEach((x, i) => { const el = $('w' + i), left = Math.round((1 - x) * 100); if (el.textContent !== left + '%') el.textContent = left + '%'; const k = left < 30 ? 'bad' : left < 55 ? 'warn' : c.temp[i] < 72 ? 'cold' : c.temp[i] > 118 ? 'warn' : ''; if (el.className !== k) el.className = k; });
    $('tyres').hidden = !race; put('pitcall', S.autopilot === 'pit' ? 'In the pit lane' : S.call ? `Box this lap: ${Vehicle.TYRES[S.call].label}` : S.needsStop && m.used.size < 2 ? 'Stop still to make' : ''); put('pitcall', S.call ? 'call' : '', 'className');
    const lights = $('lights'); lights.hidden = !race || S.state === 'green'; if (!lights.hidden) [...lights.children].forEach((x, k) => { x.className = k < S.lights ? 'on' : ''; });
    const mute = sound.ctx && sound.ctx.state === 'suspended' && set.volume > 0; put('help', mute ? 'Click the page once to switch the sound on' : !race && m.laps < 1 || S.raceTime < 12 && race ? helpText() : ''); const wrong = Math.abs(Track.wrapPi(c.h - track.heading(c.s))) > 2 && !S.autopilot; put('stuck', wrong && c.speed > 4 ? 'Wrong way' : c.speed < 2 && S.state === 'green' && !S.autopilot && S.raceTime > 6 ? (input.device === 'pad' ? 'Stuck? Press View / Share to get back on track' : input.device === 'touch' ? 'Stuck? Tap Reset' : 'Stuck? Press R to get back on track') : '');
    const g = $('map').getContext('2d'); g.clearRect(0, 0, 150, 150); g.drawImage(mapPath, 0, 0); const dot = (x, z, col, r) => { const [a, b] = mapScale(x, z); g.fillStyle = '#17181c'; g.fillRect(a - r - 1, b - r - 1, 2 * r + 2, 2 * r + 2); g.fillStyle = col; g.fillRect(a - r, b - r, 2 * r, 2 * r); };
    for (const { e } of others) dot(e.car.x, e.car.z, teamColor(e.team), 2); if (ghost && ghost.v.root.visible) dot(ghost.v.root.position.x, ghost.v.root.position.z, '#8fd0ff', 2); dot(c.x, c.z, '#ffe11a', 3.5);
  }
  const helpText = () => { const man = set.assist === 'pro'; return input.device === 'pad' ? `RT gas · LT brake · Left stick steer · B boost${man ? ' · A / X gears · Y wings' : ''}${set.mode === 'race' ? ' · D-pad up pit stop' : ''} · RB camera` : input.device === 'touch' ? '' : `↑ gas · ↓ brake · ← → steer · Space boost${man ? ' · E / Q gears · F wings' : ''}${set.mode === 'race' ? ' · P pit stop' : ''} · C camera`; };

  // ---------- putting cars on screen ----------
  function placeMe(dt) {
    const S = session, c = S.player, q = S.me.lane, rel = Track.wrapPi(c.h - track.heading(c.s)), sl = q ? 0 : track.val(track.SLOPE, c.s), age = clock.left;
    const sh = Math.sin(c.h), ch = Math.cos(c.h), x = c.x + (c.vx * sh + c.vy * ch) * age, z = c.z + (c.vx * ch - c.vy * sh) * age, y = q ? q.y : track.val(track.Y, c.s);
    viewCar = { x, y, z, h: c.h + c.r * age, slope: sl * Math.cos(rel), bank: -sl * Math.sin(rel), speed: c.speed };
    world.work(q && q.stage === 'box' ? S.me.team : null);
    me.update({ ...viewCar, steer: c.delta, spin: (c.w[0] + c.w[1]) / 2, pitch: c.pitch, roll: c.roll, heave: c.heave, wing: c.wing, brake: c.lastBrake || 0, rain: S.state !== 'green' || q, locked: [c.w[0] < 2 && c.speed > 6, c.w[1] < 2 && c.speed > 6] }, dt); me.setTyre(c.tyre);
  }
  function placeOthers(dt) {
    const age = (session.tick4 % 4) / 240 + clock.left, near = [], P = viewCar, live = session.state === 'green';
    for (const o of others) {
      const c = o.e.car, q = o.e.lane, v = live ? c.v : 0, x = c.x + Math.sin(c.h) * v * age, z = c.z + Math.cos(c.h) * v * age, y = q ? q.y : c.y, dx = x - P.x, dz = z - P.z, dist = Math.hypot(dx, dz), seen = o.v.root.visible = dist < 1100; if (!seen) continue;
      o.v.setLevel(dist < 38 ? 1 : 2); o.v.setTyre(c.tyre); o.v.update({ x, y, z, h: c.h, slope: q ? 0 : c.slope, steer: c.steer, spin: v / .355, pitch: clamp(-(c.accel || 0) * .0007, -.02, .025), wing: 0, brake: c.brake, rain: q || !live }, dt);
      if (dist < 130) { const side = (dx * Math.cos(P.h) - dz * Math.sin(P.h)) / (dist + 6); near.push({ dist, side: -side, speed: c.v, closing: ((session.player.vx * Math.sin(P.h) - c.v * Math.sin(c.h)) * dx + (session.player.vx * Math.cos(P.h) - c.v * Math.cos(c.h)) * dz) / (dist + 1) }); }
      if (dist < 160 && c.v > 78 && Math.random() < dt * 5) for (let k = 0; k < 5; k++) fx.spark(x - Math.sin(c.h) * 1.6, y, z - Math.cos(c.h) * 1.6, Math.sin(c.h) * c.v, Math.cos(c.h) * c.v);
    }
    near.sort((a, b) => a.dist - b.dist); sound.drive(session.player, session.state === 'green' ? session.player.lastThrottle || 0 : (session.player.rpm - 4200) / 6800, near);
  }
  function placeGhost() {
    if (!ghost) return; const S = session, m = S.me, p = ghost.best.path, k = (S.raceTime - m.lapStart) * 10, i = Math.floor(k), a = p[i], b = p[i + 1]; if (!m.started || !a || !b) { ghost.v.root.visible = false; return; }
    const u = k - i, x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u, near = Math.hypot(x - viewCar.x, z - viewCar.z) < 5; ghost.v.root.visible = !near; ghost.v.update({ x, z, y: track.val(track.Y, a[3]), h: a[2] + Track.wrapPi(b[2] - a[2]) * u, slope: track.val(track.SLOPE, a[3]), spin: 100 }, .016);
  }
  function marks(dt) {
    const c = session.player, P = viewCar, sh = Math.sin(P.h), ch = Math.cos(P.h), at = (px, py) => [P.x + sh * px + ch * py, P.z + ch * px - sh * py], vx = c.vx * sh, vz = c.vx * ch, moving = c.speed > 6;
    [[1.7, .81], [1.7, -.81], [-1.7, .76], [-1.7, -.76]].forEach(([px, py], i) => {
      const [x, z] = at(px, py), g = c.ground[i], soft = g < 2, hot = i < 2 ? c.lock > .4 && c.w[i] * .355 < c.vx * .6 : c.spinUp > .2 && c.long[i] > .18, slide = c.slip[i] > 1.25 && moving; fx.skid(i, x, P.y, z, sh, ch, i < 2 ? .27 : .36, soft ? (c.speed > .5 ? 1 : 0) : moving && (hot || slide) ? 1 : 0);
      if (!soft && moving && (hot || slide && c.slip[i] > 1.6) && Math.random() < dt * 40) fx.smoke(x, P.y, z, vx, vz, clamp(c.slip[i] * .3, .2, 1)); if (soft && c.speed > 1.5) { const dig = clamp(c.speed / 30 + Math.abs(c.long[i]) * .5, .15, 1.4); if (Math.random() < dt * 34 * dig) fx.dust(x, P.y, z, vx, vz, g); if (g === 1) for (let k = 0; k < 2; k++) if (Math.random() < dt * 60 * dig) fx.stone(x, P.y, z, vx, vz, dig); }
    });
    const press = 9.81 + track.val(track.KV, c.s) * c.vx * c.vx; if (c.speed > 62 && (press > 14 || c.wing > .8 && Math.random() < dt * 2.2 || c.rumble > .8 && Math.random() < dt * 14)) for (let k = 0; k < 4; k++) fx.spark(...(p => [p[0], P.y, p[1]])(at(-1.7, 0)), vx, vz);
    if (c.hit > 1.5 && !marks.hit) { marks.hit = true; for (let k = 0; k < 14; k++) fx.spark(P.x + sh, P.y + .3, P.z + ch, vx * .6, vz * .6); shake = Math.min(1.2, shake + c.hit * .1); sound.burst(Math.min(.6, .15 + c.hit * .05), .22, 420); input.rumble(1, .6, 220, performance.now()); } else if (c.hit < .6) marks.hit = false;
  }

  // ---------- cameras ----------
  const V = new THREE.Vector3(), V2 = new THREE.Vector3(), fit = (vf, need, aspect) => Math.atan(Math.max(Math.tan(vf * Math.PI / 360), need / aspect)) * 360 / Math.PI;
  function shoot(dt) {
    const c = session.player, P = viewCar, asp = w / h, back = input.lookBack ? -1 : 1, v = clamp(c.speed / 95, 0, 1); shake *= Math.exp(-dt * 5); const j = (still ? 0 : 1) * (v * v * .008 + c.rumble * .022 * Math.min(1, c.speed / 20) + c.soft * .045 * Math.min(1, c.speed / 18) + shake * .10), jx = (Math.random() - .5) * j, jy = (Math.random() - .5) * j; camera.up.set(0, 1, 0);
    const mode = set.cam;
    if (mode === 'chase' || mode === 'far') {
      const far = mode === 'far', want = c.speed > 4 ? P.h + Math.atan2(c.vy, Math.max(4, c.vx)) * .55 : P.h; camH += Track.wrapPi(want - camH) * (1 - Math.exp(-dt * 7.5)); const D = (far ? 8.2 : 5.5) + clamp(c.fax * .008, -.35, .22), H = far ? 2.7 : 1.62, a = camH + (back < 0 ? Math.PI : 0), sl = track.val(track.SLOPE, c.s) * Math.cos(Track.wrapPi(a - track.heading(c.s)));
      const base = P.y - sl * D * .9; camY = camY === null ? base : camY + (base - camY) * (1 - Math.exp(-dt * 16)); camera.position.set(P.x - Math.sin(a) * D + jx, Math.max(camY, base - .5) + H + jy, P.z - Math.cos(a) * D); camera.fov = fit((far ? 46 : 52) + v * v * 11, .60, asp); camera.lookAt(P.x + Math.sin(a) * 8, P.y + sl * 8 + (far ? .8 : .95), P.z + Math.cos(a) * 8);
    } else {
      const cock = mode === 'cockpit'; me.root.updateMatrixWorld(); V.set(jx * .4, (cock ? .79 : 1.18) + jy * .4, cock ? .13 : -.62); if (back < 0) V.set(0, .86, -2.75); V2.set(back < 0 ? 0 : clamp(c.delta * 4, -1.2, 1.2), cock ? .74 : .60, back * 6 - (back < 0 ? 2.75 : 0)); me.tilt.localToWorld(V); me.tilt.localToWorld(V2); camera.position.copy(V); camera.fov = fit((cock ? 66 : 60) + v * v * 8, .78, asp); camera.up.set(0, 1, 0).applyQuaternion(me.root.quaternion); camera.lookAt(V2);
    }
    camera.updateMatrixWorld();
  }
  function shootMenu(dt) {
    if (!still && !dragging) sway += dt; const q = track.at(-8.6, 2.7), turn = orbit + Math.sin(sway * .22) * .42, sn = Math.sin(turn), phone = frameEl.clientWidth < 820, asp = w / h, a = q.h + turn, D = Math.min(9.2, sn > 0 ? (track.wall(-8.6, 1) - 3.6) / sn : (track.wall(-8.6, -1) + 1.8) / -sn), // stay on this side of the barriers
      wide = phone ? 0 : Math.min(.5, 460 / frameEl.clientWidth), need = .365 * 9.2 / D / Math.max(.3, 1 - wide);
    menuCar.update({ x: q.x, y: q.y, z: q.z, h: q.h, slope: track.val(track.SLOPE, 0), steer: Math.sin(t * .4) * .12, wing: (Math.sin(t * .7) > .6) ? 1 : 0, rain: true }, dt); menuCar.root.visible = true;
    camera.position.set(q.x + Math.sin(a) * D, q.y + 1.45, q.z + Math.cos(a) * D); camera.up.set(0, 1, 0); camera.fov = fit(20 * 9.2 / D, need, asp); camera.lookAt(q.x, q.y + (phone ? -.25 : .55), q.z); camera.updateMatrixWorld();
    // slide the picture so the car sits in the part of the screen the menu leaves free
    if (phone) camera.setViewOffset(w, h, 0, h * .20, w, h); else camera.setViewOffset(w, h, -w * wide / 2, 0, w, h);
    viewCar = { x: q.x, y: q.y, z: q.z, speed: 0 };
  }

  // ---------- main loop ----------
  function tick(now) {
    requestAnimationFrame(tick); const raw = (now - last) / 1000 || 0, dt = clamp(raw, 0, .1); last = now; if (!world || state === 'loading' || document.hidden) return; t += dt;
    if (state === 'drive') drive(raw, dt, now); else menus(now);
    if (state === 'menu') shootMenu(dt); else if (session) { camera.clearViewOffset(); placeMe(state === 'drive' ? dt : 0); placeOthers(state === 'drive' ? dt : 0); placeGhost(); if (state === 'drive') marks(dt); shoot(state === 'drive' ? dt : 0); hud(now); messages(); }
    if (!world || !viewCar) return; fx.update(state === 'drive' ? dt : 0); const U = world.uni; U.uLineOn.value = state === 'drive' && !(session.autopilot) ? set.line : 0; if (session) { U.uV.value = session.player.speed; U.uS.value = session.player.s; }
    world.follow(camera, viewCar.x, viewCar.y, viewCar.z, viewCar.speed, dt); Look.draw(stage, world.scene, camera, w, h, 'pick', world.mood);
    // on slower machines take fewer samples per pixel; the picture keeps its size
    slow = raw > .0235 && raw < .5 ? slow + 1 : Math.max(0, slow - 1); if (slow > 50 && !window.game.hold) { slow = 0; const P = Look.STYLES.pick; if (P.ss > 1) P.ss--; else if (world.sun.shadow.mapSize.x > 1024) { world.sun.shadow.mapSize.set(1024, 1024); world.sun.shadow.map && world.sun.shadow.map.dispose(); world.sun.shadow.map = null; } }
    if (!document.body.dataset.ready) document.body.dataset.ready = 1;
  }
  function drive(raw, dt, now) {
    const S = session, c = S.player, k = input.poll(dt, c.speed), a = c.assist; for (const e of ['up', 'down', 'wing']) if (k[e]) edges[e] = true;
    if (input.hits.pause) return pause(); if (input.lost && input.device === 'pad') { input.lost = false; return pause('The controller was unplugged. Plug it in and press a button, or use the keyboard.'); }
    if (input.hits.camera) { set.cam = CAMS[(CAMS.indexOf(set.cam) + 1) % CAMS.length]; store.set('settings', set); camY = null; } if (input.hits.reset) S.recover(); if (input.hits.mute) { sound.muted = !sound.muted; sound.level(); }
    if (input.hits.pit && S.o.mode === 'race' && !S.autopilot) { if (S.me.laps >= S.o.laps - 1 && !S.call) say('Too late to stop', 'warn', 1.4); else { const order = ['soft', 'medium', 'hard', null], i = S.call ? order.indexOf(S.call) : -1; S.callPit(order[i + 1]); } }
    const n = clock.advance(raw); for (let i = 0; i < n; i++) { let q = { ...k, up: i === 0 && edges.up, down: i === 0 && edges.down, wing: i === 0 && edges.wing }; if (a.brakeHelp && S.state === 'green') q = Bot.brakeHelp(c, S.help, q); c.lastThrottle = S.autopilot ? 0 : q.throttle; c.lastBrake = S.autopilot ? 0 : q.brake; S.step(1 / 240, q); }
    if (n) edges = {}; for (const e of S.events) happen(e); S.events.length = 0; if (c.shifted) { sound.burst(.10, .05, c.shifted > 0 ? 1900 : 900); input.rumble(.25, .15, 40, now); c.shifted = 0; } record();
    if (S.state === 'green') input.rumble(c.rumble * clamp(c.speed / 40, 0, 1) * .55 + c.soft * .45 * clamp(c.speed / 12, 0, 1) + c.lock * .8 + clamp(c.spinUp, 0, 1) * .3, c.scrub * .45 + c.biting * .30 + clamp(c.tcCut, 0, 1) * .25 + (c.speed > 75 ? .04 : 0) + c.rumble * .3, 60, now);
    // back on the road with stones on the tyres
    const dirt = (c.dirt[0] + c.dirt[1] + c.dirt[2] + c.dirt[3]) / 4; if (c.soft) drive.dug = Math.max(drive.dug || 0, dirt); else if (drive.dug) { if (drive.dug > .55 && c.speed > 8) say('Dirty tyres: less grip for a moment', 'warn', 2); drive.dug = 0; }
    if (resultsAt && t > resultsAt) { resultsAt = 0; results(); }
  }
  function menus(now) {
    for (const m of input.menu(now)) {
      sound.wake();
      if (state === 'menu') { const list = rows(); if (m === 'up') focus = (focus + list.length) % (list.length + 1); else if (m === 'down') focus = (focus + 1) % (list.length + 1); else if (m === 'left' && list[focus]) step(list[focus], -1); else if (m === 'right' && list[focus]) step(list[focus], 1); else if (m === 'start' || m === 'ok' && !list[focus]) return void start(); else if (m === 'ok') step(list[focus], 1); if (m === 'up' || m === 'down') sound.beep(480, .04, .05); renderMenu(); }
      else { const b = [...listEl().querySelectorAll('button')]; if (m === 'up' || m === 'left') { listFocus--; focusList(); } else if (m === 'down' || m === 'right') { listFocus++; focusList(); } else if (m === 'ok') return b[listFocus].click(); else if ((m === 'back' || m === 'start') && state === 'pause') return resume(); }
    }
    if (state === 'menu') { const p = input.pad, s = input.blocked ? 'This page does not let the browser read controllers.' : p ? `Controller ready: ${input.padName.replace(/\s*\(.*\)\s*/, '').slice(0, 34) || 'gamepad'}` : 'Controller: plug it in and press any button'; if ($('padline').textContent !== s) { $('padline').textContent = s; $('padline').className = p ? 'good' : ''; } }
  }
  function results() {
    const r = session.results(), mine = r.find(x => x.e.isPlayer); show('results'); $('rtitle').textContent = mine.pos === 1 ? 'You won' : `You finished ${mine.pos}${['st', 'nd', 'rd'][mine.pos % 10 - 1] && ![11, 12, 13].includes(mine.pos) ? ['st', 'nd', 'rd'][mine.pos % 10 - 1] : 'th'}`; sound.live(false);
    const fast = Math.min(...r.map(x => x.e.bestLap || 1e9)); $('rtable').innerHTML = r.map(x => `<tr${x.e.isPlayer ? ' class="me"' : ''}><td>${x.pos}</td><td><i style="background:${teamColor(x.e.team)}"></i>${esc(x.e.name)}</td><td>${x.pos === 1 ? fmt(x.time) : x.short ? `+${x.short} lap${x.short > 1 ? 's' : ''}` : '+' + x.gap.toFixed(1)}</td><td${x.e.bestLap === fast ? ' class="fast"' : ''}>${fmt(x.e.bestLap)}</td><td>${[...x.e.used].map(u => `<u style="color:${Vehicle.TYRES[u].color}">${Vehicle.TYRES[u].short}</u>`).join(' ')}</td></tr>`).join('');
    $('rnote').textContent = session.penalty ? `Includes ${session.penalty} seconds of penalties.` : ''; const el = $('rtable').querySelector('.me'); el && el.scrollIntoView({ block: 'center' });
  }

  // ---------- buttons and touch ----------
  $('rows').onclick = e => { const r = e.target.closest('.row'); if (!r) return; focus = +r.dataset.i; const b = e.target.closest('button'); sound.wake(); step(rows()[focus], b ? +b.dataset.d : 1); };
  $('start').onclick = () => start(); document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) ACTIONS[b.dataset.act](); });
  $('full').onclick = () => { const d = document.documentElement; (document.fullscreenElement ? document.exitFullscreen() : d.requestFullscreen ? d.requestFullscreen() : Promise.reject()).catch(() => { $('full').textContent = 'Full screen is not allowed here'; }); };
  for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, () => { if (state !== 'loading' || sound.ctx) sound.wake(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause('Paused while you were away.'); });
  stage.onpointerdown = e => { if (state !== 'menu') return; let x = e.clientX; dragging = true; stage.setPointerCapture(e.pointerId); stage.onpointermove = m => { orbit -= (m.clientX - x) * .008; x = m.clientX; }; stage.onpointerup = stage.onpointercancel = () => { stage.onpointermove = null; dragging = false; }; };
  {
    const T = input.touch, pad = $('steer'), knob = pad.firstElementChild; let from = null; window.addEventListener('touchstart', () => { if (!T.on) { T.on = true; if (state === 'drive') $('touch').hidden = false; } input.device = 'touch'; }, { passive: true });
    window.addEventListener('keydown', () => { if (T.on) { T.on = false; $('touch').hidden = true; } });
    const move = e => { if (from === null) return; const d = clamp((e.clientX - from) / 78, -1, 1); T.steer = Input.stick(d, .06, 1.25); knob.style.transform = `translateX(${d * 60}px)`; };
    pad.onpointerdown = e => { pad.setPointerCapture(e.pointerId); from = e.clientX; move(e); }; pad.onpointermove = move; pad.onpointerup = pad.onpointercancel = () => { from = null; T.steer = 0; knob.style.transform = ''; };
    for (const [id, k] of [['tgas', 'gas'], ['tstop', 'stop'], ['tboost', 'boost']]) { const b = $(id); b.onpointerdown = e => { b.setPointerCapture(e.pointerId); T[k] = 1; }; b.onpointerup = b.onpointercancel = () => { T[k] = 0; }; }
    for (const [id, k] of [['tpit', 'pit'], ['tcam', 'camera'], ['treset', 'reset'], ['tpause', 'pause']]) $(id).onclick = () => input.pressed.add(k); document.addEventListener('contextmenu', e => { if (state === 'drive') e.preventDefault(); });
  }
  $('revs').innerHTML = '<i></i>'.repeat(12);

  (async () => {
    try { renderer = Look.init(); } catch (e) { $('loading').hidden = false; $('loading').textContent = 'This browser has 3D graphics turned off, so the game cannot run here. Try another browser.'; return; }
    await Promise.race([Promise.all(['italic 900 40px "Barlow Condensed"', '900 40px "Barlow Condensed"', '400 20px "Jersey 15"'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
    CarModel.init(); await loadWorld(set.track); dressCar(); new ResizeObserver(size).observe(frameEl); show('menu'); renderMenu(); requestAnimationFrame(tick);
  })();
}
