const test = require('node:test'), assert = require('node:assert/strict');
const Input = require('../game/input.js'), Track = require('../game/track.js'), Vehicle = require('../game/vehicle.js'), P = Input.PAD;
const pad = () => ({ id: 'Test pad', connected: true, timestamp: 1, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })) });
const press = (p, i, v = 1) => { p.buttons[i] = { value: v, pressed: v > .5 }; };

test('stick has a dead middle, a gentle centre and full lock', () => { assert.equal(Input.stick(.05), 0); assert.equal(Input.stick(-.05), 0); assert.ok(Input.stick(.4) < .4 && Input.stick(.4) > .1); assert.equal(Input.stick(1), 1); assert.equal(Input.stick(-1), -1); });
test('triggers are pedals; stick right steers right', () => {
  const p = pad(), i = new Input({ getPads: () => [null, p] }); press(p, P.RT, .6); press(p, P.LT, .2); p.axes[0] = 1; let c; for (let k = 0; k < 60; k++) c = i.poll(1 / 60, 20);
  assert.ok(Math.abs(c.throttle - .6) < .05); assert.ok(c.brake > .1 && c.brake < .25); assert.ok(c.steer < -.95, 'right is negative'); assert.equal(i.device, 'pad');
});
test('buttons fire once per press, boost works while held', () => { const p = pad(), i = new Input({ getPads: () => [p] }); press(p, P.A); press(p, P.B); assert.equal(i.poll(.016).up, true); assert.ok(!i.poll(.016).up); assert.equal(i.poll(.016).boost, true); press(p, P.A, 0); i.poll(.016); press(p, P.A); assert.equal(i.poll(.016).up, true); });
test('unplugging the controller lets go of the pedals and is reported', () => { const p = pad(); let on = true; const i = new Input({ getPads: () => on ? [p] : [null] }); press(p, P.RT); i.poll(.016); assert.ok(i.poll(.016).throttle > .9); on = false; const c = i.poll(.016); assert.equal(c.throttle, 0); assert.equal(c.brake, 0); assert.equal(i.lost, true); });
test('a page that forbids controllers does not break the game', () => { const i = new Input({ getPads: () => { throw new Error('SecurityError'); } }); assert.equal(i.poll(.016).throttle, 0); assert.equal(i.blocked, true); });
test('menus: one step per push, then repeat while held; A confirms, B goes back', () => { const p = pad(), i = new Input({ getPads: () => [p] }); press(p, P.DOWN); assert.deepEqual(i.menu(0), ['down']); assert.deepEqual(i.menu(100), []); assert.deepEqual(i.menu(400), ['down']); assert.deepEqual(i.menu(450), []); press(p, P.DOWN, 0); i.menu(500); p.axes[1] = -1; assert.deepEqual(i.menu(520), ['up']); p.axes[1] = 0; press(p, P.A); assert.deepEqual(i.menu(540), ['ok']); assert.deepEqual(i.menu(560), []); });

// Can ordinary hands keep this car on the road? A driver with a shaky stick or only four keys, who reacts about a tenth of a second late.
function rough(id, device, assist, seed) {
  require(`../game/data/${id}.js`); const t = rough[id] ||= new Track(TRACK_DATA[id]); let r = seed * 9973 + 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const gain = 1 + rnd() * .15, delay = 5 + Math.floor(rnd() * 4), grip = .78 + rnd() * .12, w = 1.7 + rnd() * .16, car = new Vehicle(t, { assist, fuel: 6, tyre: 'medium' }), v = t.profile(Vehicle.limits(t, { tyre: 'medium', grip })), p = pad(), i = new Input({ getPads: () => device === 'pad' ? [p] : [] });
  car.place(t.spawn[0], t.val(t.LINE, t.spawn[0]), t.spawn[1] * .8); const late = []; let off = 0, laps = 0, prev = car.s, slide = 0;
  for (let f = 0; f < 60 * 160; f++) {
    const sp = Math.max(car.speed, 5), here = t.idx(car.s), rel = Track.wrapPi(car.h + Math.atan2(car.vy, sp) - t.LH[here]), kap = t.LK[t.idx(car.s + sp * (delay / 60 + .14))] + ((t.LINE[here] - car.d) * w * w - sp * Math.sin(rel) * 1.6 * w) / (sp * sp);
    late.push({ need: kap * sp * sp / Math.max(9, 18 + sp * sp * (.0055 + 1.8 * t.KV[t.idx(car.s + sp * (delay / 60 + .1))])) * gain + (sp < 40 ? kap * 5 : 0) + (rnd() - .5) * .04, e: v[t.idx(car.s + sp * .16)] - sp }); const q = late[Math.max(0, late.length - delay)];
    if (device === 'pad') { p.axes[0] = -Math.max(-1, Math.min(1, Math.sign(q.need) * (Math.min(1, Math.abs(q.need)) ** .69 * .88 + .08))); press(p, P.RT, q.e > .5 ? 1 : 0); press(p, P.LT, q.e < -1 ? Math.min(1, -q.e * .4) : 0); i.device = 'pad'; }
    else { i.keys.clear(); if (q.need > i.steer + .03) i.keys.add('left'); if (q.need < i.steer - .03) i.keys.add('right'); if (q.e > .5) i.keys.add('gas'); if (q.e < -1.5) i.keys.add('stop'); }
    const c = i.poll(1 / 60, car.speed); for (let k = 0; k < 4; k++) car.step(1 / 240, c);
    slide = Math.max(slide, car.vx > 8 ? Math.abs(Math.atan2(car.vy, car.vx)) : 0); if (car.ground.every(g => g < 3)) off += 1 / 60; if (prev > t.length - 200 && car.s < 200 && ++laps === 2) break; prev = car.s;
  }
  return { off, laps, slide };
}
for (const id of ['monza', 'spa', 'singapore']) for (const device of ['pad', 'keys']) test(`rough hands on ${device} get round ${id}`, () => {
  for (const assist of ['easy', 'normal']) for (const seed of [1, 5, 9]) { const r = rough(id, device, assist, seed); assert.equal(r.laps, 2, `${assist} ${seed}`); assert.ok(r.off < 1.5, `${assist} ${seed} off for ${r.off.toFixed(1)} s`); assert.ok(r.slide < .35, `${assist} ${seed} slid ${(r.slide * 57).toFixed(0)} degrees`); }
});
