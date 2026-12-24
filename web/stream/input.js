// Maus und Tastatur als Controller. Ersetzt navigator.getGamepads() auf der Stream-Seite;
// ein echter Controller funktioniert parallel weiter.

const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15, HOME: 16 };
const FULL_SPEED = 2600; // Mauspunkte pro Sekunde fuer vollen Stickausschlag bei Empfindlichkeit 1

class PadInput {
  constructor(settings) {
    this.set = settings;
    this.profile = 'foot';
    this.held = new Map();   // Taste -> Aktion beim Druecken, damit ein Profilwechsel nichts haengen laesst
    this.pulse = new Map();  // Mausrad und Schnellknoepfe: Aktion -> Endzeit
    this.latch = null;       // Schnellknopf, der gedrueckt bleibt, bis ein Mausklick ihn loest
    this.pend = [0, 0];
    this.steer = 0;
    this.last = 0;
    this.locked = false;
    this.axes = [0, 0, 0, 0];
    this.vals = new Array(17).fill(0);
    this.real = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : () => [];
    this.pad = this.makePad();
    navigator.getGamepads = () => this.poll(performance.now());
  }

  makePad() {
    const pad = Object.create(typeof Gamepad === 'function' ? Gamepad.prototype : Object.prototype);
    const def = (k, v) => Object.defineProperty(pad, k, { value: v, writable: true, enumerable: true, configurable: true });
    def('id', 'Xbox 360 Controller (XInput STANDARD GAMEPAD)');
    def('index', 0); def('connected', true); def('mapping', 'standard'); def('timestamp', 0);
    def('axes', this.axes); def('buttons', this.vals.map(() => ({ pressed: false, touched: false, value: 0 })));
    def('vibrationActuator', { type: 'dual-rumble', effects: ['dual-rumble'], playEffect: async (...a) => { const r = this.realPad(); return r && r.vibrationActuator ? r.vibrationActuator.playEffect(...a) : 'complete'; }, reset: async () => 'complete' });
    return pad;
  }

  realPad() { return Array.from(this.real() || []).find(p => p && p.connected && p.mapping === 'standard') || null; }

  announce() {
    const e = new Event('gamepadconnected');
    Object.defineProperty(e, 'gamepad', { value: this.pad });
    window.dispatchEvent(e);
  }

  apply(settings) {
    const was = this.set.mouseOn;
    this.set = settings;
    if (!settings.mouseOn) this.releaseAll();
    if (settings.mouseOn && !was) this.announce();
  }

  releaseAll() { this.held.clear(); this.pulse.clear(); this.latch = null; this.pend = [0, 0]; this.steer = 0; }

  // Controller-Taste fuer eine feste Dauer druecken (Schnellknoepfe); wirkt auch bei freier Maus
  press(act, ms) { this.pulse.set(act, performance.now() + ms); }

  setLocked(on) { this.locked = on; if (!on) this.releaseAll(); }

  // Taste oder Mausknopf; liefert true, wenn sie belegt ist
  key(code, down) {
    if (!down) return this.held.delete(code);
    if (this.held.has(code)) return true;
    const act = this.set.bind[this.profile][code];
    if (!act) return false;
    if (act === 'PROFILE') { this.toggleProfile(); this.held.set(code, act); return true; }
    this.held.set(code, act);
    return true;
  }

  toggleProfile() { this.setProfile(this.profile === 'foot' ? 'drive' : 'foot', 'user'); }

  // by: 'user' (Feststelltaste) oder 'auto' (am Bild erkannt)
  setProfile(p, by) {
    if (p === this.profile) return;
    this.profile = p;
    this.steer = 0;
    // Gehaltene Tasten gelten sofort in der neuen Belegung: Wer beim Einsteigen schon W haelt, gibt Gas
    const map = this.set.bind[p];
    for (const [code, act] of [...this.held]) {
      if (act === 'PROFILE') continue;
      if (map[code] && map[code] !== 'PROFILE') this.held.set(code, map[code]); else this.held.delete(code);
    }
    if (this.onprofile) this.onprofile(p, by);
  }

  wheel(dy, now) {
    const act = this.set.bind[this.profile][dy < 0 ? 'WheelUp' : 'WheelDown'];
    // 70 ms: lang genug, dass ein Spiel mit 30 FPS den Druck sicher sieht
    if (act && (this.pulse.get(act) || 0) <= now) this.pulse.set(act, now + 70);
  }

  move(dx, dy) { this.pend[0] += dx; this.pend[1] += dy * this.set.sensY * (this.set.invertY ? -1 : 1); }

  // Mausweg -> Stick. Der Weg fliesst in einen Speicher, den der Stick gleichmaessig leert:
  // so geht bis zum Vollausschlag keine Bewegung verloren.
  look(dt) {
    const s = this.set, max = FULL_SPEED / s.sens;
    let len = Math.hypot(this.pend[0], this.pend[1]);
    if (len < 0.25) { this.pend = [0, 0]; return [0, 0]; }
    const cap = max * 0.12; // Nachlauf nach einem schnellen Schwenk begrenzen
    if (len > cap) { this.pend = this.pend.map(v => v * cap / len); len = cap; }
    const rate = Math.min(len / (s.smoothMs / 1000), max);
    const dir = [this.pend[0] / len, this.pend[1] / len];
    const used = Math.min(len, rate * dt);
    this.pend = [this.pend[0] - dir[0] * used, this.pend[1] - dir[1] * used];
    const mag = s.deadzone + (1 - s.deadzone) * Math.pow(rate / max, 1 / s.curve);
    return [dir[0] * mag, dir[1] * mag];
  }

  update(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    if (dt < 0.001) return;
    this.last = now;
    const v = this.vals.fill(0);
    let x = 0, y = 0, walk = false;
    const acts = [...this.held.values()];
    for (const [a, end] of this.pulse) { if (end > now) acts.push(a); else this.pulse.delete(a); }
    if (this.latch) acts.push(this.latch);
    for (const a of acts) {
      if (a === 'LS_UP') y -= 1; else if (a === 'LS_DOWN') y += 1;
      else if (a === 'LS_LEFT') x -= 1; else if (a === 'LS_RIGHT') x += 1;
      else if (a === 'WALK') walk = true;
      else if (a in BTN) v[BTN[a]] = 1;
    }
    x = Math.max(-1, Math.min(1, x)); y = Math.max(-1, Math.min(1, y));
    if (this.profile === 'drive') {
      // Lenkung laeuft weich an, statt bei jedem Tippen voll einzuschlagen
      const turning = x !== 0 && Math.sign(x) === (Math.sign(this.steer) || Math.sign(x));
      const step = dt / (turning ? 0.28 : 0.10);
      this.steer += Math.max(-step, Math.min(step, x - this.steer));
      x = Math.abs(this.steer) < 0.01 ? 0 : Math.sign(this.steer) * (0.18 + 0.82 * Math.abs(this.steer));
    } else {
      const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      if (walk) { x *= 0.5; y *= 0.5; }
    }
    const [rx, ry] = this.look(dt);
    this.axes = [x, y, rx, ry];
  }

  poll(now) {
    if (!this.set.mouseOn) return this.real();
    this.update(now);
    const r = this.realPad(), pad = this.pad;
    const pick = (a, b) => Math.abs(b) > Math.abs(a) ? b : a;
    pad.axes = this.axes.map((a, i) => r ? pick(a, r.axes[i] || 0) : a);
    pad.buttons = this.vals.map((a, i) => {
      const val = Math.max(a, r && r.buttons[i] ? r.buttons[i].value : 0);
      return { pressed: val > 0.1, touched: val > 0, value: val };
    });
    pad.timestamp = now;
    return [pad, null, null, null];
  }
}
