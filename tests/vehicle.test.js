const test = require('node:test'), assert = require('node:assert/strict');
const Track = require('../game/track.js'), Vehicle = require('../game/vehicle.js'), Bot = require('../game/bot.js');
const load = id => { require(`../game/data/${id}.js`); return new Track(TRACK_DATA[id]); };
const monza = load('monza'), DT = 1 / 240;
const between = (x, a, b, what) => assert.ok(x >= a && x <= b, `${what}: ${x} not in ${a}..${b}`);

// An endless flat skid pad, so the car can be measured without corners in the way.
function pad(aero = Track.INFO.spa.aero) {
  const t = Object.create(Track.prototype);
  Object.assign(t, { aero, SLOPE: [0], KV: [0], W: [1e9], wings: [], idx: () => 0, heading: () => 0, surface: () => 3, wall: () => 1e9, inWingZone: () => false, project: (x, z) => ({ s: z, d: x }), at: (s, d) => ({ x: d, z: s, h: 0, y: 0 }), wrap: s => s });
  return t;
}
const sim = (car, seconds, controls, each) => { for (let i = 0; i < seconds * 240; i++) { car.step(DT, typeof controls === 'function' ? controls(car, i * DT) : controls); if (each && each(car, i * DT) === false) return; } };

test('pulls away like an F1 car', () => {
  const c = new Vehicle(pad()); let t100, t200;
  sim(c, 9, { steer: 0, throttle: 1, brake: 0 }, (c, t) => { if (!t100 && c.vx > 27.8) t100 = t; if (!t200 && c.vx > 55.6) t200 = t; });
  between(t100, 2.0, 3.2, '0-100 km/h'); between(t200, 4.0, 5.8, '0-200 km/h'); assert.ok(Math.abs(c.x) < .5, 'runs straight');
});
test('brakes from 300 km/h with 4 to 6 g at the peak', () => {
  const c = new Vehicle(pad()); c.place(0, 0, 83.3); let peak = 0, stop;
  sim(c, 6, { steer: 0, throttle: 0, brake: 1 }, (c, t) => { if (t > .1) peak = Math.max(peak, -c.fax / 9.81); if (c.vx < .5) { stop = c.z; return false; } });
  between(peak, 4, 6, 'peak g'); between(stop, 85, 150, 'stopping distance');
});
test('corners harder the faster it goes', () => {
  const lat = v => { const c = new Vehicle(pad()); c.place(0, 0, v); let best = 0; sim(c, 4, (c, t) => ({ steer: Math.min(1, t * .5), throttle: c.speed < v ? .8 : 0, brake: 0 }), c => { best = Math.max(best, Math.abs(c.fay) / 9.81); }); return best; };
  between(lat(80 / 3.6), 1.6, 2.4, 'g at 80 km/h'); between(lat(250 / 3.6), 3.4, 5.0, 'g at 250 km/h');
});
test('stands still on the brakes, and creeps back after holding them', () => {
  const c = new Vehicle(pad()); sim(c, .4, { steer: 0, throttle: 0, brake: 1 }); assert.ok(c.speed < .01);
  sim(c, 3, { steer: 0, throttle: 0, brake: 1 }); assert.ok(c.vx < -2, `reverse ${c.vx}`); sim(c, 3, { steer: 0, throttle: 1, brake: 0 }); assert.ok(c.vx > 10);
});
test('steering left turns left', () => { const c = new Vehicle(pad()); c.place(0, 0, 30); sim(c, .6, { steer: .5, throttle: .2, brake: 0 }); assert.ok(c.x > .5 && c.r > 0); });
test('helpers catch a clumsy driver; without them the car can spin', () => {
  const worst = assist => { const c = new Vehicle(pad(), { assist }); c.place(0, 0, 33); let b = 0; sim(c, 3, { steer: 1, throttle: 1, brake: 0 }, c => { b = Math.max(b, Math.abs(Math.atan2(c.vy, c.vx))); }); return b; };
  assert.ok(worst('easy') < .30, `easy ${worst('easy')}`); assert.ok(worst('normal') < .45, `normal ${worst('normal')}`); assert.ok(worst('pro') > .6, `pro ${worst('pro')}`);
});
test('worn and cold tyres grip less', () => { const c = new Vehicle(pad()); c.temp[0] = 95; const fresh = c.health(0); c.wear[0] = .6; const worn = c.health(0); c.wear[0] = .9; assert.ok(worn < fresh && c.health(0) < worn - .05); c.wear[0] = 0; c.temp[0] = 50; assert.ok(c.health(0) < fresh); });
test('walls hold at 300 km/h from every angle', () => {
  for (const id of ['monza', 'spa', 'singapore']) for (const turn of [-1.2, -.5, .5, 1.2, 3]) for (const s of [100, 640, 1700, 3000]) {
    const t = load(id), c = new Vehicle(t, { assist: 'pro' }); c.place(s, 0, 83); c.h += turn; c.vx = 83 * Math.cos(turn); c.vy = -83 * Math.sin(turn);
    sim(c, 3, { steer: .3, throttle: 1, brake: 0 }, c => { assert.ok(Number.isFinite(c.x + c.z + c.r + c.vx)); assert.ok(c.d < t.wall(c.s, 1) + .6 && -c.d < t.wall(c.s, -1) + .6, `${id} ${s} ${turn}: d=${c.d}`); });
  }
});
test('grass slows and slides', () => { const t = pad(), g = pad(); g.surface = () => 0; const run = p => { const c = new Vehicle(p); c.place(0, 0, 60); sim(c, 2, { steer: 0, throttle: 0, brake: 1 }); return c.speed; }; assert.ok(run(g) > run(t) + 10); });
test('a car stopped in the gravel can drive out again', () => { for (const [k, min] of [[0, 6], [1, 5]]) { const p = pad(); p.surface = () => k; const c = new Vehicle(p); sim(c, 5, { steer: 0, throttle: 1, brake: 0 }); assert.ok(c.vx > min, `surface ${k}: ${c.vx.toFixed(1)} m/s after 5 s`); } });
for (const [id, pole] of [['monza', 78.8], ['spa', 100.6], ['singapore', 89.2]]) test(`a clean lap of ${id} is close to a real pole time`, () => {
  const t = load(id), c = new Vehicle(t, { fuel: 6 }), b = new Bot(c), [s0, v0] = t.spawn; c.place(s0, t.val(t.LINE, s0), v0);
  const ideal = t.lapTime(t.profile(Vehicle.limits(t, { tyre: 'soft', fuel: 6 }))); between(ideal, pole * .98, pole * 1.045, 'profile');
  let start, lap, prev = c.s, off = 0, top = 0;
  sim(c, 150, () => b.controls(), (c, t1) => { if (prev > t.length - 100 && c.s < 100) { if (start !== undefined) { lap = t1 - start; return false; } start = t1; } prev = c.s; top = Math.max(top, c.vx * 3.6); if (c.ground.every(g => g < 3)) off++; });
  between(lap, pole * .99, pole * 1.10, 'driven lap'); assert.equal(off, 0, 'left the road'); if (id === 'monza') between(top, 330, 360, 'top speed');
});
