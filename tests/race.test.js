const test = require('node:test'), assert = require('node:assert/strict');
const Track = require('../game/track.js'), Vehicle = require('../game/vehicle.js'), Bot = require('../game/bot.js'), Session = require('../game/race.js'), TEAMS = require('../game/teams.js');
const tracks = {}; const track = id => { require(`../game/data/${id}.js`); return tracks[id] ||= new Track(TRACK_DATA[id]); };
const DT = 1 / 240;
function run(s, minutes, { grip = .9, each, controls } = {}) {
  const bot = new Bot(s.player, grip), seen = []; let stuck = 0;
  for (let i = 0; i < minutes * 60 * 240; i++) { s.step(DT, controls ? controls(s, bot) : bot.controls()); for (const e of s.events) seen.push({ ...e, at: s.raceTime }); s.events.length = 0; if (!controls) { stuck = s.state === 'green' && !s.autopilot && s.player.speed < 1 ? stuck + DT : 0; if (stuck > 3) { s.recover(); stuck = 0; } } if (each && each(s, i) === false) break; }
  return seen;
}
const race = (id, o) => new Session(track(id), TEAMS, { mode: 'race', laps: 5, level: 'pro', grid: 10, tyre: 'medium', ...o });

for (const id of ['monza', 'spa', 'singapore']) test(`a five-lap race at ${id}: 22 cars start, stop and finish`, () => {
  const s = race(id); let overlap = 0, samples = 0;
  assert.equal(s.cars.length, 22); assert.equal(new Set(s.cars.map(c => c.number)).size, 22);
  let called = false; const ev = run(s, 16, { each: (s, i) => {
    if (!called && s.me.laps === 2) { called = true; s.callPit('soft'); }
    if (i % 24 === 0 && s.state === 'green') for (let a = 0; a < 22; a++) for (let b = a + 1; b < 22; b++) { const p = s.cars[a], q = s.cars[b]; if (p.lane || q.lane) continue; samples++; if (Math.abs(s.track.delta(p.car.s, q.car.s)) < 4.4 && Math.abs(p.car.d - q.car.d) < 1.4) overlap++; }
    for (const c of s.cars) assert.ok(Number.isFinite(c.car.x + c.dist), c.code);
    return !s.cars.every(c => c.finish);
  } });
  const r = s.results(); assert.equal(r.length, 22); for (let i = 1; i < 22; i++) assert.ok(r[i].short > r[i - 1].short || r[i].time >= r[i - 1].time);
  assert.ok(s.cars.every(c => c.finish), 'everyone finishes'); assert.ok(s.cars.every(c => c.used.size === 2 && c.stops === 1), 'everyone stops once on another compound');
  assert.ok(overlap / samples < .001, `cars inside each other: ${overlap} of ${samples}`);
  const pit = ev.filter(e => ['pitin', 'pitout'].includes(e.type)).map(e => e.at); assert.equal(pit.length, 2);
  const T = s.track, v = T.profile(Vehicle.limits(T)); let by = 0; for (let d = T.pit.in; d < T.length + T.pit.out; d++) by += T.LR[T.idx(d)] / v[T.idx(d)]; const cost = pit[1] - pit[0] - by; assert.ok(cost > 15 && cost < 30, `stop cost ${cost.toFixed(1)} s`);
  assert.equal(s.player.tyre, 'soft');
});
test('lights go on one by one and the car is held until they go out', () => {
  const s = race('monza'); const ev = run(s, 1, { controls: () => ({ steer: 0, throttle: 1, brake: 0 }), each: s => { if (s.state !== 'green') assert.ok(s.player.speed < .05); return s.raceTime < 2; } });
  assert.deepEqual(ev.filter(e => e.type === 'light').map(e => e.n), [1, 2, 3, 4, 5]); assert.ok(ev.some(e => e.type === 'go')); assert.ok(s.player.speed > 10);
});
test('crossing the line backwards does not score a lap', () => {
  const s = new Session(track('monza'), TEAMS, { mode: 'alone' }), c = s.player; const none = { steer: 0, throttle: 0, brake: 0 }; const put = d => { c.place(d, 0, 0); };
  const slide = (from, to) => { for (let k = 0; k <= 40; k++) { const q = s.track.at(from + (to - from) * k / 40); c.x = q.x; c.z = q.z; const p = s.track.project(c.x, c.z, c.s); c.s = p.s; c.d = p.d; c.vx = c.vy = 0; s.step(DT, none); } };
  put(-20); s.me.lastS = c.s; s.me.dist = -20; slide(-20, 30); assert.equal(s.me.laps, 0); slide(30, -30); slide(-30, 30); slide(30, -30); slide(-30, 40); assert.equal(s.me.laps, 0); assert.equal(s.events.filter(e => e.type === 'lap').length, 0);
});
test('alone: flying start, timed laps, off-track laps do not count', () => {
  const s = new Session(track('monza'), TEAMS, { mode: 'alone', tyre: 'soft' }); const ev = run(s, 4, { grip: 1, each: s => s.me.laps < 2 }); const laps = ev.filter(e => e.type === 'lap');
  assert.equal(laps.length, 2); assert.ok(laps[0].valid && laps[0].time > 76 && laps[0].time < 92, String(laps[0].time)); assert.equal(laps[0].sectors.length, 3); assert.ok(s.player.worn === 0, 'fresh tyres every lap');
  const t = new Session(track('monza'), TEAMS, { mode: 'alone' }); run(t, 1, { each: t => !t.me.started }); t.player.place(700, 12, 5); t.me.lastS = t.player.s; run(t, .01, { controls: () => ({ steer: 0, throttle: 0, brake: 1 }) }); assert.equal(t.valid, false);
});
test('using one compound in a long race costs 30 seconds', () => { const s = race('singapore', { level: 'rookie', laps: 5 }); const ev = run(s, 14, { each: s => !s.me.finish }); assert.ok(ev.some(e => e.type === 'penalty' && e.seconds === 30)); assert.ok(s.penalty >= 30); });
test('levels are really different', () => {
  const lap = level => { const s = race('monza', { level, laps: 3 }); run(s, 9, { controls: () => ({ steer: 0, throttle: 0, brake: 1 }), each: s => !s.flag }); return Math.min(...s.cars.filter(c => c.bestLap).map(c => c.bestLap)); };
  const t = ['rookie', 'amateur', 'pro', 'legend'].map(lap); for (let i = 1; i < 4; i++) assert.ok(t[i] < t[i - 1] - .8, t.join(' ')); assert.ok(t[0] < 100 && t[3] > 79, t.join(' ')); console.log('# best laps at Monza', t.map(x => x.toFixed(1)).join(' '));
});
test('rivals go round a parked car instead of through it', () => {
  const s = race('monza', { level: 'pro', laps: 3, grid: 1 }); let contact = 0; run(s, 5, { controls: () => ({ steer: 0, throttle: 0, brake: .4 }), each: s => { contact += s.events.filter(e => e.type === 'contact').length; return s.raceTime < 100; } });
  assert.ok(s.me.pos === 22, `pos ${s.me.pos}`); assert.ok(s.player.speed < 1); assert.ok(contact < 4, `hit ${contact} times`);
});
test('a hidden tab does not jump the race ahead', () => { const c = new Session.Clock(); assert.equal(c.advance(1 / 60), 4); assert.ok(c.advance(45) <= 24); assert.equal(c.advance(-3), 0); });
