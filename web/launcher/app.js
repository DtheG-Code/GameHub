'use strict';
// Game Hub: Zustand, Bibliothek, Detailbereich, Menues und Bedienung. Die einzelnen Seiten stehen in pages.js.
const $ = id => document.getElementById(id);
const host = window.chrome && window.chrome.webview;
const say = (type, extra) => host && host.postMessage(Object.assign({ type }, extra));
function mk(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null) continue;
    if (k === 'data') Object.assign(e.dataset, v); else if (k === 'attrs') for (const [a, b] of Object.entries(v)) e.setAttribute(a, b); else e[k] = v;
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
const kbd = (text, cls) => mk('kbd', { className: cls || '', textContent: text });

const SOURCES = { Steam: 'Steam', Xbox: 'Xbox-App', 'Game Pass': 'Game Pass', Epic: 'Epic Games', Ubisoft: 'Ubisoft Connect', 'Battle.net': 'Battle.net', GOG: 'GOG', EA: 'EA', Rockstar: 'Rockstar', Riot: 'Riot', Lokal: 'Ohne Launcher', Manuell: 'Selbst hinzugefügt' };
const SRC_COLOR = { Steam: '#66c0f4', Xbox: '#52b043', 'Game Pass': '#52b043', Epic: '#d0d3d8', Ubisoft: '#8f7df0', 'Battle.net': '#2f7de1', GOG: '#c45adf', EA: '#ef5a4c', Rockstar: '#f0b840', Riot: '#e0464f', Lokal: '#8a919c', Manuell: '#3fbfa0' };
const SORTS = { name: 'Name', last: 'Zuletzt gespielt', play: 'Spielzeit', size: 'Größe', added: 'Neu installiert' };
const UI_DEFAULT = { sort: 'name', layout: 'grid', tile: 168 };

let S = xpcMerge(null), games = null, drives = [], scanning = true;
let meta = {}, folders = [], running = new Set(), sys = { hotkeys: {} };
let owned = [], downloads = [];   // nicht installierte Spiele aus deinen Bibliotheken; laufende Downloads
let view = { page: 'home', filter: 'all', value: '', q: '', tab: 'allgemein' };
let selId = null, drawer = false, input = 'mouse', waiting = null, profile = 'foot', coverJob = null;
const hueOf = s => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)) % 360; return h; };

const ui = () => Object.assign({}, UI_DEFAULT, S.ui);
const bar = () => Object.assign({}, XPC_DEFAULTS.hotbar, S.hotbar, { items: (S.hotbar && S.hotbar.items) || [] });
function save(patch) { S = Object.assign({}, S, patch); say('saveSettings', { data: patch }); }
function saveUi(patch) { save({ ui: Object.assign(ui(), patch) }); render(); }
function saveBar(patch) { save({ hotbar: Object.assign(bar(), patch) }); render(); }

let toastTimer = 0;
// Die Meldung wird jedes Mal neu in die oberste Ebene gelegt, damit sie auch ueber einem offenen Dialog zu sehen ist
function toast(t) {
  const el = $('toast'); el.textContent = t;
  if (el.showPopover) { try { if (el.matches(':popover-open')) el.hidePopover(); el.showPopover(); } catch (e) { } void el.offsetWidth; }
  el.classList.add('on'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('on'); setTimeout(() => { if (!el.classList.contains('on') && el.hidePopover) { try { el.hidePopover(); } catch (e) { } } }, 320); }, 4200);
}

// ---- Angaben zu einem Spiel ----

const M = id => meta[id] || {};
const gname = g => M(g.id).name || g.name;
const gart = g => M(g.id).art || g.art;
const ghero = g => M(g.id).hero || g.hero;
const byId = id => (games || []).find(g => g.id === id) || owned.find(g => g.id === id);
const playOf = g => Math.max(M(g.id).play || 0, g.play || 0);   // eigene Zaehlung oder die des Launchers
const lastOf = g => Math.max(M(g.id).last || 0, g.last || 0);
const dlOf = id => downloads.find(d => d.id === id);
const ownedShown = () => owned.filter(g => !M(g.id).hidden);
const fmtSpeed = v => !v ? '' : v >= 1e6 ? (v / 1e6).toFixed(1).replace('.', ',') + ' MB/s' : Math.round(v / 1e3) + ' kB/s';
function fmtEta(d) { if (!d.speed) return ''; const s = (d.total - d.done) / d.speed; return s < 90 ? 'gleich fertig' : s < 5400 ? 'noch ' + Math.round(s / 60) + ' Min.' : 'noch ' + (s / 3600).toFixed(1).replace('.', ',') + ' Std.'; }
const dlText = d => Math.floor(d.done / d.total * 100) + ' %' + (d.speed ? ' · ' + fmtSpeed(d.speed) : d.state === 'wartet' ? ' · wartet' : '');
const shown = () => (games || []).filter(g => !M(g.id).hidden);
const tagsOf = g => M(g.id).tags || [];
const allTags = () => [...new Set(shown().flatMap(tagsOf))].sort((a, b) => a.localeCompare(b, 'de'));
const inBar = id => bar().items.some(i => i.t === 'game' && i.id === id);
const isFile = g => g.source !== 'Xbox' && !/^[a-z][a-z0-9+.-]*:\/\//i.test(g.target) && !/^[a-z-]+:[^\\]/i.test(g.target);

function fmtPlay(sec) {
  if (!sec || sec < 60) return '–';
  const m = Math.round(sec / 60), h = Math.floor(m / 60);
  return h < 1 ? `${m} Min.` : h < 10 ? `${h} Std.${m % 60 ? ` ${m % 60} Min.` : ''}` : `${Math.round(m / 60).toLocaleString('de-DE')} Std.`;
}
function fmtLast(ms) {
  if (!ms) return 'Noch nie';
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const days = Math.floor((d0 - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);
  return days <= 0 ? 'Heute' : days === 1 ? 'Gestern' : days < 7 ? `Vor ${days} Tagen` : new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function fmtSize(b) {
  if (!b) return '–';
  const gb = b / 2 ** 30;
  return gb >= 100 ? `${Math.round(gb)} GB` : gb >= 1 ? `${gb.toFixed(1).replace('.', ',')} GB` : `${Math.max(1, Math.round(b / 2 ** 20))} MB`;
}
const driveOf = g => g.dir && /^[a-z]:/i.test(g.dir) ? g.dir.slice(0, 2).toUpperCase() : '';

// ---- Spielekachel ----

function cover(g) {
  const art = gart(g), c = mk('span', { className: 'cover' });
  const none = () => { c.className = 'cover c-none'; c.style.setProperty('--h', hueOf(gname(g))); c.replaceChildren(mk('span', { className: 'ph', textContent: gname(g) })); };
  const img = (src, cls) => { const im = mk('img', { src, alt: '', loading: document.body.classList.contains('quiet') ? 'eager' : 'lazy', decoding: document.body.classList.contains('quiet') ? 'sync' : 'auto', draggable: false, className: cls || '' }); im.onerror = none; return im; };
  // Quadratische Logos und Programmsymbole fuellen kein Hochformat: dahinter liegt dasselbe Bild, gross und abgedunkelt
  if (art && g.wide && !M(g.id).art) { c.classList.add('c-logo'); c.append(img(art, 'bg'), img(art, 'fg')); }
  else if (art) {
    // Querformatige Bilder aus dem Netz (Schriftzuege) nicht beschneiden: wie ein Logo zeigen
    const im = img(art);
    im.onload = () => { if (im.naturalWidth > im.naturalHeight * 1.05 && !c.classList.contains('c-logo')) { c.classList.add('c-logo'); im.className = 'bg'; c.append(img(art, 'fg')); } };
    c.append(im);
  }
  else if (g.icon) { c.classList.add('c-icon'); c.append(img(g.icon, 'bg'), img(g.icon, 'fg'), mk('span', { className: 'ph', textContent: gname(g) })); }
  else none();
  return c;
}

function subline(g) {
  const m = M(g.id), d = dlOf(g.id);
  if (d) return mk('span', { className: 'sub' }, mk('span', { className: 'dltext', data: { dl: g.id }, textContent: dlText(d) }));
  if (g.owned) return mk('span', { className: 'sub' }, mk('i', { className: 'src', style: `background:${SRC_COLOR[g.source] || '#888'}` }), mk('span', { textContent: (SOURCES[g.source] || g.source) + ' · nicht installiert' }));
  return mk('span', { className: 'sub' }, mk('i', { className: 'src', style: `background:${SRC_COLOR[g.source] || '#888'}` }),
    running.has(g.id) ? mk('span', { className: 'run', textContent: 'Läuft' }) : mk('span', { textContent: playOf(g) >= 60 ? fmtPlay(playOf(g)) : SOURCES[g.source] || g.source }));
}

function tile(g, ctx) {
  const fav = !!M(g.id).fav;
  const d = dlOf(g.id);
  const e = mk('div', { className: 'game' + (g.id === selId ? ' sel' : '') + (g.owned ? ' owned' : '') + (d ? ' loading' : ''), tabIndex: 0, data: { nav: '', id: g.id, key: `g:${ctx || ''}:${g.id}` }, attrs: { role: 'button', 'aria-label': gname(g) } },
    cover(g), fav && mk('span', { className: 'favMark' }, ico('star')),
    d && mk('span', { className: 'dlbar' }, mk('i', { data: { dlbar: g.id }, style: `width:${d.done / d.total * 100}%` })),
    mk('span', { className: 'quick' },
      mk('button', { className: 'fv', tabIndex: -1, title: fav ? 'Aus den Favoriten nehmen' : 'Zu den Favoriten', onclick: ev => { ev.stopPropagation(); setMeta(g.id, { fav: !fav }); } }, ico('star')),
      mk('button', { className: 'go', tabIndex: -1, title: g.owned ? 'Installieren' : 'Spielen', onclick: ev => { ev.stopPropagation(); launch(g); } }, ico(g.owned ? 'tray' : 'play'))),
    mk('span', { className: 'name', textContent: gname(g) }), subline(g));
  wireGame(e, g);
  return e;
}

let hoverTimer = 0;
function wireGame(e, g) {
  e.addEventListener('click', () => select(g.id, true));
  e.addEventListener('dblclick', () => launch(g));
  e.addEventListener('focus', () => { if (input !== 'mouse') select(g.id); });
  // Auf der Startseite beschreibt schon das Zeigen mit der Maus das Spiel oben und im Hintergrund
  e.addEventListener('pointerenter', () => { if (input !== 'mouse' || view.page !== 'home' || drawer) return; clearTimeout(hoverTimer); hoverTimer = setTimeout(() => e.isConnected && e.matches(':hover') && select(g.id), 140); });
  e.addEventListener('contextmenu', ev => { ev.preventDefault(); select(g.id); openMenu(gameMenu(g), ev.clientX, ev.clientY); });
}

function launch(g) {
  if (!g) return;
  if (g.owned) { say('install', { id: g.id }); toast(`Installation von ${gname(g)} wird in ${SOURCES[g.source] === 'Game Pass' ? 'der Xbox-App' : SOURCES[g.source] || g.source} geöffnet`); return; }
  say('launch', { id: g.id });
  toast(`${gname(g)} wird gestartet`);
}

function setMeta(id, patch) { meta = Object.assign({}, meta, { [id]: Object.assign({}, meta[id], patch) }); say('meta', { id, patch }); render(); }

// Waehlt ein Spiel: Titelzeile und Hintergrund zeigen es. open = true oeffnet zusaetzlich den Detailbereich.
function select(id, open) {
  if (open !== undefined) drawer = !!open;
  if (!id) drawer = false;
  const changed = selId !== id;
  selId = id;
  for (const e of document.querySelectorAll('.game')) e.classList.toggle('sel', e.dataset.id === id);
  renderDetail();
  if (changed) { updateHero(); updateBackdrop(); }
}

// ---- Hintergrund: weiches Ueberblenden zwischen zwei Ebenen ----

const layers = [...document.querySelectorAll('#backdrop .layer')];
let layerIx = 0, bdKey = '', bdTimer = 0;
function backdrop(kind, url, hue) {
  const key = kind + '|' + (url || hue);
  if (key === bdKey) return;
  bdKey = key;
  clearTimeout(bdTimer);
  bdTimer = setTimeout(() => {      // kurz warten: beim schnellen Durchblaettern nicht jedes Bild laden
    const show = () => {
      if (bdKey !== key) return;
      const next = layers[layerIx ^= 1], prev = layers[layerIx ^ 1];
      next.className = 'layer ' + kind;
      next.style.backgroundImage = url ? `url("${url.replace(/["\\]/g, encodeURIComponent)}")` : '';
      next.style.setProperty('--h', hue);
      void next.offsetWidth;
      next.classList.add('on'); prev.classList.remove('on');
    };
    if (!url) return show();
    const im = new Image();
    im.onload = show;
    im.onerror = () => { if (bdKey === key) { bdKey = ''; backdrop('tint', null, hue); } };
    im.src = url;
  }, 90);
}

const lastPlayed = () => shown().filter(g => lastOf(g)).sort((a, b) => lastOf(b) - lastOf(a))[0] || null;
const heroGame = () => (selId && byId(selId)) || lastPlayed();
function updateBackdrop() {
  const p = view.page, g = p === 'home' ? heroGame() : p === 'library' ? selId && byId(selId) : null;
  if (g) { const hero = ghero(g), art = gart(g) || g.icon; backdrop(hero ? 'photo' : art ? 'blur' : 'tint', hero || art, hueOf(gname(g))); }
  else backdrop('tint', null, { console: 150, storage: 205, hotbar: 28, settings: 250, library: 215, home: 28 }[p] || 215);
}
function updateHero() {
  const h = view.page === 'home' && document.querySelector('#main .hero');
  if (h) { const n = heroNode(); n.classList.add('swap'); h.replaceWith(n); }
}

// ---- Bibliothek filtern und sortieren ----

function libraryList() {
  const f = view.filter, q = view.q.trim().toLowerCase(), u = ui();
  let list = f === 'hidden' ? [...(games || []), ...owned].filter(g => M(g.id).hidden)
    : f === 'owned' ? ownedShown().filter(g => !view.value || g.source === view.value)
    : f === 'downloads' ? [...shown(), ...ownedShown().filter(g => !(games || []).some(x => x.id === g.id))].filter(g => dlOf(g.id)) : shown();
  if (f === 'fav') list = list.filter(g => M(g.id).fav);
  else if (f === 'source') list = list.filter(g => g.source === view.value);
  else if (f === 'tag') list = list.filter(g => tagsOf(g).includes(view.value));
  else if (f === 'drive') list = list.filter(g => driveOf(g) === view.value);
  if (q) list = list.filter(g => matches(g, q));
  const name = (a, b) => gname(a).localeCompare(gname(b), 'de', { sensitivity: 'base' });
  const num = k => (a, b) => (k(b) || 0) - (k(a) || 0) || name(a, b);
  const by = { name, last: num(g => lastOf(g)), play: num(g => playOf(g)), size: num(g => g.size), added: num(g => g.added) }[u.sort] || name;
  return [...list].sort(by);
}

const matches = (g, q) => gname(g).toLowerCase().includes(q) || (SOURCES[g.source] || '').toLowerCase().includes(q) || tagsOf(g).some(t => t.toLowerCase().includes(q));

function libraryTitle() {
  const f = view.filter;
  return f === 'fav' ? 'Favoriten' : f === 'source' ? SOURCES[view.value] || view.value : f === 'tag' ? view.value : f === 'hidden' ? 'Ausgeblendet' : f === 'drive' ? `Laufwerk ${view.value}` : 'Bibliothek';
}

// Filter der Bibliothek als Reiter: Alle, Favoriten, Quellen, Sammlungen, Ausgeblendete
function filterBar() {
  const list = shown(), counts = {};
  for (const g of list) counts[g.source] = (counts[g.source] || 0) + 1;
  const pill = (text, filter, value, n, lead) => mk('button', { data: { nav: '', key: `f:${filter}:${value || ''}` }, attrs: { 'aria-pressed': view.filter === filter && view.value === (value || '') }, onclick: () => go('library', filter, value) }, lead, text, n != null && mk('b', { textContent: n }));
  const dot = s => mk('i', { className: 'src', style: `background:${SRC_COLOR[s] || '#888'}` });
  const favs = list.filter(g => M(g.id).fav).length, tags = allTags(), hidden = [...(games || []), ...owned].filter(g => M(g.id).hidden).length, srcs = Object.keys(SOURCES).filter(s => counts[s]), own = ownedShown();
  return mk('div', { id: 'filters' }, pill('Alle', 'all', '', list.length), pill('Favoriten', 'fav', '', favs || null, ico('star')),
    srcs.length > 1 && mk('span', { className: 'sepv' }), srcs.length > 1 && srcs.map(s => pill(SOURCES[s], 'source', s, counts[s], dot(s))),
    tags.length > 0 && mk('span', { className: 'sepv' }), tags.map(t => pill(t, 'tag', t, list.filter(g => tagsOf(g).includes(t)).length, ico('tag'))),
    downloads.length > 0 && mk('span', { className: 'sepv' }), downloads.length > 0 && pill('Downloads', 'downloads', '', downloads.length, ico('tray')),
    own.length > 0 && mk('span', { className: 'sepv' }), own.length > 0 && pill('Nicht installiert', 'owned', '', own.length, ico('cloud')),
    view.filter === 'owned' && [...new Set(own.map(g => g.source))].length > 1 && [...new Set(own.map(g => g.source))].map(s => pill(SOURCES[s] || s, 'owned', s, own.filter(g => g.source === s).length, dot(s))),
    view.filter === 'owned' && !S.gamePass && mk('button', { title: 'Zeigt zusätzlich den Katalog des PC Game Pass als installierbare Xbox-Spiele', data: { nav: '', key: 'f:gp' }, onclick: () => { save({ gamePass: true }); say('owned'); toast('Der Game-Pass-Katalog wird geladen.'); render(); } }, ico('plus'), 'Xbox Game Pass einblenden'),
    hidden > 0 && mk('span', { className: 'sepv' }), hidden > 0 && pill('Ausgeblendet', 'hidden', '', hidden, ico('hide')),
    view.filter === 'drive' && pill(`Laufwerk ${view.value}`, 'drive', view.value, null, ico('drive')));
}

function renderLibrary(main) {
  const list = libraryList(), u = ui();
  $('pageCount').textContent = games ? `${list.length} ${list.length === 1 ? 'Spiel' : 'Spiele'}` : '';
  const head = mk('div', { className: 'libHead' + (main.scrollTop > 4 ? ' stuck' : '') }, mk('h1', { textContent: 'Bibliothek' }), mk('span', { className: 'count', textContent: $('pageCount').textContent }), filterBar(), toolsNode());
  // Beim Suchen in "Alle" auch zeigen, was dir gehoert, aber nicht installiert ist
  const q = view.q.trim().toLowerCase(), more = q && view.filter === 'all' ? ownedShown().filter(g => matches(g, q)).slice(0, 48) : [];
  const extra = more.length ? mk('section', { className: 'shelf' }, mk('h2', null, 'Nicht installiert', mk('small', { textContent: `${more.length} Treffer in deinen Bibliotheken` })), mk('div', { className: 'grid' }, more.map(g => tile(g, 'own')))) : null;
  const put = (...kids) => main.replaceChildren(...[head, ...kids, extra].filter(Boolean));
  if (!games) { put(mk('div', { className: 'grid' }, Array.from({ length: 18 }, () => mk('div', { className: 'game skel' }, mk('span', { className: 'cover' }))))); return; }
  if (!list.length && extra) { put(); return; }
  if (!list.length) {
    put(mk('div', { className: 'empty' }, mk('b', { textContent: view.q ? `Nichts gefunden für „${view.q}“` : view.filter === 'fav' ? 'Noch keine Favoriten' : 'Hier ist noch nichts' }),
      view.q ? 'Prüf die Schreibweise oder such in der ganzen Bibliothek.' : view.filter === 'fav' ? 'Markier ein Spiel mit dem Stern, dann steht es hier.' : 'In dieser Auswahl sind keine Spiele.'));
    return;
  }
  if (u.layout === 'list') {
    const col = (key, text, cls) => { const th = mk('th', { className: cls || '' }, mk('button', { data: { nav: '', key: 'th:' + key }, onclick: () => saveUi({ sort: key }) }, text, u.sort === key && ico('down'))); if (u.sort === key) th.setAttribute('aria-sort', 'descending'); return th; };
    const rows = list.map(g => {
      const m = M(g.id), art = gart(g) || g.icon;
      const tr = mk('tr', { className: 'game' + (g.id === selId ? ' sel' : ''), tabIndex: 0, data: { nav: '', id: g.id, key: 'g:l:' + g.id } },
        mk('td', { className: 'nm' }, art ? mk('img', { className: 'thumb' + (gart(g) && !(g.wide && !m.art) ? '' : ' sq'), src: art, alt: '', loading: 'lazy' }) : mk('span', { className: 'thumb', style: 'display:inline-block' }), gname(g), m.fav && ico('star')),
        mk('td', null, mk('i', { className: 'src', style: `background:${SRC_COLOR[g.source] || '#888'};margin-right:8px` }), running.has(g.id) ? 'Läuft gerade' : SOURCES[g.source] || g.source),
        mk('td', { textContent: driveOf(g) || '–' }), mk('td', { className: 'r', textContent: fmtSize(g.size) }), mk('td', { className: 'r', textContent: fmtPlay(playOf(g)) }), mk('td', { className: 'r', textContent: fmtLast(lastOf(g)) }));
      wireGame(tr, g);
      return tr;
    });
    put(mk('div', { className: 'tableWrap' }, mk('table', { className: 'table' }, mk('thead', null, mk('tr', null, col('name', 'Name'), mk('th', { textContent: 'Quelle' }), mk('th', { textContent: 'Laufwerk' }), col('size', 'Größe', 'r'), col('play', 'Spielzeit', 'r'), col('last', 'Zuletzt gespielt', 'r'))), mk('tbody', null, rows))));
  } else put(mk('div', { className: 'grid' }, list.map(g => tile(g, 'lib'))));
}

// ---- Detailbereich ----

function renderDetail() {
  const d = $('detail'), g = selId && byId(selId);
  if (!g || !drawer || !['home', 'library'].includes(view.page)) { d.hidden = true; d.replaceChildren(); return; }
  const m = M(g.id), hero = ghero(g) || gart(g) || g.icon, fav = !!m.fav, run = running.has(g.id), dl = dlOf(g.id), own = !!g.owned;
  const fact = (k, v) => mk('div', null, mk('span', { textContent: k }), mk('b', { textContent: v }));
  const link = (icon, text, fn, cls) => mk('button', { className: cls || '', onclick: fn, data: { nav: '', key: 'd:' + text } }, ico(icon), text);
  const tags = tagsOf(g);
  d.hidden = false;
  d.replaceChildren(
    mk('div', { className: 'shot' + (ghero(g) ? '' : ' contain') }, hero && mk('img', { src: hero, alt: '' }), mk('button', { className: 'icon x', title: 'Schließen', onclick: () => { drawer = false; renderDetail(); } }, ico('close'))),
    mk('div', { className: 'body' },
      mk('div', null, mk('h2', { textContent: gname(g) }),
        mk('div', { className: 'where' }, mk('i', { className: 'src', style: `background:${SRC_COLOR[g.source] || '#888'}` }), SOURCES[g.source] || g.source, run && mk('span', { className: 'run', textContent: '· Läuft gerade' }), own && !dl && mk('span', { textContent: '· Nicht installiert' }))),
      mk('div', { className: 'acts' },
        mk('button', { className: 'cta', data: { nav: '', key: 'd:play' }, onclick: () => launch(g) }, ico(own ? 'tray' : 'play'), own ? (dl ? 'In ' + (SOURCES[g.source] || g.source) + ' zeigen' : 'Installieren') : run ? 'Zum Spiel' : 'Spielen'),
        mk('button', { className: 'round' + (fav ? ' on' : ''), title: fav ? 'Aus den Favoriten nehmen' : 'Zu den Favoriten', data: { nav: '', key: 'd:fav' }, onclick: () => setMeta(g.id, { fav: !fav }) }, ico('star')),
        mk('button', { className: 'round', title: 'Weitere Aktionen', data: { nav: '', key: 'd:more' }, onclick: ev => { const r = ev.currentTarget.getBoundingClientRect(); openMenu(gameMenu(g), r.right - 280, r.bottom + 6); } }, ico('dots'))),
      dl && mk('div', { className: 'dlbox' },
        mk('div', { className: 'dlhead' }, mk('b', { data: { dlstate: g.id }, textContent: dl.state === 'wartet' ? 'Download wartet' : 'Wird heruntergeladen' }), mk('span', { data: { dl: g.id }, textContent: dlText(dl) })),
        mk('span', { className: 'dlbar big' }, mk('i', { data: { dlbar: g.id }, style: `width:${dl.done / dl.total * 100}%` })),
        mk('span', { className: 'note', data: { dlnote: g.id }, textContent: `${fmtSize(dl.done)} von ${fmtSize(dl.total)}${fmtEta(dl) ? ' · ' + fmtEta(dl) : ''}` })),
      own ? mk('div', { className: 'facts2' }, fact('Spielzeit', fmtPlay(playOf(g))), fact('Zuletzt gespielt', fmtLast(lastOf(g))), fact('Bibliothek', SOURCES[g.source] || g.source), fact('Zustand', dl ? 'Lädt' : 'Nicht installiert'))
        : mk('div', { className: 'facts2' }, fact('Spielzeit', fmtPlay(playOf(g))), fact('Zuletzt gespielt', fmtLast(lastOf(g))), fact('Größe', fmtSize(g.size)), fact('Laufwerk', driveOf(g) || '–'), fact('Gestartet', m.count ? `${m.count}-mal` : '–'), fact('Installiert', g.added ? new Date(g.added).toLocaleDateString('de-DE') : '–')),
      own && g.source === 'Game Pass' && mk('p', { className: 'note', textContent: 'Aus dem Katalog des PC Game Pass. Spielbar mit laufendem Abo; die Installation läuft in der Xbox-App.' }),
      own && g.source === 'Battle.net' && mk('p', { className: 'note', textContent: 'Aus dem Katalog von Battle.net. Ob dir das Spiel gehört, zeigt Battle.net auf der Seite des Spiels; viele Titel sind kostenlos.' }),
      own && g.source === 'Ubisoft' && mk('p', { className: 'note', textContent: 'Aus deiner Ubisoft-Bibliothek. Der Knopf öffnet das Spiel in Ubisoft Connect, dort startest du den Download.' }),
      mk('div', null, mk('h4', { textContent: 'Sammlungen' }), mk('div', { className: 'chips' },
        tags.map(t => mk('span', { className: 'chip' }, t, mk('button', { title: 'Aus der Sammlung nehmen', onclick: () => setMeta(g.id, { tags: tags.filter(x => x !== t) }) }, ico('close')))),
        mk('button', { className: 'chip', data: { nav: '', key: 'd:tag' }, onclick: () => addTag(g) }, ico('plus'), 'Hinzufügen'))),
      g.dir && mk('div', null, mk('h4', { textContent: 'Ordner' }), mk('p', { className: 'path', textContent: g.dir })),
      isFile(g) && m.args && mk('div', null, mk('h4', { textContent: 'Startoptionen' }), mk('p', { className: 'path', textContent: m.args })),
      mk('div', { className: 'links' },
        (g.dir || isFile(g)) && link('folder', 'Ordner öffnen', () => say('openFolder', { id: g.id })),
        g.store && link('store', 'Im Shop ansehen', () => say('openStore', { id: g.id })),
        !own && link('hotbar', inBar(g.id) ? 'Aus der Hotbar nehmen' : 'In die Hotbar legen', () => toggleBarGame(g)),
        !own && link('shortcut', 'Verknüpfung auf den Desktop', () => say('shortcut', { id: g.id })),
        !own && link('image', 'Titelbild ändern', () => say('pick', { what: 'art', id: g.id })),
        link(m.hidden ? 'show' : 'hide', m.hidden ? 'Wieder einblenden' : 'Ausblenden', () => { setMeta(g.id, { hidden: !m.hidden }); if (!m.hidden) select(null); }))));
}

function toggleBarGame(g) {
  const b = bar();
  saveBar({ items: inBar(g.id) ? b.items.filter(i => !(i.t === 'game' && i.id === g.id)) : [...b.items, { t: 'game', id: g.id, name: gname(g) }] });
  toast(inBar(g.id) ? `${gname(g)} liegt jetzt in der Hotbar${b.on ? '' : '. Die Hotbar ist noch ausgeschaltet.'}` : `${gname(g)} ist aus der Hotbar entfernt`);
}

async function addTag(g) {
  const have = tagsOf(g), others = allTags().filter(t => !have.includes(t));
  const t = await ask({ title: 'Zu Sammlung hinzufügen', text: others.length ? 'Wähl eine Sammlung oder tipp einen neuen Namen.' : 'Gib der Sammlung einen Namen, zum Beispiel „Koop“ oder „Durchgespielt“.', input: 'Name der Sammlung', list: others.map(x => ({ text: x, value: x })), ok: 'Hinzufügen' });
  if (t && !have.includes(t)) setMeta(g.id, { tags: [...have, t] });
}

// ---- Kontextmenue ----

function gameMenu(g) {
  const m = M(g.id), tags = tagsOf(g);
  const title = { title: { img: gart(g) || g.icon, sq: !gart(g) || (g.wide && !m.art), name: gname(g), sub: (SOURCES[g.source] || g.source) + (g.owned ? ' · nicht installiert' : playOf(g) >= 60 ? ' · ' + fmtPlay(playOf(g)) : '') } };
  if (g.owned) return [title,
    { icon: 'tray', text: 'Installieren', hint: '↵', act: () => launch(g) },
    { icon: 'info', text: 'Details', act: () => select(g.id, true) },
    g.store && { icon: 'store', text: 'Im Shop ansehen', act: () => say('openStore', { id: g.id }) },
    'sep',
    { icon: m.hidden ? 'show' : 'hide', text: m.hidden ? 'Wieder einblenden' : 'Ausblenden', act: () => { setMeta(g.id, { hidden: !m.hidden }); if (!m.hidden && selId === g.id) select(null); } },
  ].filter(Boolean);
  return [title,
    { icon: 'play', text: running.has(g.id) ? 'Zum Spiel' : 'Spielen', hint: '↵', act: () => launch(g) },
    { icon: 'star', text: m.fav ? 'Aus den Favoriten nehmen' : 'Zu den Favoriten', hint: 'F', act: () => setMeta(g.id, { fav: !m.fav }) },
    { icon: 'info', text: 'Details', act: () => select(g.id, true) },
    { icon: 'hotbar', text: inBar(g.id) ? 'Aus der Hotbar nehmen' : 'In die Hotbar legen', act: () => toggleBarGame(g) },
    { icon: 'tag', text: 'Zu Sammlung hinzufügen …', act: () => addTag(g) },
    ...tags.map(t => ({ icon: 'close', text: `Aus „${t}“ nehmen`, act: () => setMeta(g.id, { tags: tags.filter(x => x !== t) }) })),
    'sep',
    (g.dir || isFile(g)) && { icon: 'folder', text: 'Ordner öffnen', act: () => say('openFolder', { id: g.id }) },
    g.store && { icon: 'store', text: 'Im Shop ansehen', act: () => say('openStore', { id: g.id }) },
    { icon: 'shortcut', text: 'Verknüpfung auf den Desktop', act: () => say('shortcut', { id: g.id }) },
    'sep',
    { icon: 'edit', text: 'Umbenennen …', act: async () => { const n = await ask({ title: 'Spiel umbenennen', input: 'Name', value: gname(g), text: `Ursprünglicher Name: ${g.name}`, ok: 'Speichern' }); if (n != null) setMeta(g.id, { name: n === g.name ? '' : n }); } },
    { icon: 'image', text: 'Titelbild wählen …', act: () => say('pick', { what: 'art', id: g.id }) },
    { icon: 'image', text: 'Hintergrundbild wählen …', act: () => say('pick', { what: 'hero', id: g.id }) },
    (m.art || m.hero) && { icon: 'refresh', text: 'Eigene Bilder entfernen', act: () => setMeta(g.id, { art: '', hero: '' }) },
    isFile(g) && { icon: 'key', text: 'Startoptionen …', act: async () => { const a = await ask({ title: 'Startoptionen', text: 'Werden beim Start an das Programm angehängt, zum Beispiel -windowed.', input: 'Optionen', value: m.args || '', ok: 'Speichern', allowEmpty: true }); if (a != null) setMeta(g.id, { args: a }); } },
    isFile(g) && { icon: m.admin ? 'check' : 'app', text: 'Als Administrator starten', act: () => setMeta(g.id, { admin: !m.admin }) },
    'sep',
    { icon: m.hidden ? 'show' : 'hide', text: m.hidden ? 'Wieder einblenden' : 'Ausblenden', act: () => { setMeta(g.id, { hidden: !m.hidden }); if (!m.hidden && selId === g.id) select(null); } },
    g.source === 'Manuell' && { icon: 'trash', text: 'Aus Game Hub entfernen', danger: true, act: () => { select(null); say('removeGame', { id: g.id }); } },
  ].filter(Boolean);
}

function openMenu(items, x, y) {
  const m = $('menu');
  // Kopf mit Bild und Namen, Symbole in kleinen Kacheln, Eintraege blenden nacheinander ein
  let n = 0;
  m.replaceChildren(...items.map(it => {
    if (it === 'sep') return mk('hr');
    if (it.head) return mk('h6', { textContent: it.head });
    if (it.title) return mk('div', { className: 'menuHead' }, it.title.img ? mk('img', { src: it.title.img, alt: '', className: it.title.sq ? 'sq' : '' }) : mk('span', { className: 'mi big' }, ico(it.title.icon || 'pad')), mk('div', null, mk('b', { textContent: it.title.name }), it.title.sub && mk('small', { textContent: it.title.sub })));
    const b = mk('button', { className: it.danger ? 'danger' : '', data: { nav: '' }, onclick: () => { closeMenu(); it.act(); } }, mk('span', { className: 'mi' }, ico(it.icon || 'chevron')), mk('span', { className: 'ml', textContent: it.text }), it.hint && kbd(it.hint));
    b.style.setProperty('--i', n++);
    return b;
  }));
  m.hidden = false;
  // Masse ohne die Einblend-Bewegung nehmen, sonst ragt ein langes Menue unten hinaus
  m.style.left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 12)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 12)) + 'px';
  if (input !== 'mouse') m.querySelector('button').focus();
}
function closeMenu() { $('menu').hidden = true; }
addEventListener('mousedown', e => { if (!$('menu').hidden && !$('menu').contains(e.target)) closeMenu(); }, true);
addEventListener('blur', closeMenu);
addEventListener('resize', closeMenu);

// ---- Rueckfrage mit optionalem Eingabefeld oder Auswahlliste ----

let askDone = null;
function ask(o) {
  const dlg = $('ask'), inp = $('askInput'), list = $('askList');
  $('askTitle').textContent = o.title; $('askText').textContent = o.text || ''; $('askText').hidden = !o.text;
  inp.hidden = !o.input; inp.value = o.value || ''; inp.placeholder = o.input || '';
  $('askOk').textContent = o.ok || 'OK'; $('askOk').className = 'btn ' + (o.danger ? 'danger' : 'primary'); $('askOk').hidden = !!o.listOnly;
  list.hidden = !(o.list && o.list.length);
  list.replaceChildren(...(o.list || []).map(it => mk('button', { type: 'button', data: { nav: '' }, onclick: () => { askDone(it.value); askDone = null; dlg.close(); } }, it.img ? mk('img', { src: it.img, alt: '' }) : it.icon ? ico(it.icon) : null, mk('span', { textContent: it.text }), it.note && mk('small', { textContent: it.note }))));
  if (o.filter) inp.oninput = () => { const q = inp.value.trim().toLowerCase(); for (const b of list.children) b.hidden = !!q && !b.textContent.toLowerCase().includes(q); }; else inp.oninput = null;
  return new Promise(res => {
    askDone = res;
    dlg.returnValue = '';
    dlg.onclose = () => { if (!askDone) return; const v = dlg.returnValue === 'ok' ? (o.input ? inp.value.trim() : true) : null; askDone = null; res(o.input && v === '' && !o.allowEmpty ? null : v); };
    dlg.showModal();
    (o.input ? inp : o.list && o.list.length ? list.querySelector('button') : $('askOk')).focus();
    if (o.input) inp.select();
  });
}
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// ---- Mikrofon und Kamera: einmalige Zustimmung. Das Programm fragt hier nach, sobald ein Sprachraum das Geraet zum ersten Mal oeffnen will. ----
const DEVICE_PERMS = {
  mic: { key: 'micAllowed', title: 'Mikrofon für den Sprachchat erlauben?', text: 'Game Hub nutzt dein Mikrofon nur, solange du in einem Sprachraum bist. Dein Ton geht verschlüsselt direkt an die anderen im Raum. Du wirst nur dieses eine Mal gefragt; zurücknehmen kannst du es unter Einstellungen › Info.' },
  cam: { key: 'camAllowed', title: 'Kamera für Sprachräume erlauben?', text: 'Game Hub nutzt deine Kamera nur, wenn du sie in einem Sprachraum selbst einschaltest, und schaltet sie beim Verlassen wieder aus. Dein Bild geht verschlüsselt direkt an die anderen im Raum. Du wirst nur dieses eine Mal gefragt; zurücknehmen kannst du es unter Einstellungen › Info.' },
};
async function permAsk(kind) {
  const p = DEVICE_PERMS[kind]; if (!p) return say('permAnswer', { kind, ok: false });
  const ok = !!await ask({ title: p.title, text: p.text, ok: 'Erlauben' });
  if (ok) S = Object.assign({}, S, { [p.key]: true });
  say('permAnswer', { kind, ok });
}
function micBlocked() {   // Game Hub darf, aber Windows gibt das Mikrofon nicht frei
  ask({ title: 'Windows gibt das Mikrofon nicht frei', text: 'In Game Hub ist das Mikrofon erlaubt, aber Windows blockiert es. Schalte unter Datenschutz und Sicherheit › Mikrofon den Zugriff ein, auch den Punkt „Desktop-Apps den Zugriff auf das Mikrofon erlauben“.', ok: 'Windows-Einstellung öffnen' }).then(v => { if (v) say('openPrivacy', { what: 'mic' }); });
}
function camBlocked() {
  ask({ title: 'Windows gibt die Kamera nicht frei', text: 'In Game Hub ist die Kamera erlaubt, aber Windows blockiert sie. Schalte unter Datenschutz und Sicherheit › Kamera den Zugriff ein, auch den Punkt „Desktop-Apps den Zugriff auf die Kamera erlauben“.', ok: 'Windows-Einstellung öffnen' }).then(v => { if (v) say('openPrivacy', { what: 'cam' }); });
}

// ---- Seitenleiste, Kopf und Seitenwechsel ----

function go(page, filter, value) {
  view = Object.assign({}, view, { page, filter: filter || 'all', value: value || '', q: page === 'library' ? view.q : '' });
  if (page !== 'library') $('q').value = '';
  if (!['home', 'library'].includes(page)) selId = null;
  drawer = false;
  $('main').scrollTop = 0;
  render();
  $('main').scrollTop = 0;
  onScroll();
}

function navItem(icon, text, page, n) {
  return mk('button', { className: 'navItem', data: { nav: '', key: 'n:' + page }, attrs: { 'aria-current': view.page === page }, onclick: () => go(page) },
    ico(icon), mk('span', { className: 't', textContent: text }), n != null && mk('span', { className: 'n', textContent: n }));
}

// Titelbild abdunkeln und Bibliothekskopf festsetzen, sobald der Inhalt scrollt
function onScroll() {
  const m = $('main'), head = m.querySelector('.libHead');
  $('backdrop').style.setProperty('--scroll', Math.min(1, m.scrollTop / 480).toFixed(3));
  if (head) head.classList.toggle('stuck', m.scrollTop > 4);
}
$('main').addEventListener('scroll', onScroll, { passive: true });

function renderNav() {
  $('nav').replaceChildren(navItem('home', 'Start', 'home'), navItem('library', 'Bibliothek', 'library', games ? shown().length : null), navItem('console', 'Xbox Konsole', 'console'), navItem('users', 'Freunde', 'friends', typeof net !== 'undefined' && netOnline() && net.me ? (net.rooms.filter(r => unread(r.id) && r.id !== social.room).length || null) : null),
    navItem('drive', 'Speicher', 'storage'), navItem('hotbar', 'Hotbar', 'hotbar', bar().on ? 'An' : null), navItem('gear', 'Einstellungen', 'settings'));
}
// Werkzeuge der Bibliothek: sortieren, Ansicht, Kachelgroesse, hinzufuegen, neu suchen
function toolsNode() {
  const t = mk('div', { id: 'tools' }), u = ui();
  const sort = mk('select', { className: 'sel', title: 'Sortieren', data: { nav: '', key: 't:sort' }, onchange: e => saveUi({ sort: e.target.value }) }, Object.entries(SORTS).map(([k, v]) => mk('option', { value: k, textContent: v, selected: u.sort === k })));
  const lay = (k, icon, title) => mk('button', { className: 'icon', title, data: { nav: '', key: 't:' + k }, attrs: { 'aria-pressed': u.layout === k }, onclick: () => saveUi({ layout: k }) }, ico(icon));
  const size = mk('input', { type: 'range', min: 120, max: 240, step: 4, value: u.tile, title: 'Größe der Kacheln', data: { nav: '', key: 't:size' }, oninput: e => { document.documentElement.style.setProperty('--tile', e.target.value / 16 + 'rem'); e.target.style.setProperty('--p', (e.target.value - 120) / 1.2 + '%'); }, onchange: e => save({ ui: Object.assign(ui(), { tile: +e.target.value }) }) });
  size.style.setProperty('--p', (u.tile - 120) / 1.2 + '%');
  t.replaceChildren(...[sort, mk('div', { className: 'group' }, lay('grid', 'tiles', 'Kacheln'), lay('list', 'list', 'Liste')), u.layout === 'grid' && size,
    mk('button', { className: 'icon', title: 'Spiel oder Ordner hinzufügen', data: { nav: '', key: 't:add' }, onclick: ev => { const r = ev.currentTarget.getBoundingClientRect(); openMenu(addMenu(), r.left - 120, r.bottom + 4); } }, ico('plus')),
    mk('button', { className: 'icon', title: 'Neu nach Spielen suchen', data: { nav: '', key: 't:scan' }, onclick: () => { scanning = true; say('rescan'); render(); } }, ico('refresh'))].filter(Boolean));
  return t;
}

const addMenu = () => [
  { icon: 'app', text: 'Spiel hinzufügen …', act: () => say('pick', { what: 'game' }) },
  { icon: 'folder', text: 'Ordner mit Spielen durchsuchen …', act: () => say('pick', { what: 'scanFolder' }) },
  { icon: 'console', text: 'Konsolenspiel hinzufügen …', act: addConsole },
];

async function addConsole() {
  const n = await ask({ title: 'Konsolenspiel hinzufügen', text: 'Die Kachel öffnet Remote Play. Das Spiel selbst startest du auf der Konsole.', input: 'Name des Spiels', ok: 'Hinzufügen' });
  if (n && !S.consoleGames.includes(n)) { save({ consoleGames: [...S.consoleGames, n] }); render(); }
}

// Laufende Downloads: nur die Zahlen und Balken nachfuehren, ohne die Seite neu aufzubauen
function paintDownloads() {
  const total = downloads.reduce((s, d) => s + (d.speed || 0), 0), b = $('dlState');
  b.hidden = !downloads.length;
  if (downloads.length) b.replaceChildren(ico('tray'), mk('span', { textContent: `${downloads.length} ${downloads.length === 1 ? 'Download' : 'Downloads'}${total ? ' · ' + fmtSpeed(total) : ''}` }));
  for (const d of downloads) {
    const id = CSS.escape(d.id);
    for (const e of document.querySelectorAll(`[data-dlbar="${id}"]`)) e.style.width = d.done / d.total * 100 + '%';
    for (const e of document.querySelectorAll(`[data-dl="${id}"]`)) e.textContent = dlText(d);
    for (const e of document.querySelectorAll(`[data-dlnote="${id}"]`)) e.textContent = `${fmtSize(d.done)} von ${fmtSize(d.total)}${fmtEta(d) ? ' · ' + fmtEta(d) : ''}`;
    for (const e of document.querySelectorAll(`[data-dlstate="${id}"]`)) e.textContent = d.state === 'wartet' ? 'Download wartet' : 'Wird heruntergeladen';
  }
}

let lastSig = '', gamesSig = '', ownedSig = '';
// Aenderungen an den Daten zeichnen ruhig neu: gebuendelt, ohne Einblend-Bewegungen, Bilder sofort aus dem Speicher
let refreshTimer = 0, quietTimer = 0;
function refresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { document.body.classList.add('quiet'); render(); clearTimeout(quietTimer); quietTimer = setTimeout(() => document.body.classList.remove('quiet'), 450); }, 110);
}
function render() {
  const act = document.activeElement, keep = act && act.dataset && act.dataset.key;
  document.documentElement.style.setProperty('--tile', ui().tile / 16 + 'rem');
  document.body.dataset.page = view.page;
  renderNav();
  $('searchBox').hidden = !['home', 'library'].includes(view.page);
  $('scanState').hidden = !scanning;
  paintDownloads();
  $('pageCount').textContent = '';
  const main = $('main'), top = main.scrollTop;
  const titles = { home: 'Start', console: 'Xbox Konsole', friends: 'Freunde', storage: 'Speicher', hotbar: 'Hotbar', settings: 'Einstellungen' };
  $('pageTitle').textContent = view.page === 'library' ? libraryTitle() : titles[view.page];
  (view.page === 'library' ? renderLibrary : PAGES[view.page])(main);
  if (!['home', 'library'].includes(view.page) && main.firstElementChild && main.firstElementChild.id !== 'social') main.prepend(mk('h1', { className: 'pageH', textContent: titles[view.page] }));
  main.scrollTop = top;
  renderDetail();
  updateBackdrop();
  renderHints();
  const again = keep && document.querySelector(`[data-key="${CSS.escape(keep)}"]`);
  if (again && !document.querySelector('dialog[open]')) again.focus({ preventScroll: true });
}

// ---- Tastenhinweise ----

function renderHints() {
  const h = (keys, text) => mk('span', null, ...keys, text);
  const onGame = document.activeElement && document.activeElement.classList.contains('game');
  $('hints').replaceChildren(...(input === 'pad'
    ? [h([kbd('A', 'pad')], onGame ? 'Spielen' : 'Auswählen'), onGame && h([kbd('X', 'pad')], 'Favorit'), onGame && h([kbd('Y', 'pad')], 'Menü'), h([kbd('B', 'pad')], 'Zurück'), h([kbd('LB', 'pad wide'), kbd('RB', 'pad wide')], 'Bereich'), h([mk('kbd', { className: 'pad' }, ico('menu'))], 'Einstellungen')]
    : [h([kbd('↵')], onGame ? 'Spielen' : 'Auswählen'), h([kbd('←'), kbd('↑'), kbd('↓'), kbd('→')], 'Bewegen'), onGame && h([kbd('F')], 'Favorit'), onGame && h([kbd('M')], 'Menü'), h([kbd('Strg F')], 'Suchen'), h([kbd('F11')], 'Vollbild')]).filter(Boolean));
}
function setInput(m) { if (input === m) return; input = m; document.body.dataset.input = m; renderHints(); }

// ---- Bewegen mit Tastatur und Controller ----

function scope() { return document.querySelector('dialog[open]') || (!$('menu').hidden ? $('menu') : document.body); }

function navigate(dx, dy) {
  const root = scope(), cur = document.activeElement;
  const all = [...root.querySelectorAll('[data-nav]')].filter(e => e.getClientRects().length && !e.disabled);
  if (!all.includes(cur)) { const first = root === document.body ? document.querySelector('#main [data-nav]') || all[0] : all[0]; if (first) first.focus(); return; }
  if (dx && cur.type === 'range') { dx > 0 ? cur.stepUp() : cur.stepDown(); cur.dispatchEvent(new Event('input')); cur.dispatchEvent(new Event('change')); return; }
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, score = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const q = e.getBoundingClientRect(), x = q.left + q.width / 2 - cx, y = q.top + q.height / 2 - cy;
    if (dx) { if (x * dx <= 4) continue; const overlap = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top); if (overlap < Math.min(r.height, q.height) * .25) continue; }
    else { if (y * dy <= 4) continue; if (Math.abs(y) < Math.min(q.height, r.height) * .4) continue; }
    // gleiche Spalte bzw. Zeile zaehlt staerker als die blosse Entfernung
    const s = dx ? Math.abs(x) + Math.abs(y) * 2 : Math.abs(y) + Math.abs(x) * 2.5;
    if (s < score) { score = s; best = e; }
  }
  if (!best) return;
  best.focus({ preventScroll: true });
  best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  renderHints();
}

const NAV_ORDER = ['home', 'library', 'console', 'friends', 'storage', 'hotbar', 'settings'];
function cyclePage(d) {
  go(NAV_ORDER[(NAV_ORDER.indexOf(view.page) + d + NAV_ORDER.length) % NAV_ORDER.length]);
  const first = document.querySelector('#main [data-nav]'); if (first) first.focus();
}

function back() {
  if (!$('menu').hidden) return closeMenu();
  if (typeof social !== 'undefined' && social.closePop) return social.closePop();   // aufgeklappte Karte oder Auswahl im Chat
  const dlg = document.querySelector('dialog[open]');
  if (dlg) return dlg.close();
  if (view.q) { view.q = ''; $('q').value = ''; return render(); }
  if (drawer) { drawer = false; return renderDetail(); }
  if (selId && view.page === 'library') return select(null);
  if (view.page !== 'home') go('home');
}

const focusedGame = () => { const a = document.activeElement; return a && a.classList.contains('game') ? byId(a.dataset.id) : null; };

addEventListener('keydown', e => {
  if (waiting) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) waiting.done(e); return; }
  const t = e.target, typing = t.tagName === 'INPUT' && t.type !== 'range' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA';
  if (e.key !== 'Control' && e.key !== 'Shift' && e.key !== 'Alt') setInput(typing ? input : 'keys');
  if (e.ctrlKey && e.code === 'KeyF') { e.preventDefault(); if (!['home', 'library'].includes(view.page)) go('library'); $('q').focus(); $('q').select(); return; }
  if (e.code === 'Escape') {
    e.preventDefault();
    if (typing && t.id === 'q') { t.blur(); view.q = ''; t.value = ''; render(); }
    else if (typing && t.closest('#social') && !(typeof social !== 'undefined' && social.closePop)) { if (t.value && t.closest('.find')) { t.value = ''; t.dispatchEvent(new Event('input')); } else t.blur(); }   // im Chat: Feld verlassen, nicht die Seite
    else back();
    return;
  }
  if (typing) { if (t.id === 'q' && e.code === 'ArrowDown') { e.preventDefault(); const f = document.querySelector('#main .game'); if (f) f.focus(); } return; }
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
  if (d) { e.preventDefault(); navigate(...d); return; }
  const g = focusedGame();
  if (!g && e.code === 'Enter' && document.activeElement && document.activeElement.matches('[data-nav]:not(input):not(select)')) { e.preventDefault(); document.activeElement.click(); return; }
  if (g) {
    if (e.code === 'Enter') { e.preventDefault(); launch(g); }
    else if (e.code === 'Space') { e.preventDefault(); select(g.id, true); }
    else if (e.code === 'KeyF' && !e.ctrlKey) setMeta(g.id, { fav: !M(g.id).fav });
    else if (e.code === 'KeyM' || e.code === 'ContextMenu') { const r = document.activeElement.getBoundingClientRect(); openMenu(gameMenu(g), r.left + 20, r.top + 40); }
    else if (e.code === 'Delete') setMeta(g.id, { hidden: true });
    return;
  }
  // Einfach lostippen: sucht in der Bibliothek
  if (e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey && !document.querySelector('dialog[open]') && $('menu').hidden && ['home', 'library'].includes(view.page) && !(document.activeElement && document.activeElement.matches('button, [role=button]') && e.key === ' ')) {
    if (view.page !== 'library') go('library');
    $('q').focus();
  }
}, true);
addEventListener('mousedown', e => { setInput('mouse'); if (waiting && waiting.mouse) { e.preventDefault(); e.stopPropagation(); waiting.done(e); } }, true);
addEventListener('wheel', e => { if (waiting && waiting.mouse) { e.preventDefault(); waiting.done(e); } }, { passive: false, capture: true });
addEventListener('mousemove', e => { if (e.movementX || e.movementY) setInput('mouse'); }, true);
addEventListener('contextmenu', e => e.preventDefault());

$('q').addEventListener('input', e => { view.q = e.target.value; if (view.page !== 'library') { view.page = 'library'; view.filter = 'all'; view.value = ''; drawer = false; } render(); });

let prev = [], nextMove = 0, heldDir = '';
function gamepad(now) {
  requestAnimationFrame(gamepad);
  const p = [...navigator.getGamepads()].find(x => x && x.mapping === 'standard');
  $('padState').hidden = !p;
  if (!document.hasFocus()) { prev = Array(17).fill(true); return; } // Druecke aus laufenden Spielen ignorieren
  if (!p) return;
  const b = p.buttons.map(x => x.pressed), hit = i => b[i] && !prev[i], [ax, ay] = p.axes;
  const dir = b[12] || ay < -.6 ? 'u' : b[13] || ay > .6 ? 'd' : b[14] || ax < -.6 ? 'l' : b[15] || ax > .6 ? 'r' : '';
  if (dir || b.some((x, i) => x && !prev[i])) setInput('pad');
  if (waiting) { if (hit(1)) waiting.done(null); prev = b; return; }
  if (dir && (dir !== heldDir || now > nextMove)) { nextMove = now + (dir !== heldDir ? 380 : 110); navigate(...{ u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] }[dir]); }
  heldDir = dir;
  const g = focusedGame(), open = document.querySelector('dialog[open]') || !$('menu').hidden;
  if (hit(1)) back();
  else if (hit(0)) { if (g) launch(g); else if (document.activeElement && document.activeElement.matches('[data-nav]')) document.activeElement.click(); }
  else if (hit(2) && g) setMeta(g.id, { fav: !M(g.id).fav });
  else if (hit(3) && g) { const r = document.activeElement.getBoundingClientRect(); openMenu(gameMenu(g), r.left + 20, r.top + 40); }
  else if (!open && hit(4)) cyclePage(-1);
  else if (!open && hit(5)) cyclePage(1);
  else if (!open && hit(9)) go('settings');
  prev = b;
}
requestAnimationFrame(gamepad);

// ---- Kopfzeile ----

const tick = () => { $('clock').textContent = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); };
tick(); setInterval(tick, 5000);
$('btnFull').onclick = () => say('fullscreen');
$('btnPower').onclick = ev => {
  const r = ev.currentTarget.getBoundingClientRect();
  const sure = (title, text, what, ok) => async () => { if (await ask({ title, text, ok, danger: true })) say('power', { what }); };
  openMenu([
    { title: { icon: 'power', name: 'Game Hub', sub: 'Sitzung und PC' } },
    { icon: 'tray', text: 'In den Infobereich legen', act: () => say('hide') },
    { icon: 'close', text: 'Game Hub beenden', act: () => say('quit') },
    'sep',
    { icon: 'sleep', text: 'PC in den Ruhezustand …', act: sure('PC in den Ruhezustand versetzen?', 'Offene Programme bleiben erhalten.', 'sleep', 'Ruhezustand') },
    { icon: 'restart', text: 'PC neu starten …', act: sure('PC neu starten?', 'Nicht gespeicherte Arbeit in offenen Programmen geht verloren.', 'restart', 'Neu starten') },
    { icon: 'power', text: 'PC herunterfahren …', act: sure('PC herunterfahren?', 'Nicht gespeicherte Arbeit in offenen Programmen geht verloren.', 'shutdown', 'Herunterfahren') },
  ], r.right - 250, r.bottom + 4);
};

// ---- Nachrichten vom Programm ----

if (host) host.addEventListener('message', e => {
  const { type, data } = e.data;
  if (type === 'settings') { S = xpcMerge(data); render(); }
  else if (type === 'games') {
    // Waehrend einer Suche kommt die Liste mehrmals: nur neu zeichnen, wenn sich wirklich etwas geaendert hat
    const list = Array.isArray(data) ? data : data.list, sig = JSON.stringify([list, data.drives || []]), first = !games, was = scanning;
    games = list; drives = data.drives || []; scanning = !!data.scanning;
    if (first) { gamesSig = sig; render(); }
    else if (sig !== gamesSig) { gamesSig = sig; refresh(); }
    else if (was !== scanning) { $('scanState').hidden = !scanning; if (view.page === 'settings') refresh(); }
  }
  else if (type === 'library') {
    const sig = JSON.stringify(data);
    if (sig === lastSig) return;
    lastSig = sig; meta = data.meta || {}; folders = data.folders || []; running = new Set(data.running || []);
    refresh();
  }
  else if (type === 'net') onNet(data);
  else if (type === 'permAsk') permAsk(data);
  else if (type === 'owned') { const sig = JSON.stringify(data || []); if (sig === ownedSig) return; ownedSig = sig; owned = data || []; refresh(); }
  else if (type === 'downloads') {
    const was = downloads.map(d => d.id).join(), now = (data || []).map(d => d.id).join();
    downloads = data || [];
    if (was !== now) refresh(); else paintDownloads();
  }
  else if (type === 'size') { const g = byId(data.id); if (g) { g.size = data.size; if (selId === g.id) renderDetail(); if (view.page === 'storage') refresh(); } }
  else if (type === 'system') { sys = data; if (['settings', 'hotbar'].includes(view.page)) render(); }
  else if (type === 'error' || type === 'toast') toast(data);
  else if (type === 'goto') go(data);
  else if (type === 'picked') onPicked(data);
  else if (type === 'covers') { coverJob = data.end ? null : data; if (data.end) toast(data.hit ? `${data.hit} ${data.hit === 1 ? 'Titelbild' : 'Titelbilder'} gefunden.` : 'Keine weiteren Titelbilder gefunden.'); if (view.page === 'settings') { const row = document.querySelector('[data-key="lib:cov"]'), tx = row && row.closest('.rowset') && row.closest('.rowset').querySelector('.tx span'); if (tx && !data.end) tx.textContent = `Suche läuft: ${data.done + 1} von ${data.total}, ${data.name}`; else refresh(); } }
});

fillIcons();
// Laeuft noch die fruehere Programmdatei (Spielzentrale.exe) mit dieser neuen Oberflaeche, fehlen ihr die neuen Funktionen
setTimeout(() => { if (host && !sys.version) ask({ title: 'Bitte über „Game Hub“ starten', text: 'Dieses Fenster läuft noch mit der früheren Programmdatei. Schließ es und öffne Game Hub über die Verknüpfung „Game Hub“ im Programmordner, dann stehen alle Funktionen bereit.', ok: 'Verstanden' }); }, 5000);
$('dlState').onclick = () => go('library', 'downloads');
