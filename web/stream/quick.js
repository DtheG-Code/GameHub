// Schnellknoepfe (F3): Controller-Tasten, die Menues des Spiels oeffnen, als anklickbare Leiste.
// Jeder Knopf zeigt auch die Taste, die dasselbe ausloest; so dient die Leiste zugleich als Spickzettel.
const QUICK_BUTTONS = ['MENU', 'VIEW', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'L3', 'R3', 'HOME'];
const QUICK_MODES = { tap: 'Antippen', hold: 'Eine Sekunde halten', latch: 'Gedrückt lassen bis zum Klick' };

const CSS_QUICK = `
.quick { position: fixed; left: 50%; top: 14px; transform: translateX(-50%); width: max-content; max-width: calc(100vw - 32px); display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 6px; padding: 8px; pointer-events: auto; border-radius: 16px; color: #f3f5f8; background: rgba(16,19,26,.9); backdrop-filter: blur(22px) saturate(1.3); box-shadow: 0 14px 44px rgba(0,0,0,.5), inset 0 0 0 1px rgba(255,255,255,.1); animation: drop .22s cubic-bezier(.2,.8,.2,1); }
@keyframes drop { from { opacity: 0; transform: translate(-50%, -14px); } }
.quick[hidden] { display: none; }
.quick.idle { pointer-events: none; opacity: .7; background: rgba(16,19,26,.55); backdrop-filter: none; box-shadow: none; animation: none; }
.quick.idle .tools, .quick.idle i { display: none; }
.quick button { flex: none; display: inline-flex; align-items: center; gap: 8px; padding: 9px 12px; border-radius: 10px; background: rgba(255,255,255,.07); color: #f3f5f8; font-size: 14.5px; font-weight: 600; }
.quick button:hover { background: rgba(255,255,255,.17); }
.quick button.held { background: #ffb454; color: #16120a; }
.quick i { font-style: normal; font-size: 11.5px; font-weight: 600; color: #8d96a4; }
.quick kbd { margin: 0; }
.quick .del { display: grid; place-items: center; width: 20px; height: 20px; margin: -2px -5px -2px 0; border-radius: 50%; background: rgba(255,107,107,.22); color: #ffa39b; font-size: 11px; }
.quick .tools { display: flex; gap: 2px; margin-left: 4px; padding-left: 8px; border-left: 1px solid rgba(255,255,255,.13); }
.quick .tools button { background: none; font-weight: 500; font-size: 13.5px; color: #a9b1be; padding: 9px; }
.quick .tools button:hover { background: rgba(255,255,255,.1); color: #fff; }
.quick .tools button[aria-pressed=true] { background: rgba(255,180,84,.18); color: #ffcf8f; }
.quick .form { flex-basis: 100%; display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; padding-top: 8px; margin-top: 2px; border-top: 1px solid rgba(255,255,255,.1); }
.quick input, .quick select { font: 14px 'Segoe UI', sans-serif; color: #f3f5f8; background: rgba(0,0,0,.38); border: 0; border-radius: 9px; padding: 9px 10px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.13); }
.quick input { width: 170px; }
.quick option { background: #1a1e27; color: #f3f5f8; }
`;

const quick = {
  box: null, open: false, edit: false, typing: false, back: false,

  build() {
    this.box = el('div', { class: 'quick', hidden: '' });
    this.box.addEventListener('focusin', e => { this.typing = /^(INPUT|SELECT)$/.test(e.target.tagName); });
    this.box.addEventListener('focusout', () => { this.typing = false; });
    return this.box;
  },

  list() { return Array.isArray(S.quick) ? S.quick : []; },
  store(list) { setSetting('quick', list); },
  visible() { return !!video && S.mouseOn && !teach.active && (this.open || (S.quickPin && pad.locked)); },

  // Taste, die denselben Controller-Knopf ausloest (im gerade aktiven Profil)
  keyFor(q) {
    const h = hintFor(q.b, S.bind[pad.profile]);
    const key = !h ? '' : h.mouse ? { l: 'Maus links', r: 'Maus rechts', m: 'Mausrad', move: '' }[h.mouse] : h.text;
    return key && q.m === 'hold' ? key + ' halten' : key;
  },

  render() {
    const b = this.box;
    if (!b) return;
    b.hidden = !this.visible();
    if (b.hidden) return;
    b.classList.toggle('idle', !this.open);
    const items = this.list().map((q, i) => {
      const key = this.keyFor(q);
      const btn = el('button', { class: pad.latch === q.b ? 'held' : '', title: `${XPC_ACTIONS[q.b] || q.b}: ${QUICK_MODES[q.m] || QUICK_MODES.tap}`, onclick: () => { if (!this.edit) this.fire(q); } },
        el('i', { text: String(i + 1) }), el('span', { text: q.n }));
      if (key) btn.append(el('kbd', { text: key }));
      if (this.edit) btn.append(el('b', { class: 'del', text: '✕', title: 'Knopf entfernen', onclick: e => { e.stopPropagation(); this.store(this.list().filter((_, k) => k !== i)); } }));
      return btn;
    });
    const tools = el('div', { class: 'tools' },
      el('button', { text: 'Anheften', 'aria-pressed': String(!!S.quickPin), title: 'Leiste beim Spielen als Spickzettel stehen lassen', onclick: () => setSetting('quickPin', !S.quickPin) }),
      el('button', { text: this.edit ? 'Fertig' : 'Bearbeiten', 'aria-pressed': String(this.edit), onclick: () => { this.edit = !this.edit; this.render(); } }),
      el('button', { text: '✕', title: 'Schließen (F3)', onclick: () => this.toggle(false) }));
    b.replaceChildren(...items, tools);
    if (this.edit) b.append(this.form());
  },

  form() {
    const name = el('input', { type: 'text', maxlength: '24', placeholder: 'Name, z. B. Radio' });
    const btn = el('select', { title: 'Controller-Taste' }, ...QUICK_BUTTONS.map(k => el('option', { value: k, text: XPC_ACTIONS[k] || k })));
    const mode = el('select', { title: 'Art des Drucks' }, ...Object.entries(QUICK_MODES).map(([k, t]) => el('option', { value: k, text: t })));
    const add = () => {
      const n = name.value.trim();
      if (!n) { name.focus(); return; }
      if (this.list().length >= 9) { toast('Mehr als neun Knöpfe passen nicht in die Leiste.'); return; }
      this.store([...this.list(), { n, b: btn.value, m: mode.value }]);
    };
    name.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
    return el('div', { class: 'form' }, name, btn, mode, el('button', { text: 'Hinzufügen', onclick: add }),
      el('button', { text: 'Standard wiederherstellen', onclick: () => this.store(XPC_DEFAULTS.quick.map(q => Object.assign({}, q))) }));
  },

  toggle(on = !this.open) {
    if (!ui) return;
    if (on && (!video || !S.mouseOn)) { toast(video ? 'Die Knöpfe brauchen die Maus- und Tastatursteuerung. Du schaltest sie im Menü (F1) ein.' : 'Die Knöpfe gibt es, sobald ein Spiel läuft.', 4000); return; }
    if (on === this.open) return;
    this.open = on; this.edit = false;
    if (on) {
      ui.menu.hidden = true;
      this.back = !!document.pointerLockElement;
      if (this.back) document.exitPointerLock(); else toast('Knopf anklicken oder seine Ziffer drücken. F3 schließt die Leiste.', 4000);
    } else if (this.back) grabMouse();
    this.render(); syncDock();
  },

  fire(q) {
    if (q.m === 'latch') {
      pad.latch = pad.latch === q.b ? null : q.b;
      if (pad.latch) toast(`${q.n} bleibt gedrückt. Ein Mausklick lässt los.`, 4000);
    } else pad.press(q.b, q.m === 'hold' ? 1000 : 150);
    say('status', `Schnellknopf: ${q.b} ${q.m || 'tap'}`);
    this.open = false; this.edit = false;
    this.render(); syncDock();
    grabMouse();   // gleich weiterspielen: Die Maus steuert schon das Menue, das sich im Spiel oeffnet
  },

  // Ziffer 1 bis 9 bei offener Leiste; liefert true, wenn die Taste verbraucht ist
  key(code) {
    if (code === 'Escape') { this.toggle(false); return true; }
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(code), q = m && this.list()[+m[1] - 1];
    if (q && !this.edit) { this.fire(q); return true; }
    return false;
  },
};
