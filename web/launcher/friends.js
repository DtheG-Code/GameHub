'use strict';
// Freunde: Raeume mit verschluesseltem Chat, Sprache und Bildschirm, Mitglieder, Lobbys, Profil und Darstellung.
// Die Verbindung zum Server macht das Programm; Verschluesselung siehe social-crypto.js, Sprache social-voice.js.
const net = { state: { configured: false, status: 'aus' }, me: null, members: [], lobbies: [], rooms: [], voice: {}, roles: [], version: 0, synced: 0, joinError: '', busy: false, pendingOwn: [], waiting: '' };
const netWait = new Map();
let netTag = 0;
function netCall(path, body) { return new Promise((res, rej) => { const tag = 't' + (++netTag); netWait.set(tag, { res, rej }); say('netCall', { path, body: body || {}, tag }); }); }
const netTry = (path, body, done) => netCall(path, body).then(r => done && done(r), e => toast(e.message));
const netOnline = () => net.state.status === 'verbunden';
const NETFILES = 'https://net.example';

const SOCIAL_DEFAULT = { bg: 'aurora', dim: 35, accent: '', compact: false, sounds: true, voice: { input: '', output: '', ec: true, ns: true, agc: true, gateOn: false, gate: .02, vol: {} } };
const soc = () => { const s = S.social || {}; return Object.assign({}, SOCIAL_DEFAULT, s, { voice: Object.assign({}, SOCIAL_DEFAULT.voice, s.voice) }); };
const saveSoc = patch => save({ social: Object.assign(soc(), patch) });
const saveVoice = patch => saveSoc({ voice: Object.assign(soc().voice, patch) });

const member = id => net.members.find(m => m.id === id);
const memberName = id => (member(id) || {}).name || 'Ehemaliges Mitglied';
const roomOf = id => net.rooms.find(r => r.id === id);
const isOwner = () => !!net.me && net.me.role === 'owner';
// Rechte: der Besitzer darf alles, sonst zaehlen die Rollen des Mitglieds
const canDo = p => isOwner() || (!!net.me && ((member(net.me.id) || {}).roles || []).some(id => ((net.roles.find(r => r.id === id) || {}).perms || {})[p]));
const canEdit = r => canDo('rooms') || r.by === net.me.id;
const myLobby = () => net.me && net.lobbies.find(l => l.members.includes(net.me.id));
const inVoice = id => (net.voice[id] || []);
const timeOf = at => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
function dayOf(at) {
  const d = new Date(at), t = new Date(), same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, t)) return 'Heute';
  t.setDate(t.getDate() - 1);
  return same(d, t) ? 'Gestern' : d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
const EMOJI = '😀 😁 😂 🤣 😊 😉 😍 😘 😎 🤔 😐 😴 😮 😢 😭 😡 🥳 🤯 😇 🙃 😅 🤝 👍 👎 👏 🙌 🙏 💪 👀 🔥 ✨ 🎉 💯 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 ⭐ ⚡ ☕ 🍕 🍺 🎮 🕹️ 🏆 🎯 🎧 🎤 🎬 📸 🚀 🚗 💀 👻 🤖 🐱 🐶 🦊 🌙 ☀️ 🌈 ✅ ❌ ❓ ❗ 💤 🫡 🫠'.split(' ');
const QUICK = ['👍', '❤️', '😂', '🔥', '😮', '😢'];

// ---- kurze Toene ----
let beepCtx = null;
function beep(kind) {
  if (!soc().sounds) return;
  try {
    beepCtx = beepCtx || new AudioContext();
    const f = { msg: [880], join: [520, 780], leave: [640, 420], mute: [360], unmute: [600] }[kind] || [600], t0 = beepCtx.currentTime;
    f.forEach((hz, i) => { const o = beepCtx.createOscillator(), g = beepCtx.createGain(); o.type = 'sine'; o.frequency.value = hz; g.gain.setValueAtTime(0, t0 + i * .09); g.gain.linearRampToValueAtTime(.07, t0 + i * .09 + .012); g.gain.exponentialRampToValueAtTime(.0001, t0 + i * .09 + .16); o.connect(g).connect(beepCtx.destination); o.start(t0 + i * .09); o.stop(t0 + i * .09 + .18); });
  } catch (e) { }
}

// ---- Stand der Raeume auf diesem PC ----
const chats = new Map();      // Raum -> { list, more, loaded, loading }
const typing = new Map();     // Raum -> Map(Mitglied -> Ablauf)
const lastSeen = new Map();   // Raum -> Nummer der neuesten Nachricht
const blobUrls = new Map();   // Anhang -> Adresse des entschluesselten Bilds
const social = { root: null, room: '', asked: new Set(), stageKey: '', toldRelay: false };
const readKey = () => `gh-read:${net.state.serverId}:${net.me.id}`;
const reads = () => { try { return JSON.parse(localStorage.getItem(readKey())) || {}; } catch (e) { return {}; } };
const unread = id => (lastSeen.get(id) || 0) > (reads()[id] || 0);
function markRead(id) { const r = reads(); if ((r[id] || 0) >= (lastSeen.get(id) || 0)) return; r[id] = lastSeen.get(id); localStorage.setItem(readKey(), JSON.stringify(r)); }
const chatOf = id => { if (!chats.has(id)) chats.set(id, { list: [], more: true, loaded: false, loading: false }); return chats.get(id); };

async function decode(room, m) {
  const r = await E2E.decrypt(room, m), b = r.body && typeof r.body === 'object' ? r.body : null;
  const v = { id: m.id, from: m.from, dev: m.dev, at: m.at, state: b ? 'ok' : r.state || 'bad', verified: !!r.verified, t: 'text', text: '' };
  if (!b) { v.raw = m; return v; }
  if (b.t === 'react') { v.t = 'react'; v.ref = +b.ref || 0; v.emoji = String(b.emoji || '').slice(0, 16); return v; }
  v.text = typeof b.text === 'string' ? b.text.slice(0, 4000) : '';
  const a = b.att;
  if (a && typeof a === 'object' && a.file === true && /^[A-Za-z0-9_-]{8,64}$/.test(a.id) && +a.size > 0 && +a.size <= 5 * 1024 ** 3) {
    // Datei zum Herunterladen. Aus dem Namen fliegen Steuerzeichen und Zeichen, die die Schreibrichtung drehen (damit eine Endung nicht verschleiert werden kann).
    v.att = { file: true, id: a.id, k: String(a.k), iv: String(a.iv), name: String(a.name || '').replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 120) || 'Datei', size: Math.floor(+a.size), type: String(a.type || '').slice(0, 80) };
    if (a.note === true) v.text = '';   // der Text war nur der Hinweis fuer aeltere Fassungen
  }
  else if (a && typeof a === 'object' && /^[A-Za-z0-9_-]{8,64}$/.test(a.id) && /^image\/(png|jpeg|gif|webp)$/.test(a.type)) v.att = { id: a.id, k: String(a.k), iv: String(a.iv), name: String(a.name || '').slice(0, 80), type: a.type, w: Math.min(8192, +a.w || 0), h: Math.min(8192, +a.h || 0) };
  else if (a && typeof a === 'object' && /^video\/(mp4|webm)$/.test(a.type) && Array.isArray(a.parts) && a.parts.length >= 1 && a.parts.length <= 4) {
    const part = p => p && typeof p === 'object' && /^[A-Za-z0-9_-]{8,64}$/.test(p.id) ? { id: p.id, k: String(p.k), iv: String(p.iv) } : null, parts = a.parts.map(part);
    if (parts.every(Boolean)) v.att = { video: true, type: a.type, name: String(a.name || '').slice(0, 80), size: Math.max(0, Math.min(64 * 1048576, +a.size || 0)), dur: Math.max(0, Math.min(86400, +a.dur || 0)), w: Math.min(8192, +a.w || 0), h: Math.min(8192, +a.h || 0), parts, poster: part(a.poster) };
  }
  return v;
}
async function loadRoom(id, older) {
  const c = chatOf(id);
  if (c.loading || (older ? !c.more : c.loaded)) return;
  c.loading = true;
  try {
    const r = await netCall('/v1/room/history', { room: id, limit: 60, before: older && c.list.length ? c.list[0].id : 0 });
    const got = await Promise.all(r.messages.map(m => decode(id, m)));
    c.list = older ? got.concat(c.list) : got; c.more = r.more; c.loaded = true;
    if (c.list.length) lastSeen.set(id, Math.max(lastSeen.get(id) || 0, c.list[c.list.length - 1].id));
  } catch (e) { toast(e.message); }
  c.loading = false;
}
// Nachrichten, fuer die der Schluessel erst spaeter kam, noch einmal versuchen
async function retryKeys() {
  let any = false;
  for (const [id, c] of chats) for (let i = 0; i < c.list.length; i++) if (c.list[i].state === 'nokey' && c.list[i].raw) { const v = await decode(id, c.list[i].raw); if (v.state === 'ok') { c.list[i] = v; any = any || id === social.room; } }
  if (any) paintMessages();
  paintComposer(); paintHead(); paintBanner();
}

async function sendMessage(room, obj, blobs, files) {
  for (let i = 0; i < 2; i++) {
    try { await netCall('/v1/room/send', Object.assign({ room, blobs: blobs || [] }, files && files.length ? { files } : {}, await E2E.encrypt(room, obj))); return true; }
    catch (e) { if (e.message === 'schluessel_veraltet' && i === 0) { await E2E.syncRoom(room).catch(() => {}); continue; } toast(e.message === 'schluessel_veraltet' ? 'Der Raumschlüssel wurde gerade erneuert. Versuch es noch einmal.' : e.message); return false; }
  }
}
const imageSize = file => new Promise(res => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => { res({ w: i.naturalWidth, h: i.naturalHeight }); URL.revokeObjectURL(u); }; i.onerror = () => { res({ w: 0, h: 0 }); URL.revokeObjectURL(u); }; i.src = u; });
async function sendImage(file, text) {
  const room = social.room;
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return toast('Es gehen Bilder und GIFs: PNG, JPG, GIF oder WebP.');
  if (file.size > 10 * 1024 * 1024 - 1024) return toast('Die Datei ist zu groß (höchstens 10 MB).');
  if (!E2E.ready(room) && !await E2E.syncRoom(room).catch(() => false)) return toast('Für diesen Raum hat dieses Gerät noch keinen Schlüssel.');
  setSending(true);
  try {
    const dim = await imageSize(file), enc = await E2E.encryptFile(await file.arrayBuffer());
    const r = await fetch(`${NETFILES}/blob?room=${encodeURIComponent(room)}`, { method: 'PUT', body: enc.data, headers: { 'Content-Type': 'application/octet-stream' } });
    if (!r.ok) throw new Error({ 413: 'Die Datei ist zu groß (höchstens 10 MB).', 507: 'Der Speicher für Anhänge auf dem Server ist voll.', 429: 'Zu viele Uploads. Warte einen Moment.' }[r.status] || 'Der Upload hat nicht geklappt.');
    const id = (await r.json()).id;
    await sendMessage(room, { t: 'text', text: text || '', att: { id, k: enc.k, iv: enc.iv, name: file.name || 'bild', type: file.type, w: dim.w, h: dim.h } }, [id]);
  } catch (e) { toast(e.message); }
  setSending(false);
}
// ---- Videos: wie Bilder Ende-zu-Ende verschluesselt. Der Server nimmt je Anhang 10 MB und je Nachricht vier Anhaenge:
// deshalb geht ein Video in bis zu drei Teilen hinaus, der vierte Platz ist das Vorschaubild. ----
const VIDEO_PART = 10 * 1024 * 1024 - 1024, VIDEO_MAX = 3 * VIDEO_PART;
const fmtDur = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const fmtMB = n => n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
// Abmessungen, Laenge und ein Vorschaubild. Wirft, wenn dieses Fenster das Video nicht abspielen kann: Dann koennten es die anderen auch nicht.
function videoInfo(file) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file), v = document.createElement('video');
    let over = false;
    const done = (f, x) => { if (over) return; over = true; clearTimeout(timer); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); f(x); };
    const timer = setTimeout(() => done(rej, new Error('zeit')), 20000);
    const grab = () => {
      const k = Math.min(1, 640 / v.videoWidth), c = mk('canvas', { width: Math.max(2, Math.round(v.videoWidth * k)), height: Math.max(2, Math.round(v.videoHeight * k)) });
      const info = { w: v.videoWidth, h: v.videoHeight, dur: isFinite(v.duration) ? v.duration : 0 };
      try { c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(b => done(res, Object.assign(info, { poster: b })), 'image/webp', .8); }
      catch (e) { done(res, Object.assign(info, { poster: null })); }
    };
    v.muted = true; v.preload = 'auto'; v.playsInline = true;
    v.onerror = () => done(rej, new Error('format'));
    v.onloadeddata = () => {
      if (!v.videoWidth) return done(rej, new Error('format'));
      const t = Math.min(1, (isFinite(v.duration) ? v.duration : 0) / 3);
      if (t > .05) v.currentTime = t; else grab();
    };
    v.onseeked = grab;
    v.src = u;
  });
}
async function sendVideo(file, text) {
  const room = social.room;
  if (!/^video\/(mp4|webm)$/.test(file.type)) return toast('Es gehen Videos als MP4 oder WebM.');
  if (!file.size) return toast('Die Datei ist leer.');
  if (file.size > VIDEO_MAX) return toast(`Das Video ist zu groß: ${fmtMB(file.size)}. Es gehen höchstens ${Math.floor(VIDEO_MAX / 1048576)} MB.`);
  if (!E2E.ready(room) && !await E2E.syncRoom(room).catch(() => false)) return toast('Für diesen Raum hat dieses Gerät noch keinen Schlüssel.');
  setSending(true);
  try {
    let info;
    try { info = await videoInfo(file); }
    catch (e) {
      // Nicht abspielbar: als Datei zum Herunterladen senden, wenn der Server das kann
      if (filesOk()) { setSending(false); return sendBigFile(file, text); }
      throw new Error('Dieses Video lässt sich in Game Hub nicht abspielen. Am sichersten ist MP4 mit H.264.');
    }
    const made = [];
    const put = async buf => {
      const enc = await E2E.encryptFile(buf);
      const r = await fetch(`${NETFILES}/blob?room=${encodeURIComponent(room)}`, { method: 'PUT', body: enc.data, headers: { 'Content-Type': 'application/octet-stream' } });
      if (!r.ok) throw new Error({ 413: 'Ein Teil des Videos war dem Server zu groß.', 507: 'Der Speicher für Anhänge auf dem Server ist voll.', 429: 'Zu viele Uploads. Warte einen Moment.' }[r.status] || 'Der Upload hat nicht geklappt.');
      const id = (await r.json()).id; made.push(id);
      return { id, k: enc.k, iv: enc.iv };
    };
    const n = Math.ceil(file.size / VIDEO_PART), parts = [];
    for (let i = 0; i < n; i++) {
      toast(n > 1 ? `Video wird hochgeladen … Teil ${i + 1} von ${n}` : 'Video wird hochgeladen …');
      parts.push(await put(await file.slice(i * VIDEO_PART, (i + 1) * VIDEO_PART).arrayBuffer()));
    }
    const poster = info.poster ? await put(await info.poster.arrayBuffer()) : null;
    if (await sendMessage(room, { t: 'text', text: text || '', att: { type: file.type, name: file.name || 'video', size: file.size, w: info.w, h: info.h, dur: Math.round(info.dur * 10) / 10, parts, poster } }, made)) toast('Video gesendet.');
  } catch (e) { toast(e.message); }
  setSending(false);
}
// Bilder bis 10 MB erscheinen als Bild, kurze Videos als Video zum Abspielen; alles andere geht als Datei zum Herunterladen (social-files.js)
// confirm: Die Datei kam durch Hineinziehen oder Einfuegen, nicht ueber die Auswahl. Dann fragt Game Hub bei Dateien nach,
// damit nicht versehentlich etwas Falsches hinausgeht (ein Bild oder kurzes Video erkennt man sofort im Chat und kann es loeschen).
async function sendFile(file, text, confirm) {
  if (/^image\/(png|jpeg|gif|webp)$/.test(file.type) && file.size <= 10 * 1024 * 1024 - 1024) return sendImage(file, text);
  if (/^video\/(mp4|webm)$/.test(file.type) && file.size > 0 && file.size <= VIDEO_MAX) return sendVideo(file, text);
  const room = social.room, r = roomOf(room);
  if (confirm && filesOk() && r && file.size > 0 && file.size <= net.files.max
    && !await ask({ title: 'Datei senden?', text: `„${file.name || 'Datei'}“ (${fmtBytes(file.size)}) geht an alle in ${r.private || r.icon ? '' : '#'}${r.name}.`, ok: 'Senden' })) return;
  return sendBigFile(file, text, room);
}
// Ein Video wird erst beim Klick geholt: alle Teile laden, entschluesseln, zusammensetzen
const videoUrls = new Map();
function videoUrl(att, progress) {
  const key = att.parts[0].id;
  if (!videoUrls.has(key)) videoUrls.set(key, (async () => {
    const bufs = [];
    for (let i = 0; i < att.parts.length; i++) {
      if (progress) progress(i, att.parts.length);
      const p = att.parts[i], r = await fetch(`${NETFILES}/blob?id=${encodeURIComponent(p.id)}`);
      if (!r.ok) throw new Error('weg');
      bufs.push(await E2E.decryptFile(await r.arrayBuffer(), p.k, p.iv));
    }
    return URL.createObjectURL(new Blob(bufs, { type: att.type }));
  })().catch(e => { videoUrls.delete(key); throw e; }));
  return videoUrls.get(key);
}
function videoNode(att) {
  const ratio = att.w && att.h ? att.w / att.h : 16 / 9, box = mk('div', { className: 'mVid', title: att.name });
  box.style.aspectRatio = String(Math.max(.5, Math.min(3, ratio)));
  box.style.width = `min(100%, ${Math.round(Math.min(30, 17 * Math.max(.6, Math.min(1.78, ratio))) * 10) / 10}rem)`;
  const show = (u, auto) => { box.replaceChildren(mk('video', { src: u, controls: true, autoplay: !!auto, playsInline: true })); box.classList.remove('load'); box.classList.add('on'); };
  if (videoUrls.has(att.parts[0].id)) { videoUrls.get(att.parts[0].id).then(u => show(u, false), () => {}); return box; }   // schon geladen: nach einem Neuzeichnen nicht noch einmal holen
  const state = mk('span', { className: 'vState' }), play = mk('button', { className: 'vPlay', type: 'button', title: 'Abspielen' }, ico('play'));
  box.append(play, mk('span', { className: 'vMeta' }, ico('video'), [att.dur ? fmtDur(att.dur) : null, att.size ? fmtMB(att.size) : null].filter(Boolean).join(' · ') || 'Video'), state);
  if (att.poster) blobUrl(Object.assign({ type: 'image/webp' }, att.poster)).then(u => { if (!box.classList.contains('on')) box.prepend(mk('img', { src: u, alt: '', draggable: false })); }, () => {});
  box.onclick = async () => {
    if (box.classList.contains('load') || box.classList.contains('on') || box.classList.contains('gone')) return;
    box.classList.add('load');
    try { show(await videoUrl(att, (i, n) => { state.textContent = n > 1 ? `Lädt … ${i + 1} von ${n}` : 'Lädt …'; }), true); }
    catch (e) { box.classList.remove('load'); box.classList.add('gone'); box.replaceChildren('Video nicht mehr vorhanden'); }
  };
  return box;
}
function setSending(on) { const c = document.getElementById('sComposer'); if (c) c.classList.toggle('busy', on); }
function blobUrl(att) {
  if (!blobUrls.has(att.id)) blobUrls.set(att.id, (async () => {
    const r = await fetch(`${NETFILES}/blob?id=${encodeURIComponent(att.id)}`);
    if (!r.ok) throw new Error('weg');
    return URL.createObjectURL(new Blob([await E2E.decryptFile(await r.arrayBuffer(), att.k, att.iv)], { type: att.type }));
  })());
  return blobUrls.get(att.id);
}

// ---- Nachrichten vom Server ----
async function applyDevices(list) {
  const out = await E2E.setDevices(list || []);
  net.pendingOwn = out.pendingOwn;
  for (const d of out.changed) toast(`Achtung: Der Schlüssel von „${d.name}“ (${memberName(d.user)}) hat sich geändert. Dieses Gerät bekommt keine Raumschlüssel.`);
  for (const d of out.added) if (d.user !== net.me.id) toast(`${memberName(d.user)} ist mit einem neuen Gerät dabei: ${d.name}.`);
  const mine = E2E.device(net.me.device), older = E2E.devicesOf(net.me.id).some(d => d.device !== net.me.device && d.added < (mine ? mine.added : 0));
  for (const d of out.pendingOwn) {
    if (social.asked.has(d.device) || !mine || d.added < mine.added) continue;
    social.asked.add(d.device);
    ask({ title: 'Neues eigenes Gerät bestätigen?', text: `„${d.name}“ hat sich als dein Gerät angemeldet. Zeigt es in Game Hub unter Freunde den Code ${d.code}? Nur dann bestätigen: Danach bekommt es die Schlüssel deiner Räume.`, ok: 'Bestätigen' })
      .then(ok => ok && E2E.endorse(d.device).then(() => toast(`„${d.name}“ ist bestätigt.`), e => toast(e.message)));
  }
  net.waiting = !!mine && !mine.endorse && older ? mine.code : '';
  paintBanner();
}
function afterKeys() { retryKeys().catch(() => {}); }

function onNet(m) {
  const d = m.d;
  switch (m.t) {
    case 'reply': { const w = netWait.get(d.tag); netWait.delete(d.tag); if (w) d.ok ? w.res(d.data) : w.rej(new Error(d.error)); return; }
    case 'state':
      net.state = d; net.busy = false;
      if (!d.configured) { net.me = null; net.members = []; net.rooms = []; net.voice = {}; chats.clear(); E2E.reset(); social.room = ''; }
      break;
    case 'hello':
      net.me = d.me; net.members = d.members; net.lobbies = d.lobbies; net.rooms = d.rooms || []; net.voice = d.voice || {}; net.version = d.version || 1; net.files = d.files && typeof d.files === 'object' ? d.files : null;
      for (const r of net.rooms) lastSeen.set(r.id, Math.max(lastSeen.get(r.id) || 0, r.last || 0));
      for (const c of chats.values()) c.loaded = false;   // nach einer Unterbrechung kann etwas fehlen: neu laden
      if (net.version >= 2) applyDevices(d.devices).then(() => E2E.syncAll()).then(() => { afterKeys(); if (Voice.st.room) Voice.resume(); if (view.page === 'friends' && social.room) openRoom(social.room, true); }).catch(e => console.warn(e));
      break;
    case 'devices': applyDevices(d).then(() => E2E.syncAll()).then(afterKeys).catch(() => {}); return;
    case 'keys': (d && d.room ? E2E.syncRoom(d.room) : E2E.syncAll()).then(afterKeys).catch(() => {}); return;
    case 'rooms':
      net.rooms = d;
      for (const r of d) lastSeen.set(r.id, Math.max(lastSeen.get(r.id) || 0, r.last || 0));
      if (social.room && !roomOf(social.room)) { social.room = ''; if (view.page === 'friends' && d.length) openRoom(d[0].id); }
      E2E.syncAll().then(afterKeys).catch(() => {});
      paintRooms(); paintHead(); renderNav();
      return;
    case 'msg': onMsg(d); return;
    case 'msgdel': { const c = chats.get(d.room); if (c) { c.list = c.list.filter(x => x.id !== d.id); if (d.room === social.room) paintMessages(true); } return; }
    case 'typing': {
      const map = typing.get(d.room) || new Map(); typing.set(d.room, map);
      clearTimeout(map.get(d.user)); map.set(d.user, setTimeout(() => { map.delete(d.user); paintTyping(); }, 5000));
      paintTyping(); return;
    }
    case 'voice': {
      const before = Voice.st.room ? inVoice(Voice.st.room).length : -1;
      net.voice = d; Voice.onState();
      const after = Voice.st.room ? inVoice(Voice.st.room).length : -1;
      if (before >= 0 && after >= 0 && after !== before) beep(after > before ? 'join' : 'leave');
      paintRooms(); paintVoiceBar(); paintStage(); paintHead(); return;
    }
    case 'signal': Voice.onSignal(d).catch(e => console.warn(e)); return;
    case 'hotkey': if (d === 'mute' && Voice.st.room) toggleMute(); return;
    case 'members': net.members = d; paintMembers(); paintRooms(); paintMe(); renderNav(); return;
    case 'lobbies': net.lobbies = d; paintLobby(); return;
    case 'invited':
      ask({ title: `${d.from} lädt dich ein`, text: `In die Lobby „${d.lobby.title}“${d.lobby.game ? ' für ' + d.lobby.game : ''}.`, ok: 'Beitreten' }).then(ok => { if (ok) netTry('/v1/lobby/join', { id: d.lobby.id }, () => go('friends')); });
      return;
    case 'start': startTogether(d); return;
    case 'joinError': net.joinError = d; net.busy = false; break;
    case 'synced': net.synced = d; paintMe(); return;
    default: return;
  }
  if (view.page === 'friends') render(); else renderNav();
}

async function onMsg(d) {
  lastSeen.set(d.room, Math.max(lastSeen.get(d.room) || 0, d.m.id));
  const c = chats.get(d.room), mine = d.m.from === net.me.id, here = view.page === 'friends' && d.room === social.room && !document.hidden;
  const map = typing.get(d.room); if (map && map.has(d.m.from)) { clearTimeout(map.get(d.m.from)); map.delete(d.m.from); paintTyping(); }
  let v = null;
  if (c && c.loaded) { v = await decode(d.room, d.m); if (c.list.some(x => x.id === v.id)) return; c.list.push(v); }
  if (here && v) { if (v.t === 'react') paintReacts(v.ref); else appendMessage(v); markRead(d.room); }
  else if (!mine) {
    v = v || await decode(d.room, d.m);
    if (v.t !== 'react') { const r = roomOf(d.room); notify({ user: v.from, room: d.room, title: `${memberName(v.from)} · ${r ? r.name : 'Raum'}`, text: v.state !== 'ok' ? 'Neue Nachricht' : v.text ? v.text.slice(0, 120) : 'Bild' }); beep('msg'); }
  }
  paintRooms(); renderNav();
}

// Der Gastgeber hat das Zeichen gegeben: das Spiel hier starten, wenn es installiert ist
function startTogether(d) {
  const want = (d.game || '').toLowerCase(), g = shown().find(x => gname(x).toLowerCase() === want) || shown().find(x => x.name.toLowerCase() === want);
  const l = net.lobbies.find(x => x.id === d.id), host = l && net.me && l.host === net.me.id;
  if (!g) { toast(`${d.from} startet ${d.game || 'das Spiel'}. Auf diesem PC ist es nicht installiert.`); return; }
  if (host) { launch(g); return; }
  ask({ title: `${d.from} startet ${gname(g)}`, text: 'Jetzt auch auf diesem PC starten?', ok: 'Starten' }).then(ok => { if (ok) launch(g); });
}

// ---- Bausteine der Oberflaeche ----
function avatar(id, cls) {
  const m = member(id) || { name: '?', id: id || '?' };
  if (m.av) return mk('img', { className: 'avatar ' + (cls || ''), src: `${NETFILES}/avatar?u=${encodeURIComponent(m.id)}&v=${m.av}`, alt: '', draggable: false });
  return mk('span', { className: 'avatar ' + (cls || ''), textContent: (m.name || '?').trim().slice(0, 1).toUpperCase(), style: `background:linear-gradient(135deg, hsl(${hueOf(m.id)} 60% 46%), hsl(${(hueOf(m.id) + 40) % 360} 60% 30%))` });
}
const nameColor = id => { const m = member(id); return m && m.color ? m.color : `hsl(${hueOf(id)} 70% 74%)`; };
function modal(title, build, opt) {
  const d = mk('dialog', { className: 'sdlg' + (opt && opt.cls ? ' ' + opt.cls : '') }), close = () => d.close();
  const body = mk('div', { className: 'sbody' });
  body.append = (...n) => Element.prototype.append.apply(body, n.flat().filter(x => x != null && x !== false));   // Bedingte Teile duerfen fehlen
  d.append(mk('header', null, mk('h2', { textContent: title }), mk('button', { className: 'icon', title: 'Schließen', onclick: close }, ico('close'))), body);
  d.addEventListener('close', () => { d.remove(); if (opt && opt.onClose) opt.onClose(); });
  d.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches('input.text')) { const b = d.querySelector('.actions .btn.primary:not(:disabled)'); if (b) { e.preventDefault(); b.click(); } }
    if (e.code !== 'Escape' && e.target.matches('input, textarea, select')) e.stopPropagation();
  });
  document.body.append(d); build(body, close); d.showModal();
  return d;
}
const field = (label, node, hint) => mk('label', { className: 'sfield' }, mk('span', { textContent: label }), node, hint && mk('small', { textContent: hint }));
const toggle = (label, on, change, hint) => { const b = mk('button', { type: 'button', className: 'stoggle' + (on ? ' on' : ''), attrs: { role: 'switch', 'aria-checked': on } }, mk('span', { className: 'tx' }, mk('b', { textContent: label }), hint && mk('small', { textContent: hint })), mk('i')); b.onclick = () => { on = !on; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); change(on); }; return b; };
async function copyText(text, done) { try { await navigator.clipboard.writeText(text); toast(done); } catch (e) { toast('Kopieren ging nicht. Markier den Text und kopier ihn von Hand.'); } }

// ---- Aufbau ----
const $s = id => social.root && social.root.querySelector('#' + id);
function applyLook() {
  const s = soc();
  SocialBg.apply(s.bg, s.dim);
  if (social.root) { social.root.classList.toggle('compact', !!s.compact); social.root.style.setProperty('--sa', s.accent || 'var(--pc)'); }
}

function serverMenu(btn) {
  const r = btn.getBoundingClientRect();
  openMenu([{ title: { icon: 'users', name: net.state.url || 'Server', sub: `${isOwner() ? 'Du bist Besitzer' : 'Mitglied'} · ${net.members.length} Mitglieder` } },
    canDo('invite') && { icon: 'plus', text: 'Freund einladen …', act: inviteFriend },
    { icon: 'link', text: 'Weiteres eigenes Gerät …', act: linkDevice },
    'sep',
    canDo('rooms') && { icon: 'plus', text: 'Raum anlegen …', act: () => roomDialog(null, false) },
    isOwner() && net.version >= 3 && { icon: 'shield', text: 'Rollen und Rechte …', act: () => rolesDialog() },
    { icon: 'lock', text: 'Privaten Raum anlegen …', act: () => roomDialog(null, true) },
    'sep',
    { icon: 'image', text: 'Darstellung …', act: lookDialog },
    { icon: 'mic', text: 'Sprache und Mikrofon …', act: voiceDialog },
    { icon: 'passkey', text: 'Sicherheit und Geräte …', act: securityDialog },
    { icon: 'refresh', text: 'Bibliothek jetzt abgleichen', act: () => { say('netSync'); toast('Abgleich läuft.'); } },
    'sep',
    { icon: 'close', text: 'Server verlassen …', danger: true, act: async () => { if (await ask({ title: 'Server verlassen?', text: 'Dieses Gerät wird beim Server abgemeldet und seine Schlüssel werden gelöscht. Ältere Nachrichten kannst du danach nicht mehr lesen. Zum Wiederkommen brauchst du eine neue Einladung.', ok: 'Verlassen', danger: true })) { await Voice.leave(); say('netLeave'); } } }].filter(Boolean), r.left, r.bottom + 6);
}
function inviteFriend() {
  netTry('/v1/invite', { hours: 48, uses: 1 }, async r => { if (await ask({ title: 'Einladung für einen Freund', text: 'Gilt 48 Stunden und nur einmal. Gib sie nur der Person, die beitreten soll: Wer die Einladung hat, kommt auf deinen Server.', input: 'Einladung', value: r.invite, ok: 'Kopieren' })) copyText(r.invite, 'Einladung kopiert.'); });
}
function linkDevice() {
  netTry('/v1/link', {}, async r => { if (await ask({ title: 'Weiteres eigenes Gerät anmelden', text: 'Gilt 15 Minuten und einmal. Füg den Code auf deinem anderen PC in Game Hub unter Freunde ein. Danach fragt dich dieses Gerät, ob du das neue bestätigst: Erst dann bekommt es die Schlüssel deiner Räume.', input: 'Code', value: r.invite, ok: 'Kopieren' })) copyText(r.invite, 'Code kopiert.'); });
}

function paintBanner() {
  const el = $s('sBanner'); if (!el) return;
  const items = [];
  if (net.waiting) items.push(mk('div', { className: 'sNote warn' }, ico('passkey'), mk('div', null, mk('b', { textContent: 'Dieses Gerät wartet auf Bestätigung' }), mk('span', { textContent: `Öffne Game Hub auf deinem anderen PC und bestätige dort den Code ${net.waiting}. Erst dann kannst du hier mitlesen.` }))));
  for (const d of net.pendingOwn) items.push(mk('div', { className: 'sNote' }, ico('passkey'), mk('div', null, mk('b', { textContent: `Neues Gerät: ${d.name}` }), mk('span', { textContent: `Zeigt es den Code ${d.code}?` }),
    mk('div', { className: 'srow' }, mk('button', { className: 'btn primary', data: { key: 'fr:endorse' }, onclick: () => E2E.endorse(d.device).then(() => toast(`„${d.name}“ ist bestätigt.`), e => toast(e.message)) }, 'Bestätigen'),
      mk('button', { className: 'btn danger', onclick: async () => { if (await ask({ title: `„${d.name}“ abmelden?`, text: 'Das Gerät wird vom Server abgemeldet.', ok: 'Abmelden', danger: true })) netTry('/v1/device/remove', { deviceId: d.device }); } }, 'Abmelden')))));
  el.replaceChildren(...items);
}

// ---- Raumliste ----
function roomIcon(r) { return r.icon ? mk('span', { className: 'rIcon emo' }, SYMBOLS.node(r.icon)) : mk('span', { className: 'rIcon' }, ico(r.private ? 'lock' : r.kind === 'voice' ? 'sound' : 'hash')); }
function roomMenu(r, x, y) {
  openMenu([{ title: { icon: r.private ? 'lock' : r.kind === 'voice' ? 'sound' : 'hash', name: r.name, sub: r.private ? `Privater Raum · ${r.members.length} Mitglieder` : r.kind === 'voice' ? 'Sprachkanal' : 'Textkanal' } },
    r.kind === 'voice' && (Voice.st.room === r.id ? { icon: 'hang', text: 'Sprache verlassen', act: () => Voice.leave() } : { icon: 'mic', text: 'Sprache beitreten', act: () => joinVoice(r.id) }),
    canEdit(r) && { icon: 'edit', text: 'Raum bearbeiten …', act: () => roomDialog(r, r.private) },
    r.private && { icon: 'close', text: 'Raum verlassen …', act: async () => { if (await ask({ title: `„${r.name}“ verlassen?`, text: 'Du kannst die Nachrichten danach nicht mehr lesen.', ok: 'Verlassen', danger: true })) netTry('/v1/room/leave', { id: r.id }); } },
    canEdit(r) && 'sep',
    canEdit(r) && { icon: 'trash', text: 'Raum löschen …', danger: true, act: async () => { if (await ask({ title: `„${r.name}“ löschen?`, text: 'Der Raum und sein ganzer Verlauf samt Bildern werden auf dem Server gelöscht.', ok: 'Löschen', danger: true })) netTry('/v1/room/remove', { id: r.id }); } }].filter(Boolean), x, y);
}
function roomDialog(r, priv, kind) {
  modal(r ? 'Raum bearbeiten' : priv ? 'Privaten Raum anlegen' : 'Raum anlegen', (body, close) => {
    const name = mk('input', { className: 'text', maxLength: 32, value: r ? r.name : '', placeholder: 'Name des Raums' }), topic = mk('input', { className: 'text', maxLength: 120, value: r ? r.topic : '', placeholder: 'Worum geht es hier?' });
    let icon = r ? r.icon : '', k = r ? r.kind : kind || 'text';
    const chosen = new Set(r && r.private ? r.members : [net.me.id]);
    const icons = mk('div', { className: 'emoRow' }, ['', '💬', '🎮', '🎬', '📸', '🏆', '🔥', '🎧', '🚀', '☕', '🍕', '🤖'].map(e => { const b = mk('button', { type: 'button', className: e === icon ? 'on' : '', title: e ? '' : 'Kein eigenes Symbol', onclick: () => { icon = e; for (const x of icons.children) x.classList.toggle('on', x === b); } }, e ? SYMBOLS.node(e) : '–'); return b; }));
    const kinds = !r && mk('div', { className: 'seg' }, [['text', 'Text'], ['voice', 'Sprache']].map(([v, t]) => { const b = mk('button', { type: 'button', className: v === k ? 'on' : '', textContent: t, onclick: () => { k = v; for (const x of kinds.children) x.classList.toggle('on', x === b); } }); return b; }));
    const people = priv && mk('div', { className: 'pick' }, net.members.filter(m => m.id !== net.me.id).map(m => { const b = mk('button', { type: 'button', className: chosen.has(m.id) ? 'on' : '', onclick: () => { chosen.has(m.id) ? chosen.delete(m.id) : chosen.add(m.id); b.classList.toggle('on'); } }, avatar(m.id, 'xs'), mk('span', { textContent: m.name }), ico('check')); return b; }));
    body.append(field('Name', name), field('Thema', topic), field('Symbol', icons), kinds && field('Art', kinds, 'In jedem Raum kann geschrieben werden. Sprachräume haben zusätzlich Sprache und Bildschirm.'),
      people && field('Wer darf hinein', people, 'Nur diese Mitglieder sehen den Raum und bekommen seinen Schlüssel. Wer später entfernt wird, kann neue Nachrichten nicht mehr lesen.'),
      mk('div', { className: 'actions' }, mk('button', { className: 'btn', onclick: close }, 'Abbrechen'), mk('button', { className: 'btn primary', onclick: e => {
        if (!name.value.trim()) { toast('Gib dem Raum einen Namen.'); return name.focus(); }
        const btn = e.currentTarget, label = btn.textContent, free = () => { btn.disabled = false; btn.textContent = label; };
        btn.disabled = true; btn.textContent = r ? 'Wird gespeichert …' : 'Wird angelegt …';
        if (r) { const add = priv ? [...chosen].filter(x => !r.members.includes(x)) : [], remove = priv ? r.members.filter(x => !chosen.has(x)) : []; netTry('/v1/room/update', { id: r.id, name: name.value, topic: topic.value, icon, add, remove }, close).then(free, free); }
        else netTry('/v1/room/create', { name: name.value, topic: topic.value, icon, kind: k, private: priv, members: [...chosen] }, x => { close(); if (!roomOf(x.room.id)) net.rooms.push(x.room); openRoom(x.room.id); }).then(free, free);
      } }, r ? 'Speichern' : 'Anlegen')));
    setTimeout(() => name.focus(), 50);
  });
}

// ---- Kopf des Raums, Nachrichten ----
function reactsOf(list) { const map = new Map(); for (const v of list) if (v.t === 'react' && v.state === 'ok') { const m = map.get(v.ref) || new Map(); map.set(v.ref, m); (m.get(v.emoji) || m.set(v.emoji, []).get(v.emoji)).push(v); } return map; }
function reactRow(v, per) {
  const row = mk('div', { className: 'mReacts' });
  for (const [emoji, list] of per || []) {
    const mine = list.find(x => x.from === net.me.id);
    row.append(mk('button', { className: mine ? 'on' : '', title: list.map(x => memberName(x.from)).join(', '), onclick: () => mine ? netTry('/v1/room/delete', { room: social.room, id: mine.id }) : sendMessage(social.room, { t: 'react', ref: v.id, emoji }) }, SYMBOLS.node(emoji), mk('b', { textContent: list.length })));
  }
  return row;
}
function paintReacts(ref) { const node = $s('sMsgs') && $s('sMsgs').querySelector(`[data-id="${ref}"] .mReacts`), c = chats.get(social.room); if (node && c) { const v = c.list.find(x => x.id === ref); if (v) node.replaceWith(reactRow(v, reactsOf(c.list).get(ref))); } }
function imageNode(att) {
  const box = mk('button', { className: 'mImg', type: 'button', title: att.name }), ratio = att.w && att.h ? att.w / att.h : 1.5;
  box.style.aspectRatio = String(Math.max(.4, Math.min(4, ratio)));
  box.style.width = `min(100%, ${Math.round(Math.min(26, 16 * Math.max(.6, Math.min(1.7, ratio))) * 10) / 10}rem)`;
  blobUrl(att).then(u => { const img = mk('img', { src: u, alt: att.name, draggable: false }); box.append(img); box.classList.add('ready'); box.onclick = () => lightbox(u, att); }, () => { box.classList.add('gone'); box.textContent = 'Bild nicht mehr vorhanden'; });
  return box;
}
function lightbox(u, att) {
  modal(att.name || 'Bild', body => { body.append(mk('img', { src: u, alt: '' }), mk('div', { className: 'actions' }, mk('button', { className: 'btn', onclick: async () => { const b = await (await fetch(u)).blob(); await SocialStore.put('gifs', { name: att.name, type: att.type, blob: b, at: Date.now() }); toast('In deinen GIFs gemerkt.'); } }, ico('star'), 'Merken'))); }, { cls: 'light' });
}
const onlyEmoji = t => t.length <= 12 && /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\s)+$/u.test(t) && /\p{Extended_Pictographic}/u.test(t);
function msgNode(v, prev, reacts) {
  const cont = prev && prev.from === v.from && v.at - prev.at < 300000 && new Date(prev.at).toDateString() === new Date(v.at).toDateString();
  const mine = v.from === net.me.id, node = mk('div', { className: 'm' + (cont ? ' cont' : '') + (mine ? ' mine' : ''), data: { id: v.id } });
  const acts = mk('div', { className: 'mActs' }, QUICK.slice(0, 3).map(e => mk('button', { title: 'Reagieren', onclick: () => sendMessage(social.room, { t: 'react', ref: v.id, emoji: e }) }, SYMBOLS.node(e))),
    mk('button', { title: 'Mehr Reaktionen', onclick: ev => emojiPop(ev.currentTarget, e => sendMessage(social.room, { t: 'react', ref: v.id, emoji: e })) }, ico('plus')),
    (mine || canDo('messages')) && mk('button', { title: 'Löschen', className: 'del', onclick: async () => { if (await ask({ title: 'Nachricht löschen?', text: 'Sie wird für alle entfernt, auch vom Server.', ok: 'Löschen', danger: true })) netTry('/v1/room/delete', { room: social.room, id: v.id }); } }, ico('trash')));
  const body = mk('div', { className: 'mBody' });
  if (!cont) body.append(mk('div', { className: 'mHead' }, mk('b', { textContent: memberName(v.from), style: nameStyle(v.from), data: { user: v.from }, onclick: e => memberPop(v.from, e.currentTarget, 'right') }), mk('time', { textContent: timeOf(v.at) }),
    v.state === 'ok' && !v.verified && mk('span', { className: 'warn', title: 'Die Unterschrift passt zu keinem Gerät, das dieser PC von diesem Mitglied kennt.' }, ico('info'), 'nicht bestätigt')));
  if (v.state === 'nokey') body.append(mk('div', { className: 'mText dim', textContent: 'Für diese Nachricht hat dieses Gerät keinen Schlüssel.' }));
  else if (v.state !== 'ok') body.append(mk('div', { className: 'mText dim', textContent: 'Diese Nachricht lässt sich nicht entschlüsseln.' }));
  else { if (v.text) body.append(mk('div', { className: 'mText' + (onlyEmoji(v.text) ? ' big' : '') }, SYMBOLS.rich(v.text))); if (v.att) body.append(v.att.file ? fileNode(v.att, v) : v.att.video ? videoNode(v.att) : imageNode(v.att)); }
  body.append(reactRow(v, reacts));
  node.append(cont ? mk('time', { className: 'mSide', textContent: timeOf(v.at) }) : avatar(v.from, 'mAv'), body, acts);
  return node;
}
function paintTyping() {
  const el = $s('sTyping'); if (!el) return;
  const who = [...(typing.get(social.room) || new Map()).keys()].map(memberName);
  el.replaceChildren(...(who.length ? [mk('i'), mk('i'), mk('i'), mk('span', { textContent: who.length === 1 ? `${who[0]} schreibt …` : `${who.slice(0, 3).join(', ')} schreiben …` })] : []));
}

// ---- Eingabe ----
let typedAt = 0;
function popover(anchor, cls, build) {
  document.querySelectorAll('.spop').forEach(p => p.remove());
  const p = mk('div', { className: 'spop ' + cls }), r = anchor.getBoundingClientRect(), close = () => { p.remove(); removeEventListener('mousedown', out, true); social.closePop = null; };
  const out = e => { if (!p.contains(e.target) && !anchor.contains(e.target)) close(); };
  build(p, close); document.body.append(p); social.closePop = close;
  p.style.left = Math.max(8, Math.min(r.right - p.offsetWidth, innerWidth - p.offsetWidth - 8)) + 'px';
  p.style.top = Math.max(8, r.top - p.offsetHeight - 8) + 'px';
  addEventListener('mousedown', out, true);
}
function emojiPop(anchor, pick) { popover(anchor, 'emojis', (p, close) => p.append(...EMOJI.map(e => mk('button', { onclick: () => { pick(e); close(); } }, SYMBOLS.node(e))))); }
function gifPop(anchor) {
  popover(anchor, 'gifs', (p, close) => {
    const grid = mk('div', { className: 'grid' }), file = mk('input', { type: 'file', accept: 'image/gif,image/webp,image/png,image/jpeg', hidden: true, multiple: true });
    const fill = async () => {
      const all = (await SocialStore.all('gifs').catch(() => [])).sort((a, b) => b.at - a.at);
      grid.replaceChildren(...(all.length ? all.map(g => { const u = URL.createObjectURL(g.blob); return mk('button', { title: g.name, onclick: () => { close(); sendImage(new File([g.blob], g.name || 'bild', { type: g.type }), ''); }, oncontextmenu: async e => { e.preventDefault(); await SocialStore.del('gifs', g.id); fill(); } }, mk('img', { src: u, alt: '', onload: () => URL.revokeObjectURL(u) })); })
        : [mk('p', { textContent: 'Noch nichts gemerkt. Füg GIFs oder Bilder von deinem PC hinzu, oder öffne ein Bild im Chat und wähl „Merken“. Sie bleiben auf diesem PC; gesucht wird bei keinem fremden Dienst. Rechtsklick entfernt eins.' })]));
    };
    file.onchange = async () => { for (const f of file.files) if (f.size < 10 * 1024 * 1024) await SocialStore.put('gifs', { name: f.name, type: f.type, blob: f, at: Date.now() }); fill(); };
    p.append(mk('header', null, mk('b', { textContent: 'Deine GIFs' }), mk('button', { className: 'btn', onclick: () => file.click() }, ico('plus'), 'Hinzufügen')), file, grid);
    fill();
  });
}

// ---- Mitglieder, Lobby ----
function memberCard(id) {
  const m = member(id); if (!m) return;
  const self = id === net.me.id, lobby = myLobby(), inMyVoice = Voice.st.room && inVoice(Voice.st.room).some(v => v.user === id) && !self;
  modal('Profil', (body, close) => {
    const vol = soc().voice.vol[id] == null ? 100 : soc().voice.vol[id];
    const slider = mk('input', { type: 'range', min: 0, max: 100, value: vol, oninput: () => { Voice.setVolume(id, +slider.value); }, onchange: () => saveVoice({ vol: Object.assign({}, soc().voice.vol, { [id]: +slider.value }) }) });
    body.append(mk('div', { className: 'pCard' }, mk('div', { className: 'pBanner', style: `background:linear-gradient(120deg, ${m.color || `hsl(${hueOf(id)} 55% 40%)`}, transparent 130%)` }), avatar(id, 'xl'),
      mk('div', { className: 'pTx' }, mk('b', { style: nameStyle(id), textContent: m.name }), mk('span', null, SYMBOLS.rich(m.game ? `Spielt ${m.game}` : m.status || (m.online ? 'Online' : 'Offline'))), m.about && mk('p', { textContent: m.about }))),
      inMyVoice && field('Lautstärke für dich', slider),
      mk('h6', { textContent: 'Geräte' }),
      mk('div', { className: 'devs' }, E2E.devicesOf(id).map(d => mk('div', { className: 'dev' + (d.trusted ? '' : ' bad') }, ico(d.trusted ? 'passkey' : 'info'), mk('div', null, mk('b', { textContent: d.name + (d.device === net.me.device ? ' (dieses Gerät)' : '') }), mk('span', { textContent: d.changed ? 'Schlüssel geändert: bekommt keine Raumschlüssel' : d.trusted ? 'Bekannt' : 'Noch nicht bestätigt: bekommt keine Raumschlüssel' })), mk('code', { textContent: d.code }),
        !d.trusted && !self && mk('button', { className: 'btn', title: 'Nur, wenn ihr den Code verglichen habt', onclick: () => { E2E.trustNow(d.device); E2E.syncAll(); close(); toast('Gerät gilt jetzt als bekannt.'); } }, 'Vertrauen'),
        self && d.device !== net.me.device && mk('button', { className: 'icon', title: 'Gerät abmelden', onclick: async () => { if (await ask({ title: `„${d.name}“ abmelden?`, text: 'Das Gerät wird vom Server abgemeldet und bekommt keine neuen Schlüssel mehr.', ok: 'Abmelden', danger: true })) netTry('/v1/device/remove', { deviceId: d.device }, close); } }, ico('trash'))))),
      mk('p', { className: 'hint', textContent: 'Der Code gehört zum Schlüssel des Geräts. Wenn ihr ihn auf beiden PCs vergleicht und er gleich ist, hat niemand ein Gerät untergeschoben.' }),
      mk('div', { className: 'actions' }, self && mk('button', { className: 'btn primary', onclick: () => { close(); profileDialog(); } }, ico('edit'), 'Profil bearbeiten'),
        !self && lobby && m.online && !lobby.members.includes(id) && mk('button', { className: 'btn', onclick: () => netTry('/v1/lobby/invite', { id: lobby.id, userId: id }, () => { toast(`${m.name} ist eingeladen.`); close(); }) }, 'In die Lobby einladen'),
        !self && canDo('members') && m.role !== 'owner' && mk('button', { className: 'btn danger', onclick: async () => { if (await ask({ title: `${m.name} entfernen?`, text: 'Das Mitglied wird sofort abgemeldet. Alle Räume bekommen neue Schlüssel; es braucht zum Wiederkommen eine neue Einladung.', ok: 'Entfernen', danger: true })) netTry('/v1/members/remove', { userId: id }, close); } }, 'Vom Server entfernen')));
  }, { cls: 'profile' });
}
async function createLobby() {
  const id = await ask({ title: 'Lobby erstellen: Welches Spiel?', input: 'Suchen', filter: true, listOnly: true, list: [{ text: 'Ohne festes Spiel', value: '-', icon: 'users' }, ...shown().map(g => ({ text: gname(g), value: g.id, img: gart(g) || g.icon, note: SOURCES[g.source] }))] });
  if (!id) return;
  const g = id === '-' ? null : byId(id);
  const title = await ask({ title: 'Wie soll die Lobby heißen?', input: 'Name der Lobby', value: g ? gname(g) : `Runde von ${net.me.name}`, ok: 'Erstellen' });
  if (title) netTry('/v1/lobby/create', { title, game: g ? gname(g) : '', kind: 'online', max: 8, open: true });
}
function paintLobby() {
  const el = $s('sLobby'); if (!el) return;
  const l = myLobby(), head = mk('h6', null, 'Lobbys', !l && mk('button', { className: 'icon', title: 'Lobby erstellen', onclick: createLobby }, ico('plus')));
  if (l) {
    const host = l.host === net.me.id, ready = !!l.ready[net.me.id];
    el.replaceChildren(head, mk('div', { className: 'lob mine' }, mk('b', { textContent: l.title }), mk('span', { textContent: `${l.game || 'Ohne festes Spiel'} · ${l.members.length} von ${l.max}` }),
      mk('div', { className: 'lobMem' }, l.members.map(id => mk('span', { className: l.ready[id] ? 'ready' : '', title: memberName(id) + (l.ready[id] ? ' (bereit)' : '') }, avatar(id, 'xs')))),
      mk('div', { className: 'srow' }, mk('button', { className: 'btn' + (ready ? ' primary' : ''), onclick: () => netTry('/v1/lobby/ready', { id: l.id, ready: !ready }) }, ico('check'), ready ? 'Bereit' : 'Bereit melden'),
        host && mk('button', { className: 'btn primary', disabled: !l.game, title: l.game ? 'Gibt allen in der Lobby das Zeichen, das Spiel zu starten' : 'Diese Lobby hat kein festes Spiel', onclick: () => netTry('/v1/lobby/start', { id: l.id }) }, ico('play'), 'Alle starten'),
        mk('button', { className: 'btn', onclick: () => netTry('/v1/lobby/leave', {}) }, host ? 'Schließen' : 'Verlassen'))));
  } else el.replaceChildren(head, ...(net.lobbies.length ? net.lobbies.map(x => mk('div', { className: 'lob' }, mk('b', { textContent: x.title }), mk('span', { textContent: `${x.game ? x.game + ' · ' : ''}${x.members.length} von ${x.max}` }), mk('button', { className: 'btn', onclick: () => netTry('/v1/lobby/join', { id: x.id }) }, 'Beitreten')))
    : [mk('p', { className: 'hint', textContent: 'Keine Lobby offen. Erstell eine, lade Freunde ein und gib das Startzeichen: Dann startet das Spiel bei allen.' })]));
}

// ---- Sprache und Bildschirm ----
async function joinVoice(id) {
  try { await Voice.join(id); beep('join'); if (social.room !== id) openRoom(id); }
  catch (e) { if (e.micBlocked) micBlocked(); else toast(e.message); }
}
let camBusy = false;
async function toggleCam() {
  if (camBusy) return;
  if (Voice.st.cam) return Voice.stopCam();
  camBusy = true;
  try { await Voice.startCam(); } catch (e) { if (e.camBlocked) camBlocked(); else toast(e.message); } finally { camBusy = false; }
}
function toggleMute() { Voice.setMuted(!Voice.st.muted); beep(Voice.st.muted ? 'mute' : 'unmute'); }
function paintVoiceBar() {
  const el = $s('sVoiceBar'); if (!el) return;
  const v = Voice.st, r = roomOf(v.room);
  if (!r) { el.replaceChildren(); el.hidden = true; return; }
  el.hidden = false;
  const peers = [...v.peers.values()], bad = peers.filter(p => p.state === 'failed'), wait = peers.filter(p => ['new', 'connecting', 'disconnected'].includes(p.state));
  const text = bad.length ? `Keine direkte Verbindung zu ${bad.map(p => memberName(p.id)).join(', ')}` : wait.length ? 'Verbinde …' : peers.length ? 'Sprache verbunden' : 'Du bist allein im Raum';
  const b = (icon, title, on, act, cls) => mk('button', { className: 'vb' + (on ? ' on' : '') + (cls ? ' ' + cls : ''), title, onclick: act }, ico(icon));
  el.replaceChildren(mk('div', { className: 'vTx' + (bad.length ? ' bad' : wait.length ? ' wait' : '') }, mk('b', null, mk('i'), text), mk('span', { textContent: r.name })),
    mk('div', { className: 'vBtns' }, b(v.muted || v.deaf ? 'micoff' : 'mic', v.muted ? 'Mikrofon einschalten' : 'Mikrofon stumm (Strg + Alt + M)', v.muted || v.deaf, toggleMute), b(v.deaf ? 'headoff' : 'head', v.deaf ? 'Wieder zuhören' : 'Taub schalten', v.deaf, () => Voice.setDeaf(!v.deaf)),
      b(v.cam ? 'video' : 'videooff', v.cam ? 'Kamera ausschalten' : 'Kamera einschalten', !!v.cam, toggleCam, 'good'),
      b('screen', v.screen ? 'Bildschirm nicht mehr teilen' : 'Bildschirm teilen', !!v.screen, () => v.screen ? Voice.stopScreen() : Voice.startScreen().catch(e => toast(e.message)), 'good'), b('gear', 'Sprache, Mikrofon und Kamera', false, voiceDialog), b('hang', 'Sprache verlassen', false, () => { Voice.leave(); beep('leave'); }, 'hang')));
  if (bad.length && !social.toldRelay) { social.toldRelay = true; toast('Zu einem Mitglied klappt keine direkte Verbindung. Das liegt am Router oder Anschluss; dafür braucht der Server ein Relais (TURN).'); }
}
function paintTalking() {
  if (!social.root) return;
  for (const e of social.root.querySelectorAll('[data-talk]')) e.classList.toggle('talk', Voice.st.speaking.has(e.dataset.talk));
}
function voiceDialog() {
  let meter = 0;
  modal('Sprache, Mikrofon und Kamera', async body => {
    const v = soc().voice, sel = (list, cur, change, none) => { const s = mk('select', { className: 'text', onchange: () => change(s.value) }, mk('option', { value: '', textContent: none }), list.map(d => mk('option', { value: d.deviceId, textContent: d.label || 'Gerät', selected: d.deviceId === cur }))); return s; };
    const redo = () => Voice.reopenMic().catch(e => toast(e.message));
    const bar = mk('div', { className: 'meter' }, mk('i'), mk('b'));
    const gate = mk('input', { type: 'range', min: 0, max: 100, value: Math.round(v.gate * 1000), oninput: () => { bar.lastChild.style.left = gate.value + '%'; }, onchange: () => saveVoice({ gate: +gate.value / 1000 }) });
    bar.lastChild.style.left = gate.value + '%';
    let dev = { inputs: [], outputs: [], cams: [] }; try { dev = await Voice.devices(); } catch (e) { }
    body.append(field('Mikrofon', sel(dev.inputs, v.input, x => { saveVoice({ input: x }); redo(); }, 'Standard von Windows'), Voice.st.room ? '' : 'Die Namen der Geräte erscheinen, sobald du einmal in einem Sprachraum warst.'),
      field('Ausgabe', sel(dev.outputs, v.output, x => { saveVoice({ output: x }); Voice.setOutput(x); }, 'Standard von Windows')),
      field('Kamera', sel(dev.cams, v.cam, x => { saveVoice({ cam: x }); Voice.reopenCam().catch(e => toast(e.message)); }, 'Standard von Windows'), dev.cams.some(d => d.label) ? '' : 'Die Namen der Kameras erscheinen, sobald du die Kamera einmal eingeschaltet hast.'),
      toggle('Eigenes Bild spiegeln', v.mirror !== false, x => { saveVoice({ mirror: x }); paintStage(); }, 'Nur deine eigene Vorschau, wie in einem Spiegel. Die anderen sehen dich immer richtig herum.'),
      toggle('Echo unterdrücken', v.ec, x => { saveVoice({ ec: x }); redo(); }, 'Verhindert, dass andere sich selbst über deine Lautsprecher hören.'),
      toggle('Rauschen unterdrücken', v.ns, x => { saveVoice({ ns: x }); redo(); }, 'Filtert Lüfter und Tastatur.'),
      toggle('Lautstärke automatisch angleichen', v.agc, x => { saveVoice({ agc: x }); redo(); }),
      toggle('Rauschsperre', v.gateOn, x => saveVoice({ gateOn: x }), 'Sendet nur, wenn du lauter bist als die Schwelle.'),
      field('Schwelle der Rauschsperre', mk('div', null, bar, gate), Voice.st.room ? 'Der Balken zeigt dein Mikrofon. Stell die Schwelle knapp über das Grundrauschen.' : 'Tritt einem Sprachraum bei, um den Pegel zu sehen.'),
      toggle('Töne für Nachrichten und Sprache', soc().sounds, x => saveSoc({ sounds: x })),
      mk('p', { className: 'hint', textContent: 'Strg + Alt + M schaltet das Mikrofon überall in Windows stumm, solange du in einem Sprachraum bist. Ton und Bild laufen direkt zwischen den PCs und sind verschlüsselt; über den Server geht nur der Verbindungsaufbau.' }));
    meter = setInterval(() => { bar.firstChild.style.width = Math.min(100, Voice.st.level * 1000) + '%'; }, 80);
  }, { onClose: () => clearInterval(meter) });
}

// ---- Profil, Darstellung, Sicherheit ----
async function avatarFile(file) {
  if (file.type === 'image/gif') { if (file.size > 500 * 1024) throw new Error('Ein animiertes Profilbild darf höchstens 500 KB haben.'); return file; }
  const bmp = await createImageBitmap(file), c = mk('canvas', { width: 256, height: 256 }), s = Math.min(bmp.width, bmp.height);
  c.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 256, 256);
  return new Promise(res => c.toBlob(res, 'image/webp', .9));
}
function profileDialog() {
  const m = member(net.me.id);
  modal('Dein Profil', (body, close) => {
    const name = mk('input', { className: 'text', maxLength: 24, value: m.name }), status = mk('input', { className: 'text', maxLength: 80, value: m.status, placeholder: 'Zum Beispiel: heute ab 20 Uhr da' }), about = mk('input', { className: 'text', maxLength: 200, value: m.about, placeholder: 'Ein Satz über dich' });
    let color = m.color;
    const file = mk('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', hidden: true }), pic = mk('div', { className: 'pPic' }, avatar(m.id, 'xl'));
    file.onchange = async () => { try { const b = await avatarFile(file.files[0]), r = await fetch(`${NETFILES}/avatar`, { method: 'PUT', body: b, headers: { 'Content-Type': b.type } }); if (!r.ok) throw new Error('Das Bild wurde nicht angenommen.'); toast('Profilbild gespeichert.'); close(); } catch (e) { toast(e.message); } };
    const sw = mk('div', { className: 'swatches' }, ['', '#ffb454', '#ff8a80', '#f78fb3', '#c792ea', '#82aaff', '#7fdbca', '#6fdc8c', '#d6e36b'].map(c => { const b = mk('button', { type: 'button', className: c === color ? 'on' : '', style: c ? `background:${c}` : '', title: c || 'Automatisch', onclick: () => { color = c; for (const x of sw.children) x.classList.toggle('on', x === b); } }); return b; }));
    body.append(file, mk('div', { className: 'pEdit' }, pic, mk('div', { className: 'col' }, mk('button', { className: 'btn', onclick: () => file.click() }, ico('image'), 'Bild oder GIF wählen'), m.av ? mk('button', { className: 'btn', onclick: () => netTry('/v1/avatar/remove', {}, close) }, 'Bild entfernen') : null)),
      field('Name', name), field('Status', status), field('Über dich', about), field('Farbe deines Namens', sw),
      mk('p', { className: 'hint', textContent: 'Dein Profil sehen alle Mitglieder. Es liegt unverschlüsselt auf deinem Server, anders als Nachrichten und Bilder im Chat.' }),
      mk('div', { className: 'actions' }, mk('button', { className: 'btn', onclick: close }, 'Abbrechen'), mk('button', { className: 'btn primary', data: { key: 'fr:psave' }, onclick: async () => {
        try { if (name.value.trim() !== m.name) { await netCall('/v1/me', { name: name.value }); say('netState'); } await netCall('/v1/profile', { status: status.value, about: about.value, color }); close(); } catch (e) { toast(e.message); }
      } }, 'Speichern')));
  }, { cls: 'profile' });
}
function lookDialog() {
  modal('Darstellung', body => {
    const s = soc(), file = mk('input', { type: 'file', accept: 'image/*,video/mp4,video/webm', hidden: true });
    const tiles = mk('div', { className: 'bgPick' }, SocialBg.KINDS.map(([k, t]) => { const b = mk('button', { type: 'button', className: 'bgTile ' + k + (k === s.bg ? ' on' : ''), onclick: () => { if (k === 'custom') return file.click(); saveSoc({ bg: k }); applyLook(); for (const x of tiles.children) x.classList.toggle('on', x === b); } }, mk('i'), mk('span', { textContent: t })); return b; }));
    file.onchange = async () => { const f = file.files[0]; if (!f) return; if (f.size > 80 * 1024 * 1024) return toast('Höchstens 80 MB.'); await SocialStore.put('kv', { blob: f }, 'bg'); saveSoc({ bg: 'custom' }); applyLook(); for (const x of tiles.children) x.classList.toggle('on', x.classList.contains('custom')); };
    const dim = mk('input', { type: 'range', min: 0, max: 90, value: s.dim, oninput: () => { saveSoc({ dim: +dim.value }); applyLook(); } });
    const sw = mk('div', { className: 'swatches' }, ['', '#ffb454', '#ff8a80', '#f78fb3', '#c792ea', '#82aaff', '#7fdbca', '#6fdc8c'].map(c => { const b = mk('button', { type: 'button', className: c === s.accent ? 'on' : '', style: c ? `background:${c}` : '', title: c || 'Standard', onclick: () => { saveSoc({ accent: c }); applyLook(); for (const x of sw.children) x.classList.toggle('on', x === b); } }); return b; }));
    body.append(file, field('Hintergrund', tiles, 'Bewegte Hintergründe laufen nur, solange die Seite Freunde zu sehen ist. Eine eigene Datei (Bild, GIF oder Video) bleibt auf diesem PC.'),
      field('Hintergrund abdunkeln', dim), field('Akzentfarbe', sw),
      toggle('Kompakte Nachrichten', s.compact, x => { saveSoc({ compact: x }); applyLook(); }, 'Weniger Abstand, kleinere Profilbilder.'),
      toggle('Töne', s.sounds, x => saveSoc({ sounds: x })));
  }, { cls: 'look' });
}
function securityDialog() {
  modal('Sicherheit und Geräte', body => {
    const fact = (icon, title, text) => mk('div', { className: 'rowset' }, mk('span', { className: 'rowIco' }, ico(icon)), mk('div', { className: 'tx' }, mk('b', { textContent: title }), mk('span', { textContent: text })));
    body.append(fact('lock', 'Der Server liest nicht mit', 'Nachrichten, Bilder und der Verbindungsaufbau für Sprache und Bildschirm werden auf deinem PC verschlüsselt. Auf dem Server liegt nur Chiffrat; die Raumschlüssel kennt er nicht.'),
      fact('passkey', 'Schlüssel bleiben in Windows', 'Jedes Gerät hat zwei Schlüssel im Schlüsselspeicher von Windows, die sich nicht auslesen lassen. Raumschlüssel werden für jedes Gerät einzeln verpackt.'),
      fact('users', 'Neue Geräte brauchen eine Bestätigung', 'Ein weiteres Gerät eines Mitglieds bekommt die Schlüssel erst, wenn ein schon bekanntes Gerät desselben Mitglieds es unterschrieben hat. So kann auch der Server kein Gerät unterschieben.'),
      fact('refresh', 'Wer geht, liest nicht weiter', 'Wird ein Mitglied oder Gerät entfernt, bekommen die Räume neue Schlüssel. Ältere Nachrichten, die es schon hatte, bleiben für es lesbar.'),
      mk('h6', { textContent: 'Geräte auf diesem Server' }),
      mk('div', { className: 'devs' }, net.members.flatMap(m => E2E.devicesOf(m.id).map(d => mk('div', { className: 'dev' + (d.trusted ? '' : ' bad') }, avatar(m.id, 'xs'), mk('div', null, mk('b', { textContent: `${m.name} · ${d.name}` + (d.device === net.me.device ? ' (dieses Gerät)' : '') }), mk('span', { textContent: d.changed ? 'Schlüssel geändert' : d.trusted ? 'Bekannt' : 'Noch nicht bestätigt' })), mk('code', { textContent: d.code }))))),
      mk('p', { className: 'hint', textContent: 'Grenzen: Wer Mitglied ist, bestimmt der Server über Einladungen. Namen, Profilbilder, wer wann online ist und wie viele Nachrichten es gibt, sieht er. Vergleicht die Codes der Geräte einmal über einen anderen Weg, dann ist auch ein manipulierter Server ausgeschlossen.' }));
  }, { cls: 'wide' });
}

// ---- Seite ----
function joinForm() {
  const inv = mk('input', { className: 'text', placeholder: 'Einladung einfügen (beginnt mit gh1.)', autocomplete: 'off', spellcheck: false, data: { nav: '', key: 'fr:inv' } });
  const name = mk('input', { className: 'text', placeholder: 'Dein Name für die anderen', maxLength: 24, autocomplete: 'off', data: { nav: '', key: 'fr:name' } });
  const go2 = () => {
    if (!inv.value.trim().startsWith('gh1.')) { toast('Füg zuerst die Einladung ein. Sie beginnt mit gh1.'); return inv.focus(); }
    if (name.value.trim().length < 2) { toast('Gib einen Namen mit mindestens zwei Zeichen ein.'); return name.focus(); }
    net.busy = true; net.joinError = ''; say('netJoin', { invite: inv.value.trim(), name: name.value.trim() }); render();
  };
  for (const i of [inv, name]) i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.stopPropagation(); go2(); } });
  return mk('section', { className: 'set' }, mk('h3', { textContent: 'Einem Server beitreten' }),
    mk('p', { className: 'lead', textContent: 'Du brauchst eine Einladung. Die erste gibt der Server beim Start aus, weitere erstellt der Besitzer hier in Game Hub.' }),
    mk('div', { className: 'formCol' }, inv, name, mk('button', { className: 'btn primary', disabled: net.busy, data: { nav: '', key: 'fr:join' }, onclick: go2 }, ico('users'), net.busy ? 'Verbinde …' : 'Beitreten')),
    net.joinError && mk('p', { className: 'callout', textContent: net.joinError }));
}
PAGES.friends = main => {
  const st = net.state, fact = (icon, title, text) => mk('div', { className: 'rowset' }, mk('span', { className: 'rowIco' }, ico(icon)), mk('div', { className: 'tx' }, mk('b', { textContent: title }), mk('span', { textContent: text })));
  const banner = (title, text) => mk('div', { className: 'banner' }, mk('div', { className: 'btx' }, mk('span', { className: 'kick', textContent: 'Freunde' }), mk('h2', { textContent: title }), mk('p', { textContent: text })), illu('freunde'));
  if (!st.configured) {
    SocialBg.apply('none', 0);
    main.replaceChildren(mk('div', { className: 'setPane wide' }, banner('Dein eigener Server', 'Räume, Sprache, Bildschirm und Abgleich laufen über einen Server, der dir gehört. Nachrichten und Bilder sind Ende-zu-Ende verschlüsselt, und nur wer eine Einladung hat, kommt hinein.'),
      mk('div', { className: 'two' }, joinForm(),
        mk('section', { className: 'set' }, mk('h3', { textContent: 'So ist alles gesichert' }),
          fact('lock', 'Verbindung an deinen Server gebunden', 'Die Einladung nennt den Fingerabdruck des Server-Zertifikats. Game Hub verbindet sich nur mit genau diesem Server.'),
          fact('passkey', 'Kein Passwort', 'Jedes Gerät bekommt eigene Schlüssel im Schlüsselspeicher von Windows. Zur Anmeldung unterschreibt es eine Zufallszahl des Servers.'),
          fact('cloud', 'Ende-zu-Ende verschlüsselt', 'Nachrichten, Bilder und der Aufbau von Sprache und Bildschirm werden auf den PCs verschlüsselt. Der Server sieht nur Chiffrat.'),
          fact('users', 'Nur mit Einladung', 'Einladungen gelten einmal und laufen ab. Der Besitzer kann Mitglieder jederzeit entfernen.')))));
    return;
  }
  if (!net.me || net.version < 2) {
    SocialBg.apply('none', 0);
    const text = net.me ? 'Der Server läuft noch mit einer früheren Fassung. Räume, Sprache und Verschlüsselung brauchen die neue Fassung von gamehub-server.js auf dem Server.'
      : st.status.startsWith('fehler: ') ? st.status.slice(8) : st.status === 'verbindet' ? `Verbinde mit ${st.url} …` : `Keine Verbindung zu ${st.url}. Game Hub versucht es weiter.`;
    main.replaceChildren(mk('div', { className: 'empty' }, mk('b', { textContent: net.me ? 'Der Server braucht eine Aktualisierung' : 'Gerade nicht verbunden' }), text,
      mk('div', { className: 'srow center' }, mk('button', { className: 'btn danger', onclick: async () => { if (await ask({ title: 'Server verlassen?', text: 'Dieses Gerät wird abgemeldet und seine Schlüssel werden gelöscht.', ok: 'Verlassen', danger: true })) say('netLeave'); } }, 'Server verlassen'))));
    return;
  }
  if (main.firstElementChild !== (social.root || buildSocial())) {
    main.replaceChildren(social.root); paintAll();
    const want = roomOf(social.room) ? social.room : roomOf(localStorage.getItem('gh-room')) ? localStorage.getItem('gh-room') : net.rooms[0] && net.rooms[0].id;
    if (want) openRoom(want);
  } else { paintServer(); applyLook(); SocialBg.loop(); if (social.room) { markRead(social.room); paintRooms(); } }
};

