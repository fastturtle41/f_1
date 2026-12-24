// How the car must behave, measured like on a proving ground. Reference values and where they come from: docs/mechanics.md
const test = require('node:test'), assert = require('node:assert/strict');
const Track = require('../game/track.js'), Vehicle = require('../game/vehicle.js'), Input = require('../game/input.js'), S = Track.SURFACE, P = Input.PAD;
const DT = 1 / 240, G = 9.81, NONE = { steer: 0, throttle: 0, brake: 0 };
const between = (x, a, b, what) => assert.ok(x >= a && x <= b, `${what}: ${x === undefined ? 'never' : x.toFixed(2)}, wanted ${a} to ${b}`);

// endless flat ground of one kind, or any layout given as (s, d) => surface
function flat(ground = S.ROAD) {
  const t = Object.create(Track.prototype), f = typeof ground === 'function' ? ground : () => ground;
  return Object.assign(t, { aero: Track.INFO.spa.aero, SLOPE: [0], KV: [0], W: [1e9], wings: [], idx: () => 0, heading: () => 0, surface: f, wall: () => 1e9, inWingZone: () => false, project: (x, z) => ({ s: z, d: x }), at: (s, d) => ({ x: d, z: s, h: 0, y: 0 }), wrap: s => s });
}
function go(ground, kmh, controls, secs, { assist = 'normal', slide = 0, each } = {}) {
  const c = new Vehicle(flat(ground), { assist }), v = kmh / 3.6; c.place(0, 0, v); if (slide) { c.h = slide; c.vx = v * Math.cos(slide); c.vy = -v * Math.sin(slide); }
  const log = { v: [], stop: null, dist: 0 }; let x = c.x, z = c.z;
  for (let i = 0; i < secs * 240; i++) { c.step(DT, typeof controls === 'function' ? controls(i * DT, c) : { ...NONE, ...controls }); log.dist += Math.hypot(c.x - x, c.z - z); x = c.x; z = c.z; log.v.push(c.speed * 3.6); if (each) each(c, i * DT); if (c.speed < .6 && !(typeof controls !== 'function' && controls.throttle)) { log.stop = i * DT; break; } }
  return Object.assign(log, { car: c, at: t => log.v[Math.min(log.v.length - 1, Math.round(t * 240))] });
}
// a thumb on a real stick: through the input code at 60 frames a second
function thumb(kmh, stick, { assist = 'normal', hold = 1.8 } = {}) {
  const pad = { id: 't', connected: true, timestamp: 1, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0 })) }, i = new Input({ getPads: () => [pad] }), c = new Vehicle(flat(), { assist }), v = kmh / 3.6, log = []; i.device = 'pad'; c.place(0, 0, v);
  for (let f = 0; f < hold * 60; f++) { const t = (f + 1) / 60, x = typeof stick === 'function' ? stick(t) : -stick; pad.axes[0] = x; pad.buttons[P.RT] = { value: c.speed < v ? .7 : .1 }; const k = i.poll(1 / 60, c.speed); for (let q = 0; q < 4; q++) c.step(DT, k); log.push({ t, u: k.steer, g: c.fay / G, r: c.r, x: c.x }); }
  const end = log.slice(-20), g = end.reduce((a, b) => a + b.g, 0) / 20, r = end.reduce((a, b) => a + b.r, 0) / 20; return { log, g, r, reach: p => (log.find(q => q.g >= g * p) || {}).t, over: Math.max(...log.map(q => q.r)) / r - 1 };
}

// ---------- steering ----------
test('steering: a flick of the thumb turns the car as fast as hands on a wheel, not faster', () => {
  for (const [kmh, lo, hi] of [[80, .20, .40], [150, .26, .46], [220, .30, .50], [300, .32, .55]]) for (const s of [.5, .75]) between(thumb(kmh, s).reach(.9), lo, hi, `${kmh} km/h, stick ${s}: seconds to 90% of the cornering force`);
});
test('steering: gentle around the centre, calm on the straight', () => {
  between(thumb(300, .25).g, .15, .55, 'quarter stick at 300 km/h, g'); between(thumb(300, .5).g, 1.2, 2.4, 'half stick at 300 km/h, g'); between(thumb(80, .35).g, .15, .45, 'a third of the stick at 80 km/h, g');
  const x = thumb(300, .25).log.find(q => q.t >= .5).x; assert.ok(x < .30, `a small nudge moves the car ${x.toFixed(2)} m sideways in half a second`);
});
test('steering: full stick still uses all the grip, without a jerk of the nose', () => { for (const [kmh, g] of [[80, 1.85], [150, 2.6], [250, 4.1]]) { const r = thumb(kmh, 1); assert.ok(r.g > g, `${kmh} km/h: ${r.g.toFixed(2)} g`); assert.ok(r.over < .18, `${kmh} km/h: nose overshoots ${(r.over * 100).toFixed(0)}%`); } });
test('steering: letting go straightens the car; changing sides is quick enough for a chicane', () => {
  const let_go = thumb(200, t => t < 1 ? -.7 : 0, { hold: 2 }), g0 = let_go.log.find(q => q.t >= 1).g, calm = let_go.log.find(q => q.t > 1 && q.g < g0 * .15); between(calm.t - 1, .12, .42, 'seconds until straight');
  const swap = thumb(100, t => t < 1 ? -1 : 1, { hold: 2.2 }), g1 = swap.log.find(q => q.t >= 1).g, over = swap.log.find(q => q.t > 1 && q.g < -g1 * .85); between(over && over.t - 1, .30, .75, 'seconds from full left to full right');
});
test('steering: calm and quick settings really differ', () => { const t = feel => { const i = new Input({ getPads: () => [pad] }), pad = { id: 't', connected: true, timestamp: 1, axes: [.6, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0 })) }; i.device = 'pad'; i.feel = feel; let k = 0, end = 0; for (let f = 0; f < 90; f++) end = i.poll(1 / 60, 50).steer; i.steer = i.turn = 0; for (; k < 90; k++) if (Math.abs(i.poll(1 / 60, 50).steer) > Math.abs(end) * .9) break; return k / 60; }; assert.ok(t('calm') > t('normal') * 1.12 && t('quick') < t('normal') * .88, `${t('calm')} ${t('normal')} ${t('quick')}`); });
test('steering feels the same at 30, 60 and 144 frames a second', () => { const run = hz => { const pad = { id: 't', connected: true, timestamp: 1, axes: [.7, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0 })) }, i = new Input({ getPads: () => [pad] }); i.device = 'pad'; let u; for (let f = 0; f < Math.round(hz * .2); f++) u = i.poll(1 / hz, 40).steer; return u; }; assert.ok(Math.abs(run(30) - run(144)) < .05 && Math.abs(run(60) - run(144)) < .03, `${run(30)} ${run(60)} ${run(144)}`); });

// ---------- gravel ----------
test('gravel: a car rolling straight in is slowed hard, all the way down to a stop', () => {
  const a = go(S.GRAVEL, 200, {}, 14); between(a.at(1), 140, 170, 'km/h after 1 s from 200'); between(a.at(3), 60, 108, 'km/h after 3 s'); between(a.dist, 110, 200, 'metres to stop from 200'); assert.ok(a.stop, 'stops');
  const b = go(S.GRAVEL, 100, {}, 10); between(b.dist, 30, 60, 'metres to stop from 100'); const c = go(S.GRAVEL, 50, {}, 8); between(c.dist, 8, 22, 'metres to stop from 50');
});
test('gravel: full gas cannot hold the speed', () => { const a = go(S.GRAVEL, 200, { throttle: 1 }, 8); assert.ok(a.at(2) < 150, `after 2 s ${a.at(2).toFixed(0)}`); assert.ok(a.at(6) < 70, `after 6 s ${a.at(6).toFixed(0)}`); });
test('gravel: brakes help, but far less than on tarmac', () => { const free = go(S.GRAVEL, 150, {}, 12), brake = go(S.GRAVEL, 150, { brake: 1 }, 12), road = go(S.ROAD, 150, { brake: 1 }, 12); between(brake.dist / free.dist, .55, .85, 'share of the rolling distance'); assert.ok(brake.dist > road.dist * 1.7, `${brake.dist.toFixed(0)} m against ${road.dist.toFixed(0)} m on tarmac`); });
test('gravel: the front wheels plough on, steering barely bends the path', () => {
  for (const kmh of [100, 180]) for (const steer of [.5, 1]) { const f = go(S.GRAVEL, kmh, { steer }, 2), road = go(S.ROAD, kmh, { steer }, 2); assert.ok(Math.abs(f.car.x) < Math.abs(road.car.x) * .30 && Math.abs(f.car.x) < 9, `${kmh} km/h, stick ${steer}: ${f.car.x.toFixed(1)} m aside, ${road.car.x.toFixed(1)} on tarmac`); assert.ok(Math.abs(f.car.h) < .45, `nose turned ${(f.car.h * 57.3).toFixed(0)} degrees`); }
  assert.ok(go(S.GRAVEL, 100, { steer: 1 }, 12).dist < go(S.GRAVEL, 100, {}, 12).dist * .97, 'turned wheels dig in and slow the car more');
});
test('gravel: sideways digs in hardest, and the car does not swing back by itself', () => {
  const side = go(S.GRAVEL, 120, {}, 10, { slide: 1.4 }), straight = go(S.GRAVEL, 120, {}, 10); assert.ok(side.dist < straight.dist * .85, `${side.dist.toFixed(0)} m sideways, ${straight.dist.toFixed(0)} m straight`); between((120 / 3.6) ** 2 / (2 * side.dist) / G, .95, 1.7, 'average g sideways'); assert.ok(Math.abs(side.car.h) > .7, `ended at ${(side.car.h * 57.3).toFixed(0)} degrees`);
});
test('gravel: you can crawl out on the gas, slowly', () => { const a = go(S.GRAVEL, 0, { throttle: 1 }, 9); between(a.at(4), 7, 30, 'km/h after 4 s'); between(a.at(8.5), 14, 42, 'crawling speed'); const pro = go(S.GRAVEL, 0, { throttle: 1 }, 6, { assist: 'pro' }); assert.ok(pro.at(5) < a.at(5) + 1, 'spinning the wheels wildly is not faster');
  between(go(S.GRAVEL, 100, { throttle: 1 }, 10).at(9), 35, 55, 'km/h the gas can hold for a car that keeps rolling'); const dug = go(S.GRAVEL, 0, { throttle: 1 }, 12, { assist: 'pro' }).at(11); assert.ok(dug < 20, `without traction help a floored pedal digs in: ${dug.toFixed(0)} km/h`); });
test('gravel: at a crawl the wheels do steer, so you can drive back to the track', () => {
  let h = 0, turned = 0, dist = 0; const a = go(S.GRAVEL, 14, { throttle: 1, steer: 1 }, 8, { each: c => { turned += Track.wrapPi(c.h - h); h = c.h; } }); between(a.dist / Math.abs(turned), 9, 22, 'turning radius in metres');
  require('../game/data/monza.js'); const t = new Track(TRACK_DATA.monza);
  for (const [s, side] of [[2290, 1], [3790, -1], [660, -1]]) { const c = new Vehicle(t, { assist: 'normal' }); c.place(s, side * (t.val(t.W, s) + 12), 0); c.h = t.heading(s) + side * .5; let back; for (let i = 0; i < 240 * 30 && !back; i++) { const j = t.idx(c.s + 14), a = Track.wrapPi(Math.atan2(t.LX[j] - c.x, t.LZ[j] - c.z) - c.h); c.step(DT, { steer: Math.max(-1, Math.min(1, a * 2)), throttle: 1, brake: 0 }); if (c.ground.every(g => g >= 2)) back = i / 240; } between(back, 2.5, 11, `seconds to drive out from 8 m deep at ${s}`); }
});
test('gravel starts where the picture shows stones, after a strip of tarmac', () => {
  require('../game/data/monza.js'); const t = new Track(TRACK_DATA.monza), i = t.SL.findIndex((k, j) => k === S.GRAVEL && !t.KL[j] && t.WL[j] > t.W[j] + 8), s = i * t.ds, w = t.W[i];
  assert.equal(t.surface(s, w - .2), S.ROAD); assert.equal(t.surface(s, w + 1.5), S.TARMAC); assert.equal(t.surface(s, w + Track.APRON - .2), S.TARMAC); assert.equal(t.surface(s, w + Track.APRON + .2), S.GRAVEL);
});

// ---------- grass and what comes after ----------
test('grass: slicks find almost no grip', () => {
  const g = go(S.GRASS, 200, { brake: 1 }, 14), r = go(S.ROAD, 200, { brake: 1 }, 14); assert.ok(g.dist > r.dist * 2.8, `${g.dist.toFixed(0)} m, tarmac ${r.dist.toFixed(0)} m`); assert.ok(g.dist < 320); const gas = go(S.GRASS, 200, { throttle: 1 }, 3); assert.ok(gas.at(2.9) < 212, `gains speed on grass: ${gas.at(2.9).toFixed(0)}`);
  assert.ok(go(S.GRASS, 200, {}, 14).dist > go(S.GRAVEL, 200, {}, 14).dist * 1.5, 'grass slows a rolling car much less than gravel');
});
test('two wheels on the grass at speed: the car pulls, but there is time to catch it', () => {
  const half = (s, d) => d > .5 ? S.GRASS : S.ROAD;
  for (const kmh of [150, 250, 310]) { const gas = go(half, kmh, { throttle: 1 }, .5), brake = go(half, kmh, { brake: .6 }, .5); between(Math.abs(gas.car.x), .02, .50, `${kmh} km/h on the gas, metres in half a second`); between(Math.abs(brake.car.x), .02, .75, `${kmh} km/h on the brakes, metres`); assert.ok(Math.abs(brake.car.h) < .16, `${kmh} km/h on the brakes turns ${(brake.car.h * 57.3).toFixed(0)} degrees`); }
  let most = 0; go(half, 200, { brake: .7 }, 2, { assist: 'pro', each: c => { most = Math.max(most, Math.abs(c.h)); } }); assert.ok(most > .8, `without helpers, braking with two wheels on the grass spins the car: only ${(most * 57.3).toFixed(0)} degrees`);
});
test('dirty tyres: less grip after an excursion, clean again within a few hundred metres', () => {
  const corner = dirty => { let ground = dirty ? S.GRAVEL : S.ROAD; const c = new Vehicle(flat(() => ground), {}); c.place(0, 0, 45); while (c.z < 42) c.step(DT, { ...NONE, throttle: 1 }); ground = S.ROAD; const peak = [0, 0]; c.place(c.z, 0, 45); for (let i = 0; i < 240 * 14; i++) { c.step(DT, { steer: 1, throttle: c.speed < 45 ? .8 : 0, brake: 0 }); const k = i < 240 ? 0 : i > 240 * 11 ? 1 : -1; if (k >= 0) peak[k] = Math.max(peak[k], Math.abs(c.fay)); } return peak; };
  const clean = corner(false), dirty = corner(true); between(dirty[0] / clean[0], .84, .95, 'share of the grip right after gravel'); between(dirty[1] / clean[1], .98, 1.02, 'share later on');
});

// ---------- the car itself ----------
test('tyres build up force gradually, peak, then let go gently', () => { const f = Vehicle.curve; between(f(.25), .45, .57, 'a quarter of the way'); between(f(.5), .78, .88, 'half way'); between(f(1), .995, 1, 'peak'); between(f(2), .88, .96, 'twice the peak slip'); between(f(8), .74, .84, 'fully sliding'); });
test('a knock at 200 km/h swings the car and settles, neither slot car nor pendulum', () => { for (const [assist, least] of [['easy', .05], ['normal', .07], ['pro', .07]]) { let last = 0; go(S.ROAD, 200, { throttle: .4 }, 3, { assist, each: (c, t) => { if (t === 0) { c.r = .8; c.vy = 1.5; } if (Math.abs(c.r) > .04 || Math.abs(c.vy / c.vx) > .003) last = t; } }); between(last, least, .60, `${assist}: seconds to settle`); } });
test('a real spin stays a spin, helpers or not', () => { const a = go(S.ROAD, 180, { brake: 1 }, 10, { slide: 1.25, each: (c, t) => { if (t === 0) c.r = 2.4; } }); between(a.dist, 65, 150, 'metres to stop'); assert.ok(Math.abs(Track.wrapPi(a.car.h)) > .5, 'the helpers must not turn it straight like magic'); });
test('lifting off slows the car like an F1 car', () => { const g = kmh => { const a = go(S.ROAD, kmh, {}, 1); return (a.at(.3) - a.at(.8)) / 3.6 / .5 / G; }; between(g(300), .80, 1.25, 'g at 300'); between(g(200), .50, .85, 'g at 200'); between(g(100), .28, .55, 'g at 100'); });
