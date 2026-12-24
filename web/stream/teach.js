// Einrichtung der Tastensymbole (F2): Standbild zeigen, Rahmen um ein Controller-Symbol ziehen,
// Controller-Taste waehlen. Das Ergebnis ist sofort im Standbild zu sehen.

const CSS_TEACH = `
.teach { position: fixed; inset: 0; pointer-events: auto; background: rgba(5,6,9,.88); color: #f3f5f8; font-size: 14.5px; }
.teach canvas.still { position: fixed; cursor: crosshair; box-shadow: 0 0 0 1px rgba(255,255,255,.18), 0 20px 80px rgba(0,0,0,.6); touch-action: none; }
.teach .tcaps { position: fixed; pointer-events: none; overflow: hidden; }
.teach .sel { position: fixed; pointer-events: none; box-shadow: 0 0 0 2px #fff, 0 0 0 4px rgba(0,0,0,.6); border-radius: 3px; }
.teach .loupe { position: fixed; width: 168px; height: 168px; border-radius: 50%; pointer-events: none; box-shadow: 0 0 0 2px #fff, 0 12px 40px rgba(0,0,0,.6); image-rendering: pixelated; }
.teach .sel[hidden], .teach .loupe[hidden], .teach .pick[hidden] { display: none; }
.panel { background: rgba(16,19,26,.94); backdrop-filter: blur(28px) saturate(1.3); border-radius: 18px; box-shadow: 0 24px 70px rgba(0,0,0,.55), inset 0 0 0 1px rgba(255,255,255,.09); }
.tbar { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); display: flex; align-items: center; gap: 22px; padding: 12px 14px 12px 22px; max-width: calc(100vw - 32px); }
.tbar b { display: block; font: 600 17px 'Bahnschrift', 'Segoe UI', sans-serif; }
.tbar span { display: block; color: #a9b1be; font-size: 13px; margin-top: 3px; }
.tbar .acts { display: flex; gap: 8px; }
.teach button { flex: none; background: rgba(255,255,255,.09); color: #f3f5f8; padding: 10px 16px; border-radius: 11px; font-weight: 600; }
.teach button:hover { background: rgba(255,255,255,.16); }
.teach button.main { background: #ffb454; color: #16120a; }
.tside { position: fixed; right: 16px; top: 96px; bottom: 16px; width: 300px; padding: 18px 14px; display: flex; flex-direction: column; gap: 10px; overflow: auto; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.18) transparent; }
.tside ol { margin: 0; padding: 0 4px 0 22px; color: #a9b1be; font-size: 13px; line-height: 1.55; }
.tside ol li { margin-bottom: 6px; }
.grow { display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 10px; border-radius: 12px; background: rgba(255,255,255,.05); }
.grow canvas { width: 34px; height: 34px; object-fit: contain; border-radius: 6px; flex: none; }
.grow i { color: #6f7886; font-style: normal; }
.grow .cap { position: static; flex: none; }
.grow em { flex: 1; font-style: normal; color: #a9b1be; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.grow button { padding: 5px 9px; background: none; color: #a9b1be; border-radius: 8px; }
.grow button:hover { background: rgba(255,107,107,.2); color: #ffa39b; }
.pick { position: fixed; width: 372px; padding: 16px; }
.pick h4 { margin: 0 0 12px; font-size: 14.5px; font-weight: 600; display: flex; align-items: center; gap: 12px; }
.pick h4 canvas { width: 44px; height: 44px; object-fit: contain; border-radius: 8px; background: #000; flex: none; image-rendering: pixelated; }
.pick .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.pick .grid button { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 2px; font-size: 14px; border-radius: 10px; }
.pick .grid button small { font-weight: 400; font-size: 11px; color: #a9b1be; }
.pick .grid button.guess { box-shadow: inset 0 0 0 2px #ffb454; }
.pick .grid button.wide { grid-column: span 2; }
.pick .foot { display: flex; justify-content: flex-end; margin-top: 10px; }
.dock { position: fixed; right: 16px; bottom: 16px; display: flex; gap: 6px; padding: 6px; pointer-events: auto; border-radius: 14px; background: rgba(16,19,26,.82); backdrop-filter: blur(18px); box-shadow: 0 10px 30px rgba(0,0,0,.45), inset 0 0 0 1px rgba(255,255,255,.09); opacity: .78; transition: opacity .2s; }
.dock:hover { opacity: 1; }
.dock[hidden], .dock button[hidden], .intro[hidden] { display: none; }
.dock button { flex: none; display: inline-flex; align-items: center; gap: 8px; padding: 8px 8px 8px 13px; border-radius: 9px; background: none; color: #f3f5f8; font-size: 14px; font-weight: 600; }
.dock button:hover { background: rgba(255,255,255,.12); }
.dock kbd { margin: 0; }
.intro { position: fixed; left: 50%; bottom: 17vh; transform: translateX(-50%); width: min(540px, calc(100vw - 32px)); padding: 20px 22px 16px; pointer-events: auto; color: #f3f5f8; display: flex; flex-direction: column; gap: 8px; animation: in .28s cubic-bezier(.2,.8,.2,1); }
.intro b { font: 600 18px 'Bahnschrift', 'Segoe UI', sans-serif; }
.intro span { font-size: 14px; line-height: 1.5; color: #a9b1be; }
.intro .acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
.intro button { flex: none; background: rgba(255,255,255,.09); color: #f3f5f8; padding: 10px 16px; border-radius: 11px; font-weight: 600; font-size: 14.5px; }
.intro button:hover { background: rgba(255,255,255,.16); }
.intro button.main { background: #ffb454; color: #16120a; }
`;

const TEACH_ORDER = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'LS', 'RS', 'L3', 'R3', 'VIEW', 'MENU', 'DPAD'];
const TEACH_NAME = { UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→', LS: 'L-Stick', RS: 'R-Stick', L3: 'L3', R3: 'R3', VIEW: 'Ansicht', MENU: 'Menü', DPAD: 'Steuerkreuz' };
const glyphProfile = () => S.lastConsole || 'Allgemein';
const glyphList = () => (S.glyphs && S.glyphs[glyphProfile()]) || [];

const teach = {
  active: false, img: null, sel: null, drag: null, ui: null,

  async open() {
    if (this.active) return;
    if (!engine || !detector || !video || engine.dead) { toast('Dafür muss der Stream laufen und die Grafikkarte WebGPU unterstützen.', 5000); return; }
    if (document.pointerLockElement) document.exitPointerLock();
    toggleMenu(false);
    this.active = true;
    hints.clear();
    ui.intro.hidden = true; syncDock();
    this.build();
    await this.grab();
  },

  close() {
    if (!this.active) return;
    this.active = false;
    this.ui.layer.remove(); this.ui = null; this.img = null; this.sel = null;
    syncDock();
    toast(glyphList().length ? 'Tastensymbole aktiv. F2 öffnet die Einrichtung erneut.' : 'Noch keine Symbole gelernt.', 3500);
  },

  build() {
    const still = el('canvas', { class: 'still' }), caps = el('div', { class: 'tcaps' }), sel = el('div', { class: 'sel', hidden: '' }), loupe = el('canvas', { class: 'loupe', width: 168, height: 168, hidden: '' });
    const msg = el('span'), list = el('div'), pick = el('div', { class: 'pick panel', hidden: '' });
    const bar = el('div', { class: 'tbar panel' }, el('div', null, el('b', { text: 'Tastensymbole einrichten · ' + glyphProfile() }), msg),
      el('div', { class: 'acts' }, el('button', { text: 'Neues Standbild', onclick: () => this.grab() }), el('button', { class: 'main', text: 'Fertig', onclick: () => this.close() })));
    const side = el('div', { class: 'tside panel' }, el('h3', { text: 'Gelernte Symbole' }), list,
      el('ol', null, el('li', { text: 'Im Spiel eine Stelle aufrufen, an der Controller-Symbole zu sehen sind, dann F2 drücken.' }),
        el('li', { text: 'Im Standbild einen engen Rahmen um ein Symbol ziehen. Die Lupe hilft beim Zielen.' }),
        el('li', { text: 'Die Controller-Taste wählen. Ab dann zeigt das Bild überall deine Taste.' })));
    const layer = el('div', { class: 'teach' }, still, caps, sel, loupe, bar, side, pick);
    // Nichts davon darf bei der Xbox-Seite ankommen
    for (const t of ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'click', 'wheel', 'contextmenu']) layer.addEventListener(t, e => e.stopPropagation());
    still.addEventListener('pointerdown', e => this.down(e));
    still.addEventListener('pointermove', e => this.move(e));
    still.addEventListener('pointerup', e => this.up(e));
    still.addEventListener('pointerleave', () => { if (!this.drag) loupe.hidden = true; });
    ui.root.append(layer);
    this.ui = { layer, still, caps, sel, loupe, msg, list, pick };
  },

  say(text) { if (this.ui) this.ui.msg.textContent = text; },

  // Aktuelles Bild einfrieren. Das Spiel laeuft dahinter weiter.
  async grab() {
    this.say('Standbild wird geholt …');
    const img = await engine.snapshot();
    if (!this.active) return;
    if (!img) { this.say('Es kommt gerade kein Bild an. Versuch es gleich noch einmal.'); return; }
    this.img = img; this.sel = null; this.ui.sel.hidden = true; this.ui.pick.hidden = true;
    const c = this.ui.still; c.width = img.w; c.height = img.h;
    c.getContext('2d').putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
    this.layout();
    await this.preview();
  },

  // Standbild in den freien Bereich links neben der Liste einpassen
  layout() {
    if (!this.ui || !this.img) return;
    const availW = innerWidth - 300 - 16 * 3, availH = innerHeight - 96 - 16, k = Math.min(availW / this.img.w, availH / this.img.h);
    const w = this.img.w * k, h = this.img.h * k, left = 16 + (availW - w) / 2, top = 96 + (availH - h) / 2;
    this.rect = { left, top, w, h, k };
    const css = `left:${left}px;top:${top}px;width:${w}px;height:${h}px`;
    this.ui.still.style.cssText = css; this.ui.caps.style.cssText = css;
  },

  point(e) { const r = this.rect; return { x: Math.max(0, Math.min(this.img.w, Math.round((e.clientX - r.left) / r.k))), y: Math.max(0, Math.min(this.img.h, Math.round((e.clientY - r.top) / r.k))) }; },

  down(e) {
    if (!this.img || e.button !== 0) return;
    this.ui.pick.hidden = true;
    this.ui.still.setPointerCapture(e.pointerId);
    this.drag = this.point(e);
    this.move(e);
  },

  move(e) {
    if (!this.img) return;
    const p = this.point(e), r = this.rect, u = this.ui;
    if (this.drag) {
      const x = Math.min(p.x, this.drag.x), y = Math.min(p.y, this.drag.y), w = Math.abs(p.x - this.drag.x), h = Math.abs(p.y - this.drag.y);
      this.sel = { x, y, w, h };
      u.sel.style.cssText = `left:${r.left + x * r.k}px;top:${r.top + y * r.k}px;width:${w * r.k}px;height:${h * r.k}px`;
      u.sel.hidden = false;
    }
    // Lupe: sechsfach vergroessert, mit Fadenkreuz und dem gezogenen Rahmen
    const g = u.loupe.getContext('2d'), n = 28, z = 168 / n;
    g.imageSmoothingEnabled = false; g.fillStyle = '#000'; g.fillRect(0, 0, 168, 168);
    g.drawImage(u.still, p.x - n / 2, p.y - n / 2, n, n, 0, 0, 168, 168);
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.moveTo(84, 0); g.lineTo(84, 168); g.moveTo(0, 84); g.lineTo(168, 84); g.stroke();
    if (this.drag) { const s = this.sel; g.lineWidth = 2; g.strokeStyle = '#ffb454'; g.strokeRect((s.x - p.x + n / 2) * z, (s.y - p.y + n / 2) * z, s.w * z, s.h * z); }
    const lx = e.clientX + 28 + 168 > innerWidth ? e.clientX - 196 : e.clientX + 28, ly = e.clientY - 196 < 0 ? e.clientY + 28 : e.clientY - 196;
    u.loupe.style.left = lx + 'px'; u.loupe.style.top = ly + 'px'; u.loupe.hidden = false;
  },

  up(e) {
    if (!this.drag) return;
    this.drag = null; this.ui.loupe.hidden = true;
    const s = this.sel;
    if (!s || s.w < 12 || s.h < 12) { this.ui.sel.hidden = true; this.sel = null; this.say('Der Rahmen ist zu klein. Zieh ihn einmal ganz um das Symbol.'); return; }
    if (s.w > 160 || s.h > 160) { this.ui.sel.hidden = true; this.sel = null; this.say('Der Rahmen ist zu groß. Er soll nur ein einzelnes Symbol umschließen.'); return; }
    this.showPicker();
  },

  crop() {
    const { x, y, w, h } = this.sel, src = this.img.data, rgb = new Uint8Array(w * h * 3);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = ((y + j) * this.img.w + x + i) * 4, d = (j * w + i) * 3; rgb[d] = src[o]; rgb[d + 1] = src[o + 1]; rgb[d + 2] = src[o + 2]; }
    return { w, h, fh: this.img.h, d: bytesToB64(rgb), rgb };
  },

  // Farbige Symbole verraten oft schon die Taste: gruen A, rot B, blau X, gelb Y
  guess(c) {
    let sx = 0, sy = 0, n = 0;
    for (let i = 0; i < c.rgb.length; i += 3) {
      const r = c.rgb[i] / 255, g = c.rgb[i + 1] / 255, b = c.rgb[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx < .35 || (mx - mn) / mx < .45) continue;
      const h = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4, a = h * Math.PI / 3;
      sx += Math.cos(a); sy += Math.sin(a); n++;
    }
    if (n < c.w * c.h * .04) return null;
    const hue = (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360;
    return hue >= 75 && hue < 170 ? 'A' : hue >= 335 || hue < 20 ? 'B' : hue >= 190 && hue < 260 ? 'X' : hue >= 38 && hue < 70 ? 'Y' : null;
  },

  thumb(g, size) {
    const c = el('canvas', { width: g.w, height: g.h }), px = g.rgb || b64ToBytes(g.d), im = new ImageData(g.w, g.h);
    for (let i = 0; i < g.w * g.h; i++) { im.data[i * 4] = px[i * 3]; im.data[i * 4 + 1] = px[i * 3 + 1]; im.data[i * 4 + 2] = px[i * 3 + 2]; im.data[i * 4 + 3] = 255; }
    c.getContext('2d').putImageData(im, 0, 0);
    return c;
  },

  showPicker() {
    const c = this.crop(), guess = this.guess(c), u = this.ui, map = S.bind[pad.profile];
    const grid = el('div', { class: 'grid' });
    for (const b of TEACH_ORDER) {
      const h = hintFor(b, map), key = !h ? 'nicht belegt' : h.mouse ? { l: 'Linke Maustaste', r: 'Rechte Maustaste', m: 'Mausrad-Taste', move: 'Maus bewegen' }[h.mouse] : h.text;
      grid.append(el('button', { class: (b === guess ? 'guess' : '') + (b === 'DPAD' ? ' wide' : ''), title: HINT_BUTTONS[b], onclick: () => this.learn(b, c) }, TEACH_NAME[b] || b, el('small', { text: key })));
    }
    u.pick.replaceChildren(el('h4', null, this.thumb(c), 'Welche Controller-Taste zeigt dieses Symbol?'), grid,
      el('div', { class: 'foot' }, el('button', { text: 'Abbrechen', onclick: () => { u.pick.hidden = true; u.sel.hidden = true; this.sel = null; } })));
    u.pick.hidden = false;
    const r = this.rect, s = this.sel, ph = u.pick.offsetHeight, pw = 372;
    let left = r.left + (s.x + s.w / 2) * r.k - pw / 2, top = r.top + (s.y + s.h) * r.k + 14;
    if (top + ph > innerHeight - 12) top = r.top + s.y * r.k - ph - 14;
    u.pick.style.left = Math.max(12, Math.min(innerWidth - pw - 12, left)) + 'px'; u.pick.style.top = Math.max(12, top) + 'px';
    const g = grid.querySelector('.guess'); if (g) g.focus();
    this.say(guess ? `Sieht nach ${guess} aus. Bestätige oder wähle eine andere Taste.` : 'Wähle die Controller-Taste, die das Symbol zeigt.');
  },

  async learn(btn, c) {
    const g = { b: btn, w: c.w, h: c.h, fh: c.fh, d: c.d };
    this.ui.pick.hidden = true; this.ui.sel.hidden = true;
    const at = this.sel, base = this.img; this.sel = null;
    // Zwei spaetere Bilder holen: was sich im Ausschnitt aendert, ist Hintergrund und zaehlt nicht mit.
    this.say('Lerne das Symbol …');
    const later = [];
    for (let i = 0; i < 2; i++) { await new Promise(r => setTimeout(r, 260)); later.push(await engine.snapshot()); }
    if (!this.active || this.img !== base) return;
    const m = stableMask(base, later, at);
    if (m && buildTemplate(Object.assign({ m: bytesToB64(m) }, g), c.fh)) g.m = bytesToB64(m);
    if (!buildTemplate(g, c.fh)) { this.say('Dieses Symbol hat zu wenig Kontrast, um es sicher wiederzufinden. Zieh den Rahmen enger.'); return; }
    const list = glyphList();
    if (list.length >= HINT_MAX) { this.say(`Mehr als ${HINT_MAX} Symbole pro Spiel gehen nicht. Lösche zuerst eines.`); return; }
    setSetting('glyphs', Object.assign({}, S.glyphs, { [glyphProfile()]: [...list, g] }));
    const dets = await this.preview();
    const n = dets.filter(d => d.btn === btn).length, own = dets.some(d => d.btn === btn && Math.abs(d.x - at.x) <= 3 && Math.abs(d.y - at.y) <= 3);
    this.say(!own ? `${TEACH_NAME[btn] || btn} gespeichert, aber im Standbild nicht wiedergefunden. Lösche es und zieh den Rahmen enger.`
      : `${TEACH_NAME[btn] || btn} gelernt und ${n === 1 ? 'einmal' : n + '-mal'} im Standbild gefunden. Zieh den nächsten Rahmen oder drück Fertig.`);
  },

  // Ein automatisch gelerntes Symbol wird beim ersten Loeschen nur stillgelegt: Sonst wuerde die Automatik es
  // sofort wieder lernen. Stillgelegt bleibt es bekannt, zeigt aber keine Taste. Das zweite Loeschen entfernt es.
  remove(i) {
    const all = glyphList(), g = all[i];
    const list = g.auto && g.b !== 'NONE' ? all.map((x, k) => k === i ? Object.assign({}, x, { b: 'NONE' }) : x) : all.filter((_, k) => k !== i);
    setSetting('glyphs', Object.assign({}, S.glyphs, { [glyphProfile()]: list }));
    this.preview();
  },

  // Zeigt im Standbild, was die Erkennung jetzt findet, und baut die Liste neu auf
  async preview() {
    const list = glyphList(), u = this.ui, map = S.bind[pad.profile];
    u.list.replaceChildren(...(list.length ? list.map((g, i) => {
      const cap = makeCap(g.b);
      if (cap) placeCap(cap, 0, 0, 26, 26, 1), cap.style.transform = '';
      return el('div', { class: 'grow' }, this.thumb(g), el('i', { text: '→' }), cap || el('i', { text: '–' }), el('em', { text: g.b === 'NONE' ? 'Ignoriert: wird nicht ersetzt' : HINT_BUTTONS[g.b] + (g.auto ? ', automatisch' : '') + (hintFor(g.b, map) ? '' : ' (nicht belegt)') }),
        el('button', { text: '✕', title: g.auto && g.b !== 'NONE' ? 'Falsch erkannt: nicht mehr ersetzen' : 'Löschen', onclick: () => this.remove(i) }));
    }) : [el('em', { text: 'Noch keine. Zieh im Standbild einen Rahmen um ein Symbol.' })]));
    if (!this.img) return [];
    const dets = list.length ? await detector.runImage(this.img) : [];
    if (!this.active) return dets;
    u.caps.replaceChildren();
    for (const d of dets) { const cap = makeCap(d.btn); if (cap) { placeCap(cap, d.x, d.y, d.w, d.h, this.rect.k); u.caps.append(cap); } }
    if (!this.ui.msg.textContent || this.ui.msg.textContent.startsWith('Standbild')) this.say(list.length ? `${dets.length} Symbole im Standbild ersetzt. Zieh einen Rahmen um ein weiteres Symbol.` : 'Zieh einen engen Rahmen um ein Controller-Symbol im Bild.');
    return dets;
  },

  key(e) {
    if (e.type !== 'keydown') return;
    if (e.code === 'Escape' || e.code === 'F2') { if (e.code === 'Escape' && !this.ui.pick.hidden) { this.ui.pick.hidden = true; this.ui.sel.hidden = true; this.sel = null; } else this.close(); }
  },
};
addEventListener('resize', () => { if (teach.active) { teach.layout(); teach.preview(); } });
