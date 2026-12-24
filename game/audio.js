// All sound is made here, live: a V6 firing three times per turn, wind, tyres, kerbs, rivals, beeps. No recordings.
class Sound {
  constructor() { this.ctx = null; this.volume = .7; this.muted = false; }
  /** Browsers only allow sound after a press or click. Safe to call again and again. */
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; let c; try { c = this.ctx = new AC(); } catch (e) { return; }
    const out = this.out = c.createGain(), comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; out.connect(comp); comp.connect(c.destination); out.gain.value = 0;
    this.bus = c.createGain(); this.bus.gain.value = 0; this.bus.connect(out); // everything on track; menus stay silent
    const n = c.sampleRate * 2, buf = this.noise = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const wave = this.wave = c.createPeriodicWave(new Float32Array(14), new Float32Array([0, 1, .72, .58, .34, .40, .22, .26, .12, .15, .08, .10, .05, .06]));
    const drive = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; drive[i] = Math.tanh(x * 2.6) * .8; }
    const engine = (gain) => { const a = c.createOscillator(), b = c.createOscillator(), h = c.createOscillator(), sh = c.createWaveShaper(), f = c.createBiquadFilter(), g = c.createGain(), hg = c.createGain(), pre = c.createGain(); a.setPeriodicWave(wave); b.setPeriodicWave(wave); h.type = 'sawtooth'; hg.gain.value = .35; pre.gain.value = .55; sh.curve = drive; f.type = 'lowpass'; f.Q.value = .8; g.gain.value = 0; a.connect(pre); b.connect(pre); h.connect(hg); hg.connect(pre); pre.connect(sh); sh.connect(f); f.connect(g); [a, b, h].forEach(o => o.start()); return { a, b, h, f, g, gain }; };
    this.me = engine(.34); this.me.g.connect(this.bus);
    this.others = [0, 1, 2].map(() => { const e = engine(.26); e.pan = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); e.g.connect(e.pan); e.pan.connect(this.bus); return e; });
    const hiss = (type, freq, q) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.bus); s.start(0, Math.random()); return { f, g }; };
    this.wind = hiss('bandpass', 500, .5); this.squeal = hiss('bandpass', 1050, 7); this.road = hiss('lowpass', 160, 1); this.stones = hiss('bandpass', 2300, .7);
    this.whine = c.createOscillator(); this.whine.type = 'sine'; this.whineG = c.createGain(); this.whineG.gain.value = 0; this.whine.connect(this.whineG); this.whineG.connect(this.bus); this.whine.start();
    this.kerb = c.createOscillator(); this.kerb.type = 'square'; this.kerb.frequency.value = 58; this.kerbG = c.createGain(); this.kerbG.gain.value = 0; const kf = c.createBiquadFilter(); kf.type = 'lowpass'; kf.frequency.value = 210; this.kerb.connect(kf); kf.connect(this.kerbG); this.kerbG.connect(this.bus); this.kerb.start();
    this.level();
  }
  level() { if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, .05); }
  live(on) { if (this.ctx) this.bus.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, .08); }
  tune(e, rpm, load, vol) { const t = this.ctx.currentTime, f = rpm / 60 * 3, s = (p, v, k = .018) => p.setTargetAtTime(v, t, k); s(e.a.frequency, f); s(e.b.frequency, f * 1.006); s(e.h.frequency, f / 2); s(e.f.frequency, 700 + load * 3600 + rpm * .16); s(e.g.gain, vol * e.gain * (.42 + .58 * load), .03); }
  /** Once per frame while driving. near: [{ dist, side (-1..1), speed, closing }] */
  drive(car, throttle, near) {
    if (!this.ctx) return; const t = this.ctx.currentTime, s = (p, v, k = .04) => p.setTargetAtTime(v, t, k), v = car.speed;
    this.tune(this.me, car.rpm, car.shift > 0 ? .15 : throttle, 1); s(this.whine.frequency, 900 + v * 58); s(this.whineG.gain, Math.min(.020, v * .0004) * (car.boosting ? 2.4 : 1));
    s(this.wind.g.gain, Math.min(.30, v * v * .000034)); s(this.wind.f.frequency, 380 + v * 9); s(this.squeal.g.gain, Math.min(.34, car.scrub * .30 + car.lock * .22)); s(this.squeal.f.frequency, 860 + Math.min(500, v * 6) + car.lock * 200);
    const off = car.ground.some(g => g < 2), kerb = car.ground.some(g => g === 4); s(this.road.g.gain, Math.min(.35, v * .0032) + (off ? .25 : 0)); s(this.stones.g.gain, off ? Math.min(.22, v * .006) : 0); s(this.kerbG.gain, kerb ? Math.min(.24, v * .006) : 0, .015); s(this.kerb.frequency, 26 + v * 1.1);
    this.others.forEach((e, i) => { const o = near[i]; if (!o || o.dist > 130) { s(e.g.gain, 0, .1); return; } const gear = Math.max(1, Math.min(8, Math.ceil(o.speed / 12.2))), rpm = (7600 + 4200 * ((o.speed / 12.2) % 1 || 1)) * (1 + Math.max(-.12, Math.min(.12, o.closing / 340))); this.tune(e, gear === 1 ? 5200 + o.speed * 500 : rpm, .8, 1 / (1 + o.dist * o.dist / 260)); if (e.pan.pan) s(e.pan.pan, o.side); });
  }
  beep(f, dur = .12, vol = .2, type = 'square', to) { if (!this.ctx || this.muted) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(g); g.connect(this.out); o.start(); o.stop(t + dur + .02); }
  burst(vol = .3, dur = .12, freq = 1400) { if (!this.ctx || this.muted) return; const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(f); f.connect(g); g.connect(this.out); s.start(t, Math.random()); s.stop(t + dur + .02); }
}
