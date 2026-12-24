'use strict';
// Kleiner Speicher im Browser fuer Dinge, die nur diesen PC betreffen: eigenes Hintergrundbild, gemerkte GIFs
const SocialStore = (() => {
  let db = null;
  const open = () => db || (db = new Promise((res, rej) => {
    const r = indexedDB.open('gh-social', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('gifs', { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = async (store, mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  return { get: (s, k) => run(s, 'readonly', o => o.get(k)), put: (s, v, k) => run(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k)), del: (s, k) => run(s, 'readwrite', o => o.delete(k)), all: s => run(s, 'readonly', o => o.getAll()) };
})();

// Animierte Hintergruende fuer die Seite Freunde. Laufen nur, solange die Seite zu sehen ist.
const SocialBg = (() => {
  const KINDS = [['none', 'Wie überall'], ['aurora', 'Polarlicht'], ['stars', 'Sterne'], ['grid', 'Raster'], ['embers', 'Glut'], ['custom', 'Eigene Datei']];
  let el = null, kind = '', raf = 0, url = '', parts = [], last = 0;
  const visible = () => document.body.dataset.page === 'friends' && !document.hidden && el && !el.hidden;

  function ensure() {
    if (el) return el;
    el = mk('div', { id: 'socialBg', hidden: true, attrs: { 'aria-hidden': 'true' } }, mk('div', { className: 'bgLayer' }), mk('div', { className: 'bgShade' }));
    document.getElementById('backdrop').after(el);
    document.addEventListener('visibilitychange', loop);
    return el;
  }
  function loop() {
    cancelAnimationFrame(raf);
    const c = el && el.querySelector('canvas');
    if (!c || !visible()) return;
    const g = c.getContext('2d'), embers = kind === 'embers';
    const step = t => {
      if (!visible() || !c.isConnected) return;
      raf = requestAnimationFrame(step);
      if (t - last < 33) return;   // etwa 30 Bilder je Sekunde reichen
      const dt = Math.min(.1, (t - last) / 1000 || .033); last = t;
      const w = c.width = c.clientWidth, h = c.height = c.clientHeight;
      if (parts.length !== (embers ? 90 : 170)) parts = Array.from({ length: embers ? 90 : 170 }, () => ({ x: Math.random(), y: Math.random(), z: .25 + Math.random() * .75, p: Math.random() * 6.3 }));
      for (const s of parts) {
        if (embers) { s.y -= dt * .05 * s.z; s.x += Math.sin(t / 900 + s.p) * dt * .012; if (s.y < -.03) { s.y = 1.03; s.x = Math.random(); } }
        else { s.x -= dt * .006 * s.z; if (s.x < -.01) s.x = 1.01; }
        const a = embers ? Math.min(1, s.y * 1.6) * (.35 + .65 * s.z) : .25 + .75 * Math.abs(Math.sin(t / 1300 + s.p)) * s.z, r = (embers ? 2.4 : 1.5) * s.z * (h / 900);
        g.fillStyle = embers ? `rgb(255 ${130 + Math.round(90 * s.z)} 70 / ${a})` : `rgb(${200 + Math.round(55 * s.z)} ${215 + Math.round(40 * s.z)} 255 / ${a})`;
        g.beginPath(); g.arc(s.x * w, s.y * h, Math.max(.6, r), 0, 6.3); g.fill();
      }
    };
    raf = requestAnimationFrame(step);
  }
  async function apply(k, dim) {
    ensure();
    el.style.setProperty('--bg-dim', Math.max(0, Math.min(90, dim)) / 100);
    el.hidden = k === 'none';
    document.body.classList.toggle('socialBgOn', k !== 'none');
    if (k === kind && k !== 'custom') { loop(); return; }
    kind = k; parts = [];
    const layer = el.querySelector('.bgLayer');
    layer.className = 'bgLayer ' + k;
    if (url) { URL.revokeObjectURL(url); url = ''; }
    if (k === 'aurora') layer.replaceChildren(mk('i'), mk('i'), mk('i'));
    else if (k === 'grid') layer.replaceChildren(mk('div', { className: 'sun' }), mk('div', { className: 'plane' }));
    else if (k === 'stars' || k === 'embers') layer.replaceChildren(mk('canvas'));
    else if (k === 'custom') {
      const f = await SocialStore.get('kv', 'bg').catch(() => null);
      if (!f) { layer.replaceChildren(); return; }
      url = URL.createObjectURL(f.blob);
      layer.replaceChildren(f.blob.type.startsWith('video/') ? mk('video', { src: url, autoplay: true, loop: true, muted: true, playsInline: true }) : mk('img', { src: url, alt: '' }));
    } else layer.replaceChildren();
    loop();
  }
  return { KINDS, apply, loop };
})();
