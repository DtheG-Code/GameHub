// Verbindet Stream, Bildglaettung und Eingabe; zeigt das Schnellmenue (F1).

const host = window.chrome && window.chrome.webview;
const say = (type, data) => { if (host) host.postMessage(data === undefined ? { type } : { type, data }); };
let S = xpcMerge(null);
const pad = new PadInput(S);
let engine = null, canvas = null, video = null, failed = '', ui = null, toastTimer = 0;
let detector = null, hints = null, hintScale = { x: 1, y: 1 }, viewRect = null, glyphKey = [];
let auto = null, autoNext = 0, autoGap = 1500, autoLogAt = 0;
const drive = new DriveSense();

function setSetting(k, v) { S = Object.assign({}, S, { [k]: v }); applySettings(); say('saveSettings', { [k]: v }); }

// Oberflaeche ohne innerHTML, damit die Sicherheitsregeln der Xbox-Seite sie nicht blockieren.
// Schliessen-Kreuz als Zeichnung statt als Schriftzeichen
function xIcon() {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.style.cssText = 'width:1em;height:1em;display:block;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round';
  p.setAttribute('d', 'M6 6l12 12M18 6 6 18'); s.append(p);
  return s;
}
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) k === 'text' ? e.textContent = v : k.startsWith('on') ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: 'Segoe UI Variable Text', 'Segoe UI', sans-serif; }
.toast { position: fixed; left: 50%; bottom: 7vh; transform: translate(-50%, 12px); max-width: 80vw; text-align: center; background: rgba(14,17,23,.86); backdrop-filter: blur(18px); color: #f3f5f8; padding: 12px 22px; border-radius: 999px; font-size: 16px; box-shadow: 0 10px 40px rgba(0,0,0,.45), inset 0 0 0 1px rgba(255,255,255,.1); opacity: 0; transition: opacity .25s, transform .25s cubic-bezier(.2,.8,.2,1); pointer-events: none; }
.toast.on { opacity: 1; transform: translate(-50%, 0); }
.stats { position: fixed; left: 18px; top: 18px; background: rgba(14,17,23,.78); backdrop-filter: blur(14px); color: #c9d1dc; padding: 12px 16px; border-radius: 12px; font: 13px/1.65 'Cascadia Mono', Consolas, monospace; white-space: pre; pointer-events: none; box-shadow: inset 0 0 0 1px rgba(255,255,255,.08); }
.menu { position: fixed; right: 16px; top: 16px; bottom: 16px; width: 420px; max-width: calc(100vw - 32px); pointer-events: auto; background: rgba(16,19,26,.9); backdrop-filter: blur(28px) saturate(1.3); color: #f3f5f8; border-radius: 20px; box-shadow: 0 30px 80px rgba(0,0,0,.55), inset 0 0 0 1px rgba(255,255,255,.09); padding: 24px 20px 18px; overflow: auto; display: flex; flex-direction: column; gap: 12px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.18) transparent; animation: in .28s cubic-bezier(.2,.8,.2,1); }
@keyframes in { from { opacity: 0; transform: translateX(24px); } }
.menu[hidden], .stats[hidden] { display: none; }
h2 { font: 600 22px 'Bahnschrift', 'Segoe UI', sans-serif; margin: 0 4px 6px; }
section { background: rgba(255,255,255,.045); border-radius: 14px; padding: 16px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); }
h3 { font-size: 11.5px; font-weight: 600; letter-spacing: .09em; text-transform: uppercase; margin: 0 0 12px; color: #a9b1be; }
.seg { display: flex; gap: 4px; padding: 4px; background: rgba(0,0,0,.32); border-radius: 12px; }
button { font-size: 14.5px; color: #c6ccd6; background: none; border: 0; border-radius: 9px; padding: 9px 10px; cursor: pointer; flex: 1; transition: background .15s, color .15s; }
button:hover { color: #fff; }
button:focus-visible, input:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
button[aria-pressed=true] { background: #ffb454; color: #16120a; font-weight: 600; }
.actions { display: flex; gap: 8px; margin-top: auto; padding-top: 4px; }
.actions button { background: rgba(255,255,255,.09); color: #f3f5f8; padding: 12px; border-radius: 12px; font-weight: 600; }
.actions button:hover { background: rgba(255,255,255,.15); }
.actions button.quit { background: rgba(255,107,107,.14); color: #ffa39b; }
.actions button.quit:hover { background: rgba(255,107,107,.24); }
label { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; font-size: 14.5px; margin-top: 14px; color: #dfe4ea; }
label span + span { color: #a9b1be; font-variant-numeric: tabular-nums; }
input[type=range] { grid-column: 1 / 3; -webkit-appearance: none; appearance: none; width: 100%; height: 22px; margin: 0; background: none; border-radius: 12px; cursor: pointer; }
input[type=range]::-webkit-slider-runnable-track { height: 6px; border-radius: 6px; background: linear-gradient(90deg, #ffb454 var(--p, 50%), rgba(255,255,255,.14) var(--p, 50%)); }
input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; margin-top: -6px; border-radius: 50%; background: #fff; box-shadow: 0 2px 8px rgba(0,0,0,.5); }
p { font-size: 13px; line-height: 1.5; color: #a9b1be; margin: 12px 0 0; }
p.warn { color: #ffd8a3; background: rgba(255,180,84,.1); box-shadow: inset 0 0 0 1px rgba(255,180,84,.2); padding: 10px 12px; border-radius: 10px; }
.keys { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: 12.5px; color: #a9b1be; padding: 4px 4px 0; }
kbd { display: inline-block; font: 600 11.5px 'Segoe UI', sans-serif; padding: 3px 7px; margin-right: 6px; border-radius: 6px; background: rgba(255,255,255,.13); color: #f3f5f8; box-shadow: inset 0 -1px 0 rgba(0,0,0,.4); }
`;

function buildUi() {
  const box = el('div');
  // Stil ueber das Objekt setzen: ein style-Attribut kann die Xbox-Seite per Sicherheitsregel sperren.
  box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  const root = box.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS + CSS_HINTS + CSS_TEACH + CSS_QUICK); root.adoptedStyleSheets = [sheet];
  const toast = el('div', { class: 'toast', role: 'status' });
  const stats = el('div', { class: 'stats', hidden: '' });
  const menu = el('div', { class: 'menu', hidden: '' });
  const hintBox = el('div', { class: 'hints' });
  // Sichtbare Schaltflaechen, solange die Maus frei ist: niemand muss F1 und F2 auswendig kennen
  const dock = el('div', { class: 'dock' },
    el('button', { onclick: () => toggleMenu(true) }, 'Menü', el('kbd', { text: 'F1' })),
    el('button', { class: 'qk', onclick: () => quick.toggle(true) }, 'Knöpfe', el('kbd', { text: 'F3' })),
    el('button', { class: 'sym', onclick: () => teach.open() }, 'Tastensymbole', el('kbd', { text: 'F2' })));
  const intro = el('div', { class: 'intro panel', hidden: '' });
  root.append(hintBox, dock, intro, quick.build(), toast, stats, menu);
  document.documentElement.append(box);
  ui = { box, root, toast, stats, menu, hintBox, dock, intro, refresh: [] };
  hints = new HintLayer(hintBox);

  const change = setSetting;
  const glyphInfo = el('p'), fitInfo = el('p'), driveInfo = el('p');
  ui.refresh.push(() => { driveInfo.textContent = driveNote(); });
  ui.refresh.push(() => quick.render());
  ui.refresh.push(() => { fitInfo.textContent = fitNote(); });
  ui.refresh.push(() => { const n = glyphList().length; glyphInfo.textContent = (n ? `${glyphProfile()}: ${n} ${n === 1 ? 'Symbol' : 'Symbole'} gelernt. ` : `Für ${glyphProfile()} ist noch kein Symbol gelernt. `)
    + (S.autoHints ? 'Die App erkennt A, B, X, Y, LB, RB, LT und RT von selbst, sobald sie ruhig im Bild stehen. Was sie nicht findet, lernst du mit F2 nach.' : 'Mit F2 zeigst du der App, wie die Symbole im Spiel aussehen.'); });
  const seg = (key, opts) => {
    const row = el('div', { class: 'seg' });
    for (const [v, text] of opts) {
      const b = el('button', { text, onclick: () => change(key, v) });
      ui.refresh.push(() => b.setAttribute('aria-pressed', String(S[key] === v)));
      row.append(b);
    }
    return row;
  };
  const range = (key, text, min, max, step, fmt) => {
    const out = el('span'), i = el('input', { type: 'range', min, max, step, oninput: () => change(key, +i.value) });
    ui.refresh.push(() => { i.value = S[key]; i.style.setProperty('--p', (S[key] - min) / (max - min) * 100 + '%'); out.textContent = fmt(S[key]); });
    return el('label', null, el('span', { text }), out, i);
  };
  const pct = v => Math.round(v * 100) + ' %', num = v => v.toFixed(2).replace('.', ',');
  menu.append(
    el('h2', { text: 'Schnellmenü' }),
    el('section', null, el('h3', { text: 'Bildformat' }), seg('fit', [['fit', 'Original'], ['fill', 'Füllen'], ['stretch', 'Strecken']]), fitInfo),
    el('section', null, el('h3', { text: 'Bildglättung' }), seg('fps', [[0, 'Aus'], [60, '60'], [120, '120'], [240, '240']]),
      range('sharp', 'Schärfe', 0, 1, 0.05, pct), el('p', { text: 'Höhere Werte wirken flüssiger, verzögern das Bild aber etwas mehr.' }),
      el('label', null, el('span', { text: 'Bei Bildfehlern' })), seg('calm', [[false, 'Normal'], [true, 'Vorsichtig']]),
      el('p', { text: 'Vorsichtig zeigt an unsicheren Stellen das Originalbild statt eines berechneten. Das vermeidet verzerrte Stellen, dort ruckelt es dafür leicht.' })),
    el('section', null, el('h3', { text: 'Maus und Tastatur' }), seg('mouseOn', [[true, 'An'], [false, 'Aus']]),
      range('sens', 'Mausempfindlichkeit', 0.1, 5, 0.05, num), range('sensY', 'Senkrecht im Verhältnis', 0.4, 1.6, 0.05, pct),
      range('deadzone', 'Totzone ausgleichen', 0, 0.35, 0.01, pct), range('curve', 'Kurve', 1, 3, 0.05, num), range('smoothMs', 'Maus glätten', 8, 60, 1, v => v + ' ms'),
      el('p', { class: 'warn', text: 'Nur im Story-Modus nutzen. In Online-Spielen wie GTA Online kann eine umgewandelte Eingabe als Regelverstoß gelten.' })),
    el('section', null, el('h3', { text: 'Zu Fuß und Fahren' }), seg('autoDrive', [[true, 'Selbst erkennen'], [false, 'Nur Feststelltaste']]), driveInfo,
      el('button', { class: 'wide', text: 'Erkennung neu lernen', onclick: () => { drive.reset(); setSetting('driveSigns', Object.assign({}, S.driveSigns, { [glyphProfile()]: null })); toast('Vergessen. Drück beim Fahren und nach dem Aussteigen je einmal die Feststelltaste.', 5000); } })),
    el('section', null, el('h3', { text: 'Knöpfe für Menüs im Spiel' }), el('p', { text: 'F3 blendet Knöpfe für Pause-Menü, Karte, Handy und mehr ein. Dort legst du auch eigene an.' }),
      el('button', { class: 'wide', text: 'Knöpfe zeigen (F3)', onclick: () => { toggleMenu(false); quick.toggle(true); } })),
    el('section', null, el('h3', { text: 'Tastensymbole im Bild' }), seg('keyHints', [[true, 'An'], [false, 'Aus']]),
      el('label', null, el('span', { text: 'Neue Symbole' })), seg('autoHints', [[true, 'Selbst erkennen'], [false, 'Nur von Hand']]), glyphInfo,
      el('button', { class: 'wide', text: 'Symbole ansehen und nachlernen (F2)', onclick: () => teach.open() })),
    el('section', null, el('h3', { text: 'Messwerte' }), seg('stats', [[true, 'Anzeigen'], [false, 'Ausblenden']])),
    el('div', { class: 'actions' }, el('button', { text: 'Weiterspielen', onclick: () => toggleMenu(false) }), el('button', { class: 'quit', text: 'Stream beenden', onclick: () => say('back') })),
    el('div', { class: 'keys' }, ...[['F1', 'Menü'], ['F2', 'Tastensymbole'], ['F3', 'Knöpfe'], ['Feststelltaste', 'Zu Fuß / Fahren'], ['Esc', 'Maus freigeben'], ['F11', 'Vollbild']].map(([k, t]) => el('span', null, el('kbd', { text: k }), t))));
}

function toast(text, ms = 2500) {
  if (!ui) return;
  ui.toast.textContent = text; ui.toast.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => ui.toast.classList.remove('on'), ms);
}

function toggleMenu(on) {
  if (!ui) return;
  ui.menu.hidden = !on;
  if (on) { quick.open = false; quick.render(); if (document.pointerLockElement) document.exitPointerLock(); ui.intro.hidden = true; ui.menu.querySelector('button').focus(); }
  ui.refresh.forEach(f => f());
  syncDock();
}

// Schaltflaechen nur zeigen, wenn die Maus frei ist und nichts anderes offen ist
function syncDock() {
  if (!ui) return;
  ui.dock.hidden = pad.locked || !ui.menu.hidden || teach.active || quick.open;
  ui.dock.querySelector('.qk').hidden = !video || !S.mouseOn;
  ui.dock.querySelector('.sym').hidden = !video || !detector;
}

// Beim Start eines Streams anbieten, die Tastensymbole einzurichten, solange fuer das Spiel keine gelernt sind
function showIntro() {
  if (!ui || !detector || !S.keyHints || glyphList().length || teach.active || pad.locked) return;
  if (S.autoHints && auto) return;   // die Automatik uebernimmt, kein Anlass fuer die Einrichtung
  const close = () => { ui.intro.hidden = true; };
  ui.intro.replaceChildren(
    el('b', { text: S.lastConsole ? `Tastensymbole für ${S.lastConsole} einrichten?` : 'Tastensymbole einrichten?' }),
    el('span', { text: 'Das Spiel zeigt Controller-Symbole wie A oder RB. Zeig der App einmal, wie sie aussehen, dann steht im Bild die Taste, die du drücken musst. Das dauert etwa zwei Minuten.' }),
    el('div', { class: 'acts' }, el('button', { text: 'Später', onclick: close }), el('button', { class: 'main', text: 'Jetzt einrichten', onclick: () => { close(); teach.open(); } })));
  ui.intro.hidden = false;
}

function applySettings() {
  pad.apply(S);
  if (engine) { engine.target = S.fps; engine.sharp = S.sharp; engine.calm = !!S.calm; }
  if (ui) { ui.refresh.forEach(f => f()); ui.stats.hidden = !S.stats; }
  loadGlyphs();
  drive.load((S.driveSigns || {})[glyphProfile()] || null);
  if (hints) { if (!S.keyHints) hints.clear(); hints.rebuild(); }
}

// ---- Zu Fuss oder Fahren: am Bild erkennen und die Belegung umstellen ----

function driveNote() {
  if (!S.autoDrive) return 'Du wechselst mit der Feststelltaste zwischen den beiden Belegungen.';
  const st = drive.status;
  return st === 'aktiv' ? 'Aktiv: Die App erkennt am Bild, ob du fährst, und stellt die Tasten selbst um. Liegt sie falsch, korrigier mit der Feststelltaste. Daraus lernt sie.'
    : st === 'kein Unterschied' ? 'Im Bild war kein fester Unterschied zwischen Fahren und Zu Fuß zu finden. Hilfreich ist eine Anzeige, die im Spiel dauerhaft zu sehen ist, etwa die Minikarte. Danach neu lernen.'
    : st === 'halb gelernt' ? `${drive.proto.drive ? 'Fahren' : 'Zu Fuß'} ist gelernt. Drück die Feststelltaste noch einmal, sobald du ${drive.proto.drive ? 'ausgestiegen bist' : 'im Fahrzeug sitzt'}.`
    : st.startsWith('lernt') ? 'Lernt gerade. Spiel einfach ein paar Sekunden weiter.'
    : 'Noch nichts gelernt. Drück einmal beim Fahren und einmal nach dem Aussteigen die Feststelltaste und spiel jeweils ein paar Sekunden weiter. Danach stellt die App selbst um.';
}

// Etwa zehnmal je Sekunde ein verkleinertes Bild holen: aus der Glaettung (slot), sonst direkt vom Video
let driveNext = 0, driveBusy = false;
function driveLook(slot) {
  const now = performance.now();
  if (driveBusy || now < driveNext || !video || !S.autoDrive || !S.mouseOn || !pad.locked || teach.active) return;
  driveNext = now + (slot ? 95 : 300); driveBusy = true;
  (slot ? drive.grab(engine, slot) : drive.grabVideo(video)).then(ok => { driveBusy = false; if (ok && pad.locked) driveEvent(drive.feed(performance.now())); }, () => { driveBusy = false; });
}

function driveEvent(ev) {
  if (!ev) return;
  if (ev.is) { if (ev.is !== pad.profile) pad.setProfile(ev.is, 'auto'); return; }
  if (ev.failed) {
    toast('Zum Lernen war das Bild zu ruhig. Drück die Feststelltaste noch einmal, während sich das Bild bewegt.', 5000);
    say('status', 'Fahr-Erkennung: Lernen abgebrochen, Bild zu ruhig');
    return;
  }
  const name = ev.learned === 'drive' ? 'Fahren' : 'Zu Fuß';
  setSetting('driveSigns', Object.assign({}, S.driveSigns, { [glyphProfile()]: drive.save() }));
  toast(ev.ready ? `${name} gemerkt. Ab jetzt stellt die App selbst zwischen Zu Fuß und Fahren um.`
    : drive.known < 2 ? `${name} gemerkt. Drück die Feststelltaste noch einmal, sobald du ${ev.learned === 'drive' ? 'ausgestiegen bist' : 'im Fahrzeug sitzt'}. Danach stellt die App selbst um.`
    : 'Im Bild ist kein fester Unterschied zwischen Fahren und Zu Fuß zu finden. Du wechselst weiter mit der Feststelltaste.', 6500);
  say('status', `Fahr-Erkennung: ${name} gelernt, ${ev.points} Kantenpunkte, davon ${ev.own} eigene; Stand ${drive.status}`);
}

// Gelernte Symbole an die Erkennung geben; neu aufbereiten nur bei Aenderung oder neuer Bildgroesse
function loadGlyphs() {
  if (!detector || !engine || !engine.h) return;
  const list = glyphList();
  if (glyphKey[0] === S.glyphs && glyphKey[1] === engine.h && glyphKey[2] === glyphProfile()) return;
  glyphKey = [S.glyphs, engine.h, glyphProfile()];
  const sig = JSON.stringify([engine.h, list.map(g => g.b + g.d.length + g.d.slice(0, 24))]);
  if (sig === detector.sig) return;
  detector.setGlyphs(list, engine.h); detector.sig = sig;
  hints.clear();
}

// ---- Automatische Erkennung: in Abstaenden ein Bild nach noch unbekannten Symbolen durchsuchen ----

// Stil der Tasten dieses Spiels, abgelesen an den gelernten Symbolen: -1 dunkle Schrift auf heller Taste,
// +1 umgekehrt, 0 unbekannt oder uneinheitlich. Von Hand gelernte zaehlen dreifach, denn sie stimmen sicher.
let styleKey = null, styleNow = 0;
function glyphStyle() {
  if (styleKey === S.glyphs) return styleNow;
  styleKey = S.glyphs;
  let dark = 0, light = 0, n = 0;
  for (const g of glyphList()) { const st = g.b === 'NONE' ? 0 : autoStyle(g); if (!st) continue; n++; if (st < 0) dark += g.auto ? 1 : 3; else light += g.auto ? 1 : 3; }
  styleNow = n >= 2 && Math.max(dark, light) >= (dark + light) * .7 ? (dark > light ? -1 : 1) : 0;
  return styleNow;
}

function autoSearch(f) {
  const now = performance.now();
  if (!auto || !S.autoHints || auto.busy || now < autoNext) return;
  // Aufraeumen: von selbst gelernte Symbole, die anders aussehen als die Tasten des Spiels, waren Fehlgriffe
  const style = auto.style = glyphStyle();
  const odd = style ? glyphList().filter(g => g.auto && g.b !== 'NONE' && autoStyle(g) === -style) : [];
  if (odd.length) {
    setSetting('glyphs', Object.assign({}, S.glyphs, { [glyphProfile()]: glyphList().filter(g => !odd.includes(g)) }));
    toast(odd.length === 1 ? 'Ein falsch erkanntes Symbol entfernt: Es sah anders aus als die Tasten des Spiels.' : `${odd.length} falsch erkannte Symbole entfernt: Sie sahen anders aus als die Tasten des Spiels.`, 5000);
    say('status', 'Aufgeräumt, anderer Stil: ' + odd.map(g => `${g.b} ${g.w}x${g.h}`).join(', '));
    return;
  }
  if (glyphList().length >= HINT_MAX) return;
  autoNext = now + autoGap;
  // Wo schon ein gelerntes Symbol erkannt wird (auch ein stillgelegtes), gibt es nichts zu lernen
  const covered = (x, y) => hints.tracks.some(t => x >= t.x - 2 && x <= t.x + t.w + 2 && y >= t.y - 2 && y <= t.y + t.h + 2);
  auto.sweep(f.slot.color, engine.w, engine.h, covered).then(list => {
    if (teach.active || !S.autoHints) return;
    const fresh = list.filter(g => !covered(g.x + g.w / 2, g.y + g.h / 2) && buildTemplate(g, engine.h));
    if (fresh.length) {
      const names = fresh.map(g => g.b).join(', ');
      setSetting('glyphs', Object.assign({}, S.glyphs, { [glyphProfile()]: [...glyphList(), ...fresh.map(g => ({ b: g.b, w: g.w, h: g.h, fh: g.fh, d: g.d, auto: 1 }))].slice(0, HINT_MAX) }));
      toast(`${names} erkannt. Ab jetzt steht dort deine Taste.`, 3500);
      say('status', 'Automatisch gelernt: ' + fresh.map(g => `${g.b} ${g.w}x${g.h} bei ${g.x},${g.y}`).join('; '));
    }
    // Solange etwas zu pruefen ist, zuegig weitersuchen; sonst seltener, um die Grafikkarte zu schonen
    const active = fresh.length || auto.pending.length;
    autoGap = active ? 700 : Math.min(6000, autoGap * 1.5);
    if (active) autoNext = performance.now() + 500;
    if (performance.now() > autoLogAt && (auto.last.found || auto.last.error)) {
      autoLogAt = performance.now() + 15000;
      say('status', `Automatik: ${auto.last.found} Fundstellen, bestanden: ${(auto.last.ok || []).join('; ') || 'keine'} | abgelehnt: ${auto.last.rejected.slice(0, 6).join('; ') || 'keine'}${auto.last.error ? ' | Fehler: ' + auto.last.error : ''}`);
    }
  });
}

// ---- Stream finden und Glaettung anlegen ----

let deepAt = 0;
function findVideo() {
  // Nur echte Live-Streams, keine Trailer auf der Webseite
  const live = list => [...list].filter(v => v.srcObject && v.videoWidth >= 320).sort((a, b) => b.videoWidth - a.videoWidth)[0] || null;
  const v = live(document.querySelectorAll('video'));
  if (v || (video && video.isConnected && video.srcObject)) return v || video;
  // Nichts gefunden: alle zwei Sekunden auch in gekapselten Seitenteilen nachsehen
  if (performance.now() < deepAt) return null;
  deepAt = performance.now() + 2000;
  const found = [], walk = root => { for (const e of root.querySelectorAll('*')) { if (e.tagName === 'VIDEO') found.push(e); if (e.shadowRoot) walk(e.shadowRoot); } };
  walk(document);
  return live(found);
}

function place() {
  if (!video || !canvas) return;
  const r = video.getBoundingClientRect(), a = video.videoWidth / video.videoHeight, vw = innerWidth, vh = innerHeight;
  let left, top, w, h;
  if (S.fit === 'stretch') { left = 0; top = 0; w = vw; h = vh; }                                               // ganzes Fenster, verzerrt
  else if (S.fit === 'fill') { w = Math.max(vw, vh * a); h = w / a; left = (vw - w) / 2; top = (vh - h) / 2; }   // ganzes Fenster, Ueberstand abgeschnitten
  else { w = r.width; h = w / a; if (h > r.height) { h = r.height; w = h * a; } left = r.left + (r.width - w) / 2; top = r.top + (r.height - h) / 2; }
  const css = `left:${left}px;top:${top}px;width:${w}px;height:${h}px`;
  if (canvas.dataset.pos !== css) {
    canvas.dataset.pos = css;
    canvas.style.cssText = `position:fixed;pointer-events:none;z-index:2147483000;${css}`;
    canvas.width = Math.round(w * devicePixelRatio); canvas.height = Math.round(h * devicePixelRatio);
    ui.hintBox.style.cssText = css;
  }
  viewRect = { left: Math.max(0, left), top: Math.max(0, top), right: Math.min(vw, left + w), bottom: Math.min(vh, top + h) };
  hintScale = { x: w / video.videoWidth, y: h / video.videoHeight };
}

// Gefuelltes oder gestrecktes Bild zeichnet die App selbst; dafuer muss ihre Zeichenflaeche sichtbar sein.
const ownPicture = () => S.fps !== 0 || S.sharp !== 0 || (S.fit && S.fit !== 'fit');
function fitNote() {
  const a = video ? video.videoWidth / video.videoHeight : 16 / 9, win = innerWidth / innerHeight;
  if (Math.abs(win / a - 1) < 0.02) return 'Das Bild hat schon das Format deines Fensters.';
  const cut = Math.round((1 - Math.min(win / a, a / win)) * 50), wide = win > a;
  return S.fit === 'fill' ? `Füllt das Fenster. Dafür fehlen ${wide ? 'oben und unten' : 'links und rechts'} je etwa ${cut} % des Bildes, auch Anzeigen am Rand.`
    : S.fit === 'stretch' ? `Füllt das Fenster ohne Beschnitt, zieht das Bild aber um ${Math.round((Math.max(win / a, a / win) - 1) * 100)} % in die ${wide ? 'Breite' : 'Höhe'}.`
    : 'Zeigt das ganze Bild unverzerrt. Die Konsole liefert 16:9, daneben bleibt es schwarz.';
}

async function start(v) {
  video = v;
  if (S.mouseOn) pad.announce();
  toast(S.mouseOn ? 'Klick ins Bild, um mit Maus und Tastatur zu spielen. F1 öffnet das Menü, F3 die Knöpfe für Karte, Handy und Pause.' : 'F1 öffnet das Menü, F2 die Tastensymbole.', 7000);
  if (failed) return;
  try {
    if (!engine) {
      canvas = document.createElement('canvas');
      const e = new SmoothEngine(canvas);
      await e.init();
      e.onlost = m => { failed = m || 'Grafikgerät verloren'; stop(); toast('Bildglättung angehalten, der Stream läuft normal weiter.', 6000); };
      engine = e;
      try { const d = new GlyphDetector(e); await d.init(); detector = d; } catch (err) { console.error('[Tastensymbole]', err); }
      try { if (detector) { const a = new AutoFinder(e); await a.init(); auto = a; } } catch (err) { console.error('[Automatische Erkennung]', err); }
      // Jedes neue Bild durchsuchen; die Tasten laufen danach mit dem angezeigten Bild mit
      e.onframe = f => {
        driveLook(f.slot);
        if (!detector || !S.keyHints || teach.active) return;
        loadGlyphs();
        detector.run(f.slot.color, f.slot.lum[0]).then(d => { if (d && S.keyHints && !teach.active) hints.feed(d, f.t); });
        autoSearch(f);
      };
      e.onrender = now => { if (video) hints.render(e.contentTime(now), hintScale); };
    }
    if (video !== v) return;
    applySettings(); place();
    ui.box.parentNode.insertBefore(canvas, ui.box);
    engine.attach(v);
    syncDock(); showIntro();
  } catch (e) {
    failed = e.message; engine = null;
    toast('Bildglättung nicht möglich: ' + e.message + '. Der Stream läuft normal weiter.', 7000);
  }
}

function stop() {
  if (engine) engine.detach();
  if (canvas) canvas.remove();
  if (hints) hints.clear();
  if (teach.active) teach.close();
  if (ui) ui.intro.hidden = true;
  video = null;
  quick.open = false; quick.render();
  syncDock();
}

function watch() {
  const v = findVideo();
  if (v !== video) { stop(); if (v) start(v); }
  if (video) {
    place();
    // Glaettung aus, keine Schaerfe, Originalformat: das Bild der Xbox-Seite zeigen, ganz ohne Zusatzaufwand
    if (canvas) canvas.style.visibility = ownPicture() ? 'visible' : 'hidden';
  }
  if (ui && S.stats) {
    const s = engine && engine.stats;
    ui.stats.textContent = s && video
      ? `Stream   ${video.videoWidth}×${video.videoHeight}, ${s.inFps.toFixed(0)} FPS\nAnzeige  ${s.outFps.toFixed(0)} FPS\nGlättung +${s.delay.toFixed(0)} ms\nSteuerung ${pad.locked ? (pad.profile === 'foot' ? 'Zu Fuß' : 'Fahren') : 'Maus frei'}\nSymbole  ${!detector ? 'nicht verfügbar' : !S.keyHints ? 'aus' : `${hints.tracks.filter(t => t.sure).length} im Bild, ${detector.tpl.length} gelernt${S.autoHints && auto ? ', sucht selbst' : ''}`}\nGrafik   ${s.gpu}`
      : failed ? 'Glättung aus: ' + failed : 'Kein Stream';
  }
}

// ---- Eingaben ----

const swallow = e => { e.preventDefault(); e.stopImmediatePropagation(); };
const inMenu = e => ui && e.composedPath().includes(ui.box);
const on = (t, f) => window.addEventListener(t, f, { capture: true, passive: false });

on('keydown', e => {
  if (teach.active) { if (e.code !== 'F11') { swallow(e); teach.key(e); } return; }
  if (e.code === 'F1') { swallow(e); toggleMenu(ui.menu.hidden); return; }
  if (e.code === 'F2') { swallow(e); teach.open(); return; }
  if (e.code === 'F3') { swallow(e); if (!e.repeat) quick.toggle(); return; }
  if (quick.typing) { e.stopImmediatePropagation(); return; }   // Name eines Knopfs tippen: nichts davon an die Xbox-Seite
  if (quick.open && quick.key(e.code)) { swallow(e); return; }
  if (pad.locked && S.mouseOn && e.code !== 'Escape' && e.code !== 'F11') { pad.key(e.code, true); swallow(e); }
});
on('keyup', e => { if (teach.active) { swallow(e); return; } if (quick.typing) { e.stopImmediatePropagation(); return; } if (pad.locked && S.mouseOn) { pad.key(e.code, false); swallow(e); } });
on('keypress', e => { if (quick.typing) e.stopImmediatePropagation(); });
function grabMouse() {
  const t = document.documentElement;
  Promise.resolve(t.requestPointerLock({ unadjustedMovement: true })).catch(() => t.requestPointerLock())
    .catch(() => toast('Die Maus ließ sich nicht fangen. Klick noch einmal ins Bild.'));
}
on('mousedown', e => {
  if (pad.locked && pad.latch) { pad.latch = null; quick.render(); swallow(e); return; }   // Klick löst einen gedrückt gelassenen Knopf
  if (pad.locked) { pad.key('Mouse' + e.button, true); swallow(e); return; }
  if (!video || !S.mouseOn || inMenu(e) || !ui.menu.hidden || e.button !== 0) return;
  const r = (canvas && ownPicture() && viewRect) || video.getBoundingClientRect();   // gefuelltes Bild reicht ueber das der Seite hinaus
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  // Schaltflaechen der Xbox-Seite im Bild weiter bedienbar lassen
  if (e.target.closest && e.target.closest('button,a,[role=button],[role=dialog]')) return;
  swallow(e);
  grabMouse();
});
on('mouseup', e => { if (pad.locked) { pad.key('Mouse' + e.button, false); swallow(e); } });
on('mousemove', e => { if (pad.locked) { pad.move(e.movementX, e.movementY); swallow(e); } });
on('wheel', e => { if (pad.locked) { pad.wheel(e.deltaY, performance.now()); swallow(e); } });
for (const t of ['click', 'contextmenu', 'auxclick', 'pointerdown', 'pointerup', 'pointermove']) on(t, e => { if (pad.locked) swallow(e); });
document.addEventListener('pointerlockchange', () => {
  pad.setLocked(!!document.pointerLockElement);
  const untaught = detector && S.keyHints && !glyphList().length && !(S.autoHints && auto);
  if (pad.locked) { ui.intro.hidden = true; quick.open = false; }
  quick.render();
  if (quick.open) toast('Knopf anklicken oder seine Ziffer drücken. F3 schließt die Leiste.', 4000);
  else toast(pad.locked ? 'Maus gefangen. Esc gibt sie frei.' + (untaught ? ' F2 richtet die Tastensymbole ein.' : '') : 'Maus frei. Klick ins Bild zum Weiterspielen.', untaught && pad.locked ? 5000 : 2500);
  syncDock();
});
window.addEventListener('blur', () => pad.releaseAll());
pad.onprofile = (p, by) => {
  const name = p === 'foot' ? 'Zu Fuß' : 'Fahren';
  toast(by === 'auto' ? `${name} erkannt` : `Steuerung: ${name}`, 1400);
  if (hints) hints.rebuild();
  quick.render();
  // Von Hand umgeschaltet: Das sagt der App, was gerade stimmt. Sie lernt daraus, wie das Bild dabei aussieht.
  if (by !== 'auto' && S.autoDrive) drive.label(p, performance.now());
  if (by === 'auto') say('status', `Fahr-Erkennung: ${name} erkannt (${JSON.stringify(drive.last)})`);
};

// Mit dem Controller zurueck: Ansicht + Menue 1,5 s halten
let comboSince = 0;
function combo() {
  const r = pad.realPad();
  if (r && r.buttons[8].pressed && r.buttons[9].pressed) {
    if (!comboSince) comboSince = performance.now(); else if (performance.now() - comboSince > 1500) { comboSince = 0; say('back'); }
  } else comboSince = 0;
}

// F1 und F2 faengt das Programm selbst ab und meldet sie hierher. So wirken sie auch, wenn der
// Tastaturfokus in einem eingebetteten Teil der Xbox-Seite liegt, den dieses Skript nicht sieht.
function hotkey(code) {
  if (!ui) return;
  if (teach.active) { teach.key({ type: 'keydown', code }); return; }
  if (code === 'F1') toggleMenu(ui.menu.hidden); else if (code === 'F2') teach.open(); else if (code === 'F3') quick.toggle();
}

// Im Vollbild zeichnet der Browser nur das Vollbild-Element. Menue und geglaettetes Bild ziehen dorthin um.
document.addEventListener('fullscreenchange', () => {
  const fs = document.fullscreenElement;
  if (fs && fs.tagName === 'VIDEO') { document.exitFullscreen(); return; } // in ein Video laesst sich nichts einblenden
  const home = fs || document.documentElement;
  if (ui && ui.box.parentNode !== home) home.append(ui.box);
  if (ui && canvas && canvas.isConnected) home.insertBefore(canvas, ui.box);
});

// Zustand fuer das Diagnoseprotokoll: nur bei Aenderung, ohne Inhalte der Seite
let lastStatus = '';
function report() {
  if (!host || !ui) return;
  const frameHost = f => { try { return new URL(f.src).host; } catch (e) { return f.src ? '?' : 'ohne Adresse'; } };
  const s = JSON.stringify({
    seite: location.host + location.pathname.slice(0, 60),
    videos: [...document.querySelectorAll('video')].map(v => `${v.videoWidth}x${v.videoHeight} ${v.srcObject ? 'live' : v.src ? 'datei' : 'leer'}`),
    rahmen: [...document.querySelectorAll('iframe')].map(frameHost),
    erkannt: video ? `${video.videoWidth}x${video.videoHeight}` : null,
    vollbild: document.fullscreenElement ? document.fullscreenElement.tagName : null,
    fokus: document.hasFocus(), fokusIn: document.activeElement ? document.activeElement.tagName : null,
    glaettung: engine ? 'an' : failed || 'aus', format: S.fit, symbolsuche: !!detector, automatik: !!(auto && S.autoHints), gelernt: glyphList().length, ersetzt: !!(hints && hints.tracks.some(t => t.sure)),
    maus: pad.locked ? 'gefangen' : 'frei', menue: !ui.menu.hidden, einrichtung: teach.active, knoepfe: quick.open, belegung: pad.profile, fahrerkennung: S.autoDrive ? drive.status : 'aus',
  });
  if (s !== lastStatus) { lastStatus = s; say('status', s); }
}

if (host) host.addEventListener('message', e => {
  if (e.data && e.data.type === 'settings') { S = xpcMerge(e.data.data); applySettings(); }
  if (e.data && e.data.type === 'hotkey') hotkey(e.data.data);
});
const boot = () => { buildUi(); applySettings(); say('ready'); setInterval(watch, 300); setInterval(combo, 100); setInterval(report, 3000); setInterval(() => { if (!engine) driveLook(null); }, 300); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
if (location.hostname === 'test.example') window.__xpc = { pad, drive, quick, DriveSense, autoStyle, glyphStyle, SmoothEngine, GlyphDetector, AutoFinder, stableMask, teach, get auto() { return auto; }, buildTemplate, bytesToB64, setSetting, get detector() { return detector; }, get hints() { return hints; }, get wgsl() { return WGSL_INTERP; }, set wgsl(v) { WGSL_INTERP = v; }, get engine() { return engine; }, get settings() { return S; }, get failed() { return failed; } };
