'use strict';
// Die Seiten von Game Hub: Start, Series X, Speicher, Hotbar, Einstellungen.
const PAGES = {};

const shelf = (title, note, kids, more) => mk('section', { className: 'shelf' }, mk('h2', null, title, note && mk('small', { textContent: note }), more), kids);
const rowOf = (list, ctx) => mk('div', { className: 'row' }, list.map(g => tile(g, ctx)));
const swt = (on, fn, key) => mk('button', { className: 'switch', data: { nav: '', key: 'sw:' + key }, attrs: { role: 'switch', 'aria-checked': !!on }, onclick: () => fn(!on) });
const segOf = (opts, val, fn, key) => mk('div', { className: 'seg' }, opts.map(([v, t]) => mk('button', { textContent: t, data: { nav: '', key: `seg:${key}:${v}` }, attrs: { 'aria-pressed': v === val }, onclick: () => fn(v) })));
// Jede Einstellungszeile bekommt ihr Symbol; zugeordnet ueber den Titel
const ROW_ICON = { 'Beim Öffnen': 'window', 'Mit Windows starten': 'power', 'Schließen legt in den Infobereich': 'tray', 'Beim Start eines Spiels': 'play', 'Nach dem Spiel zurückkommen': 'restart', 'Tastenkürzel für Game Hub': 'key',
  'Alle Laufwerke durchsuchen': 'drive', 'Zusätzliche Ordner': 'folder', 'Einzelnes Spiel hinzufügen': 'plus', 'Jetzt neu suchen': 'refresh', 'Nicht installierte Spiele zeigen': 'cloud', 'Game Pass-Katalog einblenden': 'pad', 'Ausgeblendete Spiele': 'hide', 'Fehlende Titelbilder im Netz suchen': 'image',
  'Fassung': 'info', 'Spiele': 'library', 'Daten': 'folder', 'Tastenkürzel': 'key', 'Hotbar anzeigen': 'hotbar', 'Position': 'screen', 'Einblenden': 'show', 'In Vollbildspielen': 'full', 'Größe': 'tiles', 'Namen unter den Symbolen': 'tag', 'Uhr anzeigen': 'clock' };
const rowset = (title, text, control) => mk('div', { className: 'rowset' }, mk('span', { className: 'rowIco' }, ico(ROW_ICON[title] || 'gear')), mk('div', { className: 'tx' }, mk('b', { textContent: title }), text && mk('span', { textContent: text })), control);

// Ringdiagramm: Anteile in Prozent, der Rest bleibt als Spur sichtbar
function ring(parts, label, sub) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'ring');
  const circle = (cls, len, off) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', 50); c.setAttribute('cy', 50); c.setAttribute('r', 42); c.setAttribute('pathLength', 100); c.setAttribute('class', cls); if (len != null) { c.style.strokeDasharray = `${Math.max(0, len - .6)} 100`; c.style.strokeDashoffset = -off; } return c; };
  svg.append(circle('track'));
  let at = 0;
  for (const [cls, v] of parts) { if (v > .3) svg.append(circle('seg ' + cls, v, at)); at += v; }
  return mk('div', { className: 'ringBox' }, svg, mk('div', { className: 'ringText' }, mk('b', { textContent: label }), mk('span', { textContent: sub })));
}

// Kleine Vorschau: so sitzt die Hotbar auf dem Bildschirm
function barPreview(b) {
  const items = b.items.slice(0, 9).map(it => { const v = barItemView(it); return v.img ? mk('img', { src: v.img, alt: '', className: v.sq ? 'sq' : '' }) : mk('i', null, ico(v.icon)); });
  return mk('div', { className: 'pv', data: { edge: b.edge, mode: b.on ? b.mode : 'off', size: b.size } },
    mk('div', { className: 'pvScreen' }, mk('span', { className: 'pvWin' }), mk('span', { className: 'pvWin two' }),
      mk('div', { className: 'pvBar' }, items.length ? items : mk('i', null, ico('plus')), b.clock && mk('em', { textContent: new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) })),
      mk('span', { className: 'pvCursor' }, ico('cursor')),
      !b.on ? mk('span', { className: 'pvNote', textContent: 'Hotbar ist aus' }) : b.mode === 'hotkey' ? mk('span', { className: 'pvNote' }, comboText(S.hotkeyBar)) : null),
    mk('div', { className: 'pvStand' }));
}

// ---- Start ----

// Grosse Anzeige oben: beschreibt das gewaehlte Spiel, sonst das zuletzt gespielte
function heroNode() {
  const g = heroGame(), chip = (text, lead) => mk('span', { className: 'chip' }, lead, text);
  if (!g) {
    const list = shown();
    return mk('section', { className: 'hero' }, mk('p', { className: 'kicker' }, mk('span', { className: 'dot' }), 'Game Hub'), mk('h1', { textContent: 'Deine Spiele an einem Ort' }),
      mk('div', { className: 'chips' }, chip(`${list.length} Spiele`), chip(`${new Set(list.map(x => x.source)).size} Quellen`)),
      mk('div', { className: 'acts' }, mk('button', { className: 'cta', data: { nav: '', key: 'h:lib' }, onclick: () => go('library') }, ico('library'), 'Zur Bibliothek')));
  }
  const m = M(g.id), run = running.has(g.id), fav = !!m.fav, last = lastPlayed();
  const logo = g.logo && !m.name ? mk('img', { className: 'logo', src: g.logo, alt: gname(g) }) : null;
  const title = mk('h1', { textContent: gname(g) });
  if (logo) logo.onerror = () => logo.replaceWith(title);
  return mk('section', { className: 'hero' },
    mk('p', { className: 'kicker' + (run ? ' run' : '') }, mk('span', { className: 'dot' }), run ? 'Läuft gerade' : last && last.id === g.id ? 'Weiterspielen' : 'Läuft auf deiner Grafikkarte'),
    logo || title,
    mk('div', { className: 'chips' }, chip(SOURCES[g.source] || g.source, mk('i', { className: 'src', style: `background:${SRC_COLOR[g.source] || '#888'}` })),
      playOf(g) >= 60 && chip(`${fmtPlay(playOf(g))} gespielt`), lastOf(g) > 0 && chip(`Zuletzt: ${fmtLast(lastOf(g))}`), g.size > 0 && chip(fmtSize(g.size)), driveOf(g) && chip(`Laufwerk ${driveOf(g)}`)),
    mk('div', { className: 'acts' },
      mk('button', { className: 'cta', data: { nav: '', key: 'h:play' }, onclick: () => launch(g) }, ico('play'), run ? 'Zum Spiel' : 'Spielen'),
      mk('button', { className: 'round' + (fav ? ' on' : ''), title: fav ? 'Aus den Favoriten nehmen' : 'Zu den Favoriten', data: { nav: '', key: 'h:fav' }, onclick: () => setMeta(g.id, { fav: !fav }) }, ico('star')),
      mk('button', { className: 'pill', data: { nav: '', key: 'h:info' }, onclick: () => select(g.id, true) }, 'Details'),
      mk('button', { className: 'round', title: 'Weitere Aktionen', data: { nav: '', key: 'h:more' }, onclick: ev => { const r = ev.currentTarget.getBoundingClientRect(); openMenu(gameMenu(g), r.left, r.bottom + 6); } }, ico('dots'))));
}

PAGES.home = main => {
  if (!games) { main.replaceChildren(mk('section', { className: 'hero' }), mk('div', { className: 'row' }, Array.from({ length: 10 }, () => mk('div', { className: 'game skel' }, mk('span', { className: 'cover' }))))); return; }
  const list = shown(), recent = list.filter(g => lastOf(g)).sort((a, b) => lastOf(b) - lastOf(a));
  const favs = list.filter(g => M(g.id).fav), fresh = [...list].filter(g => g.added).sort((a, b) => b.added - a.added).slice(0, 16);
  const most = list.filter(g => playOf(g) >= 600).sort((a, b) => playOf(b) - playOf(a)).slice(0, 16);
  const total = list.reduce((s, g) => s + (g.size || 0), 0), play = list.reduce((s, g) => s + (playOf(g) || 0), 0);
  const stat = (b, text) => mk('span', { className: 'chip off' }, mk('b', { style: 'color:var(--text)', textContent: b }), text);
  const kids = [heroNode()];
  const loading = downloads.map(d => byId(d.id)).filter(Boolean);
  if (loading.length) kids.push(shelf('Downloads', downloads.length === 1 ? 'läuft gerade' : 'laufen gerade', rowOf(loading, 'dl'), mk('button', { textContent: 'Alle zeigen', onclick: () => go('library', 'downloads') })));
  if (recent.length) kids.push(shelf('Zuletzt gespielt', null, rowOf(recent.slice(0, 16), 'rec')));
  if (favs.length) kids.push(shelf('Favoriten', null, rowOf(favs, 'fav'), mk('button', { textContent: 'Alle zeigen', onclick: () => go('library', 'fav') })));
  kids.push(shelf('Xbox Konsole', 'Remote Play und Cloud Gaming', consoleTiles(true)));
  if (most.length > 1) kids.push(shelf('Am meisten gespielt', null, rowOf(most, 'most')));
  if (fresh.length) kids.push(shelf('Neu installiert', null, rowOf(fresh, 'new'), mk('button', { textContent: 'Ganze Bibliothek', onclick: () => go('library') })));
  kids.push(mk('div', { className: 'statline' }, stat(list.length, 'Spiele installiert'), total > 0 && stat(fmtSize(total), 'auf deinen Laufwerken'), play >= 60 && stat(fmtPlay(play), 'gespielt, seit Game Hub mitzählt'), stat(new Set(list.map(g => g.source)).size, 'Quellen')));
  main.replaceChildren(...kids);
};
// ---- Xbox Konsole: Remote Play von der eigenen Konsole und Cloud Gaming ----

function consoleTiles(compact) {
  const play = name => { save({ lastConsole: name || '' }); say('remoteplay'); };
  const t = (name, game) => {
    const b = mk('button', { className: 'ctile', data: { nav: '', key: 'c:' + name }, onclick: () => play(game ? name : '') }, game ? mk('span', { className: 'ghostText', textContent: name, ariaHidden: 'true' }) : ico('console'), mk('span', { className: 'k', textContent: game ? 'Remote Play' : 'Xbox' }), mk('span', { className: 't', textContent: name }));
    b.style.setProperty('--h', game ? hueOf(name) : 150);
    if (game) b.addEventListener('contextmenu', ev => { ev.preventDefault(); openMenu([{ icon: 'play', text: 'Verbinden', act: () => play(name) }, { icon: 'trash', text: 'Kachel entfernen', danger: true, act: () => { save({ consoleGames: S.consoleGames.filter(x => x !== name) }); render(); } }], ev.clientX, ev.clientY); });
    return b;
  };
  const cloud = mk('button', { className: 'ctile cloud', data: { nav: '', key: 'c:cloudtile' }, onclick: () => { save({ lastConsole: '' }); say('cloud'); } }, ico('cloud'), mk('span', { className: 'k', textContent: 'Xbox' }), mk('span', { className: 't', textContent: 'Cloud Gaming' }));
  cloud.style.setProperty('--h', 205);
  return mk('div', { className: 'ctiles' }, t('Remote Play', false), cloud, S.consoleGames.map(n => t(n, true)), !compact && mk('button', { className: 'ctile add', data: { nav: '', key: 'c:add' }, onclick: addConsole }, ico('plus'), 'Konsolenspiel hinzufügen'));
}

PAGES.console = main => {
  const learned = Object.values(S.glyphs || {}).reduce((n, l) => n + (l ? l.length : 0), 0);
  const chip = (text, off) => mk('span', { className: 'chip' + (off ? ' off' : ''), textContent: text });
  const way = (cls, art, kick, title, text, points, btn, act, key) => mk('section', { className: 'xWay ' + cls }, mk('div', { className: 'xArt' }, illu(art)), mk('span', { className: 'kick', textContent: kick }), mk('h3', { textContent: title }), mk('p', { textContent: text }),
    mk('ul', null, points.map(p => mk('li', null, ico('check'), mk('span', { textContent: p })))), mk('button', { className: 'btn primary big', data: { nav: '', key }, onclick: act }, ico('play'), btn));
  main.replaceChildren(
    mk('div', { className: 'xHero' }, mk('div', { className: 'xTx' }, mk('span', { className: 'kick', textContent: 'Xbox Konsole' }), mk('h2', { textContent: 'Deine Xbox am PC' }),
      mk('p', { textContent: 'Spiel von deiner eigenen Konsole oder direkt aus der Cloud: auf deinem Monitor, mit Bildglättung und auf Wunsch mit Maus und Tastatur.' }),
      mk('div', { className: 'chips' }, chip(S.fps ? `Bildglättung ${S.fps} FPS` : 'Bildglättung aus', !S.fps), chip({ fit: 'Bildformat Original', fill: 'Bildformat Füllen', stretch: 'Bildformat Strecken' }[S.fit] || 'Bildformat Original'),
        chip(S.mouseOn ? 'Maus und Tastatur' : 'Nur Controller', !S.mouseOn), chip(learned ? `${learned} Tastensymbole gelernt` : 'Tastensymbole werden selbst erkannt', !learned), chip(S.autoDrive ? 'Fahren wird selbst erkannt' : 'Fahren per Feststelltaste', !S.autoDrive)),
      mk('button', { className: 'btn', data: { nav: '', key: 'c:set' }, onclick: () => { view.tab = 'bild'; go('settings'); } }, ico('gear'), 'Stream einstellen')), illu('xbox')),
    mk('div', { className: 'xWays' },
      way('remote', 'xremote', 'Eigene Konsole', 'Remote Play', 'Das Bild kommt von deiner Xbox zu Hause. Alles, was dort installiert ist, läuft auch hier.',
        ['Xbox Series X, Series S und Xbox One', 'Konsole eingeschaltet oder im Standby, Remote-Funktionen an', 'Dasselbe Xbox-Konto wie auf der Konsole'], 'Remote Play starten', () => { save({ lastConsole: '' }); say('remoteplay'); }, 'c:remote'),
      way('cloud', 'xcloud', 'Ohne Konsole', 'Cloud Gaming', 'Das Spiel läuft auf den Servern von Xbox. Was verfügbar ist, hängt von deinem Abo und vom Spiel ab; Xbox zeigt es dir nach der Anmeldung.',
        ['Für die meisten Spiele braucht es Game Pass Ultimate', 'Einzelne Spiele gehen auch ohne Abo', 'Kein Download und keine Konsole nötig'], 'Cloud Gaming öffnen', () => { save({ lastConsole: '' }); say('cloud'); }, 'c:cloud')),
    shelf('Deine Konsolenspiele', 'Eine Kachel je Spiel merkt sich die passenden Tastensymbole', consoleTiles(false)),
    mk('p', { className: 'callout', textContent: 'Im Stream öffnet F1 das Menü, F2 die Tastensymbole und F3 die Knöpfe für Karte, Handy und Pause. Nutze Maus und Tastatur nur im Story-Modus: In Online-Spielen wie GTA Online kann die umgewandelte Eingabe als Regelverstoß gelten.' }));
};

// ---- Speicher ----

PAGES.storage = main => {
  const list = games || [];
  if (!drives.length) { main.replaceChildren(mk('div', { className: 'empty' }, mk('b', { textContent: 'Laufwerke werden gelesen' }))); return; }
  const known = list.filter(g => g.size > 0).length, todo = list.filter(g => !g.size && g.dir).length;
  main.replaceChildren(
    mk('p', { className: 'note', style: 'margin-bottom:16px', textContent: `${list.length} Spiele belegen zusammen ${fmtSize(list.reduce((s, g) => s + (g.size || 0), 0))}.` + (todo ? ` Für ${todo} wird die Größe noch gezählt.` : known ? '' : '') }),
    mk('div', { className: 'drives' }, drives.map(d => {
      const on = list.filter(g => driveOf(g) === d.name).sort((a, b) => (b.size || 0) - (a.size || 0));
      const gsum = Math.min(on.reduce((s, g) => s + (g.size || 0), 0), d.total - d.free), other = Math.max(0, d.total - d.free - gsum);
      return mk('div', { className: 'drive' },
        mk('h3', null, `${d.name} ${d.label || 'Laufwerk'}`, mk('small', { textContent: `${fmtSize(d.free)} frei von ${fmtSize(d.total)}` })),
        ring([['g', gsum / d.total * 100], ['o', other / d.total * 100]], Math.round((1 - d.free / d.total) * 100) + ' %', 'belegt'),
        mk('div', { className: 'legend' }, mk('span', null, mk('i', { style: 'background:var(--pc)' }), `Spiele ${gsum ? fmtSize(gsum) : '0 GB'}`), mk('span', null, mk('i', { style: 'background:rgb(255 255 255 / .34)' }), `Anderes ${fmtSize(other)}`), mk('span', null, mk('i', { style: 'background:rgb(255 255 255 / .12)' }), `Frei ${fmtSize(d.free)}`)),
        on.length ? mk('ol', null, on.slice(0, 6).map(g => mk('li', null, mk('button', { data: { nav: '', key: 's:' + g.id }, onclick: () => { go('library', 'drive', d.name); select(g.id); } }, mk('span', { textContent: gname(g) }), mk('span', { textContent: fmtSize(g.size) })))),
          on.length > 6 && mk('li', null, mk('button', { data: { nav: '', key: 's:all:' + d.name }, onclick: () => go('library', 'drive', d.name) }, mk('span', { textContent: `Alle ${on.length} Spiele auf ${d.name}` }), mk('span', null, ico('chevron'))))) : mk('p', { className: 'note', style: 'margin-top:14px', textContent: 'Keine Spiele auf diesem Laufwerk.' }));
    })));
};

// ---- Tastenkuerzel aufnehmen ----

const KEY_NAMES = { Return: 'Eingabe', Back: 'Rücktaste', Left: '←', Right: '→', Up: '↑', Down: '↓', PrintScreen: 'Druck', MediaPlayPause: 'Wiedergabe', MediaNextTrack: 'Weiter', MediaPreviousTrack: 'Zurück', VolumeMute: 'Ton aus', VolumeUp: 'Lauter', VolumeDown: 'Leiser', Space: 'Leertaste', Prior: 'Bild auf', Next: 'Bild ab', Insert: 'Einfg', Delete: 'Entf', Home: 'Pos1', End: 'Ende', Tab: 'Tab', Oemtilde: 'Ö', Oemcomma: ',', OemPeriod: '.', OemMinus: '-' };
const comboText = c => !c ? 'Kein Kürzel' : c.split('+').map(p => ({ Ctrl: 'Strg', Shift: 'Umschalt', Win: 'Win', Alt: 'Alt' }[p] || KEY_NAMES[p] || p.replace(/^D(\d)$/, '$1'))).join(' + ');
function comboOf(e) {
  const c = e.code;
  const key = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? 'D' + c.slice(5) : /^F\d{1,2}$/.test(c) ? c : { Space: 'Space', PageUp: 'Prior', PageDown: 'Next', Insert: 'Insert', Home: 'Home', End: 'End', Tab: 'Tab', Comma: 'Oemcomma', Period: 'OemPeriod', Minus: 'OemMinus' }[c];
  if (!key) return null;
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win'].filter(Boolean);
  if (mods.some(m => m !== 'Shift')) return [...mods, key].join('+');
  // Ohne Strg, Alt oder Win gehen nur Funktionstasten, und nicht die, die Game Hub selbst braucht
  return /^F\d+$/.test(key) && !['F1', 'F2', 'F3', 'F11'].includes(key) ? [...mods, key].join('+') : null;
}
// Fuer Tasten, die ein Hotbar-Eintrag senden soll: jede Taste, mit oder ohne Zusatztasten
function sendComboOf(e) {
  const c = e.code;
  const key = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? 'D' + c.slice(5) : /^F\d{1,2}$/.test(c) ? c : /^Numpad\d$/.test(c) ? 'NumPad' + c.slice(6)
    : { Space: 'Space', Enter: 'Return', Tab: 'Tab', Backspace: 'Back', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'Prior', PageDown: 'Next', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', PrintScreen: 'PrintScreen', Pause: 'Pause', Comma: 'Oemcomma', Period: 'OemPeriod', Minus: 'OemMinus' }[c];
  return key ? [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win', key].filter(Boolean).join('+') : null;
}
const MEDIA = { MediaPlayPause: ['Wiedergabe / Pause', 'play'], MediaNextTrack: ['Nächster Titel', 'next'], MediaPreviousTrack: ['Vorheriger Titel', 'prev'], VolumeMute: ['Ton aus / an', 'mute'], VolumeUp: ['Lauter', 'sound'], VolumeDown: ['Leiser', 'quiet'] };
function hotkeyField(settingKey, stateKey) {
  const wait = waiting && waiting.key === settingKey, val = S[settingKey] == null ? XPC_DEFAULTS[settingKey] : S[settingKey];
  const bad = val && sys.hotkeys && sys.hotkeys[stateKey] === false;
  return mk('div', { style: 'display:flex;gap:6px;align-items:center' },
    bad && mk('span', { className: 'note', style: 'color:#ffd8a3', textContent: 'Schon von einem anderen Programm belegt' }),
    mk('button', { className: 'btn keycap' + (wait ? ' wait' : ''), data: { nav: '', key: 'hk:' + settingKey }, textContent: wait ? 'Kürzel drücken …' : comboText(val), onclick: () => {
      waiting = { key: settingKey, done: e => {
        if (!e || e.code === 'Escape') { waiting = null; return render(); }
        if (e.code === 'Backspace' || e.code === 'Delete') { waiting = null; save({ [settingKey]: '' }); return render(); }
        const c = comboOf(e); if (!c) return;   // nur Strg/Alt/Win gedrueckt: weiter warten
        waiting = null; save({ [settingKey]: c }); render();
      } };
      render();
    } }),
    val && !wait && mk('button', { className: 'icon', title: 'Kürzel entfernen', data: { nav: '', key: 'hkx:' + settingKey }, onclick: () => { save({ [settingKey]: '' }); render(); } }, ico('close')));
}

// ---- Hotbar ----

const ACTS = { hub: ['Game Hub öffnen', 'library'], remoteplay: ['Series X verbinden', 'console'], screenshot: ['Bildschirmfoto', 'camera'], explorer: ['Explorer', 'folder'], taskmgr: ['Task-Manager', 'task'], settings: ['Windows-Einstellungen', 'gear'], sound: ['Sound-Einstellungen', 'sound'], gamebar: ['Xbox Game Bar', 'pad'] };

function barItemView(it) {
  if (it.t === 'game') { const g = byId(it.id); return { name: g ? gname(g) : it.name || 'Spiel nicht gefunden', img: g && (gart(g) || g.icon), sq: g && (!gart(g) || (g.wide && !M(g.id).art)), kind: g ? 'Spiel' : 'Nicht mehr installiert', icon: 'pad' }; }
  if (it.t === 'act') return { name: (ACTS[it.a] || [it.a])[0], icon: (ACTS[it.a] || [0, 'app'])[1], kind: 'Windows' };
  if (it.t === 'key') return { name: it.name || comboText(it.combo), icon: (MEDIA[it.combo] || [0, 'key'])[1], kind: MEDIA[it.combo] ? 'Medientaste' : 'Sendet ' + comboText(it.combo) };
  return { name: it.name, img: it.icon, sq: true, icon: it.t === 'folder' ? 'folder' : it.t === 'url' ? 'link' : 'app', kind: it.t === 'folder' ? 'Ordner' : it.t === 'url' ? 'Internetadresse' : 'Programm' };
}

function barAddMenu() {
  const b = bar();
  const add = it => saveBar({ items: [...bar().items, it] });
  return [
    { icon: 'pad', text: 'Spiel aus der Bibliothek …', act: async () => {
      const id = await ask({ title: 'Spiel in die Hotbar legen', input: 'Suchen', filter: true, listOnly: true, list: shown().filter(g => !inBar(g.id)).map(g => ({ text: gname(g), value: g.id, img: gart(g) || g.icon, note: SOURCES[g.source] })) });
      const g = id && byId(id); if (g) add({ t: 'game', id: g.id, name: gname(g) });
    } },
    { icon: 'app', text: 'Programm oder Datei …', act: () => say('pick', { what: 'app' }) },
    { icon: 'folder', text: 'Ordner …', act: () => say('pick', { what: 'folder' }) },
    { icon: 'link', text: 'Internetadresse …', act: async () => {
      let url = await ask({ title: 'Internetadresse in die Hotbar legen', input: 'https://…', ok: 'Weiter' });
      if (!url) return;
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      let hostName = ''; try { hostName = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return toast('Das ist keine gültige Adresse.'); }
      const name = await ask({ title: 'Wie soll der Eintrag heißen?', input: 'Name', value: hostName, ok: 'Hinzufügen' });
      if (name) add({ t: 'url', url, name });
    } },
    { icon: 'key', text: 'Taste oder Tastenkürzel …', act: () => {
      // Der Eintrag drueckt spaeter genau diese Taste, zum Beispiel Win + Alt + R oder F5
      toast('Drück jetzt die Taste oder Kombination, die der Knopf auslösen soll. Esc bricht ab.');
      waiting = { key: 'send', done: async e => {
        if (!e || e.code === 'Escape') { waiting = null; return toast('Abgebrochen.'); }
        const c = sendComboOf(e); if (!c) return;
        waiting = null;
        const name = await ask({ title: 'Wie soll der Knopf heißen?', text: `Er drückt ${comboText(c)} im Programm, das gerade im Vordergrund ist.`, input: 'Name', value: comboText(c), ok: 'Hinzufügen' });
        if (name) add({ t: 'key', combo: c, name });
      } };
    } },
    { head: 'Medien und Ton' },
    ...Object.entries(MEDIA).filter(([c]) => !b.items.some(i => i.t === 'key' && i.combo === c)).map(([c, [text, icon]]) => ({ icon, text, act: () => add({ t: 'key', combo: c, name: text }) })),
    { head: 'Windows' },
    ...Object.entries(ACTS).filter(([a]) => !b.items.some(i => i.t === 'act' && i.a === a)).map(([a, [text, icon]]) => ({ icon, text, act: () => add({ t: 'act', a }) })),
  ];
}

function onPicked(d) {
  if (d.what === 'app' || d.what === 'folder') { saveBar({ items: [...bar().items, { t: d.what, path: d.path, args: d.args || '', name: d.name, icon: d.icon }] }); if (view.page !== 'hotbar') go('hotbar'); }
  else if (d.what === 'game') { toast(`${d.name} ist hinzugefügt.`); go('library', 'source', 'Manuell'); }
}

let dragFrom = -1;
PAGES.hotbar = main => {
  const b = bar(), set = p => saveBar(p);
  const move = (i, to) => { const items = [...b.items]; if (to < 0 || to >= items.length) return; const [x] = items.splice(i, 1); items.splice(to, 0, x); saveBar({ items }); };
  const items = b.items.map((it, i) => {
    const v = barItemView(it);
    const li = mk('div', { className: 'li', draggable: true },
      mk('span', { className: 'grip', title: 'Ziehen zum Umsortieren' }, ico('grip')),
      v.img ? mk('img', { className: v.sq ? 'sq' : '', src: v.img, alt: '' }) : mk('span', { className: 'glyph' }, ico(v.icon)),
      mk('span', { className: 'tx', textContent: v.name }), mk('small', { textContent: v.kind }),
      // Eigenes Kuerzel: startet diesen Eintrag von ueberall in Windows
      mk('button', { className: 'keybtn' + (waiting && waiting.key === 'hbk' + i ? ' wait' : '') + (it.key ? ' set' : '') + ((sys.hotkeys.items || []).includes(i) ? ' bad' : ''), title: it.key ? ((sys.hotkeys.items || []).includes(i) ? 'Schon von einem anderen Programm belegt. ' : '') + 'Kürzel ändern, Rücktaste entfernt es' : 'Eigenes Tastenkürzel für diesen Eintrag festlegen', data: { nav: '', key: `hb:key:${i}` }, onclick: () => {
        waiting = { key: 'hbk' + i, done: e => {
          if (!e || e.code === 'Escape') { waiting = null; return render(); }
          const clear = e.code === 'Backspace' || e.code === 'Delete', c = clear ? '' : comboOf(e);
          if (!clear && !c) return;
          waiting = null;
          saveBar({ items: b.items.map((x, k) => k === i ? Object.assign({}, x, { key: c }) : x) });
        } };
        render();
      } }, waiting && waiting.key === 'hbk' + i ? 'Kürzel drücken …' : it.key ? comboText(it.key) : ico('key')),
      mk('button', { className: 'icon', title: 'Nach vorn', data: { nav: '', key: `hb:up:${i}` }, onclick: () => move(i, i - 1) }, ico('up')),
      mk('button', { className: 'icon', title: 'Nach hinten', data: { nav: '', key: `hb:dn:${i}` }, onclick: () => move(i, i + 1) }, ico('down')),
      mk('button', { className: 'icon', title: 'Entfernen', data: { nav: '', key: `hb:rm:${i}` }, onclick: () => saveBar({ items: b.items.filter((_, k) => k !== i) }) }, ico('trash')));
    li.addEventListener('dragstart', e => { dragFrom = i; li.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
    li.addEventListener('dragend', () => { dragFrom = -1; li.classList.remove('drag'); });
    li.addEventListener('dragover', e => { if (dragFrom < 0) return; e.preventDefault(); li.classList.add('over'); });
    li.addEventListener('dragleave', () => li.classList.remove('over'));
    li.addEventListener('drop', e => { e.preventDefault(); li.classList.remove('over'); if (dragFrom >= 0 && dragFrom !== i) move(dragFrom, i); });
    return li;
  });
  main.replaceChildren(mk('div', { className: 'two' },
    mk('section', { className: 'set' }, mk('h3', { textContent: 'Leiste über allen Fenstern' }),
      mk('p', { className: 'lead', textContent: 'Die Hotbar liegt über Windows und über Spielen im randlosen Fenster. Sie startet Spiele, Programme und Ordner mit einem Klick und nimmt dem laufenden Programm nicht den Fokus weg.' }),
      barPreview(b),
      rowset('Hotbar anzeigen', b.on ? 'Game Hub bleibt dafür im Infobereich neben der Uhr geöffnet.' : 'Ausgeschaltet.', swt(b.on, v => set({ on: v }), 'on')),
      rowset('Mit Windows starten', sys.autostart ? 'Game Hub startet nach dem Hochfahren ohne Fenster im Infobereich neben der Uhr. Die Hotbar ist dann sofort da.' : 'Aus: Die Hotbar erscheint erst, wenn du Game Hub selbst startest.', swt(sys.autostart, v => say('autostart', { on: v }), 'hauto')),
      rowset('Position', 'An welchem Bildschirmrand die Leiste erscheint.', segOf([['top', 'Oben'], ['bottom', 'Unten'], ['left', 'Links'], ['right', 'Rechts']], b.edge, v => set({ edge: v }), 'edge')),
      rowset('Einblenden', { auto: 'Erscheint, wenn der Mauszeiger an den Rand stößt, und verschwindet danach wieder.', always: 'Bleibt dauerhaft sichtbar.', hotkey: 'Erscheint nur mit dem Tastenkürzel.' }[b.mode], segOf([['auto', 'Am Rand'], ['always', 'Immer'], ['hotkey', 'Nur Kürzel']], b.mode, v => set({ mode: v }), 'mode')),
      rowset('In Vollbildspielen', 'Am Rand auch einblenden, während ein Spiel den ganzen Bildschirm belegt. Aus verhindert versehentliches Einblenden beim Spielen; das Tastenkürzel geht immer.', swt(b.inGames, v => set({ inGames: v }), 'ing')),
      rowset('Tastenkürzel', 'Blendet die Hotbar ein und aus, überall in Windows.', hotkeyField('hotkeyBar', 'bar')),
      rowset('Größe', null, segOf([[40, 'Klein'], [48, 'Mittel'], [60, 'Groß']], b.size, v => set({ size: v }), 'size')),
      rowset('Namen unter den Symbolen', null, swt(b.labels, v => set({ labels: v }), 'lab')),
      rowset('Uhr anzeigen', null, swt(b.clock, v => set({ clock: v }), 'clk'))),
    mk('section', { className: 'set' }, mk('h3', { textContent: 'Inhalt' }),
      mk('p', { className: 'lead', textContent: 'Reihenfolge durch Ziehen oder mit den Pfeilen ändern. Spiele legst du auch per Rechtsklick in der Bibliothek hinein.' }),
      mk('div', { className: 'listbox' }, items.length ? items : mk('div', { className: 'empty' }, mk('b', { textContent: 'Die Hotbar ist noch leer' }), 'Füg Spiele, Programme oder Ordner hinzu.')),
      mk('button', { className: 'btn', data: { nav: '', key: 'hb:add' }, onclick: ev => { const r = ev.currentTarget.getBoundingClientRect(); openMenu(barAddMenu(), r.left, r.bottom + 4); } }, ico('plus'), 'Hinzufügen'))));
};

// ---- Einstellungen ----

// Bereich, Name, Symbol, Kurzbeschreibung fuer die Seitenleiste, Einleitung fuer den Kopf
const TABS = [
  ['allgemein', 'Allgemein', 'window', 'Fenster, Start, Kürzel', 'Wie sich Game Hub öffnet, schließt und zu Spielen verhält.'],
  ['bibliothek', 'Bibliothek', 'library', 'Suche und Titelbilder', 'Woher deine Spiele kommen und was Game Hub davon zeigt.'],
  ['bild', 'Stream: Bild', 'screen', 'Glättung und Format', 'Deine Grafikkarte berechnet Zwischenbilder für den Stream der Konsole. Das Bild wirkt flüssiger, die Steuerung reagiert dafür etwas später.'],
  ['maus', 'Stream: Maus', 'mouse', 'Maus als Controller', 'Im Stream werden Maus und Tastatur in Controller-Eingaben umgewandelt. Ein Klick ins Bild fängt die Maus, Esc gibt sie wieder frei.'],
  ['tasten', 'Stream: Tasten', 'key', 'Belegung je Profil', 'Welche Taste welchen Controller-Knopf drückt, getrennt für Zu Fuß und Fahren.'],
  ['info', 'Info', 'info', 'Fassung und Daten', 'Stand dieser Installation und wo deine Daten liegen.']];

PAGES.settings = main => {
  const cur = TABS.find(t => t[0] === view.tab) || TABS[0];
  const rail = mk('nav', { className: 'rail' }, TABS.map(([k, t, i, d]) => mk('button', { data: { nav: '', key: 'tab:' + k }, attrs: { 'aria-current': view.tab === k }, onclick: () => { view.tab = k; waiting = null; render(); $('main').scrollTop = 0; } },
    mk('span', { className: 'rowIco' }, ico(i)), mk('span', { className: 'rt' }, mk('b', { textContent: t }), mk('small', { textContent: d })))));
  const banner = mk('div', { className: 'banner' }, mk('div', { className: 'btx' }, mk('span', { className: 'kick', textContent: 'Einstellungen' }), mk('h2', { textContent: cur[1] }), mk('p', { textContent: cur[4] })), illu(cur[0]));
  let body;
  if (view.tab === 'allgemein') body = mk('section', { className: 'set' }, mk('h3', { textContent: 'Fenster und Start' }),
    rowset('Beim Öffnen', 'F11 wechselt jederzeit zwischen Vollbild und Fenster.', segOf([['fullscreen', 'Vollbild'], ['window', 'Fenster']], S.startMode, v => { save({ startMode: v }); render(); }, 'start')),
    rowset('Mit Windows starten', 'Startet ohne Fenster im Infobereich neben der Uhr. Nötig, wenn die Hotbar immer bereitstehen soll.', swt(sys.autostart, v => say('autostart', { on: v }), 'auto')),
    rowset('Schließen legt in den Infobereich', 'Game Hub läuft dann weiter und zählt die Spielzeit. Mit eingeschalteter Hotbar gilt das immer.', swt(S.closeToTray, v => { save({ closeToTray: v }); render(); }, 'tray')),
    rowset('Beim Start eines Spiels', null, segOf([['minimize', 'Minimieren'], ['tray', 'In den Infobereich'], ['stay', 'Offen lassen']], S.onLaunch, v => { save({ onLaunch: v }); render(); }, 'onl')),
    rowset('Nach dem Spiel zurückkommen', 'Zeigt Game Hub wieder, sobald ein hier gestartetes Spiel beendet ist.', swt(S.restoreAfter, v => { save({ restoreAfter: v }); render(); }, 'rest')),
    rowset('Tastenkürzel für Game Hub', 'Holt das Fenster nach vorn oder legt es weg, überall in Windows.', hotkeyField('hotkeyHub', 'hub')));
  else if (view.tab === 'bibliothek') {
    const noArt = shown().filter(g => (!g.art || g.wide) && !M(g.id).art).length, hidden = (games || []).filter(g => M(g.id).hidden).length;
    body = mk('div', null,
      mk('section', { className: 'set' }, mk('h3', { textContent: 'Spiele finden' }),
        mk('p', { className: 'lead', textContent: 'Game Hub liest Steam, Xbox-App, Epic Games, Ubisoft Connect, GOG, Battle.net, EA, Rockstar und Riot aus und durchsucht zusätzlich alle Festplatten nach Spielen ohne Launcher.' }),
        rowset('Alle Laufwerke durchsuchen', 'Findet auch Spiele, die kein Launcher kennt, etwa in Download- oder Spieleordnern. Dauert wenige Sekunden.', swt(S.deepScan, v => { save({ deepScan: v }); scanning = true; say('rescan'); render(); }, 'deep')),
        rowset('Zusätzliche Ordner', 'Werden bei jeder Suche gründlich mit durchsucht.', mk('button', { className: 'btn', data: { nav: '', key: 'lib:addf' }, onclick: () => say('pick', { what: 'scanFolder' }) }, ico('plus'), 'Ordner hinzufügen')),
        folders.length > 0 && mk('div', { className: 'listbox' }, folders.map(f => mk('div', { className: 'li' }, mk('span', { className: 'glyph' }, ico('folder')), mk('span', { className: 'tx', textContent: f }), mk('button', { className: 'icon', title: 'Nicht mehr durchsuchen', data: { nav: '', key: 'lib:rm:' + f }, onclick: () => say('removeFolder', { path: f }) }, ico('trash'))))),
        rowset('Einzelnes Spiel hinzufügen', 'Für alles, was die Suche nicht findet: Programmdatei oder Verknüpfung wählen.', mk('button', { className: 'btn', data: { nav: '', key: 'lib:addg' }, onclick: () => say('pick', { what: 'game' }) }, ico('plus'), 'Spiel hinzufügen')),
        rowset('Jetzt neu suchen', scanning ? 'Die Suche läuft gerade.' : `${(games || []).length} Spiele gefunden.`, mk('button', { className: 'btn', data: { nav: '', key: 'lib:scan' }, onclick: () => { scanning = true; say('rescan'); render(); } }, ico('refresh'), 'Suchen')),
        rowset('Nicht installierte Spiele zeigen', `Zeigt auch, was dir bei Steam und Epic gehört, aber nicht installiert ist, und öffnet von hier die Installation. Für die Namen fragt Game Hub einmalig Steam nach den Nummern deiner Bibliothek; Titelbilder von Epic kommen aus dem Netz.${owned.length ? ' Derzeit ' + ownedShown().filter(g => g.source !== 'Game Pass').length + ' Spiele.' : ''}`, swt(S.ownedOn, v => { save({ ownedOn: v }); say('owned'); render(); }, 'own')),
        rowset('Game Pass-Katalog einblenden', 'Xbox verrät lokal nicht, welche Spiele dir gehören. Stattdessen lässt sich der öffentliche Katalog des PC Game Pass einblenden: spielbar mit laufendem Abo, installiert wird in der Xbox-App.', swt(S.gamePass, v => { save({ gamePass: v }); say('owned'); render(); }, 'gp')),
        hidden > 0 && rowset('Ausgeblendete Spiele', `${hidden} ${hidden === 1 ? 'Spiel ist' : 'Spiele sind'} ausgeblendet.`, mk('button', { className: 'btn', data: { nav: '', key: 'lib:hid' }, onclick: () => go('library', 'hidden') }, 'Ansehen'))),
      mk('section', { className: 'set' }, mk('h3', { textContent: 'Titelbilder' }),
        mk('p', { className: 'lead', textContent: 'Steam-Spiele bringen ihre Bilder mit. Für andere, etwa von Ubisoft und Battle.net, sucht Game Hub das Titelbild im Netz. Ein eigenes Bild wählst du per Rechtsklick auf das Spiel.' }),
        rowset('Titelbilder von selbst suchen', 'Nach jeder Suche holt Game Hub im Hintergrund Bilder für Spiele, die keins haben: zuerst aus dem Steam-Shop, sonst aus dem Wikipedia-Artikel. Dabei gehen nur die Namen dieser Spiele dorthin. Was nicht zu finden war, wird zwei Wochen lang nicht erneut gefragt.', swt(S.autoCovers !== false, v => { save({ autoCovers: v }); if (v) say('covers'); render(); }, 'acov')),
        rowset('Fehlende Titelbilder im Netz suchen', coverJob ? `Suche läuft: ${coverJob.done + 1} von ${coverJob.total}, ${coverJob.name}` : noArt ? `${noArt} ${noArt === 1 ? 'Spiel hat' : 'Spiele haben'} kein Hochkant-Titelbild. Die Suche fragt den Steam-Shop und sendet dabei die Namen dieser Spiele dorthin.` : 'Alle Spiele haben ein Titelbild.',
          mk('button', { className: 'btn', disabled: !!coverJob || !noArt, data: { nav: '', key: 'lib:cov' }, onclick: () => { coverJob = { done: 0, total: noArt, name: '' }; say('covers'); render(); } }, ico('image'), 'Suchen'))));
  }
  else if (view.tab === 'info') body = mk('section', { className: 'set' }, mk('h3', { textContent: 'Game Hub' }),
    rowset('Fassung', `${sys.ver && sys.ver !== '0' ? sys.ver : 'Eigene Fassung'} · gebaut am ${sys.version || '–'}`, mk('button', { className: 'btn', data: { nav: '', key: 'inf:upd' }, onclick: () => { say('updateCheck'); toast('Suche nach Updates …'); } }, ico('refresh'), 'Nach Updates suchen')),
    rowset('Von selbst nach Updates suchen', 'Game Hub fragt kurz nach dem Start und dann alle sechs Stunden bei GitHub nach. Eingespielt wird erst nach deinem Klick, und nur ein Paket mit gültiger Unterschrift.', swt(S.autoUpdate !== false, v => { save({ autoUpdate: v }); render(); }, 'aupd')),
    rowset('Mikrofon für den Sprachchat', S.micAllowed ? 'Erlaubt. Game Hub öffnet das Mikrofon nur, solange du in einem Sprachraum bist.' : 'Noch nicht erlaubt. Game Hub fragt einmal, sobald du einem Sprachraum beitrittst.', swt(!!S.micAllowed, v => { save({ micAllowed: v }); render(); }, 'mic')),
    rowset('Kamera für Sprachräume', S.camAllowed ? 'Erlaubt. Die Kamera läuft nur, wenn du sie in einem Sprachraum selbst einschaltest.' : 'Noch nicht erlaubt. Game Hub fragt einmal, sobald du in einem Sprachraum die Kamera einschaltest.', swt(!!S.camAllowed, v => { save({ camAllowed: v }); if (!v && typeof Voice !== 'undefined') Voice.stopCam(); render(); }, 'cam')),
    rowset('Willkommen', 'Die Einführung mit den wichtigsten Einstellungen noch einmal zeigen.', mk('button', { className: 'btn', data: { nav: '', key: 'inf:wel' }, onclick: () => welcome(true) }, 'Zeigen')),
    rowset('Spiele', `${(games || []).length} gefunden, ${Object.values(meta).filter(m => m.play >= 60).length} davon mit gezählter Spielzeit. Die Spielzeit zählt, solange Game Hub läuft, auch im Infobereich.`, null),
    rowset('Daten', sys.data || '', mk('button', { className: 'btn', data: { nav: '', key: 'inf:data' }, onclick: () => say('openData') }, ico('folder'), 'Ordner öffnen')),
    rowset('Tastenkürzel', `Game Hub: ${comboText(S.hotkeyHub)}. Hotbar: ${comboText(S.hotkeyBar)}. In der Oberfläche: Strg F sucht, F11 schaltet das Vollbild, Entf blendet ein Spiel aus.`, null));
  else {
    body = $({ bild: 'tplStreamBild', maus: 'tplStreamMaus', tasten: 'tplStreamTasten' }[view.tab]).content.cloneNode(true);
  }
  const pane = mk('div', { className: 'setPane' + (['bild', 'maus', 'tasten'].includes(view.tab) ? ' stream' : ''), data: { tab: view.tab } }, banner);
  pane.append(body);
  main.replaceChildren(mk('div', { className: 'setLayout' }, rail, pane));
  if (['bild', 'maus', 'tasten'].includes(view.tab)) renderStream();
};

// ---- Stream-Einstellungen (Bild, Maus, Tastenbelegung) ----

const CODE = { Space: 'Leertaste', ShiftLeft: 'Umschalt links', ShiftRight: 'Umschalt rechts', ControlLeft: 'Strg links', ControlRight: 'Strg rechts', AltLeft: 'Alt links', AltRight: 'Alt Gr', Tab: 'Tab', CapsLock: 'Feststelltaste', Enter: 'Eingabe', Backspace: 'Rücktaste', ArrowUp: 'Pfeil hoch', ArrowDown: 'Pfeil runter', ArrowLeft: 'Pfeil links', ArrowRight: 'Pfeil rechts', Mouse0: 'Linke Maustaste', Mouse1: 'Mittlere Maustaste', Mouse2: 'Rechte Maustaste', Mouse3: 'Maustaste 4', Mouse4: 'Maustaste 5', WheelUp: 'Mausrad hoch', WheelDown: 'Mausrad runter', KeyZ: 'Y', KeyY: 'Z' };
const codeName = c => CODE[c] || c.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
const GROUPS = { LS_UP: 'Bewegung', A: 'Tasten', UP: 'Steuerkreuz', VIEW: 'System' };
const FPS_NOTE = {
  0: 'Der Stream wird unverändert angezeigt, ohne zusätzliche Verzögerung.',
  60: 'Bis zu 60 Bilder pro Sekunde. Im Test mit einem 30-FPS-Bild etwa 25 ms zusätzliche Verzögerung.',
  120: 'Bis zu 120 Bilder pro Sekunde. Im Test mit einem 30-FPS-Bild etwa 35 ms zusätzliche Verzögerung.',
  240: 'Bis zu 240 Bilder pro Sekunde, sinnvoll ab einem 240-Hz-Monitor. Im Test etwa 35 ms zusätzliche Verzögerung.',
};
// Was das Bildformat auf diesem Bildschirm bedeutet: die Konsole liefert immer 16:9
function fitNote() {
  const win = screen.width / screen.height, a = 16 / 9;
  if (Math.abs(win / a - 1) < 0.02) return 'Dein Bildschirm hat schon das Format des Streams.';
  const cut = Math.round((1 - Math.min(win / a, a / win)) * 50), wide = win > a;
  return S.fit === 'fill' ? `Füllt den Bildschirm. Dafür fehlen ${wide ? 'oben und unten' : 'links und rechts'} je etwa ${cut} % des Bildes, auch Anzeigen am Rand.`
    : S.fit === 'stretch' ? `Füllt den Bildschirm ohne Beschnitt, zieht das Bild aber um ${Math.round((Math.max(win / a, a / win) - 1) * 100)} % in die ${wide ? 'Breite' : 'Höhe'}.`
    : 'Zeigt das ganze Bild unverzerrt. Die Konsole liefert 16:9, daneben bleibt es schwarz.';
}

let swallowClick = false;
addEventListener('click', e => { if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); } }, true);

function renderStream() {
  const fillSeg = (id, opts, val, set) => { const e = $(id); if (e) e.replaceChildren(...opts.map(([v, t]) => mk('button', { textContent: t, data: { nav: '', key: `st:${id}:${v}` }, attrs: { 'aria-pressed': v === val }, onclick: () => set(v) }))); };
  const slider = (id, v, fmt, key) => { const i = $(id); if (!i) return; i.value = v; i.dataset.key = 'st:' + id; const paint = x => { i.style.setProperty('--p', (x - i.min) / (i.max - i.min) * 100 + '%'); $(id + 'Out').textContent = fmt(x); }; paint(v); i.oninput = () => { paint(+i.value); save({ [key]: +i.value }); }; };
  const set = p => { save(p); render(); };
  fillSeg('fps', [[0, 'Aus'], [60, '60 FPS'], [120, '120 FPS'], [240, '240 FPS']], S.fps, v => set({ fps: v }));
  if ($('fpsNote')) $('fpsNote').textContent = FPS_NOTE[S.fps] || '';
  fillSeg('fit', [['fit', 'Original 16:9'], ['fill', 'Füllen'], ['stretch', 'Strecken']], S.fit, v => set({ fit: v }));
  fillSeg('calm', [[false, 'Normal'], [true, 'Vorsichtig']], !!S.calm, v => set({ calm: v }));
  if ($('fitNote')) $('fitNote').textContent = fitNote();
  fillSeg('mouseOn', [[true, 'An'], [false, 'Aus']], S.mouseOn, v => set({ mouseOn: v }));
  fillSeg('profile', [['foot', 'Zu Fuß'], ['drive', 'Fahren']], profile, v => { profile = v; waiting = null; render(); });
  slider('sharp', S.sharp, v => Math.round(v * 100) + ' %', 'sharp');
  slider('sens', S.sens, v => v.toFixed(2).replace('.', ','), 'sens');
  if ($('test')) { $('test').dataset.key = 'st:test'; $('test').onclick = () => say('test'); }
  if (!$('binds')) return;
  const map = S.bind[profile], rows = [];
  for (const [act, label] of Object.entries(XPC_ACTIONS)) {
    if (GROUPS[act]) rows.push(mk('h4', { textContent: GROUPS[act] }));
    const keys = Object.keys(map).filter(k => map[k] === act), wait = waiting && waiting.act === act;
    rows.push(mk('button', { className: 'bind' + (wait ? ' wait' : ''), data: { nav: '', key: 'bind:' + act }, onclick: () => {
      waiting = { act, mouse: true, done: e => {
        waiting = null;
        const code = !e || e.code === 'Escape' ? null : e.type === 'keydown' ? e.code : e.type === 'wheel' ? (e.deltaY < 0 ? 'WheelUp' : 'WheelDown') : 'Mouse' + e.button;
        if (e && e.type === 'mousedown' && e.button === 0) swallowClick = true;
        if (!code) return render();
        const m = Object.assign({}, S.bind[profile]);
        for (const k of Object.keys(m)) if (m[k] === act) delete m[k];
        m[code] = act;
        save({ bind: Object.assign({}, S.bind, { [profile]: m }) }); render();
      } };
      render();
    } }, mk('span', { textContent: label }), mk('span', { className: 'keys' }, wait ? mk('em', { textContent: 'Taste oder Maustaste drücken' }) : keys.length ? keys.map(k => kbd(codeName(k))) : mk('em', { textContent: 'Nicht belegt' }))));
  }
  $('binds').replaceChildren(...rows);
  $('resetBinds').dataset.key = 'st:reset';
  $('resetBinds').onclick = () => { save({ bind: JSON.parse(JSON.stringify(XPC_DEFAULTS.bind)) }); render(); };
}

render();
