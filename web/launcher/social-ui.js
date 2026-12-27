'use strict';
// Freunde: Aufbau und Darstellung. Leiste ganz links, Raumliste, Chat mit Sprachbuehne, Mitglieder.
// Daten, Verschluesselung und Dialoge stehen in friends.js; hier steht nur, wie es aussieht und sich bewegt.

social.videos = new Map();   // Bildschirm-Stroeme -> Videoelement (bleibt beim Neuzeichnen erhalten)
social.newFrom = Infinity;   // ab dieser Nachricht gilt "Neu"
social.fresh = 0;            // neue Nachrichten, waehrend man weiter oben liest
social.find = '';

const statusOf = m => !m || !m.online ? 'off' : m.game ? 'play' : 'on';
const statusText = m => m.game ? `Spielt ${m.game}` : m.status || (m.online ? 'Online' : 'Offline');
function avatarWrap(id, cls) { return mk('span', { className: 'av ' + (cls || '') }, avatar(id, cls), mk('i', { className: 'st ' + statusOf(member(id)) })); }

// Schwebende Karte neben einem Element (Profil eines Mitglieds)
function floatCard(anchor, cls, build, place) {
  document.querySelectorAll('.spop').forEach(p => p.remove());
  const p = mk('div', { className: 'spop ' + cls }), r = anchor.getBoundingClientRect();
  const close = () => { p.remove(); removeEventListener('mousedown', out, true); social.closePop = null; };
  const out = e => { if (!p.contains(e.target) && !anchor.contains(e.target)) close(); };
  build(p, close); document.body.append(p); social.closePop = close;   // Esc schliesst die Karte (siehe back in app.js)
  let x = place === 'below' ? r.right - p.offsetWidth : place === 'left' ? r.left - p.offsetWidth - 12 : r.right + 12;
  if (x < 8) x = place === 'below' ? 8 : r.right + 12;
  if (x + p.offsetWidth > innerWidth - 8) x = Math.max(8, r.left - p.offsetWidth - 12);
  p.style.left = x + 'px'; p.style.top = Math.max(8, Math.min(place === 'below' ? r.bottom + 10 : r.top - 24, innerHeight - p.offsetHeight - 8)) + 'px';
  addEventListener('mousedown', out, true);
}
function memberPop(id, anchor, place) {
  const m = member(id); if (!m) return;
  const self = id === net.me.id, lobby = myLobby(), near = Voice.st.room && inVoice(Voice.st.room).some(v => v.user === id) && !self, tint = m.color || `hsl(${hueOf(id)} 55% 42%)`;
  floatCard(anchor, 'pop', (p, close) => {
    const sec = (title, ...kids) => mk('div', { className: 'ppSec' }, mk('h6', { textContent: title }), ...kids);
    const vol = soc().voice.vol[id] == null ? 100 : soc().voice.vol[id];
    const slider = mk('input', { type: 'range', min: 0, max: 100, value: vol, oninput: () => Voice.setVolume(id, +slider.value), onchange: () => saveVoice({ vol: Object.assign({}, soc().voice.vol, { [id]: +slider.value }) }) });
    slider.addEventListener('keydown', e => e.stopPropagation());
    p.append(mk('div', { className: 'ppBanner', style: `background:linear-gradient(120deg, ${tint}, hsl(${(hueOf(id) + 70) % 360} 50% 26%))` }),
      mk('div', { className: 'ppHead' }, avatarWrap(id, 'xl'), m.role === 'owner' && mk('em', { className: 'badge', textContent: 'Besitzer' })),
      mk('div', { className: 'ppBody' }, mk('b', { className: 'ppName', textContent: m.name, style: `color:${nameColor(id)}` }), mk('span', { className: 'ppStatus' }, SYMBOLS.rich(m.status || (m.online ? 'Online' : 'Offline'))),
        m.about && sec('Über mich', mk('p', { textContent: m.about })),
        m.game && sec('Spielt gerade', mk('div', { className: 'ppGame' }, mk('span', null, ico('pad')), mk('b', { textContent: m.game }))),
        near && sec('Lautstärke für dich', slider),
        mk('div', { className: 'ppActs' },
          self && mk('button', { className: 'btn primary', onclick: () => { close(); profileDialog(); } }, ico('edit'), 'Profil bearbeiten'),
          !self && lobby && m.online && !lobby.members.includes(id) && mk('button', { className: 'btn primary', onclick: () => netTry('/v1/lobby/invite', { id: lobby.id, userId: id }, () => { toast(`${m.name} ist eingeladen.`); close(); }) }, ico('pad'), 'In die Lobby'),
          mk('button', { className: 'btn', title: 'Geräte, Sicherheitscodes' + (isOwner() && !self ? ', entfernen' : ''), onclick: () => { close(); memberCard(id); } }, ico('passkey'), 'Geräte'))));
  }, place);
}

// Meldung oben rechts, wenn woanders etwas ankommt
function notify(o) {
  let box = document.getElementById('sToasts');
  if (!box) { box = mk('div', { id: 'sToasts' }); document.body.append(box); }
  const card = mk('button', { className: 'sToast', onclick: () => { card.remove(); if (o.room) { go('friends'); openRoom(o.room); } } }, avatar(o.user), mk('span', { className: 'tx' }, mk('b', { textContent: o.title }), mk('span', { textContent: o.text })));
  box.append(card);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => { card.classList.add('out'); setTimeout(() => card.remove(), 320); }, 5200);
}

// ---- Aufbau ----
function buildSocial() {
  const root = mk('div', { id: 'social' },
    mk('nav', { id: 'sRail' }),
    mk('aside', { className: 'sRooms' }, mk('header', { id: 'sServer' }), mk('div', { id: 'sBanner' }), mk('nav', { id: 'sRoomList' }), mk('div', { id: 'sVoiceBar', hidden: true }), mk('div', { id: 'sMe' })),
    mk('section', { className: 'sChat' }, mk('header', { id: 'sChatHead' }), mk('div', { id: 'sStage', hidden: true }),
      mk('div', { className: 'sFeed' }, mk('div', { id: 'sMsgs' }), mk('button', { id: 'sJump', hidden: true })), mk('div', { id: 'sXfer', hidden: true }), mk('div', { id: 'sTyping' }), mk('div', { id: 'sComposer' })),
    mk('aside', { className: 'sSide' }, mk('div', { id: 'sMembers' }), mk('div', { id: 'sLobby' })));
  const msgs = root.querySelector('#sMsgs'), jump = root.querySelector('#sJump');
  msgs.addEventListener('scroll', () => {
    if (msgs.scrollTop < 80 && social.room) { const c = chatOf(social.room), h = msgs.scrollHeight; if (c.loaded && c.more && !c.loading) loadRoom(social.room, true).then(() => { paintMessages(true); msgs.scrollTop = msgs.scrollHeight - h + msgs.scrollTop; }); }
    paintJump();
  });
  jump.onclick = () => msgs.scrollTo({ top: msgs.scrollHeight, behavior: 'smooth' });
  const chat = root.querySelector('.sChat');
  chat.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); chat.classList.add('drop'); } });
  chat.addEventListener('dragleave', e => { if (!chat.contains(e.relatedTarget)) chat.classList.remove('drop'); });
  chat.addEventListener('drop', e => { e.preventDefault(); chat.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f && social.room) sendFile(f, '', true); });
  Voice.hooks.change = () => { paintVoiceBar(); paintStage(); paintRooms(); paintMe(); Jam.paint(); };
  Voice.hooks.level = paintTalking;
  root.classList.toggle('noSide', localStorage.getItem('gh-side') === '0');
  social.root = root;
  return root;
}
function paintAll() { paintRail(); paintServer(); paintBanner(); paintRooms(); paintHead(); paintStage(); paintMessages(); paintTyping(); paintComposer(); paintMembers(); paintLobby(); paintVoiceBar(); paintMe(); applyLook(); }

function paintRail() {
  const el = $s('sRail'); if (!el) return;
  const b = (icon, title, act, cls, badge) => mk('button', { className: 'rb ' + (cls || ''), title, data: { nav: '' }, onclick: act }, mk('i', { className: 'ind' }), mk('span', { className: 'rbIn' }, typeof icon === 'string' ? ico(icon) : icon), badge ? mk('em', { textContent: badge }) : null);
  const host = net.state.url || 'Server', letter = host.replace(/^(gamehub|www)\./, '').slice(0, 1).toUpperCase();
  el.replaceChildren(...[b(mk('b', { textContent: letter }), host, e => serverMenu(e.currentTarget), 'srv on'), mk('hr'),
    canDo('invite') && b('plus', 'Freund einladen', () => inviteFriend(), 'add'),
    isOwner() && net.version >= 3 && b('shield', 'Rollen und Rechte', () => rolesDialog()),
    b('lock', 'Privaten Raum anlegen', () => roomDialog(null, true)),
    b('pad', myLobby() ? 'Du bist in einer Lobby' : 'Lobby erstellen', () => myLobby() ? toast('Deine Lobby steht rechts unter den Mitgliedern.') : createLobby(), myLobby() ? 'live' : '', net.lobbies.length || ''),
    mk('span', { className: 'grow' }),
    b('passkey', 'Sicherheit und Geräte', () => securityDialog()), b('mic', 'Sprache und Mikrofon', () => voiceDialog()), b('image', 'Darstellung', () => lookDialog())].filter(Boolean));
}
function paintServer() {
  const el = $s('sServer'); if (!el) return;
  const on = netOnline(), n = net.members.filter(m => m.online).length;
  el.replaceChildren(mk('button', { className: 'srvBtn', title: 'Server-Menü', data: { nav: '', key: 'fr:menu' }, onclick: e => serverMenu(e.currentTarget) },
    mk('span', { className: 'tx' }, mk('b', { textContent: net.state.url || 'Server' }), mk('span', { className: on ? 'ok' : '' }, mk('i'), on ? `${n} online · verschlüsselt` : 'Verbindung wird wiederhergestellt …')), ico('chevron')));
}

// ---- Raumliste ----
function paintRooms() {
  const el = $s('sRoomList'); if (!el) return;
  const group = (title, list, add) => (list.length || add) && mk('div', { className: 'rGroup' }, mk('h6', null, title, add && mk('button', { className: 'icon', title: add.title, onclick: add.act }, ico('plus'))), list.map(roomRow));
  const pub = net.rooms.filter(r => !r.private);
  el.replaceChildren(...[group('Textkanäle', pub.filter(r => r.kind !== 'voice'), canDo('rooms') && { title: 'Raum anlegen', act: () => roomDialog(null, false) }),
    group('Sprachkanäle', pub.filter(r => r.kind === 'voice'), canDo('rooms') && { title: 'Sprachraum anlegen', act: () => roomDialog(null, false, 'voice') }),
    group('Privat', net.rooms.filter(r => r.private), { title: 'Privaten Raum anlegen', act: () => roomDialog(null, true) })].filter(Boolean));
  paintTalking(); paintRail();
}
function roomRow(r) {
  const v = inVoice(r.id), here = Voice.st.room === r.id, un = unread(r.id) && r.id !== social.room;
  const row = mk('button', { className: 'rRow' + (r.id === social.room ? ' on' : '') + (un ? ' unread' : ''), data: { nav: '', key: 'fr:r:' + r.id }, onclick: () => openRoom(r.id),
    ondblclick: () => { if (r.kind === 'voice' && !here) joinVoice(r.id); }, oncontextmenu: e => { e.preventDefault(); roomMenu(r, e.clientX, e.clientY); } },
    mk('i', { className: 'ind' }), roomIcon(r), mk('span', { className: 'rName', textContent: r.name }),
    r.kind === 'voice' && v.length ? mk('em', { className: 'cnt', textContent: v.length }) : null,
    canEdit(r) ? mk('span', { className: 'rGear', title: 'Raum bearbeiten', onclick: e => { e.stopPropagation(); roomDialog(r, r.private); } }, ico('gear')) : null);
  if (!v.length) return row;
  return mk('div', { className: 'rVoice' + (here ? ' here' : '') }, row, mk('div', { className: 'rPeople' }, v.map(p => mk('button', { className: 'rPerson', data: { talk: p.user }, onclick: e => memberPop(p.user, e.currentTarget, 'right') },
    avatar(p.user, 'xs'), mk('span', { textContent: memberName(p.user) }), p.screen && mk('em', { className: 'live', textContent: 'LIVE' }), p.jam && ico('note'), p.deaf ? ico('headoff') : p.muted && ico('micoff')))));
}

// ---- Kopf, Suche, Nachrichten ----
async function openRoom(id, again) {
  if (!roomOf(id)) return;
  const changed = social.room !== id;
  if (changed || !again) { const r = reads(); social.newFrom = unread(id) && r[id] ? r[id] : Infinity; social.fresh = 0; }
  if (changed) social.find = '';
  social.room = id; localStorage.setItem('gh-room', id);
  if (!again) {
    paintRooms(); paintHead(); paintComposer(); paintTyping(); paintStage();
    const feed = social.root && social.root.querySelector('.sFeed');
    if (feed && changed) { feed.classList.remove('swap'); void feed.offsetWidth; feed.classList.add('swap'); }
  }
  const c = chatOf(id);
  if (!c.loaded) { paintMessages(); if (!E2E.ready(id)) await E2E.syncRoom(id).catch(() => {}); await loadRoom(id); }
  if (social.room !== id) return;
  markRead(id); paintMessages(); paintRooms(); paintHead(); paintComposer(); renderNav();
}
function toggleSide() { const off = social.root.classList.toggle('noSide'); localStorage.setItem('gh-side', off ? '0' : '1'); paintHead(); }
function applyFind() {
  const q = social.find.trim().toLowerCase(), box = $s('sMsgs'); if (!box) return;
  for (const n of box.querySelectorAll('.m')) { const t = n.querySelector('.mText'), hit = !!q && !!t && t.textContent.toLowerCase().includes(q); n.classList.toggle('dimmed', !!q && !hit); n.classList.toggle('hit', hit); }
}
function paintHead() {
  const el = $s('sChatHead'), r = roomOf(social.room); if (!el) return;
  if (!r) { el.replaceChildren(); el.dataset.k = ''; return; }
  const side = !social.root.classList.contains('noSide'), ready = E2E.ready(r.id), k = [r.id, r.name, r.topic, r.icon, ready, side].join('|');
  if (el.dataset.k === k) return;   // das Suchfeld nicht unter den Fingern austauschen
  el.dataset.k = k;
  const find = mk('input', { placeholder: 'Im Raum suchen', value: social.find, spellcheck: false, oninput: () => { social.find = find.value; applyFind(); } });
  el.replaceChildren(...[roomIcon(r), mk('div', { className: 'tx' }, mk('b', { textContent: r.name }), r.topic && mk('span', { textContent: r.topic })),
    mk('button', { className: 'chip sec' + (ready ? '' : ' wait'), title: 'Nachrichten, Bilder, Sprache und Bildschirm sind Ende-zu-Ende verschlüsselt. Der Server sieht nur Chiffrat.', onclick: () => securityDialog() }, ico('lock'), ready ? 'Ende-zu-Ende verschlüsselt' : 'Schlüssel fehlt noch'),
    mk('label', { className: 'find' }, ico('search'), find),
    mk('button', { className: 'icon' + (side ? ' on' : ''), title: side ? 'Mitglieder ausblenden' : 'Mitglieder einblenden', onclick: toggleSide }, ico('users')),
    mk('button', { className: 'icon', title: 'Raum-Menü', onclick: e => { const b = e.currentTarget.getBoundingClientRect(); roomMenu(r, b.right - 280, b.bottom + 6); } }, ico('dots'))].filter(Boolean));
}
function paintJump() {
  const el = $s('sJump'), box = $s('sMsgs'); if (!el || !box) return;
  const away = box.scrollHeight - box.scrollTop - box.clientHeight;
  if (away < 140) social.fresh = 0;
  el.hidden = away < 420 && !social.fresh;
  el.className = social.fresh ? 'new' : '';
  el.replaceChildren(ico('down'), social.fresh ? (social.fresh === 1 ? '1 neue Nachricht' : `${social.fresh} neue Nachrichten`) : 'Zum Ende');
}
function paintMessages(keep) {
  const el = $s('sMsgs'); if (!el) return;
  const c = chats.get(social.room), r = roomOf(social.room), top = el.scrollTop, bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  if (!r) { el.replaceChildren(mk('div', { className: 'mEmpty' }, mk('b', { textContent: 'Kein Raum gewählt' }))); return; }
  if (!c || !c.loaded) { el.replaceChildren(...Array.from({ length: 7 }, (_, i) => mk('div', { className: 'mSkel', style: `--w:${38 + (i * 37) % 46}%;--d:${i * 70}ms` }, mk('i'), mk('span', null, mk('b'), mk('em'))))); return; }
  const list = c.list.filter(v => v.t !== 'react'), reacts = reactsOf(c.list), out = [];
  if (!c.more) out.push(mk('div', { className: 'mStart' }, mk('b', { textContent: `Willkommen in ${r.name}` }),
    mk('span', { textContent: r.private ? 'Das ist der Anfang dieses privaten Raums. Nur seine Mitglieder können hier lesen.' : 'Das ist der Anfang dieses Raums. Alles hier ist Ende-zu-Ende verschlüsselt.' })));
  let prev = null, marked = false;
  for (const v of list) {
    if (!prev || new Date(prev.at).toDateString() !== new Date(v.at).toDateString()) { out.push(mk('div', { className: 'mDay' }, mk('span', { textContent: dayOf(v.at) }))); prev = null; }
    if (!marked && v.id > social.newFrom && v.from !== net.me.id) { out.push(mk('div', { className: 'mNew' }, mk('span', { textContent: 'Neu' }))); marked = true; prev = null; }
    out.push(msgNode(v, prev, reacts.get(v.id))); prev = v;
  }
  el.replaceChildren(...out);
  el.scrollTop = keep && !bottom ? top : el.scrollHeight;
  applyFind(); paintJump();
}
function appendMessage(v) {
  const el = $s('sMsgs'), c = chats.get(social.room); if (!el || !c) return;
  const list = c.list.filter(x => x.t !== 'react'), prev = list[list.length - 2], bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140, mine = v.from === net.me.id;
  if (el.querySelector('.mEmpty, .mSkel') || !prev || new Date(prev.at).toDateString() !== new Date(v.at).toDateString()) return paintMessages();
  el.append(msgNode(v, prev));
  if (bottom || mine) el.scrollTop = el.scrollHeight; else social.fresh++;
  applyFind(); paintJump();
}

// ---- Eingabe ----
function paintComposer() {
  const el = $s('sComposer'), r = roomOf(social.room); if (!el) return;
  paintXfers();   // laufende Uebertragungen stehen ueber dem Eingabefeld, auch nach einem Wechsel der Seite
  if (!r) { el.replaceChildren(); delete el.dataset.room; return; }
  const state = String(E2E.ready(r.id)) + '|' + net.waiting;
  if (el.dataset.room === r.id && el.dataset.ready === state) return;   // Getipptes nicht verlieren
  el.dataset.room = r.id; el.dataset.ready = state; el.classList.remove('has');
  if (!E2E.ready(r.id)) { el.replaceChildren(mk('div', { className: 'cWait' }, ico('lock'), net.waiting ? 'Dieses Gerät muss erst auf deinem anderen PC bestätigt werden.' : 'Dieses Gerät hat den Schlüssel dieses Raums noch nicht. Er kommt automatisch, sobald ein anderes Mitglied online ist.')); return; }
  const ta = mk('textarea', { rows: 1, maxLength: 4000, placeholder: `Nachricht an ${r.private || r.icon ? '' : '#'}${r.name}`, data: { key: 'fr:chat' } }), file = mk('input', { type: 'file', hidden: true });
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; el.classList.toggle('has', !!ta.value.trim()); };
  const send = async () => { const t = ta.value.trim(); if (!t) return; ta.value = ''; grow(); el.classList.add('sent'); setTimeout(() => el.classList.remove('sent'), 420); if (!await sendMessage(r.id, { t: 'text', text: t })) { ta.value = t; grow(); } };
  ta.addEventListener('keydown', e => { if (e.code !== 'Escape') e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  ta.addEventListener('input', () => { grow(); if (Date.now() - typedAt > 4000 && ta.value) { typedAt = Date.now(); netCall('/v1/room/typing', { room: r.id }).catch(() => {}); } });
  ta.addEventListener('paste', e => { const f = e.clipboardData.files[0]; if (f) { e.preventDefault(); const t = ta.value.trim(); ta.value = ''; grow(); sendFile(f, t, true); } });
  // Der Text geht mit der Datei hinaus und verschwindet gleich aus dem Feld: Ein grosser Upload dauert, waehrenddessen wird weitergeschrieben
  file.onchange = () => { const f = file.files[0]; file.value = ''; if (f) { const t = ta.value.trim(); ta.value = ''; grow(); sendFile(f, t); } };
  el.replaceChildren(file, mk('button', { className: 'plus', title: net.files ? `Datei, Bild oder Video senden (bis ${fmtBytes(net.files.max)})` : 'Bild, GIF oder Video senden', data: { nav: '', key: 'fr:att' }, onclick: () => file.click() }, ico('plus')), ta,
    mk('button', { className: 'icon', title: 'Deine GIFs', onclick: e => gifPop(e.currentTarget) }, mk('b', { className: 'gifT', textContent: 'GIF' })),
    mk('button', { className: 'icon', title: 'Symbole', onclick: e => emojiPop(e.currentTarget, x => { ta.setRangeText(x, ta.selectionStart, ta.selectionEnd, 'end'); ta.focus(); grow(); }) }, ico('smile')),
    mk('button', { className: 'send', title: 'Senden', data: { nav: '', key: 'fr:send' }, onclick: send }, ico('send')));
}

// ---- Mitglieder ----
function paintMembers() {
  const el = $s('sMembers'); if (!el) return;
  const voiceOf = id => Object.keys(net.voice).some(r => inVoice(r).some(v => v.user === id));
  const row = (m, i) => mk('button', { className: 'mem' + (m.online ? '' : ' off'), style: `--i:${i}`, data: { nav: '', key: 'fr:m:' + m.id }, onclick: e => memberPop(m.id, e.currentTarget, 'left') }, avatarWrap(m.id),
    mk('span', { className: 'tx' }, mk('b', { style: m.online ? nameStyle(m.id) : '' }, m.name), mk('span', { className: m.game ? 'play' : '' }, m.game && ico('pad'), !m.game && m.emoji ? SYMBOLS.node(m.emoji) : null, SYMBOLS.rich(statusText(m)))),
    voiceOf(m.id) && mk('span', { className: 'inVoice', title: 'Im Sprachraum' }, ico('sound')));
  const own = net.members.filter(m => m.online && m.role === 'owner'), on = net.members.filter(m => m.online && m.role !== 'owner'), off = net.members.filter(m => !m.online), out = [];
  let i = 0;
  for (const [title, list] of [['Besitzer', own], ['Online', on], ['Offline', off]]) if (list.length) out.push(mk('h6', { textContent: `${title} · ${list.length}` }), ...list.map(m => row(m, i++)));
  el.replaceChildren(...out);
  paintServer();
}

// ---- Sprachbuehne: wer im Raum ist, geteilte Bildschirme, Knoepfe ----
function paintStage() {
  const el = $s('sStage'), r = roomOf(social.room), chat = social.root && social.root.querySelector('.sChat'); if (!el) return;
  const voiceRoom = !!r && r.kind === 'voice';
  if (chat) chat.classList.toggle('voice', voiceRoom);
  if (!voiceRoom) { el.hidden = true; if (social.stageKey) { el.replaceChildren(); social.stageKey = ''; } return; }
  const v = Voice.st, list = inVoice(r.id), here = v.room === r.id, screens = [];
  if (here) { if (v.screen) screens.push({ id: net.me.id, stream: v.screen, self: true }); for (const p of v.peers.values()) if (p.video && list.some(x => x.user === p.id && x.screen)) screens.push({ id: p.id, stream: p.video }); }
  const stateOf = id => { const p = v.peers.get(id); return here && p && id !== net.me.id ? p.state : ''; };
  const camOf = id => !here ? null : id === net.me.id ? v.cam : (v.peers.get(id) || {}).cam || null, mirror = soc().voice.mirror !== false;
  // Hervorgehoben wird ein Kamerabild nur, solange niemand den Bildschirm teilt und die Kamera noch laeuft
  const spot = !screens.length && social.spot && list.some(x => x.user === social.spot) && camOf(social.spot) ? social.spot : '';
  const key = [r.id, here, v.muted, v.deaf, !!v.screen, !!v.jam, mirror, spot, list.map(x => x.user + +x.muted + +x.deaf + +x.screen + +!!x.jam + stateOf(x.user) + (camOf(x.user) ? camOf(x.user).id : '')).join(), screens.map(t => t.id + t.stream.id).join()].join('|');
  if (key === social.stageKey) return;
  social.stageKey = key; el.hidden = false;
  const tiles = [], used = new Set();
  const videoOf = stream => { let vid = social.videos.get(stream.id); if (!vid) { vid = mk('video', { autoplay: true, muted: true, playsInline: true }); vid.srcObject = stream; social.videos.set(stream.id, vid); } used.add(stream.id); vid.play().catch(() => {}); return vid; };
  for (const t of screens) {
    const vid = videoOf(t.stream);
    const box = mk('div', { className: 'tile screen' }, vid, mk('span', { className: 'tag' }, mk('em', { className: 'live', textContent: 'LIVE' }), t.self ? 'Dein Bildschirm' : memberName(t.id)),
      mk('button', { className: 'icon', title: 'Groß anzeigen', onclick: () => document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen().catch(() => {}) }, ico('full')));
    tiles.push(box);
  }
  for (const x of list) {
    const m = member(x.user) || {}, st = stateOf(x.user), cam = camOf(x.user), self = x.user === net.me.id;
    if (cam) {
      const box = mk('div', { className: 'tile person cam' + (self && mirror ? ' mirror' : '') + (spot === x.user ? ' spot' : '') + (st === 'failed' ? ' bad' : ''), data: { talk: x.user } }, videoOf(cam), mk('span', { className: 'shade' }),
        mk('span', { className: 'tag' }, ico(x.deaf ? 'headoff' : x.muted ? 'micoff' : 'mic'), self ? 'Du' : memberName(x.user), x.jam && ico('note')),
        st && st !== 'connected' ? mk('span', { className: 'conn', textContent: st === 'failed' ? 'keine Verbindung' : 'verbindet …' }) : null,
        mk('span', { className: 'tBtns' },
          !screens.length && list.length > 1 ? mk('button', { className: 'icon' + (spot === x.user ? ' on' : ''), title: spot === x.user ? 'Wieder gleich groß' : 'Hervorheben', onclick: () => { social.spot = spot === x.user ? '' : x.user; paintStage(); } }, ico('pin')) : null,
          mk('button', { className: 'icon', title: 'Groß anzeigen', onclick: () => document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen().catch(() => {}) }, ico('full'))));
      tiles.push(box); continue;
    }
    tiles.push(mk('div', { className: 'tile person' + (st === 'failed' ? ' bad' : ''), data: { talk: x.user }, style: `--tc:${m.color || `hsl(${hueOf(x.user)} 55% 42%)`}` }, mk('span', { className: 'glow' }), avatar(x.user, 'xl'),
      mk('span', { className: 'tag' }, ico(x.deaf ? 'headoff' : x.muted ? 'micoff' : 'mic'), memberName(x.user), x.jam && ico('note')), st && st !== 'connected' ? mk('span', { className: 'conn', textContent: st === 'failed' ? 'keine Verbindung' : 'verbindet …' }) : null));
  }
  for (const id of [...social.videos.keys()]) if (!used.has(id)) social.videos.delete(id);
  const grid = tiles.length ? mk('div', { className: 'vGrid n' + Math.min(tiles.length, 9) + (screens.length || spot ? ' hasScreen' : '') }, tiles)
    : mk('div', { className: 'vEmpty' }, mk('b', { textContent: 'Noch niemand im Sprachraum' }), mk('span', { textContent: 'Tritt bei, dann sehen die anderen, dass du da bist.' }));
  const b = (icon, title, on, act, cls) => mk('button', { className: 'cb' + (on ? ' on' : '') + (cls ? ' ' + cls : ''), title, onclick: act }, ico(icon));
  const bar = mk('div', { className: 'vCall' }, here ? [b(v.muted || v.deaf ? 'micoff' : 'mic', v.muted ? 'Mikrofon einschalten' : 'Mikrofon stumm (Strg + Alt + M)', v.muted || v.deaf, toggleMute), b(v.deaf ? 'headoff' : 'head', v.deaf ? 'Wieder zuhören' : 'Taub schalten', v.deaf, () => Voice.setDeaf(!v.deaf)),
    b(v.cam ? 'video' : 'videooff', v.cam ? 'Kamera ausschalten' : 'Kamera einschalten', !!v.cam, toggleCam, 'good'),
    b('screen', v.screen ? 'Bildschirm nicht mehr teilen' : 'Bildschirm teilen', !!v.screen, () => v.screen ? Voice.stopScreen() : Voice.startScreen().catch(e => toast(e.message)), 'good'), b('note', v.jam ? 'Musik-Jam verwalten' : 'Musik-Jam: gemeinsam Musik hören', !!v.jam, e => Jam.menu(e.currentTarget), 'good'), b('gear', 'Sprache und Mikrofon', false, () => voiceDialog()), b('hang', 'Sprache verlassen', false, () => { Jam.stop(); Voice.leave(); beep('leave'); }, 'hang')]
    : mk('button', { className: 'btn primary big', data: { nav: '', key: 'fr:voice' }, onclick: () => joinVoice(r.id) }, ico('mic'), list.length ? `Beitreten (${list.length})` : 'Sprache beitreten'));
  el.replaceChildren(grid, Jam.panel(), bar);
  Jam.paint(); paintTalking();
}

// ---- eigene Karte unten links ----
function paintMe() {
  const el = $s('sMe'), m = net.me && member(net.me.id); if (!el || !m) return;
  const v = Voice.st, inRoom = !!v.room;
  el.replaceChildren(mk('button', { className: 'meBtn', title: 'Profil bearbeiten', data: { nav: '', key: 'fr:me' }, onclick: () => profileDialog() }, avatarWrap(m.id), mk('span', { className: 'tx' }, mk('b', { textContent: m.name, style: nameStyle(m.id) }), mk('span', null, SYMBOLS.rich(m.status || (net.synced ? `Abgeglichen ${timeOf(net.synced)}` : 'Online'))))),
    mk('button', { className: 'icon' + (inRoom && (v.muted || v.deaf) ? ' red' : ''), disabled: !inRoom, title: inRoom ? (v.muted ? 'Mikrofon einschalten' : 'Mikrofon stumm') : 'Mikrofon: erst im Sprachraum', onclick: toggleMute }, ico(inRoom && (v.muted || v.deaf) ? 'micoff' : 'mic')),
    mk('button', { className: 'icon' + (inRoom && v.deaf ? ' red' : ''), disabled: !inRoom, title: inRoom ? (v.deaf ? 'Wieder zuhören' : 'Taub schalten') : 'Kopfhörer: erst im Sprachraum', onclick: () => Voice.setDeaf(!v.deaf) }, ico(inRoom && v.deaf ? 'headoff' : 'head')),
    mk('button', { className: 'icon', title: 'Einstellungen', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); openMenu([{ icon: 'edit', text: 'Profil bearbeiten …', act: () => profileDialog() }, { icon: 'image', text: 'Darstellung …', act: () => lookDialog() }, { icon: 'mic', text: 'Sprache und Mikrofon …', act: () => voiceDialog() }, { icon: 'passkey', text: 'Sicherheit und Geräte …', act: () => securityDialog() }], r.left - 60, r.top - 220); } }, ico('gear')));
}

