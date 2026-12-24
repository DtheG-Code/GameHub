// Gemeinsame Voreinstellungen fuer Oberflaeche und Stream.
const XPC_DEFAULTS = {
  fps: 120,            // 0 = aus, sonst Ziel-Bildrate der Glaettung
  sharp: 0.5,
  fit: 'fit',          // Bildformat: fit = Original, fill = Fenster fuellen (beschneiden), stretch = strecken
  calm: false,         // Glaettung vorsichtig: an unsicheren Stellen lieber das Originalbild (weniger Bildfehler, dort weniger fluessig)
  autoHints: true,     // Controller-Symbole von selbst erkennen und lernen
  stats: false,
  mouseOn: true,
  sens: 1.0,
  sensY: 1.0,          // Verhaeltnis senkrecht zu waagerecht
  invertY: false,
  deadzone: 0.12,      // Totzone des Spiels ueberspringen
  curve: 1.6,          // Beschleunigungskurve des Spiels ausgleichen
  smoothMs: 28,        // Mausbewegung ueber etwa ein 30-FPS-Bild verteilen
  consoleGames: ['GTA VI'],
  // Oberflaeche von Game Hub
  ui: { sort: 'name', layout: 'grid', tile: 168 },
  startMode: 'fullscreen',  // fullscreen | window
  closeToTray: false,       // Schliessen legt die App in den Infobereich
  onLaunch: 'minimize',     // minimize | tray | stay
  restoreAfter: true,       // nach dem Spiel wieder zeigen
  deepScan: true,           // alle Laufwerke nach Spielen ohne Launcher durchsuchen
  ownedOn: true,            // auch Spiele zeigen, die dir bei Steam und Epic gehoeren, aber nicht installiert sind
  gamePass: false,          // Katalog des PC Game Pass als installierbare Xbox-Spiele einblenden
  hotkeyHub: 'Ctrl+Alt+G',  // Game Hub zeigen oder weglegen, gilt ueberall in Windows
  hotkeyBar: 'Ctrl+Alt+H',  // Hotbar ein- und ausblenden
  micAllowed: false,        // einmal in Game Hub erlaubt: Mikrofon fuer den Sprachchat
  camAllowed: false,        // einmal in Game Hub erlaubt: Kamera fuer Sprachraeume
  autoUpdate: true,         // kurz nach dem Start und alle sechs Stunden bei GitHub nach einer neuen Fassung fragen
  welcomed: false,          // Willkommen beim ersten Start schon gezeigt
  autoCovers: true,         // fehlende Titelbilder von selbst im Netz suchen (sendet die Namen dieser Spiele)
  hotkeyMute: 'Ctrl+Alt+M', // Mikrofon stumm, gilt nur im Sprachraum
  social: null,             // Freunde: Hintergrund, Akzent, Mikrofon (Vorgaben in friends.js)
  // Hotbar: Leiste ueber allen Fenstern. items: { t: game|app|folder|url|act, ... }
  hotbar: { on: false, edge: 'top', mode: 'auto', inGames: false, size: 48, labels: false, clock: true, items: [] },
  recent: [],          // zuletzt gestartete PC-Spiele, neuestes zuerst
  lastConsole: '',     // zuletzt gewaehlte Konsolen-Kachel; bestimmt, welche Tastensymbole gelten
  keyHints: true,      // Controller-Symbole im Bild durch die eigene Taste ersetzen
  glyphs: {},          // gelernte Symbole je Spiel: [{ b: Taste, w, h, fh: Bildhoehe, d: RGB als Base64 }]
  autoDrive: true,     // am Bild erkennen, ob gefahren wird, und die Belegung selbst umstellen
  driveSigns: {},      // gelernte Erkennungszeichen je Spiel: { w, h, d: nur beim Fahren, f: nur zu Fuss } als Bitmasken
  quickPin: false,     // Schnellknoepfe beim Spielen als Spickzettel stehen lassen
  // Schnellknoepfe (F3). n: Name, b: Controller-Taste, m: tap | hold | latch. Vorgabe nach der Belegung von GTA VI.
  quick: [
    { n: 'Pause-Menü', b: 'MENU', m: 'tap' }, { n: 'Karte', b: 'VIEW', m: 'tap' }, { n: 'Handy', b: 'UP', m: 'tap' },
    { n: 'Ziel zeigen', b: 'DOWN', m: 'tap' }, { n: 'Schnellnavigation', b: 'DOWN', m: 'hold' }, { n: 'Partner-Menü', b: 'RIGHT', m: 'hold' },
    { n: 'Xbox-Menü', b: 'HOME', m: 'tap' },
  ],
  bind: {
    foot: {
      KeyW: 'LS_UP', KeyS: 'LS_DOWN', KeyA: 'LS_LEFT', KeyD: 'LS_RIGHT', AltLeft: 'WALK',
      Mouse0: 'RT', Mouse2: 'LT', Mouse1: 'R3', ShiftLeft: 'A', Space: 'X', KeyF: 'Y', KeyR: 'B',
      KeyQ: 'LB', KeyE: 'RB', ControlLeft: 'L3', KeyC: 'DOWN', KeyV: 'VIEW', Tab: 'LB',
      ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
      WheelUp: 'LEFT', WheelDown: 'RIGHT', Enter: 'A', Backspace: 'B', KeyP: 'MENU', CapsLock: 'PROFILE',
    },
    drive: {
      KeyW: 'RT', KeyS: 'LT', KeyA: 'LS_LEFT', KeyD: 'LS_RIGHT', ShiftLeft: 'LS_UP', ControlLeft: 'LS_DOWN',
      Space: 'RB', Mouse0: 'LB', Mouse1: 'R3', KeyF: 'Y', KeyE: 'L3', KeyC: 'R3', KeyX: 'X', KeyR: 'B', KeyG: 'A', KeyV: 'VIEW',
      ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
      WheelUp: 'LEFT', WheelDown: 'RIGHT', Enter: 'A', Backspace: 'B', KeyP: 'MENU', CapsLock: 'PROFILE',
    },
  },
};
const XPC_ACTIONS = {
  LS_UP: 'Linker Stick hoch', LS_DOWN: 'Linker Stick runter', LS_LEFT: 'Linker Stick links', LS_RIGHT: 'Linker Stick rechts', WALK: 'Langsam gehen (halten)',
  A: 'A', B: 'B', X: 'X', Y: 'Y', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT', L3: 'Linker Stick drücken', R3: 'Rechter Stick drücken',
  UP: 'Steuerkreuz hoch', DOWN: 'Steuerkreuz runter', LEFT: 'Steuerkreuz links', RIGHT: 'Steuerkreuz rechts',
  VIEW: 'Ansicht', MENU: 'Menü', HOME: 'Xbox-Taste', PROFILE: 'Zu Fuß / Fahren wechseln',
};
function xpcMerge(saved) {
  const s = Object.assign({}, XPC_DEFAULTS, saved || {});
  const b = (saved && saved.bind) || {};
  s.bind = { foot: Object.assign({}, b.foot || XPC_DEFAULTS.bind.foot), drive: Object.assign({}, b.drive || XPC_DEFAULTS.bind.drive) };
  return s;
}
