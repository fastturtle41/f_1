const test = require('node:test'), assert = require('node:assert/strict'), Track = require('../game/track.js');
for (const id of ['monza', 'spa', 'singapore']) require(`../game/data/${id}.js`);
const T = Object.fromEntries(Object.entries(TRACK_DATA).map(([k, v]) => [k, new Track(v)]));

test('lap lengths match the real circuits', () => {
  for (const [id, real] of [['monza', 5793], ['spa', 7004], ['singapore', 4927]]) {
    const t = T[id]; let l = 0;
    for (let i = 0; i < t.N; i++) l += Math.hypot(t.X[(i + 1) % t.N] - t.X[i], t.Z[(i + 1) % t.N] - t.Z[i]);
    assert.ok(Math.abs(l - real) / real < .01, `${id} ${l}`);
  }
});
test('Spa has its hills', () => { const y = T.spa.Y, r = Math.max(...y) - Math.min(...y); assert.ok(r > 90 && r < 110, String(r)); });
test('first corners turn the right way', () => {
  const turn = (t, a, b) => { let k = 0; for (let s = a; s < b; s++) k += t.val(t.K, s); return k; };
  assert.ok(turn(T.monza, 590, 640) < -.5); assert.ok(turn(T.spa, 200, 320) < -1.5); assert.ok(turn(T.singapore, 260, 340) > .7);
});
test('project undoes at', () => {
  for (const t of Object.values(T)) for (let s = 3; s < t.length; s += 37.3) for (const d of [-5, 0, 4]) {
    const p = t.at(s, d), q = t.project(p.x, p.z, s + 6), r = t.project(p.x, p.z);
    assert.ok(Math.abs(t.delta(s, q.s)) < .6 && Math.abs(q.d - d) < .2, `${t.id} ${s} ${d} -> ${q.s} ${q.d}`);
    assert.ok(Math.abs(t.delta(s, r.s)) < .6, `${t.id} global ${s} -> ${r.s}`);
  }
});
test('racing line stays on the road and walls stay off it', () => {
  for (const t of Object.values(T)) for (let i = 0; i < t.N; i++) { assert.ok(Math.abs(t.LINE[i]) < t.W[i] - .8); assert.ok(t.WL[i] > t.W[i] + .7 && t.WR[i] > t.W[i] + .7, `${t.id} ${i}`); }
});
test('pit lane leaves and rejoins the road, on the correct side, without kinks', () => {
  for (const t of Object.values(T)) {
    const p = t.pit, n = p.n;
    for (const [i, s] of [[0, p.in], [n - 1, p.out]]) { const q = t.project(p.X[i], p.Z[i]); assert.ok(Math.abs(q.d) < t.val(t.W, s) && Math.sign(q.d) === p.side, `${t.id} end ${i} d=${q.d}`); }
    for (let i = 1; i < n; i++) assert.ok(Math.abs(Track.wrapPi(p.H[i] - p.H[i - 1])) < .12, `${t.id} kink at ${i}`);
    const mid = t.project(p.X[p.box[5]], p.Z[p.box[5]]); assert.ok(Math.abs(mid.d) > 15, `${t.id} boxes too close: ${mid.d}`);
    for (let i = 1; i < n; i++) { const step = t.delta(p.S[i - 1], p.S[i]); assert.ok(step >= -1e-6 && step < 16, `${t.id} lane position jumps ${step.toFixed(1)} m at ${i}`); }
    assert.ok(Math.abs(t.delta(p.S[n - 1], t.project(p.X[n - 1], p.Z[n - 1]).s)) < 6, `${t.id} lane ends at the wrong place`);
    assert.ok(p.box[10] > p.from && p.box[0] < p.to, `${t.id} boxes outside the speed limit`); assert.equal(p.box.length, 11); for (let i = 1; i < 11; i++) assert.ok(p.box[i - 1] - p.box[i] >= 11, `${t.id} boxes overlap ${p.box}`);
  }
});
test('no barrier and no pit road cuts across another part of the track', () => {
  for (const t of Object.values(T)) {
    for (let i = 0; i < t.N; i += 5) for (const side of [1, -1]) { const s = i * t.ds, p = t.at(s, side * t.wall(s, side)), q = t.project(p.x, p.z); assert.ok(Math.abs(q.d) > t.val(t.W, q.s) + .5, `${t.id}: barrier at ${s.toFixed(0)} side ${side} stands on the road at ${q.s.toFixed(0)} (d ${q.d.toFixed(1)})`); }
    const p = t.pit; for (let i = 90; i < p.n - 90; i += 3) { const q = t.project(p.X[i], p.Z[i]); assert.ok(Math.abs(q.d) > t.val(t.W, q.s) + 2, `${t.id}: pit road on the track at ${q.s.toFixed(0)} (d ${q.d.toFixed(1)}, step ${i} of ${p.n})`); }
  }
});
test('straights are found', () => { assert.ok(T.monza.wings.length >= 3); assert.ok(T.spa.wings.length >= 2); assert.ok(T.singapore.wings.length >= 2); });
module.exports = T;
