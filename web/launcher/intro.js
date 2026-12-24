'use strict';
// Zeichen von Game Hub, Startbild, Willkommen beim ersten Start und das Update-Fenster.

// Das Zeichen: ein Abspiel-Dreieck in der Mitte, darum drei Bahnen mit Knoten (der "Hub").
// uid haelt die Verlaeufe auseinander, wenn das Zeichen mehrmals auf der Seite steht.
function logoSvg(uid, cls) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 256 256'); s.setAttribute('class', 'logo ' + (cls || '')); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<defs>
    <linearGradient id="lgA${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd27a"/><stop offset=".5" stop-color="#ff7a4d"/><stop offset="1" stop-color="#b867ff"/></linearGradient>
    <radialGradient id="lgB${uid}" cx=".3" cy=".18" r="1.05"><stop offset="0" stop-color="#2a3042"/><stop offset=".55" stop-color="#141722"/><stop offset="1" stop-color="#090a0f"/></radialGradient>
    <radialGradient id="lgC${uid}" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ff8a4d" stop-opacity=".5"/><stop offset="1" stop-color="#ff8a4d" stop-opacity="0"/></radialGradient>
  </defs>
  <rect class="lTile" x="8" y="8" width="240" height="240" rx="60" fill="url(#lgB${uid})"/>
  <rect x="8.75" y="8.75" width="238.5" height="238.5" rx="59.25" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width="1.5"/>
  <circle class="lGlow" cx="128" cy="128" r="84" fill="url(#lgC${uid})"/>
  <g class="lRing"><circle cx="128" cy="128" r="92" fill="none" stroke="url(#lgA${uid})" stroke-width="11" stroke-linecap="round" stroke-dasharray="146 46.7" transform="rotate(-100 128 128)" opacity=".9"/>
    <circle class="lNode" cx="112" cy="37.4" r="11.5" fill="#ffe2ad"/><circle class="lNode" cx="214.5" cy="159.5" r="11.5" fill="#ffb08a"/><circle class="lNode" cx="57.5" cy="187.1" r="11.5" fill="#d9a6ff"/></g>
  <path class="lPlay" d="M106 88 L172 128 L106 168 Z" fill="url(#lgA${uid})" stroke="url(#lgA${uid})" stroke-width="20" stroke-linejoin="round"/>`;
  return s;
}

// ---- Marke oben links und Startbild ----
(() => {
  const brand = document.querySelector('.brand');
  if (brand) { const old = brand.querySelector('svg'); if (old) old.replaceWith(logoSvg('h', 'lv')); }
  const sp = document.getElementById('splash');
  if (!sp) return;
  sp.querySelector('.spLogo').append(logoSvg('s', 'draw'));
  const began = performance.now();
  let done = false;
  const end = () => { if (done) return; done = true; setTimeout(() => { sp.classList.add('out'); document.body.classList.add('booted'); setTimeout(() => sp.remove(), 700); }, Math.max(0, 1500 - (performance.now() - began))); };
  // Sobald die Bibliothek da ist, spaetestens nach sechs Sekunden
  const wait = setInterval(() => { if (games || performance.now() - began > 6000) { clearInterval(wait); end(); } }, 100);
})();

// ---- Willkommen: erklaert das Wichtigste und fragt die noetigen Einstellungen ab ----
function welcome(force) {
  if (document.querySelector('dialog.welcome')) return;
  const d = mk('dialog', { className: 'sdlg welcome' }), body = mk('div', { className: 'wBody' }), dots = mk('div', { className: 'wDots' }), back = mk('button', { className: 'btn', textContent: 'Zurück' }), next = mk('button', { className: 'btn primary' });
  let step = 0;
  const seg = (list, cur, change) => { const row = mk('div', { className: 'seg' }); row.append(...list.map(([v, t]) => { const b = mk('button', { type: 'button', className: v === cur ? 'on' : '', textContent: t, onclick: () => { for (const x of row.children) x.classList.toggle('on', x === b); change(v); } }); return b; })); return row; };
  const point = (icon, title, text) => mk('div', { className: 'wPoint' }, mk('span', null, ico(icon)), mk('div', null, mk('b', { textContent: title }), mk('p', { textContent: text })));
  const steps = [
    () => [mk('div', { className: 'wHero' }, logoSvg('w', 'lv')), mk('h2', { textContent: 'Willkommen bei Game Hub' }), mk('p', { className: 'wLead', textContent: 'Alle deine Spiele, deine Xbox und deine Freunde an einem Ort. In einer Minute ist alles eingestellt.' }),
      point('library', 'Eine Bibliothek für alles', 'Game Hub findet deine Spiele von Steam, Epic, Xbox, Ubisoft, Battle.net und auf allen Laufwerken und startet sie mit einem Klick.'),
      point('console', 'Xbox am PC', 'Spiele von deiner Konsole per Remote Play oder direkt aus der Cloud, mit Bildglättung und auf Wunsch mit Maus und Tastatur.'),
      point('users', 'Freunde auf deinem eigenen Server', 'Räume, Sprache, Bildschirm teilen und gemeinsam Musik hören. Nachrichten sind Ende-zu-Ende verschlüsselt.')],
    () => [mk('h2', { textContent: 'Start und Fenster' }), mk('p', { className: 'wLead', textContent: 'Wie soll sich Game Hub öffnen und verhalten?' }),
      field('Beim Öffnen', seg([['fullscreen', 'Vollbild'], ['window', 'Fenster']], S.startMode, v => save({ startMode: v })), 'F11 wechselt jederzeit.'),
      toggle('Mit Windows starten', !!sys.autostart, v => say('autostart', { on: v }), 'Startet nach dem Hochfahren ohne Fenster im Infobereich neben der Uhr. Nötig, wenn die Hotbar immer da sein soll.'),
      toggle('Beim Schließen weiterlaufen', !!S.closeToTray, v => save({ closeToTray: v }), 'Game Hub bleibt im Infobereich, zählt die Spielzeit und bleibt für Freunde erreichbar.')],
    () => [mk('h2', { textContent: 'Deine Spiele' }), mk('p', { className: 'wLead', textContent: 'Was soll Game Hub suchen und zeigen? Hier steht auch, was dabei ins Netz geht.' }),
      toggle('Alle Laufwerke durchsuchen', S.deepScan !== false, v => save({ deepScan: v }), 'Findet auch Spiele, die kein Launcher kennt. Bleibt auf deinem PC.'),
      toggle('Nicht installierte Spiele zeigen', S.ownedOn !== false, v => save({ ownedOn: v }), 'Zeigt, was dir bei Steam, Epic, Ubisoft und Battle.net gehört. Für die Namen fragt Game Hub einmalig Steam nach den Nummern deiner Bibliothek.'),
      toggle('Titelbilder von selbst suchen', S.autoCovers !== false, v => save({ autoCovers: v }), 'Für Spiele ohne Bild gehen deren Namen an den Steam-Shop und an Wikipedia.'),
      toggle('Game Pass-Katalog einblenden', !!S.gamePass, v => save({ gamePass: v }), 'Lädt den öffentlichen Katalog des PC Game Pass.')],
    () => [mk('h2', { textContent: 'Xbox und Steuerung' }), mk('p', { className: 'wLead', textContent: 'Unter „Xbox Konsole“ meldest du dich einmal bei Xbox an. Das Kennwort gibst du dort selbst ein; Game Hub sieht es nicht.' }),
      toggle('Maus und Tastatur als Controller', !!S.mouseOn, v => save({ mouseOn: v }), 'Für Konsolenspiele ohne Maus-Unterstützung. Nur im Story-Modus nutzen: In Online-Spielen kann das als Regelverstoß gelten.'),
      point('info', 'Im Stream', 'F1 öffnet das Menü, F2 zeigt die Tasten statt der Controller-Symbole, F3 die Knöpfe für Karte, Handy und Pause.')],
    () => [mk('div', { className: 'wHero small' }, logoSvg('w2', 'lv')), mk('h2', { textContent: 'Fertig' }), mk('p', { className: 'wLead', textContent: 'Alles lässt sich später unter Einstellungen ändern. Viel Spaß!' }),
      point('users', 'Freunde einladen', 'Unter „Freunde“ trittst du mit einer Einladung deinem Server bei und lädst andere ein.'),
      point('hotbar', 'Hotbar', 'Eine Leiste über allen Fenstern für Spiele, Programme und Tasten. Einschalten unter „Hotbar“.'),
      point('refresh', 'Updates', 'Game Hub prüft von selbst, ob es eine neue Fassung gibt, und spielt sie auf Wunsch ein.')]];
  const paint = dir => {
    body.classList.remove('fwd', 'bwd'); void body.offsetWidth; body.classList.add(dir < 0 ? 'bwd' : 'fwd');
    body.replaceChildren(...steps[step]());
    dots.replaceChildren(...steps.map((_, i) => mk('i', { className: i === step ? 'on' : i < step ? 'done' : '' })));
    back.hidden = step === 0; next.textContent = step === steps.length - 1 ? 'Los geht’s' : 'Weiter';
  };
  back.onclick = () => { step--; paint(-1); };
  next.onclick = () => { if (step === steps.length - 1) { save({ welcomed: true }); d.close(); render(); return; } step++; paint(1); };
  d.addEventListener('cancel', e => { if (!force && !S.welcomed) e.preventDefault(); });
  d.addEventListener('close', () => d.remove());
  d.addEventListener('keydown', e => { if (e.code === 'Escape' && !S.welcomed) { e.preventDefault(); e.stopPropagation(); } }, true);
  d.append(body, mk('footer', null, dots, mk('span', { className: 'grow' }), back, next));
  document.body.append(d); d.showModal(); paint(1);
}

// ---- Update: Hinweis und Fenster mit Fortschritt ----
const upd = { info: null, state: '', pct: 0, error: '' };
function updateWindow() {
  let d = document.querySelector('dialog.update');
  if (!d) { d = mk('dialog', { className: 'sdlg update' }); d.addEventListener('cancel', e => { if (['load', 'check', 'apply'].includes(upd.state)) e.preventDefault(); }); d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); }
  const i = upd.info || {}, busy = ['load', 'check', 'apply', 'restart'].includes(upd.state), order = ['load', 'check', 'apply', 'restart'], at = order.indexOf(upd.state);
  const stepRow = (key, text) => { const n = order.indexOf(key); return mk('div', { className: 'uStep' + (at > n || upd.state === 'done' ? ' done' : at === n ? ' on' : '') }, mk('i', null, ico('check')), mk('span', { textContent: text }), key === 'load' && at === n ? mk('b', { textContent: Math.round(upd.pct) + ' %' }) : null); };
  d.replaceChildren(...[mk('div', { className: 'uTop' }, mk('div', { className: 'uLogo' + (busy ? ' busy' : '') }, logoSvg('u', 'lv')), mk('div', null, mk('span', { className: 'kick', textContent: upd.state === 'error' ? 'Update fehlgeschlagen' : busy ? 'Update läuft' : 'Update verfügbar' }), mk('h2', { textContent: `Game Hub ${i.version || ''}` }), mk('p', { textContent: upd.state === 'error' ? upd.error : `${sys.ver && sys.ver !== '0' ? 'Du hast ' + sys.ver : 'Du hast eine eigene Fassung ohne Nummer'}. Das Paket ist ${i.size ? fmtSize(i.size) + ' groß' : 'bereit'} und wird vor dem Einspielen an seiner Unterschrift geprüft.` }))),
    i.notes && !busy ? mk('div', { className: 'uNotes' }, mk('h6', { textContent: 'Was ist neu' }), mk('p', { textContent: i.notes })) : null,
    busy || upd.state === 'error' ? mk('div', { className: 'uSteps' }, mk('div', { className: 'uBar' }, mk('i', { style: `width:${upd.state === 'load' ? upd.pct : at > 0 ? 100 : 0}%` })), stepRow('load', 'Herunterladen'), stepRow('check', 'Unterschrift prüfen'), stepRow('apply', 'Einspielen'), stepRow('restart', 'Neu starten')) : null,
    mk('div', { className: 'actions' }, !busy && mk('button', { className: 'btn', onclick: () => d.close() }, upd.state === 'error' ? 'Schließen' : 'Später'), !busy && mk('button', { className: 'btn primary', data: { key: 'upd:go' }, onclick: () => { upd.state = 'load'; upd.pct = 0; say('updateApply'); updateWindow(); } }, ico('refresh'), upd.state === 'error' ? 'Noch einmal' : 'Jetzt aktualisieren'))].filter(Boolean));
}
function onUpdate(m) {
  if (m.t === 'found') { upd.info = m.d; upd.state = ''; if (!m.d.quiet || !document.querySelector('dialog[open]')) updateWindow(); }
  else if (m.t === 'none') { if (m.d && m.d.asked) toast('Game Hub ist auf dem neuesten Stand.'); }
  else if (m.t === 'progress') { upd.state = m.d.state; upd.pct = m.d.pct || 0; updateWindow(); }
  else if (m.t === 'error') { upd.state = 'error'; upd.error = m.d; if (upd.info) updateWindow(); else toast(m.d); }
  if (view.page === 'settings') refresh();
}
if (host) host.addEventListener('message', e => {
  if (e.data.type === 'update') onUpdate(e.data.data);
  else if (e.data.type === 'settings' && !S.welcomed && !document.querySelector('dialog.welcome')) setTimeout(() => { if (!S.welcomed) welcome(); }, 1900);
});
