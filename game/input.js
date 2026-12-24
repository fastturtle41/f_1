// Controller, keyboard and touch, turned into one set of controls for the car and one set of presses for the menus.
const Input = (() => {
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  // Standard layout (Xbox / PlayStation names)
  const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
  const KEYS = {
    ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'stop', KeyS: 'stop', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    KeyE: 'up', ShiftLeft: 'up', ShiftRight: 'up', KeyQ: 'down', ControlLeft: 'down', Space: 'boost', KeyF: 'wing', KeyC: 'camera', KeyB: 'back', KeyP: 'pit', KeyR: 'reset', Escape: 'pause', Enter: 'ok', KeyM: 'mute',
  };
  // what each controller button does on track
  const PADMAP = { up: PAD.A, down: PAD.X, boost: PAD.B, wing: PAD.Y, back: PAD.LB, camera: PAD.RB, reset: PAD.VIEW, pause: PAD.MENU, pit: PAD.UP };

  /** Stick to steering: ignore the loose middle, stay gentle near the centre, reach full lock at the edge. */
  function stick(x, dead = .08, curve = 1.45) { const a = Math.abs(x); if (a <= dead) return 0; return Math.sign(x) * Math.pow(Math.min(1, (a - dead) / (.96 - dead)), curve); }
  const trigger = v => v < .04 ? 0 : Math.min(1, (v - .04) / .93);

  class Input {
    constructor({ getPads, target } = {}) {
      this.getPads = getPads || (() => navigator.getGamepads()); this.keys = new Set(); this.pressed = new Set(); this.touch = { steer: 0, gas: 0, stop: 0, on: false };
      this.steer = 0; this.gas = 0; this.stop = 0; this.device = 'keyboard'; this.pad = null; this.padName = ''; this.blocked = false; this.lost = false; this.was = {}; this.nav = { dir: '', at: 0 }; this.sense = 1; this.rumbleOn = true; this.lastRumble = 0;
      if (target) this.listen(target);
    }
    listen(w) {
      w.addEventListener('keydown', e => { const k = KEYS[e.code]; if (!k || e.ctrlKey && e.code !== 'ControlLeft' || e.metaKey || e.altKey) return; if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '')) return; e.preventDefault(); if (!e.repeat) this.pressed.add(k); if (e.repeat && ['gas', 'stop', 'left', 'right'].includes(k)) this.pressed.add(k + '+'); this.keys.add(k); this.device = 'keyboard'; });
      w.addEventListener('keyup', e => { const k = KEYS[e.code]; if (k) this.keys.delete(k); });
      w.addEventListener('blur', () => this.keys.clear());
    }
    readPad() {
      let list; try { list = this.getPads(); this.blocked = false; } catch (e) { this.blocked = true; list = []; }
      let best = null; for (const p of list || []) if (p && p.connected !== false && p.buttons && p.buttons.length >= 8 && (!best || p.timestamp > best.timestamp)) best = p;
      if (this.pad && !best) { this.lost = true; this.padWas = {}; } this.pad = best; if (best) this.padName = best.id; return best;
    }
    /** Read everything once per frame. dt in seconds, speed in m/s. Returns { steer (+ = left), throttle, brake, up, down, boost, wing } */
    poll(dt, speed = 0) {
      const p = this.readPad(), k = this.keys, val = i => p && p.buttons[i] ? (typeof p.buttons[i] === 'number' ? p.buttons[i] : p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0)) : 0, down = i => val(i) > .5;
      this.padWas ||= {}; this.padHit = {};
      if (p) for (const i of Object.values(PAD)) { const d = down(i); if (d && !this.padWas[i]) { this.padHit[i] = true; this.device = 'pad'; } this.padWas[i] = d; }
      const sx = p ? stick(p.axes[0] || 0) : 0; if (p && (Math.abs(sx) > .3 || val(PAD.RT) > .3 || val(PAD.LT) > .3)) this.device = 'pad';

      let steer, gas, stop;
      if (this.device === 'pad' && p) {
        // a stick can jump from side to side in no time; hands on a wheel cannot
        const rate = (5.2 - 2.4 * clamp(speed / 85, 0, 1)) * dt, want = -clamp(sx * this.sense, -1, 1); this.steer += clamp(want - this.steer, -rate, rate); steer = this.steer; gas = trigger(val(PAD.RT)); stop = trigger(val(PAD.LT));
      } else if (this.touch.on) {
        const rate = 4.4 * dt; this.steer += clamp(-this.touch.steer - this.steer, -rate, rate); steer = this.steer; gas = this.touch.gas; stop = this.touch.stop; this.device = 'touch';
      } else {
        // keys are all or nothing, so ease them in: slower at speed, quick to let go and to change sides
        const want = (k.has('left') ? 1 : 0) - (k.has('right') ? 1 : 0), fast = clamp(speed / 85, 0, 1), back = want === 0 || want * this.steer < 0, rate = (back ? 6.0 : 2.7 - 1.0 * fast) * dt * this.sense;
        this.steer += clamp(want - this.steer, -rate, rate); steer = this.steer;
        this.gas += clamp((k.has('gas') ? 1 : 0) - this.gas, -dt * 12, dt * 5); this.stop += clamp((k.has('stop') ? 1 : 0) - this.stop, -dt * 14, dt * 7); gas = this.gas; stop = this.stop;
      }
      const hit = n => this.pressed.has(n) || this.padHit[PADMAP[n]] || false;
      const out = { steer, throttle: gas, brake: stop, up: hit('up'), down: hit('down'), wing: hit('wing'), boost: k.has('boost') || down(PADMAP.boost) || !!this.touch.boost };
      this.hits = { camera: hit('camera'), reset: hit('reset'), pause: hit('pause'), pit: hit('pit') || !!this.padHit[PAD.DOWN] && 'pit', mute: hit('mute') }; this.lookBack = k.has('back') || down(PADMAP.back);
      return out;
    }
    /** Menu presses for this frame: 'up' 'down' 'left' 'right' 'ok' 'back'. Holding a direction repeats. */
    menu(now) {
      const p = this.readPad(), out = [], val = i => p && p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0; this.padWas ||= {};
      const ax = p ? p.axes[0] || 0 : 0, ay = p ? p.axes[1] || 0 : 0; let dir = val(PAD.UP) > .5 || ay < -.6 ? 'up' : val(PAD.DOWN) > .5 || ay > .6 ? 'down' : val(PAD.LEFT) > .5 || ax < -.6 ? 'left' : val(PAD.RIGHT) > .5 || ax > .6 ? 'right' : '';
      if (dir !== this.nav.dir) { this.nav = { dir, at: now + 380 }; if (dir) { out.push(dir); this.device = 'pad'; } } else if (dir && now >= this.nav.at) { this.nav.at = now + 110; out.push(dir); }
      for (const [i, n] of [[PAD.A, 'ok'], [PAD.MENU, 'start'], [PAD.B, 'back'], [PAD.LB, 'prev'], [PAD.RB, 'next']]) { const d = val(i) > .5; if (d && !this.padWas[i]) { out.push(n); this.device = 'pad'; } this.padWas[i] = d; }
      for (const [k, n] of [['gas', 'up'], ['stop', 'down'], ['left', 'left'], ['right', 'right'], ['ok', 'ok'], ['boost', 'ok'], ['pause', 'back']]) if (this.pressed.has(k) || this.pressed.has(k + '+')) out.push(n);
      this.pressed.clear(); return out;
    }
    endFrame() { this.pressed.clear(); }
    clear() { this.keys.clear(); this.pressed.clear(); this.steer = this.gas = this.stop = 0; if (this.pad) for (const i of Object.values(PAD)) this.padWas[i] = true; }
    rumble(strong, weak, ms, now) {
      const p = this.pad, a = p && p.vibrationActuator; if (!a || !this.rumbleOn || this.device !== 'pad' || strong + weak < .03 || now - this.lastRumble < 45) return; this.lastRumble = now;
      try { const r = a.playEffect('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) }); r && r.catch && r.catch(() => {}); } catch (e) { /* no rumble motor */ }
    }
  }
  Input.PAD = PAD; Input.stick = stick; Input.trigger = trigger;
  return Input;
})();
if (typeof module !== 'undefined') module.exports = Input;
