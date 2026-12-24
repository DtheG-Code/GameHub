'use strict';
// Inhalt der Hotbar. Die Leiste nennt dem Programm nur die Stelle, die angeklickt wurde; was dort liegt, weiss das Programm selbst.
const host = window.chrome && window.chrome.webview;
const say = (type, extra) => host && host.postMessage(Object.assign({ type }, extra));
const ACT_ICON = { hub: 'library', remoteplay: 'console', screenshot: 'camera', explorer: 'folder', taskmgr: 'task', settings: 'gear', sound: 'sound', gamebar: 'pad' };
const ACT_NAME = { hub: 'Game Hub öffnen', remoteplay: 'Series X verbinden', screenshot: 'Bildschirmfoto', explorer: 'Explorer', taskmgr: 'Task-Manager', settings: 'Windows-Einstellungen', sound: 'Sound-Einstellungen', gamebar: 'Xbox Game Bar' };
const KEY_ICON = { MediaPlayPause: 'play', MediaNextTrack: 'next', MediaPreviousTrack: 'prev', VolumeMute: 'mute', VolumeUp: 'sound', VolumeDown: 'quiet' };
const bar = document.getElementById('bar');
let cfg = null, clock = null;
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(Boolean)); return e; };

function tick() {
  if (!clock) return;
  const d = new Date();
  clock.firstChild.textContent = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  clock.lastChild.textContent = d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
}

function render() {
  bar.dataset.edge = cfg.edge;
  document.documentElement.style.setProperty('--s', cfg.size + 'px');
  const kids = cfg.items.map((it, i) => {
    const name = it.name || ACT_NAME[it.a] || '';
    const b = el('button', 'it' + (it.missing ? ' missing' : ''));
    b.title = it.missing ? name + ' (nicht mehr installiert)' : name;
    if (it.img) {
      const im = el('img', it.t !== 'game' || it.wide || /\/ico-/.test(it.img) ? 'sq' : ''); im.src = it.img; im.alt = ''; im.draggable = false;
      im.onerror = () => im.replaceWith(el('span', 'glyph', ico(it.t === 'folder' ? 'folder' : it.t === 'url' ? 'link' : it.t === 'game' ? 'pad' : 'app')));
      b.append(im);
    } else b.append(el('span', 'glyph', ico(it.t === 'act' ? ACT_ICON[it.a] || 'app' : it.t === 'key' ? KEY_ICON[it.combo] || 'key' : it.t === 'folder' ? 'folder' : it.t === 'url' ? 'link' : it.t === 'game' ? 'pad' : 'app')));
    if (it.run) b.append(el('span', 'run'));
    if (cfg.labels) { const l = el('span', 'lab'); l.textContent = name; b.append(l); }
    b.onclick = () => say('run', { i });
    return b;
  });
  if (!kids.length) { const h = el('span', 'hint'); h.textContent = 'Die Hotbar ist leer. Rechtsklick zum Bearbeiten.'; kids.push(h); }
  clock = null;
  if (cfg.clock) { clock = el('div', 'clock', el('b'), el('span')); kids.push(el('span', 'sep'), clock); }
  const more = el('button', 'more', ico('dots')); more.title = 'Hotbar bearbeiten'; more.onclick = () => say('edit');
  kids.push(more);
  bar.replaceChildren(...kids);
  tick();
  // Dem Programm sagen, wie gross das Fenster sein muss
  // Kein requestAnimationFrame: solange das Fenster noch verborgen ist, wuerde es nie aufgerufen
  const report = () => { const r = bar.getBoundingClientRect(), k = devicePixelRatio || 1; say('size', { w: Math.ceil(r.width * k), h: Math.ceil(r.height * k) }); };
  report(); setTimeout(report, 150); setTimeout(report, 800);   // Bilder und Schrift koennen die Breite noch aendern
}

addEventListener('contextmenu', e => { e.preventDefault(); say('edit'); });
setInterval(tick, 5000);
if (host) host.addEventListener('message', e => { if (e.data && e.data.type === 'hotbar') { cfg = e.data.data; render(); } });
say('ready');
