'use strict';
// Profile, Rollen und Rechte, und die Freunde ueberall im Game Hub.
// - Profilkarte beim Zeigen auf ein Profilbild oder einen Namen, mit Banner, Rahmen, Effekt, Abzeichen und Rollen
// - Profil bearbeiten mit Vorschau
// - Rollen mit Rechten (der Besitzer vergibt sie)
// - Freunde in der Kopfzeile, auf der Startseite, an den Spielekacheln und in den Spieldetails

const DECOS = [['', 'Ohne'], ['neon', 'Neon'], ['flame', 'Glut'], ['frost', 'Eis'], ['rainbow', 'Regenbogen'], ['pulse', 'Puls'], ['orbit', 'Umlauf']];
const EFFECTS = [['', 'Ohne'], ['sparkle', 'Funkeln'], ['aurora', 'Polarlicht'], ['rain', 'Regen'], ['embers', 'Glut'], ['scan', 'Raster']];
const PERMS = [['invite', 'Einladen', 'Darf Einladungen für neue Mitglieder erstellen.'], ['rooms', 'Räume verwalten', 'Darf öffentliche Räume anlegen, ändern und löschen.'],
  ['messages', 'Nachrichten löschen', 'Darf Nachrichten anderer löschen.'], ['members', 'Mitglieder entfernen', 'Darf Mitglieder vom Server entfernen, außer dem Besitzer.']];
const SWATCHES = ['', '#ffb454', '#ff8a80', '#f78fb3', '#c792ea', '#82aaff', '#7fdbca', '#6fdc8c', '#d6e36b', '#ffffff'];
const v3 = () => net.version >= 3;
const rolesOf = m => (m && m.roles || []).map(id => net.roles.find(r => r.id === id)).filter(Boolean);
const sameGame = (a, b) => !!a && !!b && a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '');
const friends = () => net.me ? net.members.filter(m => m.id !== net.me.id) : [];
const voiceRoomOf = id => net.rooms.find(r => inVoice(r.id).some(v => v.user === id));
const sinceText = at => { const min = Math.max(0, Math.round((Date.now() - at) / 60000)); return min < 1 ? 'gerade eben' : min < 60 ? `seit ${min} min` : `seit ${Math.floor(min / 60)} h ${min % 60} min`; };

// Farbe des Namens: eigene Farbe, sonst die der ersten Rolle, sonst aus der Kennung. Mit zweiter Farbe als Verlauf.
function nameStyle(x) {
  const m = typeof x === 'object' ? x : member(x);
  if (!m) return `color:hsl(${hueOf(x || '?')} 70% 74%)`;
  const c1 = m.color || (rolesOf(m).find(r => r.color) || {}).color || `hsl(${hueOf(m.id)} 70% 74%)`;
  return m.c2 ? `background:linear-gradient(90deg, ${c1}, ${m.c2});-webkit-background-clip:text;background-clip:text;color:transparent` : `color:${c1}`;
}
// Profilbild, auf Wunsch mit bewegtem Rahmen. data-user laesst beim Zeigen die Profilkarte aufklappen.
function avatar(id, cls) {
  const m = typeof id === 'object' ? id : member(id) || { name: '?', id: id || '?' };
  const a = m.av ? mk('img', { className: 'avatar ' + (cls || ''), src: `${NETFILES}/avatar?u=${encodeURIComponent(m.id)}&v=${m.av}`, alt: '', draggable: false })
    : mk('span', { className: 'avatar ' + (cls || ''), textContent: (m.name || '?').trim().slice(0, 1).toUpperCase(), style: `background:linear-gradient(135deg, hsl(${hueOf(m.id)} 60% 46%), hsl(${(hueOf(m.id) + 40) % 360} 60% 30%))` });
  a.dataset.user = m.id;
  return m.deco ? mk('span', { className: `deco deco-${m.deco} ${cls || ''}` }, a) : a;
}
const badge = (icon, title, cls) => mk('span', { className: 'bdg ' + (cls || ''), title }, ico(icon));
function badgesOf(m) {
  const out = [], perms = new Set(rolesOf(m).flatMap(r => Object.keys(r.perms).filter(p => r.perms[p]))), first = [...net.members].sort((a, b) => (a.joined || 0) - (b.joined || 0)).slice(0, 3).some(x => x.id === m.id);
  if (m.role === 'owner') out.push(badge('crown', 'Besitzer des Servers', 'gold'));
  if (perms.has('members') || perms.has('messages')) out.push(badge('shield', 'Moderiert: ' + [perms.has('messages') && 'Nachrichten', perms.has('members') && 'Mitglieder'].filter(Boolean).join(', '), 'blue'));
  if (perms.has('invite') || perms.has('rooms')) out.push(badge('key', 'Verwaltet: ' + [perms.has('invite') && 'Einladungen', perms.has('rooms') && 'Räume'].filter(Boolean).join(', '), 'green'));
  if (first && m.role !== 'owner') out.push(badge('sparkle', 'Von Anfang an dabei', 'pink'));
  if (m.deco || m.effect || m.bn) out.push(badge('star', 'Profil gestaltet', 'violet'));
  if (voiceRoomOf(m.id)) out.push(badge('mic', 'Gerade im Sprachraum', 'green'));
  return out;
}
// Die Karte selbst; auch als Vorschau beim Bearbeiten
function profileCard(m, opt) {
  const o = opt || {}, tint = m.color || `hsl(${hueOf(m.id)} 55% 42%)`, c2 = m.c2 || `hsl(${(hueOf(m.id) + 70) % 360} 50% 26%)`, room = voiceRoomOf(m.id), g = m.game && shown().find(x => sameGame(gname(x), m.game) || sameGame(x.name, m.game));
  const sec = (title, ...kids) => mk('div', { className: 'ppSec' }, mk('h6', { textContent: title }), ...kids.filter(Boolean));
  const card = mk('div', { className: 'pp' + (m.effect ? ' fx fx-' + m.effect : ''), style: `--p1:${tint};--p2:${c2}` });
  const banner = mk('div', { className: 'ppBanner' }, o.bannerUrl ? mk('img', { src: o.bannerUrl, alt: '' }) : m.bn ? mk('img', { src: `${NETFILES}/banner?u=${encodeURIComponent(m.id)}&v=${m.bn}`, alt: '', draggable: false }) : null);
  const av = mk('span', { className: 'av xl' }, avatar(m, 'xl'), mk('i', { className: 'st ' + statusOf(m) }));
  card.append(banner, mk('div', { className: 'ppHead' }, av, mk('div', { className: 'bdgs' }, badgesOf(m))),
    mk('div', { className: 'ppBody' }, mk('b', { className: 'ppName', textContent: m.name, style: nameStyle(m) }),
      mk('span', { className: 'ppStatus' }, m.pron && mk('em', { textContent: m.pron }), mk('span', null, m.emoji ? SYMBOLS.node(m.emoji) : null, SYMBOLS.rich(m.status || (m.online ? 'Online' : 'Offline')))),
      rolesOf(m).length > 0 && mk('div', { className: 'ppRoles' }, rolesOf(m).map(r => mk('span', null, mk('i', { style: `background:${r.color || 'var(--dim)'}` }), r.name))),
      m.about && sec('Über mich', mk('p', { textContent: m.about })),
      m.game && sec('Spielt gerade', mk('div', { className: 'ppGame' }, g && (gart(g) || g.icon) ? mk('img', { src: gart(g) || g.icon, alt: '' }) : mk('span', null, ico('pad')), mk('div', null, mk('b', { textContent: m.game }), m.since ? mk('small', { textContent: sinceText(m.since) }) : null))),
      room && sec('Im Sprachraum', mk('div', { className: 'ppGame' }, mk('span', null, ico('sound')), mk('div', null, mk('b', { textContent: room.name }), mk('small', { textContent: `${inVoice(room.id).length} dabei` })))),
      !m.game && (m.recent || []).length > 0 && sec('Zuletzt gespielt', mk('div', { className: 'ppRecent' }, m.recent.slice(0, 3).map(x => mk('span', { textContent: x.name })))),
      m.joined ? sec('Mitglied seit', mk('p', { textContent: new Date(m.joined).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) })) : null,
      o.extra));
  return card;
}

// ---- Karte beim Zeigen oder Klicken ----
let ppHoverTimer = 0, ppHoverFor = null, ppLeaveTimer = 0;
function memberPop(id, anchor, place, hover) {
  const m = member(id); if (!m || !anchor.isConnected) return;
  const self = id === net.me.id, lobby = myLobby(), near = Voice.st.room && inVoice(Voice.st.room).some(v => v.user === id) && !self, g = m.game && shown().find(x => sameGame(gname(x), m.game) || sameGame(x.name, m.game)), room = voiceRoomOf(id);
  floatCard(anchor, 'pop' + (hover ? ' hov' : ''), (p, close) => {
    const vol = soc().voice.vol[id] == null ? 100 : soc().voice.vol[id];
    const slider = mk('input', { type: 'range', min: 0, max: 100, value: vol, oninput: () => Voice.setVolume(id, +slider.value), onchange: () => saveVoice({ vol: Object.assign({}, soc().voice.vol, { [id]: +slider.value }) }) });
    const acts = mk('div', { className: 'ppActs' },
      self && mk('button', { className: 'btn primary', onclick: () => { close(); profileDialog(); } }, ico('edit'), 'Profil bearbeiten'),
      !self && g && mk('button', { className: 'btn primary', title: `${gname(g)} auch starten`, onclick: () => { close(); launch(g); } }, ico('play'), 'Auch spielen'),
      !self && room && Voice.st.room !== room.id && mk('button', { className: 'btn', onclick: () => { close(); go('friends'); joinVoice(room.id); } }, ico('mic'), 'Dazukommen'),
      !self && lobby && m.online && !lobby.members.includes(id) && mk('button', { className: 'btn', onclick: () => netTry('/v1/lobby/invite', { id: lobby.id, userId: id }, () => { toast(`${m.name} ist eingeladen.`); close(); }) }, ico('pad'), 'In die Lobby'),
      mk('button', { className: 'btn', title: 'Geräte und Sicherheitscodes' + (canDo('members') && !self ? ', entfernen' : ''), onclick: () => { close(); memberCard(id); } }, ico('passkey'), 'Geräte'));
    p.append(profileCard(m, { extra: mk('div', null, near && mk('div', { className: 'ppSec' }, mk('h6', { textContent: 'Lautstärke für dich' }), slider), acts) }));
    if (hover) {
      p.addEventListener('mouseenter', () => clearTimeout(ppLeaveTimer));
      p.addEventListener('mouseleave', () => { ppLeaveTimer = setTimeout(close, 260); });
      p.addEventListener('mousedown', () => p.classList.remove('hov'));   // angefasst: bleibt offen, bis man daneben klickt
    }
  }, place);
}
addEventListener('mouseover', e => {
  const el = e.target.closest && e.target.closest('[data-user]');
  if (!el || !net.me || el.closest('.spop') || el.closest('dialog') || el === ppHoverFor) return;
  clearTimeout(ppHoverTimer); clearTimeout(ppLeaveTimer); ppHoverFor = el;
  ppHoverTimer = setTimeout(() => { if (ppHoverFor === el && el.isConnected && !document.querySelector('.spop.pop:not(.hov)')) memberPop(el.dataset.user, el, el.closest('.sSide') ? 'left' : el.closest('#top') ? 'below' : 'right', true); }, 520);
});
addEventListener('mouseout', e => {
  const el = e.target.closest && e.target.closest('[data-user]');
  if (!el || el.contains(e.relatedTarget)) return;
  clearTimeout(ppHoverTimer); if (ppHoverFor === el) ppHoverFor = null;
  clearTimeout(ppLeaveTimer); ppLeaveTimer = setTimeout(() => { const p = document.querySelector('.spop.pop.hov'); if (p && !p.matches(':hover') && social.closePop) social.closePop(); }, 260);
});

// ---- Profil bearbeiten, mit Vorschau ----
async function avatarFile(file, size) {
  if (file.size > 10 * 1024 * 1024) throw new Error('Höchstens 10 MB.');
  if (file.type === 'image/gif' || (file.type === 'image/webp' && file.size > 400 * 1024)) return file;   // bewegte Bilder bleiben, wie sie sind
  const bmp = await createImageBitmap(file), w = size ? size[0] : 512, h = size ? size[1] : 512, c = mk('canvas', { width: w, height: h }), k = Math.max(w / bmp.width, h / bmp.height);
  c.getContext('2d').drawImage(bmp, (w - bmp.width * k) / 2, (h - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
  return new Promise(res => c.toBlob(res, 'image/webp', .92));
}
function profileDialog() {
  const me = member(net.me.id), d = Object.assign({}, me);
  modal('Dein Profil', (body, close) => {
    const preview = mk('div', { className: 'pePrev' }), form = mk('div', { className: 'peForm' });
    const paint = () => preview.replaceChildren(mk('span', { className: 'peLabel', textContent: 'Vorschau' }), mk('div', { className: 'spop pop still' }, profileCard(d)));
    const text = (key, max, ph) => { const i = mk('input', { className: 'text', maxLength: max, value: d[key] || '', placeholder: ph || '', oninput: () => { d[key] = i.value; paint(); } }); return i; };
    const swatch = key => { const row = mk('div', { className: 'swatches' }); const custom = mk('input', { type: 'color', value: d[key] || '#ffb454', title: 'Eigene Farbe', oninput: () => { d[key] = custom.value; mark(); paint(); } });
      const mark = () => { for (const x of row.querySelectorAll('button')) x.classList.toggle('on', (x.dataset.c || '') === (d[key] || '')); };
      row.append(...SWATCHES.map(c => mk('button', { type: 'button', style: c ? `background:${c}` : '', title: c || (key === 'c2' ? 'Keine zweite Farbe' : 'Automatisch'), data: { c }, onclick: () => { d[key] = c; mark(); paint(); } })), custom); mark(); return row; };
    const tiles = (key, list, cls) => { const row = mk('div', { className: 'peTiles' }); row.append(...list.map(([v, t]) => { const b = mk('button', { type: 'button', className: (v === (d[key] || '') ? 'on ' : '') + cls, onclick: () => { d[key] = v; for (const x of row.children) x.classList.toggle('on', x === b); paint(); } },
      cls === 'tDeco' ? mk('span', { className: 'deco ' + (v ? 'deco-' + v : '') }, mk('span', { className: 'avatar', style: 'background:linear-gradient(135deg,#5b6b8c,#2b3346)' })) : mk('i', { className: v ? 'fx fx-' + v : '' }), mk('small', { textContent: t })); return b; })); return row; };
    const up = (path, label, size, removePath, has) => {
      const file = mk('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', hidden: true });
      const old = 'Dein Server läuft noch mit der älteren Fassung und nimmt Bilder nur bis 500 KB an. Mit Server-Fassung 3 sind es 10 MB.';
      const pick = mk('button', { className: 'btn', onclick: () => file.click() }, ico('image'), label);
      file.onchange = async () => {
        const f = file.files[0]; if (!f) return;
        try {
          const b = await avatarFile(f, size);
          if (!v3() && b.size > 500 * 1024) throw new Error(old);
          pick.disabled = true; toast('Wird hochgeladen …');
          const r = await fetch(NETFILES + path, { method: 'PUT', body: b, headers: { 'Content-Type': b.type } });
          if (!r.ok) throw new Error(r.status === 413 ? (v3() ? 'Die Datei ist zu groß (höchstens 10 MB).' : old) : r.status === 404 ? 'Das kann der Server noch nicht. Er braucht die neue Fassung.' : r.status === 429 ? 'Zu viele Versuche. Bitte in ein paar Minuten noch einmal.' : r.status >= 500 ? 'Der Server hat nicht geantwortet. Bitte noch einmal versuchen.' : 'Das Bild wurde nicht angenommen.');
          toast('Gespeichert.'); close(); setTimeout(profileDialog, 500);
        } catch (e) { toast(e.message || 'Das Bild ließ sich nicht lesen.'); }
        pick.disabled = false; file.value = '';
      };
      return mk('div', { className: 'srow' }, file, pick, has && mk('button', { className: 'btn', onclick: () => netTry(removePath, {}, () => { close(); setTimeout(profileDialog, 400); }) }, 'Entfernen'));
    };
    const emo = mk('button', { type: 'button', className: 'btn peEmo', title: 'Symbol vor dem Status', onclick: e => emojiPop(e.currentTarget, x => { d.emoji = x; emo.replaceChildren(SYMBOLS.node(x)); paint(); }) }, SYMBOLS.node(d.emoji || '🙂'));
    form.append(...[field('Profilbild', up('/avatar', 'Bild oder GIF wählen', null, '/v1/avatar/remove', !!me.av), v3() ? 'Auch animiert, bis 10 MB.' : 'Auch animiert. Dein Server nimmt in seiner jetzigen Fassung bis 500 KB an, mit Fassung 3 sind es 10 MB.'),
      v3() && field('Banner', up('/banner', 'Bild oder GIF wählen', [960, 340], '/v1/banner/remove', !!me.bn), 'Liegt oben in deiner Profilkarte. Auch animiert, bis 10 MB.'),
      field('Name', text('name', 24)), v3() && field('Pronomen', text('pron', 24, 'zum Beispiel er/ihm')),
      field('Status', mk('div', { className: 'peStatus' }, v3() ? emo : null, text('status', 80, 'Zum Beispiel: heute ab 20 Uhr da'))), field('Über mich', text('about', 200, 'Ein Satz über dich')),
      field('Farbe deines Namens', swatch('color')), v3() && field('Zweite Farbe', swatch('c2'), 'Mit zweiter Farbe wird dein Name ein Verlauf und die Karte zweifarbig.'),
      v3() && field('Rahmen um dein Profilbild', tiles('deco', DECOS, 'tDeco')), v3() && field('Effekt auf deiner Karte', tiles('effect', EFFECTS, 'tFx')),
      v3() && toggle('Zuletzt gespielt teilen', soc().shareRecent !== false, x => { saveSoc({ shareRecent: x }); say('netShare', { on: x }); }, 'Freunde sehen in deiner Karte deine letzten Spiele. Was du gerade spielst, sehen sie immer.'),
      mk('p', { className: 'hint', textContent: 'Dein Profil sehen alle Mitglieder. Es liegt unverschlüsselt auf deinem Server, anders als Nachrichten und Bilder im Chat.' }),
      mk('div', { className: 'actions' }, mk('button', { className: 'btn', onclick: close }, 'Abbrechen'), mk('button', { className: 'btn primary', data: { key: 'fr:psave' }, onclick: async () => {
        try { if ((d.name || '').trim() !== me.name) { await netCall('/v1/me', { name: d.name }); say('netState'); } await netCall('/v1/profile', { status: d.status || '', about: d.about || '', color: d.color || '', c2: d.c2 || '', deco: d.deco || '', effect: d.effect || '', emoji: d.emoji || '', pron: d.pron || '' }); close(); } catch (e) { toast(e.message); }
      } }, 'Speichern'))].filter(Boolean));
    body.append(mk('div', { className: 'peGrid' }, form, preview));
    paint();
  }, { cls: 'profile big' });
}

// ---- Rollen und Rechte ----
function rolesDialog() {
  modal('Rollen und Rechte', (body, close) => {
    const draw = () => {
      const kids = [mk('p', { className: 'hint', textContent: 'Als Besitzer darfst du alles. Mit Rollen gibst du einzelne Rechte weiter; die Farbe einer Rolle färbt den Namen, wenn das Mitglied keine eigene gewählt hat.' })];
      for (const r of net.roles) {
        const name = mk('input', { className: 'text', maxLength: 24, value: r.name }), perms = Object.assign({}, r.perms);
        let color = r.color;
        const sw = mk('div', { className: 'swatches small' }, SWATCHES.slice(1).map(c => { const b = mk('button', { type: 'button', className: c === color ? 'on' : '', style: `background:${c}`, onclick: () => { color = c; for (const x of sw.children) x.classList.toggle('on', x === b); } }); return b; }));
        const who = mk('div', { className: 'pick' }, net.members.filter(m => m.role !== 'owner').map(m => { const has = () => (member(m.id).roles || []).includes(r.id); const b = mk('button', { type: 'button', className: has() ? 'on' : '', onclick: () => { const cur = member(m.id).roles || []; netTry('/v1/members/roles', { userId: m.id, roles: has() ? cur.filter(x => x !== r.id) : cur.concat(r.id) }, () => b.classList.toggle('on')); } }, avatar(m.id, 'xs'), mk('span', { textContent: m.name }), ico('check')); return b; }));
        kids.push(mk('section', { className: 'roleBox' }, mk('div', { className: 'roleHead' }, mk('i', { style: `background:${r.color || 'var(--dim)'}` }), name, mk('button', { className: 'icon', title: 'Rolle löschen', onclick: async () => { if (await ask({ title: `Rolle „${r.name}“ löschen?`, text: 'Alle verlieren damit die Rechte dieser Rolle.', ok: 'Löschen', danger: true })) netTry('/v1/roles/remove', { id: r.id }); } }, ico('trash'))),
          sw, PERMS.map(([k, t, h]) => toggle(t, !!perms[k], x => { perms[k] = x; }, h)), field('Wer hat diese Rolle', who.childElementCount ? who : mk('small', { textContent: 'Noch keine weiteren Mitglieder.' })),
          mk('div', { className: 'actions' }, mk('button', { className: 'btn primary', onclick: () => netTry('/v1/roles/save', { id: r.id, name: name.value, color, perms }, () => toast('Rolle gespeichert.')) }, 'Rolle speichern'))));
      }
      kids.push(mk('button', { className: 'btn', data: { key: 'fr:newrole' }, onclick: async () => { const n = await ask({ title: 'Neue Rolle', input: 'Name, zum Beispiel Moderator', ok: 'Anlegen' }); if (n) netTry('/v1/roles/save', { name: n, color: '#82aaff', perms: {} }); } }, ico('plus'), 'Neue Rolle'));
      body.replaceChildren(...kids);
    };
    draw(); social.onRoles = draw;
  }, { cls: 'wide', onClose: () => { social.onRoles = null; } });
}

// ---- Freunde ueberall im Game Hub ----
function paintDock() {
  let dock = document.getElementById('friendDock');
  if (!dock) { dock = mk('button', { id: 'friendDock', title: 'Freunde', data: { nav: '' }, onclick: () => go('friends') }); document.getElementById('clock').before(dock); }
  const on = netOnline() ? friends().filter(m => m.online) : [];
  dock.hidden = !net.state.configured || !net.me;
  dock.classList.toggle('none', !on.length);
  dock.replaceChildren(...(on.length ? [mk('span', { className: 'stack' }, on.slice(0, 4).map(m => avatar(m.id, 'xs'))), mk('b', { textContent: on.length }), mk('small', { textContent: on.some(m => m.game) ? 'spielen' : 'online' })] : [ico('users'), mk('small', { textContent: 'Freunde' })]));
}
function friendCard(m) {
  const g = m.game && shown().find(x => sameGame(gname(x), m.game) || sameGame(x.name, m.game)), room = voiceRoomOf(m.id);
  return mk('div', { className: 'fcard' + (m.game ? ' play' : ''), style: `--p1:${m.color || `hsl(${hueOf(m.id)} 55% 42%)`}` },
    g && (ghero(g) || gart(g)) ? mk('img', { className: 'fbg', src: ghero(g) || gart(g), alt: '' }) : null,
    mk('div', { className: 'ftop' }, mk('span', { className: 'av' }, avatar(m.id), mk('i', { className: 'st ' + statusOf(m) })), mk('div', { className: 'ftx' }, mk('b', { textContent: m.name, style: nameStyle(m.id), data: { user: m.id } }),
      mk('span', { className: m.game ? 'play' : '' }, m.game ? `Spielt ${m.game}` : room ? `Im Sprachraum ${room.name}` : [m.emoji ? SYMBOLS.node(m.emoji) : null, ...SYMBOLS.rich(m.status || 'Online')]), m.game && m.since ? mk('small', { textContent: sinceText(m.since) }) : null)),
    mk('div', { className: 'fact' }, g && mk('button', { className: 'btn primary', onclick: () => launch(g) }, ico('play'), 'Auch spielen'),
      room && mk('button', { className: 'btn', onclick: () => { go('friends'); joinVoice(room.id); } }, ico('mic'), 'Dazukommen'), mk('button', { className: 'btn', onclick: () => go('friends') }, ico('send'), 'Schreiben')));
}
function friendsShelf() {
  if (!netOnline() || !net.me) return null;
  const on = friends().filter(m => m.online).sort((a, b) => !!b.game - !!a.game);
  if (!on.length) return null;
  return shelf('Freunde', on.some(m => m.game) ? `${on.filter(m => m.game).length} spielen gerade` : `${on.length} online`, mk('div', { className: 'fcards' }, on.slice(0, 8).map(friendCard)), mk('button', { textContent: 'Zu den Freunden', onclick: () => go('friends') }));
}
const friendsPlaying = g => netOnline() && net.me ? friends().filter(m => m.online && m.game && (sameGame(gname(g), m.game) || sameGame(g.name, m.game))) : [];
const friendsKnowing = g => netOnline() && net.me ? friends().filter(m => !friendsPlaying(g).includes(m) && (m.recent || []).some(x => sameGame(gname(g), x.name) || sameGame(g.name, x.name))) : [];

PAGES.home = (orig => main => { orig(main); const s = friendsShelf(), hero = main.querySelector('.hero'); if (s && hero) hero.after(s); })(PAGES.home);
tile = (orig => function (g, ctx) {
  const t = orig(g, ctx), fr = friendsPlaying(g), c = fr.length && t.querySelector('.cover');
  if (c) c.append(mk('span', { className: 'fplay', title: fr.map(m => m.name).join(', ') + (fr.length === 1 ? ' spielt das gerade' : ' spielen das gerade') }, fr.slice(0, 3).map(m => avatar(m.id, 'xs'))));
  return t;
})(tile);
renderDetail = (orig => function () {
  orig();
  const box = document.getElementById('detail'), g = selId && byId(selId); if (!g || box.hidden) return;
  const now = friendsPlaying(g), was = friendsKnowing(g); if (!now.length && !was.length) return;
  const line = (m, text) => mk('div', { className: 'dFriend' }, avatar(m.id), mk('div', null, mk('b', { textContent: m.name, style: nameStyle(m.id), data: { user: m.id } }), mk('span', { textContent: text })));
  (box.querySelector('.dbody') || box).append(mk('section', { className: 'dFriends' }, mk('h4', { textContent: 'Freunde' }), now.map(m => line(m, m.since ? `spielt gerade, ${sinceText(m.since)}` : 'spielt gerade')), was.map(m => line(m, 'hat das zuletzt gespielt'))));
})(renderDetail);
renderNav = (orig => function () { orig(); paintDock(); })(renderNav);

// Meldung, wenn ein Freund online kommt oder ein Spiel startet
onNet = (orig => function (m) {
  const before = m.t === 'members' && net.me ? new Map(net.members.map(x => [x.id, x])) : null, rolesBefore = JSON.stringify(net.roles);
  if (m.t === 'roles') net.roles = m.d || [];
  if (m.t === 'hello') net.roles = m.d.roles || [];
  orig(m);
  if (m.t === 'roles' || (m.t === 'hello' && JSON.stringify(net.roles) !== rolesBefore)) { if (social.onRoles) social.onRoles(); if (social.root) { paintMembers(); paintRooms(); paintRail(); } }
  if (m.t === 'members' && social.onRoles) social.onRoles();
  if (before && before.size && soc().notify !== false) for (const x of net.members) {
    const old = before.get(x.id); if (!old || x.id === net.me.id) continue;
    if (x.game && x.game !== old.game) notify({ user: x.id, title: `${x.name} spielt jetzt`, text: x.game });
    else if (x.online && !old.online) notify({ user: x.id, title: `${x.name} ist online`, text: x.status || 'Gerade gekommen' });
  }
  if (m.t === 'members' || m.t === 'hello' || m.t === 'state' || m.t === 'voice') { paintDock(); if (['home', 'library'].includes(view.page) && m.t !== 'state') refresh(); }
})(onNet);
