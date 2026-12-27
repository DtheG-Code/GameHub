#!/usr/bin/env node
'use strict';
// Game Hub Server: Freunde, Raeume mit verschluesseltem Chat, Sprachchat-Vermittlung, Lobbys und Abgleich.
// Laeuft auf dem eigenen Server. Braucht nur Node.js ab Version 18, keine weiteren Pakete.
//
// Sicherheit in Kuerze:
// - Alles laeuft ueber TLS. Der Server erzeugt ein eigenes Zertifikat; die Einladung nennt dessen Fingerabdruck,
//   und Game Hub verbindet sich nur mit genau diesem Zertifikat.
// - Es gibt keine Passwoerter. Jedes Geraet hat eigene Schluessel, die es nie verlassen. Zur Anmeldung
//   unterschreibt das Geraet eine Zufallszahl des Servers.
// - Beitreten kann nur, wer eine Einladung hat. Einladungen gelten begrenzt oft und begrenzt lange.
// - Nachrichten, Anhaenge und die Vermittlung fuer Sprache und Bildschirm sind Ende-zu-Ende verschluesselt:
//   Der Server speichert und verteilt nur Chiffrat. Die Raumschluessel kennt er nicht; er reicht sie nur
//   fuer jedes Geraet einzeln verpackt weiter.
const https = require('https'), http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), dgram = require('dgram');
const { execFileSync } = require('child_process');

const DATA = path.resolve(process.env.GAMEHUB_DATA || path.join(__dirname, 'data'));
const PORT = +(process.env.GAMEHUB_PORT || 8443);
const PUBLIC_URL = (process.env.GAMEHUB_URL || '').replace(/\/+$/, '');
const TLS = (process.env.GAMEHUB_TLS || 'on') !== 'off';   // off: hinter einem Reverse-Proxy mit eigenem Zertifikat
const STUN_PORT = process.env.GAMEHUB_STUN === 'off' ? 0 : +(process.env.GAMEHUB_STUN_PORT || PORT);
const TURN_URLS = (process.env.GAMEHUB_TURN_URLS || '').split(',').map(s => s.trim()).filter(Boolean);
const TURN_SECRET = process.env.GAMEHUB_TURN_SECRET || '';
const BLOB_TOTAL = Math.max(16, +(process.env.GAMEHUB_BLOB_MB || 2048)) * 1024 * 1024;
const BLOB_MAX = 10 * 1024 * 1024, AVATAR_MAX = 10 * 1024 * 1024;
// Grosse Dateien: in Stuecken von 8 MiB Inhalt (verschluesselt 16 Bytes mehr), bis 5 GiB je Datei. Jedes Stueck geht als Strom
// direkt auf die Platte und von dort wieder hinaus; im Speicher liegt nie mehr als der Puffer des Stroms.
const envNum = (name, def, min) => { const v = process.env[name]; const n = v === undefined || v === '' ? def : +v; return Number.isFinite(n) ? Math.max(min, n) : def; };
const FILE_PART = 8 * 1024 * 1024 + 16, FILE_PARTS = 640, FILE_MAX = FILE_PARTS * FILE_PART;
const FILE_TOTAL = envNum('GAMEHUB_FILES_GB', 50, 1) * 1024 ** 3;          // alle grossen Dateien zusammen
const FILE_USER = envNum('GAMEHUB_FILES_USER_GB', 20, 1) * 1024 ** 3;      // Anteil eines Mitglieds
const FILE_DAYS = envNum('GAMEHUB_FILES_DAYS', 30, 0);                     // danach verschwindet die Datei (0: bleibt, bis die Nachricht geloescht wird)
const FILE_IDLE = 2 * 3600e3, FILE_RESERVE = 2 * 1024 ** 3, FILE_OPEN = 3; // unfertige Uploads: Frist ohne neues Stueck; Platz, der auf der Platte frei bleiben muss; unfertige je Mitglied
// Verlauf: Alles bleibt auf der Platte (bis zur Obergrenze je Raum), im Speicher liegen nur die juengsten Nachrichten
const HISTORY_MEM = 400, HISTORY_MEM_BYTES = 1024 * 1024, HISTORY_STEP = 256, HISTORY_STEP_BYTES = 256 * 1024, HISTORY_PAGE_BYTES = 1024 * 1024, HISTORY_DISK = Math.max(4, +(process.env.GAMEHUB_HISTORY_MB || 64)) * 1024 * 1024;
const VERSION = 4;

// ---- kleine Helfer ----
const b64u = buf => Buffer.from(buf).toString('base64url');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const rand = n => b64u(crypto.randomBytes(n));
const now = () => Date.now();
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const isId = s => typeof s === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(s);
const isB64 = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max && /^[A-Za-z0-9+/=_-]+$/.test(s);
const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
class Fail extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

// ---- Zustand auf der Platte: Mitglieder, Einladungen, Abgleich, Raeume, verpackte Raumschluessel ----
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const ROOM_DIR = path.join(DATA, 'rooms'), BLOB_DIR = path.join(DATA, 'blobs'), AVATAR_DIR = path.join(DATA, 'avatars'), FILE_DIR = path.join(DATA, 'files');
for (const d of [ROOM_DIR, BLOB_DIR, AVATAR_DIR, FILE_DIR]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
const STATE_FILE = path.join(DATA, 'state.json');
let state = { serverId: rand(16), users: {}, invites: {}, sync: {}, rooms: {}, keys: {}, blobs: {}, files: {}, roles: {}, seq: 0 };
try { state = Object.assign(state, JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))); } catch (e) { if (e.code !== 'ENOENT') { console.error('state.json ist beschaedigt: ' + e.message); process.exit(1); } }
// Tabellen ohne geerbte Eigenschaften: Eine Kennung wie "constructor" oder "__proto__" trifft so nie etwas.
const bare = o => Object.assign(Object.create(null), o);
for (const k of ['users', 'invites', 'sync', 'rooms', 'keys', 'blobs', 'files', 'roles']) state[k] = bare(state[k]);
for (const u of Object.values(state.users)) { u.devices = bare(u.devices); u.profile = u.profile || {}; u.roles = Array.isArray(u.roles) ? u.roles : []; }
for (const k of Object.keys(state.keys)) { state.keys[k] = bare(state.keys[k]); for (const e of Object.values(state.keys[k])) e.wraps = bare(e.wraps); }
let saveTimer = null;
function writeState() { const tmp = STATE_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 }); fs.renameSync(tmp, STATE_FILE); }
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(writeState, 200); }
function flush() { clearTimeout(saveTimer); try { writeState(); } catch (e) { console.error(e.message); } }

// ---- Verlauf der Raeume: je Raum eine Datei mit einer Zeile je Nachricht (nur Chiffrat) ----
// Im Speicher: die juengsten Nachrichten (begrenzt nach Anzahl und Groesse) und ein grobes Verzeichnis
// (ein Eintrag je 256 Zeilen oder 256 KB, mit Nummer und Stelle in der Datei). Aeltere Seiten liest der Server bei Bedarf
// abschnittsweise von der Platte. Keine Stelle hier liest eine ganze Datei in den Speicher: Laden und Verdichten gehen
// mit zwei festen Puffern von je 1 MB hindurch und legen dabei keine Kopien der Zeilen an.
// Eine geloeschte Nachricht wird an Ort und Stelle mit Leerzeichen ueberschrieben; solche Zeilen zaehlen nirgends mit
// und verschwinden beim naechsten Verdichten ganz.
const history = new Map();
const roomFile = id => path.join(ROOM_DIR, id + '.jsonl');
const emptyHistory = () => ({ mem: [], memBytes: 0, index: [], size: 0, count: 0, dead: 0, gapLines: 0, gapBytes: 0 });
const IO_IN = Buffer.allocUnsafe(1 << 20), IO_OUT = Buffer.allocUnsafe(1 << 20);   // Arbeitspuffer; nichts hier laeuft verschachtelt oder nebenlaeufig
const parseLine = s => { try { const m = JSON.parse(s); return m && m.id > 0 ? m : null; } catch (e) { return null; } };
const msgSize = m => (typeof m.ct === 'string' ? m.ct.length : 0) + 300;
const writeAll = (fd, buf, pos) => { for (let o = 0; o < buf.length;) o += fs.writeSync(fd, buf, o, buf.length - o, pos == null ? null : pos + o); };
// Verzeichnis: ein neuer Eintrag, sobald seit dem letzten 256 Zeilen oder 256 KB vergangen sind
const indexDue = h => !h.index.length || h.gapLines >= HISTORY_STEP || h.gapBytes >= HISTORY_STEP_BYTES;
const indexMark = (h, id, pos) => { h.index.push({ id, pos }); h.gapLines = 0; h.gapBytes = 0; };
// Schneidet eine Liste vorn ab: Es bleiben die juengsten, hoechstens HISTORY_MEM Stueck und HISTORY_MEM_BYTES (mindestens eines).
function keepNewest(list, size) {
  let i = list.length, b = 0;
  while (i > 0 && (i === list.length || (list.length - i < HISTORY_MEM && b + size(list[i - 1]) <= HISTORY_MEM_BYTES))) b += size(list[--i]);
  list.splice(0, i); return b;
}
// Geht zeilenweise durch eine Datei. fn(zeile, stelle): Die Zeile ist ein Ausschnitt des Lesepuffers und nur waehrend des
// Aufrufs gueltig. Eine letzte Zeile ohne Zeilenende (abgebrochenes Schreiben) wird nicht gemeldet; cut nennt dann ihre Stelle.
function eachLine(file, fn) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch (e) { if (e.code === 'ENOENT') return { size: 0, cut: -1 }; throw e; }
  let rest = [], off = 0, lineStart = 0;
  try {
    for (let n; (n = fs.readSync(fd, IO_IN, 0, IO_IN.length, off)) > 0; off += n) {
      let start = 0;
      for (let end; (end = IO_IN.indexOf(10, start)) >= 0 && end < n; start = end + 1) {
        let line = IO_IN.subarray(start, end);
        if (rest.length) { rest.push(line); line = Buffer.concat(rest); rest = []; }
        if (line.length) fn(line, lineStart);
        lineStart = off + end + 1;
      }
      if (start < n) rest.push(Buffer.from(IO_IN.subarray(start, n)));
    }
  } finally { fs.closeSync(fd); }
  return { size: off, cut: rest.length ? lineStart : -1 };
}
// Liest einen Abschnitt der Datei und gibt die Nachrichten darin zurueck, jede mit Stelle und Laenge ihrer Zeile.
// Mit skipFirst gilt die erste Zeile als angeschnitten und wird uebergangen.
function readSpan(fd, from, to, skipFirst) {
  const buf = Buffer.allocUnsafe(Math.max(0, to - from)), list = [];
  if (buf.length) fs.readSync(fd, buf, 0, buf.length, from);
  let pos = 0; if (skipFirst) { pos = buf.indexOf(10) + 1; if (!pos) return list; }
  while (pos < buf.length) {
    let end = buf.indexOf(10, pos); if (end < 0) end = buf.length;
    if (end > pos && buf[pos] === 123) { const m = parseLine(buf.toString('utf8', pos, end)); if (m) list.push({ m, pos: from + pos, len: end - pos }); }
    pos = end + 1;
  }
  return list;
}
// Die juengsten Nachrichten vom Ende der Datei: Das ist der Teil, der im Speicher liegt
function loadTail(h, file) {
  h.mem = []; h.memBytes = 0; if (!h.size) return;
  const from = Math.max(0, h.size - HISTORY_MEM_BYTES - 65536), fd = fs.openSync(file, 'r');
  try { h.mem = readSpan(fd, from, h.size, from > 0).map(x => x.m); } finally { fs.closeSync(fd); }
  h.memBytes = keepNewest(h.mem, msgSize);
}
function loadHistory(id) {
  let h = emptyHistory(); const file = roomFile(id);
  try {
    const r = eachLine(file, (line, pos) => {
      if (line[0] !== 123) h.dead += line.length;   // geloeschte Nachricht
      else { if (indexDue(h)) { const m = parseLine(line.toString('utf8')); if (m) indexMark(h, m.id, pos); } h.count++; }
      h.gapLines++; h.gapBytes += line.length + 1;
    });
    h.size = r.size;
    if (r.cut >= 0) { fs.truncateSync(file, r.cut); h.size = r.cut; console.error('Verlauf ' + id + ': unvollstaendige letzte Zeile entfernt'); }
    loadTail(h, file);
  } catch (e) {
    console.error('Verlauf ' + id + ' ist nicht lesbar: ' + e.message);
    h = emptyHistory(); try { h.size = fs.statSync(file).size; } catch (x) { }   // Neues wird hinten angefuegt, Altes bleibt unberuehrt liegen
  }
  history.set(id, h);
}
function appendHistory(id, m) {
  const h = history.get(id), line = JSON.stringify(m) + '\n', len = Buffer.byteLength(line);
  fs.appendFileSync(roomFile(id), line, { mode: 0o600 });
  if (indexDue(h)) indexMark(h, m.id, h.size);
  h.size += len; h.count++; h.gapLines++; h.gapBytes += len; h.mem.push(m); h.memBytes += msgSize(m);
  if (h.mem.length > HISTORY_MEM * 1.5 || h.memBytes > HISTORY_MEM_BYTES * 1.5) h.memBytes = keepNewest(h.mem, msgSize);
  // Obergrenze erreicht: die aeltesten Nachrichten weichen, bis die Datei wieder bei vier Fuenfteln liegt
  if (h.size > HISTORY_DISK) { try { compactHistory(id, h.size - Math.floor(HISTORY_DISK * 0.8)); } catch (e) { console.error('Verlauf ' + id + ' kuerzen: ' + e.message); } }
}
// Schreibt die Datei Stueck fuer Stueck neu: ohne die geloeschten Zeilen und ohne die aeltesten Nachrichten im Umfang von dropBytes.
// Was wegfaellt, nimmt seine Anhaenge mit. Scheitert etwas, bleibt die bisherige Datei unveraendert.
function compactHistory(id, dropBytes) {
  const file = roomFile(id), tmp = file + '.tmp', h = emptyHistory(), gone = [], goneFiles = []; let held = 0, dropped = 0;
  const out = fs.openSync(tmp, 'w', 0o600);
  try {
    eachLine(file, line => {
      if (line[0] !== 123) return;
      const len = line.length + 1;
      if (dropped < dropBytes) {
        dropped += len;
        if (line.includes('"blobs"') || line.includes('"files"')) {
          const m = parseLine(line.toString('utf8'));
          if (m && Array.isArray(m.blobs)) gone.push(...m.blobs.filter(isId));
          if (m && Array.isArray(m.files)) goneFiles.push(...m.files.filter(isId));
        }
        return;
      }
      if (indexDue(h)) { const m = parseLine(line.toString('utf8')); if (m) indexMark(h, m.id, h.size); }
      if (held + len > IO_OUT.length) { writeAll(out, IO_OUT.subarray(0, held)); held = 0; }
      if (len > IO_OUT.length) writeAll(out, Buffer.concat([line, Buffer.from('\n')]));   // uebergrosse Zeile; entsteht im Betrieb nicht
      else { line.copy(IO_OUT, held); IO_OUT[held + len - 1] = 10; held += len; }
      h.size += len; h.count++; h.gapLines++; h.gapBytes += len;
    });
    if (held) writeAll(out, IO_OUT.subarray(0, held));
    fs.fsyncSync(out);
  } catch (e) { try { fs.closeSync(out); } catch (x) { } try { fs.unlinkSync(tmp); } catch (x) { } throw e; }
  fs.closeSync(out); fs.renameSync(tmp, file);
  try { loadTail(h, file); } catch (e) { console.error('Verlauf ' + id + ': ' + e.message); }
  history.set(id, h); dropBlobs(gone); dropFiles(goneFiles);
}
const spanEnd = (h, k) => k + 1 < h.index.length ? h.index[k + 1].pos : h.size;
// Eine Seite: die juengsten der Liste, hoechstens n Stueck und rund 1 MB (mindestens eine)
function pageOf(list, n, more) {
  let i = list.length, b = 0;
  while (i > 0 && list.length - i < n && (i === list.length || b + msgSize(list[i - 1]) <= HISTORY_PAGE_BYTES)) b += msgSize(list[--i]);
  return { messages: list.slice(i), more: more || i > 0 };
}
// Bis zu n Nachrichten vor der Nummer before, aufsteigend
function readHistory(id, before, n) {
  const h = history.get(id);
  let end = h.mem.length; while (end > 0 && h.mem[end - 1].id >= before) end--;
  if (h.mem.length === h.count || !h.index.length) return pageOf(h.mem.slice(0, end), n, false);
  if (end - n >= 0) return pageOf(h.mem.slice(end - n, end), n, true);
  let k = h.index.length - 1; while (k > 0 && h.index[k].id >= before) k--;
  // Von dort abschnittsweise rueckwaerts, bis genug beisammen ist (geloeschte Zeilen zaehlen nicht)
  let list = [], bytes = 0, first = k + 1; const fd = fs.openSync(roomFile(id), 'r');
  try {
    while (first > 0 && list.length <= n && bytes <= HISTORY_PAGE_BYTES) {
      const part = readSpan(fd, h.index[--first].pos, spanEnd(h, first)).map(x => x.m).filter(m => m.id < before);
      for (const m of part) bytes += msgSize(m);
      list = part.concat(list);
    }
  } finally { fs.closeSync(fd); }
  return pageOf(list, n, first > 0);
}
// Sucht eine Nachricht in der Datei: liefert sie samt Stelle und Laenge ihrer Zeile
function findMessage(id, msgId) {
  const h = history.get(id); if (!h.index.length) return null;
  let k = h.index.length - 1; while (k > 0 && h.index[k].id > msgId) k--;
  const fd = fs.openSync(roomFile(id), 'r');
  try { return readSpan(fd, h.index[k].pos, spanEnd(h, k)).find(x => x.m.id === msgId) || null; } finally { fs.closeSync(fd); }
}
// Loescht eine Nachricht: Ihre Zeile wird in der Datei mit Leerzeichen ueberschrieben, das Chiffrat ist damit von der Platte.
// Die Datei wird dafuer nicht neu geschrieben; erst wenn sich viel Geloeschtes angesammelt hat, wird verdichtet.
function deleteMessage(id, hit) {
  const h = history.get(id), fd = fs.openSync(roomFile(id), 'r+');
  try { writeAll(fd, Buffer.alloc(hit.len, 32), hit.pos); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  h.dead += hit.len; h.count--;
  const i = h.mem.findIndex(m => m.id === hit.m.id); if (i >= 0) { h.memBytes -= msgSize(h.mem[i]); h.mem.splice(i, 1); }
  dropBlobs(Array.isArray(hit.m.blobs) ? hit.m.blobs.filter(isId) : []);
  dropFiles(Array.isArray(hit.m.files) ? hit.m.files.filter(isId) : []);
  if (h.dead > Math.max(1 << 20, h.size / 4)) { try { compactHistory(id, 0); } catch (e) { console.error('Verlauf ' + id + ' verdichten: ' + e.message); } }
}
function dropBlobs(ids) { for (const b of ids || []) if (own(state.blobs, b)) { try { fs.unlinkSync(path.join(BLOB_DIR, b)); } catch (e) { } delete state.blobs[b]; } save(); }
const blobTotal = () => Object.values(state.blobs).reduce((n, b) => n + b.size, 0);
// Grosse Dateien: je Datei eine Datei auf der Platte, die Stuecke liegen darin hintereinander an fester Stelle.
// Gezaehlt wird die angemeldete Groesse, nicht das schon Angekommene: So kann kein Upload den Platz eines anderen nehmen.
const filePath = id => path.join(FILE_DIR, id);
const fileOf = id => isId(id) && own(state.files, id) ? state.files[id] : null;
const fileTotal = uid => Object.values(state.files).reduce((n, f) => n + (!uid || f.user === uid ? f.size : 0), 0);
function dropFiles(ids) {
  let any = false;
  for (const f of ids || []) if (own(state.files, f)) { try { fs.unlinkSync(filePath(f)); } catch (e) { } delete state.files[f]; any = true; }
  if (any) save();
}
// Freier Platz auf der Platte des Datenordners (unbekannt: keine Auskunft, dann zaehlt nur die Obergrenze)
function diskFree() { try { const s = fs.statfsSync(DATA); return Number(s.bavail) * Number(s.bsize); } catch (e) { return Infinity; } }
const writing = new Set();    // Dateien, in die gerade ein Stueck geschrieben wird

// ---- Zustand im Speicher: Sitzungen, wer online ist, Lobbys, Sprache ----
const sessions = new Map();   // Hash des Tokens -> { user, device, exp }
const nonces = new Map();     // Zufallszahl -> { user, device, exp }
const streams = new Map();    // Mitglied -> Menge offener Ereignisverbindungen
const playing = new Map();    // Mitglied -> { game, at }
const lobbies = new Map();    // Lobby-Nummer -> Lobby
const voice = new Map();      // Raum -> Map(Mitglied -> { device, muted, deaf, screen })
const limits = new Map();     // Zaehler gegen Ausprobieren und Ueberfluten

function limit(key, max, ms) {
  const t = now(), e = limits.get(key);
  if (!e || e.reset < t) { limits.set(key, { n: 1, reset: t + ms }); return; }
  if (++e.n > max) throw new Fail(429, 'zu_viele_anfragen');
}
setInterval(() => {
  const t = now();
  for (const [k, e] of limits) if (e.reset < t) limits.delete(k);
  for (const [k, e] of nonces) if (e.exp < t) nonces.delete(k);
  for (const [k, e] of sessions) if (e.exp < t) sessions.delete(k);
  for (const [k, e] of Object.entries(state.invites)) if (e.expires < t) { delete state.invites[k]; save(); }
  for (const [id, l] of lobbies) if (!l.members.length || t - l.created > 12 * 3600e3) closeLobby(id);
  // Hochgeladene Anhaenge, zu denen nach einer Stunde keine Nachricht gehoert, wieder entfernen
  dropBlobs(Object.entries(state.blobs).filter(([, b]) => !b.msg && t - b.at > 3600e3).map(([k]) => k));
  // Grosse Dateien: unfertige Uploads ohne neues Stueck seit zwei Stunden und Dateien, deren Frist um ist
  dropFiles(Object.entries(state.files).filter(([k, f]) => !writing.has(k) && (f.msg ? f.until > 0 && f.until < t : t - f.at > FILE_IDLE)).map(([k]) => k));
}, 30000).unref();

// ---- Zertifikat ----
let fingerprint = '';
function tlsOptions() {
  const key = path.join(DATA, 'key.pem'), cert = path.join(DATA, 'cert.pem');
  if (!fs.existsSync(key) || !fs.existsSync(cert)) {
    try {
      execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', cert, '-days', '3650', '-subj', '/CN=Game Hub Server'], { stdio: 'ignore' });
      fs.chmodSync(key, 0o600);
    } catch (e) { console.error('Kein Zertifikat vorhanden und openssl liess sich nicht starten. Lege key.pem und cert.pem in ' + DATA + ' ab oder installiere openssl.'); process.exit(1); }
  }
  const pem = fs.readFileSync(cert);
  fingerprint = new crypto.X509Certificate(pem).fingerprint256.replace(/:/g, '').toLowerCase();
  return { key: fs.readFileSync(key), cert: pem, minVersion: 'TLSv1.2' };
}

// ---- Einladungen ----
function newInvite(kind, hours, uses, extra) {
  const code = rand(18);
  state.invites[sha256(code)] = Object.assign({ kind, expires: now() + hours * 3600e3, uses }, extra);
  save();
  return 'gh1.' + b64u(JSON.stringify({ u: PUBLIC_URL, f: TLS ? fingerprint : '', c: code }));
}

function ownerInvite() {
  for (const [k, e] of Object.entries(state.invites)) if (e.kind === 'owner') delete state.invites[k];   // eine neue ersetzt die alte
  return newInvite('owner', 48, 1);
}

// ---- Ereignisse an verbundene Geraete ----
const online = id => streams.has(id) && streams.get(id).size > 0;
function send(res, type, data) {
  if (res.writableLength > 1048576) { res.destroy(); return; }   // Empfaenger nimmt nichts mehr ab: trennen statt puffern
  res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
}
function push(ids, type, data, device) {
  for (const id of ids || streams.keys()) for (const res of streams.get(id) || []) if (!device || res.gh === device) send(res, type, data);
}
const memberList = () => Object.values(state.users).map(u => ({ id: u.id, name: u.name, role: u.role, roles: u.roles.filter(r => own(state.roles, r)), online: online(u.id), joined: u.added,
  game: online(u.id) && playing.has(u.id) ? playing.get(u.id).game : null, since: online(u.id) && playing.has(u.id) ? playing.get(u.id).at : 0,
  status: u.profile.status || '', color: u.profile.color || '', about: u.profile.about || '', av: u.profile.av || 0, bn: u.profile.bn || 0,
  c2: u.profile.c2 || '', deco: u.profile.deco || '', effect: u.profile.effect || '', emoji: u.profile.emoji || '', pron: u.profile.pron || '', recent: u.profile.recent || [] }))
  .sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
const deviceList = () => Object.values(state.users).flatMap(u => Object.entries(u.devices).map(([id, d]) => ({ user: u.id, device: id, name: d.name, pub: d.pub, enc: d.enc || '', encSig: d.encSig || '', endorse: d.endorse || null, added: d.added })));
const lobbyView = l => ({ id: l.id, title: l.title, game: l.game, kind: l.kind, max: l.max, open: l.open, host: l.host, members: l.members, ready: l.ready, invited: l.invited });
const lobbiesFor = id => [...lobbies.values()].filter(l => l.open || l.members.includes(id) || l.invited.includes(id)).map(lobbyView);
function pushMembers() { push(null, 'members', memberList()); }
function pushDevices() { push(null, 'devices', deviceList()); }
function pushLobbies() { for (const id of streams.keys()) push([id], 'lobbies', lobbiesFor(id)); }
function closeLobby(id) { lobbies.delete(id); pushLobbies(); }
function leaveLobbies(user) {
  for (const l of lobbies.values()) {
    if (!l.members.includes(user)) continue;
    l.members = l.members.filter(m => m !== user); delete l.ready[user];
    if (l.host === user || !l.members.length) lobbies.delete(l.id);
  }
}

// ---- Rollen und Rechte ----
// Der Besitzer darf alles. Rollen geben einzelne Rechte weiter: invite (einladen), rooms (Raeume verwalten),
// messages (fremde Nachrichten loeschen), members (Mitglieder entfernen).
const PERMS = ['invite', 'rooms', 'messages', 'members'];
const can = (u, p) => u.role === 'owner' || (u.roles || []).some(id => own(state.roles, id) && state.roles[id].perms[p]);
const roleList = () => Object.values(state.roles).sort((a, b) => a.at - b.at).map(r => ({ id: r.id, name: r.name, color: r.color, perms: r.perms }));
function pushRoles() { push(null, 'roles', roleList()); pushMembers(); }

// ---- Raeume ----
const canSee = (r, uid) => !r.private || r.members.includes(uid);
const audience = r => Object.values(state.users).filter(u => canSee(r, u.id)).map(u => u.id);
const audienceDevices = r => Object.values(state.users).filter(u => canSee(r, u.id)).flatMap(u => Object.entries(u.devices).filter(([, d]) => d.enc).map(([id]) => id));
const lastId = id => { const h = history.get(id); return h && h.mem.length ? h.mem[h.mem.length - 1].id : 0; };
const roomView = r => ({ id: r.id, name: r.name, topic: r.topic, icon: r.icon, kind: r.kind, private: !!r.private, members: r.private ? r.members : null, epoch: r.epoch, by: r.by, at: r.created, last: lastId(r.id) });
const roomsFor = uid => Object.values(state.rooms).filter(r => canSee(r, uid)).sort((a, b) => a.created - b.created).map(roomView);
function pushRooms() { for (const id of streams.keys()) push([id], 'rooms', roomsFor(id)); }
function room(id, user) { const r = typeof id === 'string' && own(state.rooms, id) ? state.rooms[id] : null; if (!r || !canSee(r, user.id)) throw new Fail(404, 'raum_unbekannt'); return r; }
function newRoom(name, kind, by, extra) {
  const r = Object.assign({ id: rand(9), name, topic: '', icon: '', kind, private: false, members: [], epoch: 1, by, created: now() }, extra);
  state.rooms[r.id] = r; state.keys[r.id] = bare({}); history.set(r.id, emptyHistory()); save();
  return r;
}
function removeRoom(id) {
  dropBlobs(Object.entries(state.blobs).filter(([, b]) => b.room === id).map(([k]) => k));
  dropFiles(Object.entries(state.files).filter(([, f]) => f.room === id).map(([k]) => k));
  for (const [u] of voice.get(id) || []) push([u], 'kicked', { room: id });
  voice.delete(id); history.delete(id); delete state.rooms[id]; delete state.keys[id];
  try { fs.unlinkSync(roomFile(id)); } catch (e) { }
  save(); pushRooms(); pushVoice();
}
// Jemand darf nicht mehr mitlesen: Der Raum bekommt eine neue Schluesselnummer. Die naechste Nachricht braucht einen neuen Schluessel.
function rotate(r) { r.epoch++; save(); }
function forgetDevices(ids) { for (const k of Object.values(state.keys)) for (const e of Object.values(k)) for (const d of ids) delete e.wraps[d]; }

// ---- Sprache ----
const voiceFor = uid => { const o = {}; for (const [rid, m] of voice) if (own(state.rooms, rid) && canSee(state.rooms[rid], uid)) o[rid] = [...m].map(([user, v]) => Object.assign({ user }, v)); return o; };
function pushVoice() { for (const id of streams.keys()) push([id], 'voice', voiceFor(id)); }
function leaveVoice(user, device) {
  let changed = false;
  for (const [rid, m] of voice) { const v = m.get(user); if (v && (!device || v.device === device)) { m.delete(user); changed = true; if (!m.size) voice.delete(rid); } }
  return changed;
}
function iceServers(user) {
  const host = PUBLIC_URL ? new URL(PUBLIC_URL).hostname : '', list = [];
  if (STUN_PORT && host) list.push({ urls: `stun:${host.includes(':') ? `[${host}]` : host}:${STUN_PORT}` });
  if (TURN_URLS.length && TURN_SECRET) {
    // Zugang fuer das Relais, der nach sechs Stunden verfaellt (das uebliche Verfahren von coturn mit gemeinsamem Geheimnis)
    const username = `${Math.floor(now() / 1000) + 6 * 3600}:${user.id}`;
    list.push({ urls: TURN_URLS, username, credential: crypto.createHmac('sha1', TURN_SECRET).update(username).digest('base64') });
  }
  return list;
}

// ---- Anfragen ----
function auth(req) {
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || '');
  const s = m && sessions.get(sha256(m[1]));
  const u = s && s.exp > now() && state.users[s.user];
  if (!u || !u.devices[s.device]) throw new Fail(401, 'nicht_angemeldet');
  return { user: u, device: s.device };
}

function importKey(pub) {
  let key;
  try { key = crypto.createPublicKey({ key: Buffer.from(String(pub), 'base64'), format: 'der', type: 'spki' }); } catch (e) { throw new Fail(400, 'schluessel_ungueltig'); }
  if (key.asymmetricKeyType !== 'ec' || (key.asymmetricKeyDetails || {}).namedCurve !== 'prime256v1') throw new Fail(400, 'schluessel_ungueltig');
  return key;
}
const verify = (pub, text, sig) => { try { return crypto.verify('sha256', Buffer.from(text), { key: importKey(pub), dsaEncoding: 'ieee-p1363' }, Buffer.from(String(sig), 'base64')); } catch (e) { return false; } };

const routes = {
  // Ohne Anmeldung: beitreten und anmelden
  'POST /v1/register': (req, b, c) => {
    limit('reg:' + c.ip, 10, 600e3);
    const inv = typeof b.invite === 'string' && state.invites[sha256(b.invite)];
    if (!inv || inv.expires < now() || inv.uses < 1) throw new Fail(403, 'einladung_ungueltig');
    importKey(b.pub);
    const name = clean(b.name, 24), device = rand(9);
    if (name.length < 2) throw new Fail(400, 'name_zu_kurz');
    let user;
    if (inv.kind === 'device') {
      user = state.users[inv.user];
      if (!user) throw new Fail(403, 'einladung_ungueltig');
      if (Object.keys(user.devices).length >= 8) throw new Fail(400, 'zu_viele_geraete');
    } else {
      if (Object.keys(state.users).length >= 64) throw new Fail(400, 'server_voll');
      user = { id: rand(9), name, role: inv.kind === 'owner' ? 'owner' : 'member', roles: [], devices: bare({}), profile: {}, added: now() };
      state.users[user.id] = user;
    }
    user.devices[device] = { pub: String(b.pub), name: clean(b.device, 32) || 'PC', added: now() };
    if (--inv.uses < 1) delete state.invites[sha256(b.invite)];
    save(); pushMembers();
    return { userId: user.id, deviceId: device, name: user.name, role: user.role, serverId: state.serverId };
  },
  'POST /v1/challenge': (req, b, c) => {
    limit('auth:' + c.ip, 30, 60e3);
    if (!isId(b.userId) || !isId(b.deviceId)) throw new Fail(400, 'eingabe_ungueltig');
    if (nonces.size > 5000) throw new Fail(429, 'zu_viele_anfragen');
    const nonce = rand(32);   // auch fuer unbekannte Mitglieder: so verraet die Antwort nicht, wen es gibt
    nonces.set(nonce, { user: b.userId, device: b.deviceId, exp: now() + 60e3 });
    return { nonce, serverId: state.serverId };
  },
  'POST /v1/login': (req, b, c) => {
    limit('auth:' + c.ip, 30, 60e3);
    const n = typeof b.nonce === 'string' && nonces.get(b.nonce);
    nonces.delete(b.nonce);
    const user = n && n.exp > now() && n.user === b.userId && n.device === b.deviceId && state.users[n.user];
    const dev = user && user.devices[n.device];
    // Unterschrieben wird Zufallszahl plus Kennung dieses Servers: Die Unterschrift taugt nirgends sonst.
    if (!dev || !verify(dev.pub, `gamehub-login-v1\n${state.serverId}\n${user.id}\n${n.device}\n${b.nonce}`, b.sig)) throw new Fail(401, 'anmeldung_fehlgeschlagen');
    const token = rand(32);
    sessions.set(sha256(token), { user: user.id, device: n.device, exp: now() + 12 * 3600e3 });
    return { token, expires: 12 * 3600, name: user.name, role: user.role };
  },

  // Mit Anmeldung
  'GET /v1/events': (req, b, c) => {
    const { user, device } = auth(req), res = c.res;
    limit('ev:' + user.id, 30, 60e3);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    if (!streams.has(user.id)) streams.set(user.id, new Set());
    const set = streams.get(user.id);
    if (set.size >= 8) for (const old of set) { old.end(); set.delete(old); break; }
    res.gh = device; set.add(res);
    send(res, 'hello', { me: { id: user.id, name: user.name, role: user.role, device }, members: memberList(), devices: deviceList(), lobbies: lobbiesFor(user.id), rooms: roomsFor(user.id), voice: voiceFor(user.id), roles: roleList(), version: VERSION, files: { max: FILE_PARTS * (FILE_PART - 16), part: FILE_PART - 16, days: FILE_DAYS } });
    const beat = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => {
      clearInterval(beat); set.delete(res);
      if (![...set].some(r => r.gh === device) && leaveVoice(user.id, device)) pushVoice();
      if (!set.size) { streams.delete(user.id); playing.delete(user.id); leaveLobbies(user.id); pushLobbies(); }
      pushMembers();
    });
    pushMembers();
    return null;   // Verbindung bleibt offen
  },
  'POST /v1/presence': (req, b) => {
    const { user } = auth(req), game = clean(b.game, 80), cur = playing.get(user.id);
    limit('pres:' + user.id, 30, 60e3);
    if (!game) playing.delete(user.id); else if (!cur || cur.game !== game) playing.set(user.id, { game, at: now() });
    // Zuletzt gespielt: nur, wenn das Mitglied es teilt (Liste) oder zurueckzieht (null)
    if (Array.isArray(b.recent)) { user.profile.recent = b.recent.slice(0, 6).map(x => ({ name: clean(x && x.name, 80), at: +(x && x.at) || 0 })).filter(x => x.name); save(); }
    else if (b.recent === null && user.profile.recent) { delete user.profile.recent; save(); }
    pushMembers();
    return {};
  },
  'POST /v1/me': (req, b) => {
    const { user } = auth(req), name = clean(b.name, 24);
    if (name.length < 2) throw new Fail(400, 'name_zu_kurz');
    user.name = name; save(); pushMembers();
    return { name };
  },
  // Profil: das, was man allen auf dem Server zeigt. Es ist nicht verschluesselt.
  'POST /v1/profile': (req, b) => {
    const { user } = auth(req);
    limit('prof:' + user.id, 30, 600e3);
    const hex = v => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : '', tag = v => typeof v === 'string' && /^[a-z0-9-]{1,20}$/.test(v) ? v : '';
    Object.assign(user.profile, { status: clean(b.status, 80), about: clean(b.about, 200), color: hex(b.color), c2: hex(b.c2), deco: tag(b.deco), effect: tag(b.effect), emoji: clean(b.emoji, 8), pron: clean(b.pron, 24) });
    save(); pushMembers();
    return {};
  },
  'PUT /v1/avatar': (req, buf) => {
    const { user } = auth(req), type = String(req.headers['content-type'] || '').split(';')[0];
    limit('av:' + user.id, 10, 600e3);
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(type) || !buf.length) throw new Fail(415, 'kein_bild');
    fs.writeFileSync(path.join(AVATAR_DIR, user.id), buf, { mode: 0o600 });
    Object.assign(user.profile, { av: (user.profile.av || 0) + 1, avType: type });
    save(); pushMembers();
    return { av: user.profile.av };
  },
  'POST /v1/avatar/remove': (req) => {
    const { user } = auth(req);
    try { fs.unlinkSync(path.join(AVATAR_DIR, user.id)); } catch (e) { }
    Object.assign(user.profile, { av: 0, avType: '' }); save(); pushMembers();
    return {};
  },
  'GET /v1/avatar': (req, b, c) => {
    auth(req);
    const u = c.q.get('u'), user = isId(u) && own(state.users, u) ? state.users[u] : null;
    if (!user || !user.profile.av) throw new Fail(404, 'unbekannt');
    const file = path.join(AVATAR_DIR, user.id);
    if (!fs.existsSync(file)) throw new Fail(404, 'unbekannt');
    c.res.writeHead(200, { 'Content-Type': user.profile.avType, 'Content-Length': fs.statSync(file).size });
    fs.createReadStream(file).on('error', () => c.res.destroy()).pipe(c.res);
    return null;
  },
  // Banner im Profil: Bild oder animiertes GIF
  'PUT /v1/banner': (req, buf) => {
    const { user } = auth(req), type = String(req.headers['content-type'] || '').split(';')[0];
    limit('av:' + user.id, 10, 600e3);
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(type) || !buf.length) throw new Fail(415, 'kein_bild');
    fs.writeFileSync(path.join(AVATAR_DIR, user.id + '.b'), buf, { mode: 0o600 });
    Object.assign(user.profile, { bn: (user.profile.bn || 0) + 1, bnType: type });
    save(); pushMembers();
    return { bn: user.profile.bn };
  },
  'POST /v1/banner/remove': (req) => {
    const { user } = auth(req);
    try { fs.unlinkSync(path.join(AVATAR_DIR, user.id + '.b')); } catch (e) { }
    Object.assign(user.profile, { bn: 0, bnType: '' }); save(); pushMembers();
    return {};
  },
  'GET /v1/banner': (req, b, c) => {
    auth(req);
    const u = c.q.get('u'), user = isId(u) && own(state.users, u) ? state.users[u] : null, file = user && path.join(AVATAR_DIR, user.id + '.b');
    if (!user || !user.profile.bn || !fs.existsSync(file)) throw new Fail(404, 'unbekannt');
    c.res.writeHead(200, { 'Content-Type': user.profile.bnType, 'Content-Length': fs.statSync(file).size });
    fs.createReadStream(file).on('error', () => c.res.destroy()).pipe(c.res);
    return null;
  },
  // Rollen: nur der Besitzer legt sie an und vergibt sie
  'POST /v1/roles/save': (req, b) => {
    const { user } = auth(req);
    if (user.role !== 'owner') throw new Fail(403, 'nur_besitzer');
    const name = clean(b.name, 24), color = typeof b.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color.toLowerCase() : '';
    if (!name) throw new Fail(400, 'name_zu_kurz');
    const r = isId(b.id) && own(state.roles, b.id) ? state.roles[b.id] : null;
    if (!r && Object.keys(state.roles).length >= 20) throw new Fail(400, 'zu_viele_rollen');
    const perms = {}; for (const p of PERMS) perms[p] = !!(b.perms && b.perms[p]);
    if (r) Object.assign(r, { name, color, perms }); else { const id = rand(9); state.roles[id] = { id, name, color, perms, at: now() }; }
    save(); pushRoles();
    return {};
  },
  'POST /v1/roles/remove': (req, b) => {
    const { user } = auth(req);
    if (user.role !== 'owner' || !isId(b.id) || !own(state.roles, b.id)) throw new Fail(403, 'nicht_erlaubt');
    delete state.roles[b.id];
    for (const u of Object.values(state.users)) u.roles = u.roles.filter(x => x !== b.id);
    save(); pushRoles();
    return {};
  },
  'POST /v1/members/roles': (req, b) => {
    const { user } = auth(req), target = isId(b.userId) && own(state.users, b.userId) ? state.users[b.userId] : null;
    if (user.role !== 'owner' || !target) throw new Fail(403, 'nicht_erlaubt');
    target.roles = (Array.isArray(b.roles) ? b.roles : []).filter(x => isId(x) && own(state.roles, x)).slice(0, 10);
    save(); pushMembers();
    return {};
  },
  'POST /v1/invite': (req, b) => {
    const { user } = auth(req);
    if (!can(user, 'invite')) throw new Fail(403, 'nur_besitzer');
    limit('inv:' + user.id, 20, 3600e3);
    return { invite: newInvite('member', Math.min(168, Math.max(1, +b.hours || 48)), Math.min(10, Math.max(1, +b.uses || 1)), { by: user.id }), hours: Math.min(168, Math.max(1, +b.hours || 48)) };
  },
  'POST /v1/link': (req) => {   // weiteres eigenes Geraet anmelden
    const { user } = auth(req);
    limit('link:' + user.id, 10, 3600e3);
    return { invite: newInvite('device', 0.25, 1, { user: user.id }) };
  },
  'POST /v1/members/remove': (req, b) => {
    const { user } = auth(req);
    const target = isId(b.userId) && own(state.users, b.userId) ? state.users[b.userId] : null;
    // Entfernen darf, wer das Recht hat; den Besitzer nie, und andere mit diesem Recht nur der Besitzer
    if (!can(user, 'members') || !target || target.id === user.id || target.role === 'owner' || (user.role !== 'owner' && can(target, 'members'))) throw new Fail(403, 'nicht_erlaubt');
    removeUser(target.id);
    return {};
  },
  'POST /v1/leave': (req) => {
    const { user, device } = auth(req);
    if (user.role === 'owner' && Object.keys(user.devices).length === 1 && Object.keys(state.users).length > 1) throw new Fail(400, 'besitzer_kann_nicht_gehen');
    for (const r of Object.values(state.rooms)) if (canSee(r, user.id)) rotate(r);
    delete user.devices[device]; forgetDevices([device]);
    for (const [k, s] of sessions) if (s.user === user.id && s.device === device) sessions.delete(k);
    if (leaveVoice(user.id, device)) pushVoice();
    if (!Object.keys(user.devices).length) removeUser(user.id); else { save(); pushDevices(); pushRooms(); }
    return {};
  },

  // Geraeteschluessel fuer die Verschluesselung. Das Geraet beglaubigt ihn mit seinem Anmeldeschluessel.
  'POST /v1/device/key': (req, b) => {
    const { user, device } = auth(req), d = user.devices[device];
    limit('dkey:' + user.id, 20, 600e3);
    // Derselbe Schluessel ist kein Wechsel, auch wenn das Geraet ihn neu unterschrieben hat (jede Unterschrift faellt anders aus).
    // Vorher loeschte jedes erneute Anmelden die Schluesselpakete des Geraets und zaehlte alle Raeume weiter.
    if (d.enc && d.enc === b.enc) return {};
    importKey(b.enc);
    if (!verify(d.pub, `gamehub-enc-v1\n${state.serverId}\n${user.id}\n${device}\n${b.enc}`, b.encSig)) throw new Fail(400, 'schluessel_ungueltig');
    if (d.enc) { forgetDevices([device]); for (const r of Object.values(state.rooms)) if (canSee(r, user.id)) rotate(r); }   // Schluessel gewechselt: alte Pakete sind wertlos
    d.enc = String(b.enc); d.encSig = String(b.encSig); save();
    pushDevices(); push(null, 'keys', {});
    return {};
  },

  // Ein vorhandenes Geraet bestaetigt ein neues Geraet desselben Mitglieds mit seiner Unterschrift.
  // Die anderen geben Raumschluessel nur an bestaetigte Geraete: Der Server kann so keins unterschieben.
  'POST /v1/device/endorse': (req, b) => {
    const { user, device } = auth(req), d = isId(b.deviceId) && own(user.devices, b.deviceId) ? user.devices[b.deviceId] : null;
    limit('dkey:' + user.id, 20, 600e3);
    if (!d || b.deviceId === device || !isB64(b.sig, 120)) throw new Fail(404, 'unbekannt');
    if (!verify(user.devices[device].pub, `gamehub-endorse-v1\n${state.serverId}\n${user.id}\n${b.deviceId}\n${d.pub}`, b.sig)) throw new Fail(400, 'schluessel_ungueltig');
    d.endorse = { by: device, sig: b.sig }; save(); pushDevices(); push(null, 'keys', {});
    return {};
  },
  'POST /v1/device/remove': (req, b) => {   // ein eigenes anderes Geraet abmelden, z. B. ein verlorenes
    const { user, device } = auth(req);
    if (!isId(b.deviceId) || !own(user.devices, b.deviceId) || b.deviceId === device) throw new Fail(404, 'unbekannt');
    for (const r of Object.values(state.rooms)) if (canSee(r, user.id)) rotate(r);
    delete user.devices[b.deviceId]; forgetDevices([b.deviceId]);
    for (const [k, s] of sessions) if (s.user === user.id && s.device === b.deviceId) sessions.delete(k);
    for (const res of streams.get(user.id) || []) if (res.gh === b.deviceId) res.end();
    if (leaveVoice(user.id, b.deviceId)) pushVoice();
    save(); pushDevices(); pushRooms();
    return {};
  },

  // Raeume
  'POST /v1/room/create': (req, b) => {
    const { user } = auth(req), priv = !!b.private, name = clean(b.name, 32);
    if (!priv && !can(user, 'rooms')) throw new Fail(403, 'nur_besitzer');
    if (priv && Object.values(state.rooms).filter(x => x.private && x.by === user.id).length >= 5) throw new Fail(400, 'zu_viele_raeume');
    limit('room:' + user.id, 10, 3600e3);
    if (name.length < 1) throw new Fail(400, 'name_zu_kurz');
    if (Object.keys(state.rooms).length >= 40) throw new Fail(400, 'zu_viele_raeume');
    const members = priv ? [...new Set([user.id].concat(Array.isArray(b.members) ? b.members.filter(m => isId(m) && own(state.users, m)) : []))].slice(0, 16) : [];
    const r = newRoom(name, b.kind === 'voice' ? 'voice' : 'text', user.id, { private: priv, members, topic: clean(b.topic, 120), icon: clean(b.icon, 8) });
    pushRooms();
    return { room: roomView(r) };
  },
  'POST /v1/room/update': (req, b) => {
    const { user } = auth(req), r = room(b.id, user);
    if (!can(user, 'rooms') && r.by !== user.id) throw new Fail(403, 'nicht_erlaubt');
    limit('room:' + user.id, 30, 600e3);
    if (b.name !== undefined) { const n = clean(b.name, 32); if (n) r.name = n; }
    if (b.topic !== undefined) r.topic = clean(b.topic, 120);
    if (b.icon !== undefined) r.icon = clean(b.icon, 8);
    if (r.private && (Array.isArray(b.add) || Array.isArray(b.remove))) {
      const add = (b.add || []).filter(m => isId(m) && own(state.users, m) && !r.members.includes(m)), rem = (b.remove || []).filter(m => r.members.includes(m) && m !== r.by);
      r.members = r.members.filter(m => !rem.includes(m)).concat(add).slice(0, 16);
      if (rem.length) {
        // Wer den Raum verlaesst, bekommt die naechsten Schluessel nicht mehr
        rotate(r); forgetRoomDevices(r, rem);
        const v = voice.get(r.id); for (const m of rem) { if (v && v.delete(m)) push([m], 'kicked', { room: r.id }); }
      }
    }
    save(); pushRooms(); pushVoice(); push(audience(r), 'keys', { room: r.id });
    return { room: roomView(r) };
  },
  'POST /v1/room/remove': (req, b) => {
    const { user } = auth(req), r = room(b.id, user);
    if (!can(user, 'rooms') && r.by !== user.id) throw new Fail(403, 'nicht_erlaubt');
    removeRoom(r.id);
    return {};
  },
  'POST /v1/room/leave': (req, b) => {   // einen privaten Raum verlassen
    const { user } = auth(req), r = room(b.id, user);
    if (!r.private) throw new Fail(400, 'nicht_erlaubt');
    r.members = r.members.filter(m => m !== user.id);
    if (!r.members.length) { removeRoom(r.id); return {}; }
    if (r.by === user.id) r.by = r.members[0];
    rotate(r); forgetRoomDevices(r, [user.id]);
    if (leaveVoice(user.id)) pushVoice();
    pushRooms();
    return {};
  },

  // Raumschluessel: Der Server sieht nur Pakete, die fuer je ein Geraet verpackt sind.
  'POST /v1/room/keys/get': (req, b) => {
    const { user, device } = auth(req), r = room(b.room, user), keys = state.keys[r.id];
    limit('kget:' + user.id, 240, 60e3);
    const mine = Object.entries(keys).filter(([, e]) => own(e.wraps, device)).map(([ep, e]) => ({ epoch: +ep, blob: e.wraps[device] }));
    // Geraete, denen noch Pakete fehlen (neues Mitglied, neues Geraet): Wer den Schluessel hat, verpackt ihn fuer sie.
    const devs = audienceDevices(r), missing = [];
    for (const d of devs) { const eps = Object.entries(keys).filter(([, e]) => !own(e.wraps, d)).map(([ep]) => +ep); if (eps.length) missing.push({ device: d, epochs: eps }); }
    return { epoch: r.epoch, exists: own(keys, String(r.epoch)), mine, missing };
  },
  'POST /v1/room/keys/put': (req, b) => {
    const { user, device } = auth(req), r = room(b.room, user), keys = state.keys[r.id], ep = Math.floor(+b.epoch), devs = audienceDevices(r);
    limit('kput:' + user.id, 120, 60e3);
    if (!(ep >= 1 && ep <= r.epoch) || !b.wraps || typeof b.wraps !== 'object') throw new Fail(400, 'eingabe_ungueltig');
    if (b.create) {
      if (ep !== r.epoch) throw new Fail(409, 'schluessel_veraltet');
      if (own(keys, String(ep))) throw new Fail(409, 'schon_vorhanden');
      keys[ep] = { by: device, at: now(), wraps: bare({}) };
      // Aeltere Schluessel bleiben, solange es Nachrichten dazu geben kann; mehr als 40 hebt der Server nicht auf
      const all = Object.keys(keys).map(Number).sort((x, y) => x - y); while (all.length > 40) delete keys[all.shift()];
    } else if (!own(keys, String(ep))) throw new Fail(404, 'schluessel_unbekannt');
    let n = 0;
    for (const [d, w] of Object.entries(b.wraps).slice(0, 600)) {
      if (!devs.includes(d) || own(keys[ep].wraps, d)) continue;   // nie ueberschreiben, nie fuer Fremde
      if (!w || !isB64(w.e, 200) || !isB64(w.iv, 24) || !isB64(w.ct, 120) || !isB64(w.sig, 120) || w.by !== device) throw new Fail(400, 'eingabe_ungueltig');
      keys[ep].wraps[d] = { e: w.e, iv: w.iv, ct: w.ct, sig: w.sig, by: device }; n++;
    }
    save(); if (n) push(audience(r), 'keys', { room: r.id });
    return { added: n };
  },

  // Nachrichten: nur Chiffrat. Inhalt, Art und Anhang kennt der Server nicht.
  'POST /v1/room/send': (req, b) => {
    const { user, device } = auth(req), r = room(b.room, user);
    limit('send:' + user.id, 30, 10e3);
    if (Math.floor(+b.ep) !== r.epoch || !own(state.keys[r.id], String(r.epoch))) throw new Fail(409, 'schluessel_veraltet');
    if (!isB64(b.iv, 24) || !isB64(b.ct, 24000) || !isB64(b.sig, 120)) throw new Fail(400, 'eingabe_ungueltig');
    const blobs = (Array.isArray(b.blobs) ? b.blobs : []).filter(x => isId(x) && own(state.blobs, x) && state.blobs[x].user === user.id && state.blobs[x].room === r.id && !state.blobs[x].msg).slice(0, 4);
    // Eine grosse Datei haengt nur an einer Nachricht, wenn sie vom Absender stammt, in diesen Raum gehoert und vollstaendig angekommen ist
    const files = (Array.isArray(b.files) ? b.files : []).filter(x => { const f = fileOf(x); return f && f.user === user.id && f.room === r.id && !f.msg && f.have === f.parts && !writing.has(x); }).slice(0, 1);
    if (Array.isArray(b.files) && b.files.length && !files.length) throw new Fail(409, 'datei_unvollstaendig');
    const m = { id: ++state.seq, from: user.id, dev: device, at: now(), ep: r.epoch, iv: b.iv, ct: b.ct, sig: b.sig };
    if (blobs.length) { m.blobs = blobs; for (const x of blobs) state.blobs[x].msg = m.id; }
    if (files.length) { m.files = files; for (const x of files) { state.files[x].msg = m.id; state.files[x].until = FILE_DAYS ? m.at + FILE_DAYS * 86400e3 : 0; } }
    appendHistory(r.id, m);
    save(); push(audience(r), 'msg', { room: r.id, m });
    return { id: m.id, at: m.at };
  },
  'POST /v1/room/history': (req, b) => {
    const { user } = auth(req), r = room(b.room, user);
    limit('hist:' + user.id, 120, 60e3);
    return readHistory(r.id, +b.before > 0 ? +b.before : Infinity, Math.min(100, Math.max(1, +b.limit || 50)));
  },
  'POST /v1/room/delete': (req, b) => {
    const { user } = auth(req), r = room(b.room, user), id = Math.floor(+b.id);
    limit('del:' + user.id, 30, 60e3);
    const hit = id > 0 ? findMessage(r.id, id) : null;
    if (!hit) throw new Fail(404, 'unbekannt');
    if (hit.m.from !== user.id && !can(user, 'messages')) throw new Fail(403, 'nicht_erlaubt');
    deleteMessage(r.id, hit);
    push(audience(r), 'msgdel', { room: r.id, id });
    return {};
  },
  'POST /v1/room/typing': (req, b) => {
    const { user } = auth(req), r = room(b.room, user);
    limit('type:' + user.id, 30, 60e3);
    push(audience(r).filter(u => u !== user.id), 'typing', { room: r.id, user: user.id });
    return {};
  },
  // Anhaenge: vom Absender verschluesselte Dateien. Den Schluessel dazu traegt nur die verschluesselte Nachricht.
  'PUT /v1/blob': (req, buf, c) => {
    const { user } = auth(req), r = room(c.q.get('room'), user);
    limit('blob:' + user.id, 30, 600e3);
    if (!buf.length) throw new Fail(400, 'leer');
    if (blobTotal() + buf.length > BLOB_TOTAL) throw new Fail(507, 'speicher_voll');
    const id = rand(18);
    fs.writeFileSync(path.join(BLOB_DIR, id), buf, { mode: 0o600 });
    state.blobs[id] = { user: user.id, room: r.id, size: buf.length, at: now(), msg: 0 }; save();
    return { id };
  },
  'GET /v1/blob': (req, b, c) => {
    const { user } = auth(req), id = c.q.get('id'), bl = isId(id) && own(state.blobs, id) ? state.blobs[id] : null;
    limit('bget:' + user.id, 600, 60e3);
    if (!bl) throw new Fail(404, 'unbekannt');
    room(bl.room, user);
    if (!fs.existsSync(path.join(BLOB_DIR, id))) throw new Fail(404, 'unbekannt');
    c.res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': bl.size });
    fs.createReadStream(path.join(BLOB_DIR, id)).on('error', () => c.res.destroy()).pipe(c.res);
    return null;
  },
  // Grosse Dateien: anmelden, Stueck fuer Stueck hochladen (PUT /v1/file, siehe fileIn), an eine Nachricht haengen (room/send).
  // Auch hier sieht der Server nur Chiffrat; Name, Art und Schluessel stehen allein in der verschluesselten Nachricht.
  'POST /v1/file/start': (req, b) => {
    const { user } = auth(req), r = room(b.room, user), size = Math.floor(+b.size);
    limit('fstart:' + user.id, 30, 3600e3);
    if (!(size > 16)) throw new Fail(400, 'eingabe_ungueltig');
    if (size > FILE_MAX) throw new Fail(413, 'zu_gross');
    const parts = Math.ceil(size / FILE_PART);
    if (size - (parts - 1) * FILE_PART <= 16) throw new Fail(400, 'eingabe_ungueltig');   // das letzte Stueck braucht Inhalt
    if (Object.values(state.files).filter(f => f.user === user.id && !f.msg).length >= FILE_OPEN) throw new Fail(429, 'zu_viele_uploads');
    if (fileTotal(user.id) + size > FILE_USER) throw new Fail(507, 'anteil_voll');
    if (fileTotal() + size > FILE_TOTAL || diskFree() < size + FILE_RESERVE) throw new Fail(507, 'speicher_voll');
    const id = rand(18);
    fs.closeSync(fs.openSync(filePath(id), 'w', 0o600));
    state.files[id] = { user: user.id, room: r.id, size, parts, have: 0, at: now(), msg: 0, until: 0 }; save();
    return { id, parts };
  },
  'POST /v1/file/abort': (req, b) => {
    const { user } = auth(req), f = fileOf(b.id);
    if (f && f.user === user.id && !f.msg) dropFiles([b.id]);
    return {};
  },
  'GET /v1/file': (req, b, c) => {
    const { user } = auth(req), id = c.q.get('id'), n = Math.floor(+c.q.get('n')), f = fileOf(id);
    limit('fget:' + user.id, 2400, 60e3);
    if (!f || !f.msg || !(n >= 0) || n >= f.parts) throw new Fail(404, 'unbekannt');
    room(f.room, user);
    if (!fs.existsSync(filePath(id))) throw new Fail(404, 'unbekannt');
    const start = n * FILE_PART, len = Math.min(FILE_PART, f.size - start);
    c.res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': len });
    fs.createReadStream(filePath(id), { start, end: start + len - 1 }).on('error', () => c.res.destroy()).pipe(c.res);
    return null;
  },

  // Sprache und Bildschirm: Der Server fuehrt nur, wer in welchem Raum ist, und reicht die verschluesselte
  // Vermittlung weiter. Ton und Bild laufen direkt zwischen den Geraeten.
  'POST /v1/voice/join': (req, b) => {
    const { user, device } = auth(req), r = room(b.room, user);
    limit('vjoin:' + user.id, 30, 60e3);
    leaveVoice(user.id);
    if (!voice.has(r.id)) voice.set(r.id, new Map());
    if (voice.get(r.id).size >= 8) throw new Fail(400, 'raum_voll');   // jeder sendet direkt an jeden: mehr wird zu viel
    voice.get(r.id).set(user.id, { device, muted: !!b.muted, deaf: !!b.deaf, screen: false, jam: false });
    pushVoice();
    return { ice: iceServers(user), peers: [...voice.get(r.id).keys()].filter(u => u !== user.id) };
  },
  'POST /v1/voice/leave': (req) => { const { user, device } = auth(req); if (leaveVoice(user.id, device)) pushVoice(); return {}; },
  'POST /v1/voice/state': (req, b) => {
    const { user, device } = auth(req);
    limit('vstate:' + user.id, 120, 60e3);
    for (const m of voice.values()) { const v = m.get(user.id); if (v && v.device === device) Object.assign(v, { muted: !!b.muted, deaf: !!b.deaf, screen: !!b.screen, jam: !!b.jam }); }
    pushVoice();
    return {};
  },
  'POST /v1/voice/signal': (req, b) => {
    const { user, device } = auth(req), r = room(b.room, user), m = voice.get(r.id), me = m && m.get(user.id), to = m && isId(b.to) && m.get(b.to);
    limit('sig:' + user.id, 600, 60e3);
    if (!me || me.device !== device || !to || !isB64(b.iv, 24) || !isB64(b.ct, 49152) || !isB64(b.sig, 120)) throw new Fail(404, 'nicht_im_raum');
    push([b.to], 'signal', { room: r.id, from: user.id, dev: device, ep: Math.floor(+b.ep) || 0, iv: b.iv, ct: b.ct, sig: b.sig }, to.device);
    return {};
  },

  // Lobbys
  'POST /v1/lobby/create': (req, b) => {
    const { user } = auth(req);
    limit('lobby:' + user.id, 20, 600e3);
    leaveLobbies(user.id);
    const l = { id: rand(9), title: clean(b.title, 40) || `Lobby von ${user.name}`, game: clean(b.game, 80), kind: ['online', 'lan', 'couch'].includes(b.kind) ? b.kind : 'online',
      max: Math.min(16, Math.max(2, +b.max || 4)), open: b.open !== false, host: user.id, members: [user.id], ready: {}, invited: [], created: now() };
    lobbies.set(l.id, l); pushLobbies();
    return { lobby: lobbyView(l) };
  },
  'POST /v1/lobby/join': (req, b) => {
    const { user } = auth(req), l = lobbies.get(b.id);
    limit('join:' + user.id, 30, 60e3);
    if (!l || !(l.open || l.invited.includes(user.id))) throw new Fail(404, 'lobby_unbekannt');
    if (!l.members.includes(user.id)) {
      if (l.members.length >= l.max) throw new Fail(400, 'lobby_voll');
      leaveLobbies(user.id);
      l.members.push(user.id); l.invited = l.invited.filter(i => i !== user.id);
    }
    pushLobbies();
    return { lobby: lobbyView(l) };
  },
  'POST /v1/lobby/leave': (req) => { const { user } = auth(req); leaveLobbies(user.id); pushLobbies(); return {}; },
  'POST /v1/lobby/invite': (req, b) => {
    const { user } = auth(req), l = lobbies.get(b.id);
    if (!l || !l.members.includes(user.id) || !isId(b.userId) || !state.users[b.userId]) throw new Fail(404, 'lobby_unbekannt');
    limit('linv:' + user.id, 30, 600e3);
    if (!l.invited.includes(b.userId) && !l.members.includes(b.userId)) l.invited.push(b.userId);
    pushLobbies(); push([b.userId], 'invited', { lobby: lobbyView(l), from: user.name });
    return {};
  },
  'POST /v1/lobby/ready': (req, b) => {
    const { user } = auth(req), l = lobbies.get(b.id);
    if (!l || !l.members.includes(user.id)) throw new Fail(404, 'lobby_unbekannt');
    l.ready[user.id] = !!b.ready; pushLobbies();
    return {};
  },
  'POST /v1/lobby/start': (req, b) => {   // der Gastgeber gibt das Zeichen zum Starten
    const { user } = auth(req), l = lobbies.get(b.id);
    if (!l || l.host !== user.id) throw new Fail(403, 'nicht_erlaubt');
    limit('start:' + user.id, 6, 60e3);
    push(l.members, 'start', { id: l.id, game: l.game, title: l.title, from: user.name });
    return {};
  },

  // Abgleich: ein Datensatz je Mitglied, fuer dessen eigene Geraete
  'GET /v1/sync': (req) => { const { user } = auth(req), s = state.sync[user.id]; return { rev: s ? s.rev : 0, data: s ? s.data : null }; },
  'PUT /v1/sync': (req, b) => {
    const { user, device } = auth(req), s = state.sync[user.id] || { rev: 0, data: null };
    limit('sync:' + user.id, 60, 60e3);
    if ((+b.baseRev || 0) !== s.rev) return { conflict: true, rev: s.rev, data: s.data };
    if (b.data == null || typeof b.data !== 'object') throw new Fail(400, 'eingabe_ungueltig');
    state.sync[user.id] = { rev: s.rev + 1, data: b.data, at: now() }; save();
    for (const res of streams.get(user.id) || []) send(res, 'sync', { rev: s.rev + 1, by: device });
    return { rev: s.rev + 1 };
  },
};
let uploads = 0;
// Anfragen mit Dateiinhalt statt JSON und ihre Hoechstgroesse
const BINARY = { 'PUT /v1/blob': BLOB_MAX + 64, 'PUT /v1/avatar': AVATAR_MAX, 'PUT /v1/banner': AVATAR_MAX };

// Ein Stueck einer grossen Datei annehmen: der Reihe nach, mit genau der erwarteten Laenge, als Strom an seine Stelle in der Datei.
// Dasselbe Stueck darf noch einmal kommen (etwa wenn die Antwort verloren ging); Luecken gibt es nicht.
function fileIn(req, c, reply) {
  const { user } = auth(req), id = c.q.get('id'), n = Math.floor(+c.q.get('n')), f = fileOf(id);
  limit('fput:' + user.id, 1200, 60e3);
  if (!f || f.user !== user.id || f.msg) throw new Fail(404, 'unbekannt');
  if (!(n >= 0) || n >= f.parts || n > f.have) throw new Fail(409, 'reihenfolge');
  const want = n === f.parts - 1 ? f.size - n * FILE_PART : FILE_PART;
  if (+req.headers['content-length'] !== want) throw new Fail(400, 'laenge_falsch');
  if (uploads >= 4 || writing.has(id)) throw new Fail(429, 'zu_viele_anfragen');
  uploads++; writing.add(id);
  let got = 0, over = false;
  const out = fs.createWriteStream(filePath(id), { flags: 'r+', start: n * FILE_PART });
  const end = (status, body) => { if (over) return; over = true; uploads--; writing.delete(id); if (status) reply(status, body); };
  req.on('data', d => { got += d.length; if (got > want) { req.unpipe(out); out.destroy(); end(413, { error: 'zu_gross' }); req.destroy(); } });
  req.on('close', () => { if (!req.complete) { out.destroy(); end(0); } });
  out.on('error', e => { console.error('Datei ' + id + ': ' + e.message); end(e.code === 'ENOSPC' ? 507 : 500, { error: e.code === 'ENOSPC' ? 'speicher_voll' : 'fehler' }); req.destroy(); });
  out.on('finish', () => {
    if (over) return;
    if (got !== want || state.files[id] !== f) return end(400, { error: 'unvollstaendig' });
    f.have = Math.max(f.have, n + 1); f.at = now(); save();
    end(200, { have: f.have });
  });
  req.pipe(out);
}

function forgetRoomDevices(r, users) {
  const ids = users.flatMap(u => own(state.users, u) ? Object.keys(state.users[u].devices) : []);
  for (const e of Object.values(state.keys[r.id])) for (const d of ids) delete e.wraps[d];
}
function removeUser(id) {
  const u = state.users[id], devs = u ? Object.keys(u.devices) : [];
  for (const r of Object.values(state.rooms)) {
    if (!canSee(r, id)) continue;
    rotate(r);
    if (r.private) { r.members = r.members.filter(m => m !== id); if (!r.members.length) { removeRoom(r.id); continue; } if (r.by === id) r.by = r.members[0]; }
  }
  forgetDevices(devs);
  for (const x of [id, id + '.b']) { try { fs.unlinkSync(path.join(AVATAR_DIR, x)); } catch (e) { } }
  delete state.users[id]; delete state.sync[id]; playing.delete(id); leaveLobbies(id); leaveVoice(id);
  for (const [k, s] of sessions) if (s.user === id) sessions.delete(k);
  for (const res of streams.get(id) || []) res.end();
  streams.delete(id); save(); pushMembers(); pushDevices(); pushLobbies(); pushRooms(); pushVoice();
}

function handle(req, res) {
  const ip = (!TLS && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress) || '?';
  req.on('error', () => {}); res.on('error', () => {});
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const reply = (status, body) => { if (res.headersSent) return; const t = JSON.stringify(body); res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(t) }); res.end(t); };
  const fail = e => { reply(e.status || 500, { error: e.code || 'fehler' }); if (!e.status) console.error(e); };
  const cut = req.url.indexOf('?'), name = req.method + ' ' + (cut < 0 ? req.url : req.url.slice(0, cut)), route = own(routes, name) ? routes[name] : null;
  const ctx = { ip, res, q: new URLSearchParams(cut < 0 ? '' : req.url.slice(cut + 1)) };
  try {
    limit('all:' + ip, 1500, 60e3);
    if (name === 'PUT /v1/file') { fileIn(req, ctx, reply); return; }
    if (!route) throw new Fail(404, 'unbekannt');
    if (req.method === 'GET') { const out = route(req, {}, ctx); if (out) reply(200, out); return; }
    const binary = own(BINARY, name), max = binary ? BINARY[name] : name === 'PUT /v1/sync' ? 1024 * 1024 : 96 * 1024;
    if (!binary && !/^application\/json/.test(req.headers['content-type'] || '')) throw new Fail(415, 'nur_json');
    const len = +req.headers['content-length'];
    if (len > max) throw new Fail(413, 'zu_gross');
    if (binary) {
      auth(req);   // Dateien nimmt der Server nur von angemeldeten Geraeten an, mit Laengenangabe und solange Platz ist
      if (!(len > 0)) throw new Fail(411, 'laenge_fehlt');
      if (name === 'PUT /v1/blob' && blobTotal() + len > BLOB_TOTAL) throw new Fail(507, 'speicher_voll');
      if (uploads >= 4) throw new Fail(429, 'zu_viele_anfragen');
      uploads++; let done = false; const free = () => { if (!done) { done = true; uploads--; } };
      req.on('close', free); res.on('close', free);
    }
    let size = 0; const parts = [];
    req.on('data', c => { size += c.length; if (size > max) { reply(413, { error: 'zu_gross' }); req.destroy(); } else parts.push(c); });
    req.on('end', () => {
      try {
        if (binary) { reply(200, route(req, Buffer.concat(parts), ctx) || {}); return; }
        let body; try { body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch (e) { throw new Fail(400, 'kein_json'); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fail(400, 'kein_json');
        reply(200, route(req, body, ctx) || {});
      } catch (e) { fail(e); }
    });
  } catch (e) { fail(e); }
}

// ---- STUN: sagt einem Geraet, unter welcher Adresse es von aussen zu sehen ist. Mehr nicht; Ton und Bild laufen nicht hierueber. ----
function ip6(a) {
  const [h, t] = a.split('%')[0].split('::'), hs = h ? h.split(':') : [], ts = t ? t.split(':') : [];
  const parts = [...hs, ...Array(Math.max(0, 8 - hs.length - ts.length)).fill('0'), ...ts], b = Buffer.alloc(16);
  parts.slice(0, 8).forEach((p, i) => b.writeUInt16BE(parseInt(p, 16) || 0, i * 2));
  return b;
}
function stun(type, port) {
  const s = dgram.createSocket(type === 6 ? { type: 'udp6', ipv6Only: true } : 'udp4');
  s.on('error', e => console.error('STUN (IPv' + type + '): ' + e.message));
  s.on('message', (m, r) => {
    if (m.length < 20 || m.length > 512 || m.readUInt16BE(0) !== 0x0001 || m.readUInt32BE(4) !== 0x2112A442) return;
    if (limits.size > 20000) return;   // gefaelschte Absender sollen die Zaehlertabelle nicht aufblasen
    try { limit('stun:' + r.address, 80, 10e3); } catch (e) { return; }
    const addr = type === 6 ? ip6(r.address) : Buffer.from(r.address.split('.').map(Number)), key = m.subarray(4, 20);
    const attr = Buffer.alloc(8 + addr.length);
    attr.writeUInt16BE(0x0020, 0); attr.writeUInt16BE(4 + addr.length, 2); attr[5] = type === 6 ? 2 : 1; attr.writeUInt16BE(r.port ^ 0x2112, 6);
    for (let i = 0; i < addr.length; i++) attr[8 + i] = addr[i] ^ key[i];
    const head = Buffer.alloc(20); head.writeUInt16BE(0x0101, 0); head.writeUInt16BE(attr.length, 2); key.copy(head, 4);
    s.send(Buffer.concat([head, attr]), r.port, r.address);
  });
  s.bind(port);
}

for (const f of fs.readdirSync(ROOM_DIR)) if (f.endsWith('.tmp')) { try { fs.unlinkSync(path.join(ROOM_DIR, f)); } catch (e) { } }   // Rest eines abgebrochenen Verdichtens
for (const id of Object.keys(state.rooms)) loadHistory(id);
for (const f of fs.readdirSync(BLOB_DIR)) if (!own(state.blobs, f)) { try { fs.unlinkSync(path.join(BLOB_DIR, f)); } catch (e) { } }
for (const [id, b] of Object.entries(state.blobs)) if (!own(state.rooms, b.room) || !fs.existsSync(path.join(BLOB_DIR, id))) delete state.blobs[id];
for (const f of fs.readdirSync(FILE_DIR)) if (!own(state.files, f)) { try { fs.unlinkSync(filePath(f)); } catch (e) { } }
for (const [id, f] of Object.entries(state.files)) if (!own(state.rooms, f.room) || !fs.existsSync(filePath(id))) { try { fs.unlinkSync(filePath(id)); } catch (e) { } delete state.files[id]; }
if (!Object.keys(state.rooms).length) { newRoom('allgemein', 'text', ''); newRoom('Lounge', 'voice', ''); }

const server = TLS ? https.createServer(tlsOptions(), handle) : http.createServer(handle);
// Eine Anfrage muss in zwei Minuten ganz da sein (die offene Ereignisverbindung betrifft das nicht: dort ist die Anfrage laengst vollstaendig)
server.headersTimeout = 15000; server.requestTimeout = 120000; server.keepAliveTimeout = 30000; server.maxHeadersCount = 40; server.maxConnections = 1024;
server.on('clientError', (e, socket) => { socket.destroy(); });
process.on('uncaughtException', e => { console.error('Unerwarteter Fehler:', e); flush(); process.exit(1); });   // der Dienst startet neu
server.listen(PORT, TLS ? undefined : '127.0.0.1', () => {
  console.log(`Game Hub Server laeuft auf Port ${PORT}${TLS ? '' : ' (ohne TLS, nur fuer einen Reverse-Proxy auf diesem Rechner)'}.`);
  if (!PUBLIC_URL) console.log('GAMEHUB_URL ist nicht gesetzt, deshalb gibt es noch keine Einladung. Setz die Adresse, unter der Game Hub den Server erreicht, z. B. GAMEHUB_URL=https://mein-server.de:8443, und starte neu.');
  if (TLS) console.log('Fingerabdruck des Zertifikats: ' + fingerprint);
  if (STUN_PORT) { stun(4, STUN_PORT); stun(6, STUN_PORT); console.log(`Sprachchat: Adressauskunft (STUN) auf UDP-Port ${STUN_PORT}${TURN_URLS.length && TURN_SECRET ? ', Relais (TURN) eingetragen' : ', kein Relais eingetragen'}.`); }
  if (!PUBLIC_URL) return;
  if (!Object.keys(state.users).length || process.argv.includes('--besitzer')) {
    console.log('\nEinladung fuer den Besitzer (einmal gueltig, 48 Stunden). In Game Hub unter Freunde einfuegen:\n\n  ' + ownerInvite() + '\n');
  }
});
// Neue Einladung fuer den Besitzer im laufenden Betrieb (z. B. nach einem neuen PC):  sudo systemctl kill -s USR2 gamehub
if (process.platform !== 'win32') process.on('SIGUSR2', () => { if (PUBLIC_URL) console.log('\nEinladung fuer den Besitzer (einmal gueltig, 48 Stunden):\n\n  ' + ownerInvite() + '\n'); });
process.on('SIGINT', () => { flush(); process.exit(0); });
process.on('SIGTERM', () => { flush(); process.exit(0); });
