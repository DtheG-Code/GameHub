'use strict';
// Dateien im Chat bis 5 GB. Eine Datei geht in Stuecken von 8 MiB hinaus; jedes Stueck wird hier im Fenster verschluesselt
// (siehe fileCipher in social-crypto.js), der Server sieht nur Chiffrat. Beim Herunterladen schreibt das Programm die
// entschluesselten Stuecke direkt in die Datei, die im Speichern-Dialog gewaehlt wurde. Im Arbeitsspeicher liegt immer nur ein Stueck.
const FILE_PART = 8 * 1024 * 1024;
const xfers = [];               // laufende und eben beendete Uebertragungen: { key, dir, id, name, size, done, rate, state, note, text, stop }
const fileSaved = new Map();    // Datei -> { token, name }: in dieser Sitzung gespeichert
const fileGone = new Set();     // Dateien, die es auf dem Server nicht mehr gibt
let xferSeq = 0;
const filesOk = () => !!(net.files && net.files.max > 0 && net.files.part === FILE_PART);
const fmtBytes = n => n >= 1073741824 ? (n / 1073741824).toFixed(2).replace('.', ',') + ' GB' : fmtMB(n);
const fmtLeft = s => s < 60 ? 'unter 1 min' : s < 3600 ? Math.round(s / 60) + ' min' : Math.floor(s / 3600) + ' h ' + Math.round(s % 3600 / 60) + ' min';
const hostAsk = (type, extra) => new Promise((res, rej) => { const tag = 'f' + (++netTag); netWait.set(tag, { res, rej }); say(type, Object.assign({ tag }, extra)); });
const xferBusy = dir => xfers.filter(x => x.dir === dir && x.state === 'run').length;

function xferNew(dir, name, size, id) {
  const x = { key: 'x' + (++xferSeq), dir, id: id || '', name, size, done: 0, rate: 0, state: 'run', note: '', text: '', stop: false, marks: [[performance.now(), 0]] };
  xfers.push(x); paintXfers();
  return x;
}
// Fortschritt und Tempo (Mittel ueber die letzten Sekunden)
function xferTick(x, done) {
  const t = performance.now();
  x.done = done; x.note = '';
  x.marks.push([t, done]);
  while (x.marks.length > 2 && t - x.marks[0][0] > 12000) x.marks.shift();
  const [t0, d0] = x.marks[0];
  if (t - t0 > 250) x.rate = (done - d0) / ((t - t0) / 1000);
  paintXfers(); syncFileCards(x.id);
}
function xferEnd(x, state, text) {
  x.state = state; x.text = text || ''; x.note = '';
  paintXfers(); syncFileCards(x.id);
  if (state === 'stop') xferDrop(x);
  else if (state === 'ok') setTimeout(() => xferDrop(x), x.dir === 'up' ? 6000 : 20000);
}
function xferDrop(x) { const i = xfers.indexOf(x); if (i >= 0) xfers.splice(i, 1); paintXfers(); }
// short: fuer die schmale Karte in der Nachricht
function xferLine(x, short) {
  if (x.state === 'ok') return x.dir === 'up' ? 'Gesendet' : 'Gespeichert' + (x.text ? ' als ' + x.text : '');
  if (x.state === 'err') return x.text || 'Hat nicht geklappt.';
  if (x.stop) return 'Wird abgebrochen …';
  if (x.note) return x.note;
  const left = x.rate > 0 ? (x.size - x.done) / x.rate : 0, pct = Math.floor(x.done / x.size * 100) + ' %', rate = x.rate > 0 ? fmtBytes(x.rate) + '/s' : '';
  if (short) return [`${pct} von ${fmtBytes(x.size)}`, rate, left > 0 ? 'noch ' + fmtLeft(left) : ''].filter(Boolean).join(' · ');
  return [pct, `${fmtBytes(x.done)} von ${fmtBytes(x.size)}`, rate, left > 0 ? 'noch ' + fmtLeft(left) : ''].filter(Boolean).join(' · ');
}
// Die Leiste ueber dem Eingabefeld: alles, was gerade hoch- oder herunterlaedt, egal in welchem Raum
function paintXfers() {
  const el = document.getElementById('sXfer'); if (!el) return;
  el.hidden = !xfers.length;
  for (const row of [...el.children]) if (!xfers.some(x => x.key === row.dataset.key)) row.remove();
  for (const x of xfers) {
    // Die Zeile bleibt stehen und wird nur fortgeschrieben; neu gebaut wird sie, wenn sich ihr Zustand aendert
    let row = [...el.children].find(r => r.dataset.key === x.key);
    if (!row || row.dataset.state !== x.state) {
      const fresh = mk('div', { className: `xf ${x.dir} ${x.state}`, data: { key: x.key, state: x.state } },
        mk('span', { className: 'xIco' }, ico(x.state === 'ok' ? 'check' : x.dir === 'up' ? 'upload' : 'download')),
        mk('div', { className: 'xInfo' }, mk('b', { textContent: x.name, title: x.name }), mk('span', {})),
        x.state === 'ok' && x.dir === 'down' && fileSaved.has(x.id) && mk('button', { className: 'xShow', type: 'button', onclick: () => say('fileReveal', { token: fileSaved.get(x.id).token }) }, ico('folder'), 'Im Ordner zeigen'),
        mk('button', { className: 'xClose', type: 'button', title: x.state === 'run' ? 'Abbrechen' : 'Schließen', onclick: () => { if (x.state === 'run') { x.stop = true; paintXfers(); syncFileCards(x.id); } else xferDrop(x); } }, ico('close')),
        mk('i', { className: 'xBar' }));
      if (row) row.replaceWith(fresh); else el.append(fresh);
      row = fresh;
    }
    row.querySelector('.xInfo span').textContent = xferLine(x);
    row.querySelector('.xBar').style.setProperty('--p', Math.min(100, x.done / x.size * 100).toFixed(1) + '%');
  }
}
// Ein Stueck uebertragen. Bei Stoerungen der Leitung mehrmals versuchen (zusammen gut anderthalb Minuten), bevor die Uebertragung aufgibt.
async function partTry(x, run) {
  for (let i = 0; ; i++) {
    if (x.stop) throw new Error('abbruch');
    let r = null;
    try { r = await run(); } catch (e) { }
    if (r && r.ok) return r;
    // Eine Antwort, deren Inhalt niemand liest, haelt im Browser die ganze Anfrage samt Stueck im Speicher fest: immer auslesen
    if (r) await r.arrayBuffer().catch(() => {});
    const s = r ? r.status : 0;
    if (s === 404) throw new Error('weg');
    if (s === 507) throw new Error('voll');
    if (s === 400 || s === 409 || s === 413) throw new Error('abgelehnt');
    if (i >= 6) throw new Error('leitung');
    x.note = 'Verbindung unterbrochen, neuer Versuch …'; paintXfers(); syncFileCards(x.id);
    for (let w = Math.min(30000, 1500 * 2 ** i); w > 0 && !x.stop; w -= 250) await new Promise(r2 => setTimeout(r2, 250));
  }
}

// ---- Senden ----
async function sendBigFile(file, text, toRoom) {
  const room = toRoom || social.room;
  if (!filesOk()) return toast('Dein Server nimmt bisher nur Bilder und kurze Videos an. Für andere und große Dateien braucht er die neueste Fassung.');
  if (!file.size) return toast('Die Datei ist leer. Ordner lassen sich nicht senden; pack sie vorher in ein Archiv.');
  if (file.size > net.files.max) return toast(`Die Datei ist zu groß: ${fmtBytes(file.size)}. Es gehen höchstens ${fmtBytes(net.files.max)}.`);
  if (!E2E.ready(room) && !await E2E.syncRoom(room).catch(() => false)) return toast('Für diesen Raum hat dieses Gerät noch keinen Schlüssel.');
  if (xferBusy('up') >= 2) return toast('Es laufen schon zwei Uploads. Warte, bis einer fertig ist.');
  const name = (file.name || 'Datei').slice(0, 120), n = Math.ceil(file.size / FILE_PART), x = xferNew('up', name, file.size);
  let id = '';
  try {
    const cipher = await E2E.fileCipher();
    id = (await netCall('/v1/file/start', { room, size: file.size + n * 16 })).id; x.id = id;
    for (let i = 0; i < n; i++) {
      if (x.stop) throw new Error('abbruch');
      let plain;
      try { plain = await file.slice(i * FILE_PART, (i + 1) * FILE_PART).arrayBuffer(); } catch (e) { throw new Error('lesen'); }
      const enc = await cipher.seal(i, n, file.size, plain);
      const r = await partTry(x, () => fetch(`${NETFILES}/file?id=${encodeURIComponent(id)}&n=${i}`, { method: 'PUT', body: enc, headers: { 'Content-Type': 'application/octet-stream' } }));
      await r.arrayBuffer().catch(() => {});   // siehe partTry: ungelesene Antworten halten das Stueck im Speicher fest
      xferTick(x, Math.min(file.size, (i + 1) * FILE_PART));
    }
    if (x.stop) throw new Error('abbruch');
    // Aeltere Fassungen von Game Hub kennen Dateien noch nicht und zeigen nur den Text: ohne eigenen Text steht dort ein Hinweis
    const att = { file: true, id, k: cipher.k, iv: cipher.iv, name, size: file.size, type: (file.type || '').slice(0, 80), note: !text };
    if (!await sendMessage(room, { t: 'text', text: text || `Datei: ${name} (${fmtBytes(file.size)}). Zum Herunterladen Game Hub aktualisieren.`, att }, [], [id])) throw new Error('senden');
    xferEnd(x, 'ok');
  } catch (e) {
    if (id) netCall('/v1/file/abort', { id }).catch(() => {});
    if (x.stop || e.message === 'abbruch') return xferEnd(x, 'stop');
    xferEnd(x, 'err', { weg: 'Der Upload ist auf dem Server abgelaufen. Versuch es noch einmal.', voll: 'Der Speicher für Dateien auf dem Server ist voll.', abgelehnt: 'Der Server hat die Datei abgelehnt.', leitung: 'Die Verbindung zum Server ist abgerissen. Versuch es noch einmal.',
      lesen: 'Die Datei ließ sich nicht lesen. Wurde sie verschoben oder ist sie noch in Arbeit?', senden: 'Die Datei ist oben, aber die Nachricht ging nicht hinaus.' }[e.message] || e.message);
  }
}

// ---- Herunterladen ----
async function saveBigFile(att) {
  if (xfers.some(x => x.dir === 'down' && x.id === att.id && x.state === 'run')) return;
  if (xferBusy('down') >= 2) return toast('Es laufen schon zwei Downloads. Warte, bis einer fertig ist.');
  let job;
  try { job = await hostAsk('fileSave', { name: att.name, size: att.size }); } catch (e) { return toast(e.message); }
  if (!job || !job.token) return;   // im Dialog abgebrochen
  const n = Math.ceil(att.size / FILE_PART), x = xferNew('down', job.name || att.name, att.size, att.id);
  syncFileCards(att.id);
  try {
    const cipher = await E2E.fileCipher(att.k, att.iv);
    let done = 0;
    for (let i = 0; i < n; i++) {
      const r = await partTry(x, () => fetch(`${NETFILES}/file?id=${encodeURIComponent(att.id)}&n=${i}`));
      let plain;
      try { plain = await cipher.open(i, n, att.size, await r.arrayBuffer()); } catch (e) { throw new Error('kaputt'); }
      if (x.stop) throw new Error('abbruch');
      const w = await fetch(`${NETFILES}/local/part?t=${job.token}&n=${i}`, { method: 'PUT', body: plain, headers: { 'Content-Type': 'application/octet-stream' } }).catch(() => null);
      if (w) await w.arrayBuffer().catch(() => {});
      if (!w || !w.ok) throw new Error(w && w.status === 507 ? 'platz' : 'schreiben');
      done += plain.byteLength; xferTick(x, done);
    }
    const end = await hostAsk('fileSaveEnd', { token: job.token, ok: true });
    fileSaved.set(att.id, { token: job.token, name: end.name || job.name });
    xferEnd(x, 'ok', end.name || job.name);
  } catch (e) {
    await hostAsk('fileSaveEnd', { token: job.token, ok: false }).catch(() => {});
    if (e.message === 'weg') fileGone.add(att.id);
    if (e.message === 'abbruch' || (x.stop && e.message !== 'kaputt')) return xferEnd(x, 'stop');
    xferEnd(x, 'err', { weg: 'Die Datei ist auf dem Server nicht mehr vorhanden.', kaputt: 'Die Datei ist beschädigt oder wurde unterwegs verändert. Sie wurde nicht gespeichert.', leitung: 'Die Verbindung zum Server ist abgerissen. Versuch es noch einmal.',
      platz: 'Auf dem Laufwerk ist kein Platz mehr.', schreiben: 'Die Datei ließ sich nicht schreiben.' }[e.message] || e.message);
  }
}

// ---- Karte in der Nachricht ----
function fileNode(att, v) {
  const box = mk('div', { className: 'mFile', data: { file: att.id } });
  box._att = att; box._at = v ? v.at : 0;
  syncFileCard(box);
  return box;
}
function syncFileCard(box) {
  const att = box._att, x = xfers.find(y => y.dir === 'down' && y.id === att.id && y.state === 'run'), saved = fileSaved.get(att.id);
  const until = net.files && net.files.days > 0 && box._at ? box._at + net.files.days * 86400e3 : 0, gone = fileGone.has(att.id) || (until > 0 && until < Date.now());
  const meta = x ? xferLine(x, true) : gone ? 'Nicht mehr auf dem Server vorhanden'
    : [fmtBytes(att.size), saved ? (saved.name === att.name ? 'gespeichert' : 'gespeichert als ' + saved.name) : until ? 'verfügbar bis ' + new Date(until).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : ''].filter(Boolean).join(' · ');
  // Wie in der Leiste: Die Karte wird nur neu gebaut, wenn sich ihr Zustand aendert; sonst laufen Text und Balken weiter
  const mode = x ? 'busy' : gone ? 'gone' : saved ? 'done' : 'idle';
  if (box.dataset.mode !== mode) {
    box.dataset.mode = mode; box.className = 'mFile' + (mode === 'idle' ? '' : ' ' + mode);
    box.replaceChildren(...[
      mk('span', { className: 'fIco' }, ico(x ? 'download' : saved && !gone ? 'check' : 'file')),
      mk('div', { className: 'fInfo' }, mk('b', { textContent: att.name, title: att.name }), mk('span', {})),
      x ? mk('button', { className: 'fBtn', type: 'button', title: 'Abbrechen', onclick: () => { x.stop = true; paintXfers(); syncFileCards(att.id); } }, ico('close')) : null,
      !x && saved ? mk('button', { className: 'fBtn', type: 'button', title: 'Im Ordner zeigen', onclick: () => say('fileReveal', { token: saved.token }) }, ico('folder')) : null,
      !x && !gone ? mk('button', { className: 'fBtn', type: 'button', title: saved ? 'Noch einmal herunterladen' : 'Herunterladen', onclick: () => saveBigFile(att) }, ico('download')) : null,
      mk('i', { className: 'fBar' })].filter(Boolean));
  }
  box.querySelector('.fInfo span').textContent = meta;
  box.querySelector('.fBar').style.setProperty('--p', (x ? Math.min(100, x.done / x.size * 100) : 0).toFixed(1) + '%');
}
function syncFileCards(id) { if (id) for (const box of document.querySelectorAll('.mFile')) if (box.dataset.file === id && box._att) syncFileCard(box); }
