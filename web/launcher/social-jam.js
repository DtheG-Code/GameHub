'use strict';
// Musik-Jam: Im Sprachraum gemeinsam Musik hoeren. Einer legt auf, alle hoeren dasselbe zur selben Zeit.
// Quelle sind eigene Musikdateien (Warteschlange) oder der Ton des PCs (zum Beispiel ein Musikprogramm).
// Uebertragen wird als eigene Tonspur direkt zwischen den PCs: Opus, Stereo, 48 kHz, bis 510 kbit/s, ohne Sprachfilter.
const Jam = (() => {
  const j = { queue: [], at: -1, player: null, ctx: null, dest: null, gain: null, an: null, mode: '', sys: null, pushTimer: 0, el: null, raf: 0, seen: new WeakMap() };
  const vol = () => { const v = soc().voice.jamVol; return v == null ? 80 : v; };
  const mine = () => !!Voice.st.jam;
  const remote = () => { const e = [...Voice.st.jams.entries()][0]; return e ? { user: e[0], jam: e[1] } : null; };
  const fmt = s => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  function info() {
    if (j.mode === 'system') return { title: 'Ton vom PC', artist: '', live: true, playing: true };
    const t = j.queue[j.at];
    return t ? { title: t.title, artist: t.artist, dur: Math.round(j.player.duration || 0), pos: Math.round(j.player.currentTime || 0), playing: !j.player.paused, n: j.queue.length, i: j.at } : { title: 'Pause', artist: '', playing: false };
  }
  function push() { clearTimeout(j.pushTimer); j.pushTimer = setTimeout(() => { if (mine()) Voice.updateJam(info()); paint(); }, 150); }
  function ensure() {
    if (j.player) return;
    j.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'playback' });
    j.player = new Audio(); j.player.preload = 'auto';
    const src = j.ctx.createMediaElementSource(j.player);
    j.dest = j.ctx.createMediaStreamDestination(); j.gain = j.ctx.createGain(); j.an = j.ctx.createAnalyser(); j.an.fftSize = 256;
    src.connect(j.dest); src.connect(j.an); src.connect(j.gain); j.gain.connect(j.ctx.destination);   // gesendet wird der volle Pegel, die eigene Lautstaerke regelt nur das Mithoeren
    j.gain.gain.value = vol() / 100;
    j.player.onended = () => next(1);
    for (const ev of ['play', 'pause', 'loadedmetadata', 'seeked']) j.player.addEventListener(ev, push);
    setInterval(() => { if (mine() && j.mode === 'files' && !j.player.paused) Voice.updateJam(info()); }, 4000);
  }
  // Titel und Interpret: aus der Datei (ID3 bei MP3), sonst aus dem Dateinamen "Interpret - Titel"
  async function tags(file) {
    const base = file.name.replace(/\.[^.]+$/, ''), m = /^(.*?)\s+-\s+(.*)$/.exec(base);
    let title = m ? m[2] : base, artist = m ? m[1] : '';
    try {
      const h = new Uint8Array(await file.slice(0, 10).arrayBuffer());
      if (h[0] === 0x49 && h[1] === 0x44 && h[2] === 0x33) {
        const size = (h[6] << 21) | (h[7] << 14) | (h[8] << 7) | h[9], b = new Uint8Array(await file.slice(10, 10 + Math.min(size, 262144)).arrayBuffer());
        for (let p = 0; p + 10 < b.length;) {
          const id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]), len = h[3] === 4 ? (b[p + 4] << 21) | (b[p + 5] << 14) | (b[p + 6] << 7) | b[p + 7] : ((b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7]) >>> 0;
          if (!/^[A-Z0-9]{4}$/.test(id) || len <= 0 || len > b.length) break;
          if (id === 'TIT2' || id === 'TPE1') { const s = new TextDecoder(b[p + 10] === 1 || b[p + 10] === 2 ? 'utf-16' : b[p + 10] === 3 ? 'utf-8' : 'latin1').decode(b.subarray(p + 11, p + 10 + len)).replace(/\0+$/, '').trim(); if (s) { if (id === 'TIT2') title = s; else artist = s; } }
          p += 10 + len;
        }
      }
    } catch (e) { }
    return { title: title.slice(0, 80), artist: artist.slice(0, 80) };
  }
  async function addFiles(files) {
    for (const f of files) if (/^audio\//.test(f.type) || /\.(mp3|flac|wav|ogg|opus|m4a|aac)$/i.test(f.name)) j.queue.push(Object.assign(await tags(f), { url: URL.createObjectURL(f) }));
  }
  function playAt(i) {
    if (!j.queue.length) return;
    j.at = (i + j.queue.length) % j.queue.length;
    j.player.src = j.queue[j.at].url;
    j.ctx.resume(); j.player.play().catch(e => toast('Diese Datei lässt sich nicht abspielen.'));
    push();
  }
  function next(d) { if (j.mode === 'files') playAt(j.at + d); }
  function toggle() { if (j.mode !== 'files') return; j.ctx.resume(); if (j.player.paused) j.player.play(); else j.player.pause(); }
  function remove(i) { const cur = i === j.at; URL.revokeObjectURL(j.queue[i].url); j.queue.splice(i, 1); if (i < j.at) j.at--; if (!j.queue.length) return stop(); if (cur) playAt(Math.min(j.at, j.queue.length - 1)); else push(); }

  function blocked() {
    if (!Voice.st.room) { toast('Tritt zuerst dem Sprachraum bei.'); return true; }
    const r = remote(); if (r) { toast(`${memberName(r.user)} legt gerade auf.`); return true; }
    return false;
  }
  async function startFiles(files) {
    if (!files.length || (!mine() && blocked())) return;
    ensure();
    const first = !j.queue.length || j.mode !== 'files';
    await addFiles(files);
    if (!j.queue.length) return toast('Das sind keine Musikdateien (MP3, FLAC, WAV, OGG, M4A).');
    if (j.mode === 'system') stop();
    if (!mine()) { j.mode = 'files'; Voice.startJam(j.dest.stream, info()); }
    if (first) playAt(0); else push();
  }
  async function startSystem() {
    if (blocked()) return;
    let s;
    try { s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000, restrictOwnAudio: true, suppressLocalAudioPlayback: false }, systemAudio: 'include' }); }
    catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast('Der Ton des PCs lässt sich nicht aufnehmen (' + e.name + ').'); return; }
    s.getVideoTracks().forEach(t => t.stop());
    const a = s.getAudioTracks()[0];
    if (!a) return toast('Es kam kein Ton mit. Wähl im Dialog „Gesamter Bildschirm“ und setz den Haken bei „Systemaudio teilen“.');
    if (mine()) stop();
    j.mode = 'system'; j.sys = new MediaStream([a]);
    Voice.startJam(j.sys, info());
    paint();
  }
  function stop() {
    if (j.player) { j.player.pause(); j.player.removeAttribute('src'); }
    for (const t of j.queue) URL.revokeObjectURL(t.url);
    j.queue = []; j.at = -1; j.mode = ''; j.sys = null;
    Voice.stopJam(); paint();
  }
  function setVol(pct) { saveVoice({ jamVol: pct }); if (j.gain) j.gain.gain.value = pct / 100; Voice.setJamVolume(pct); }

  function menu(anchor) {
    const r = anchor.getBoundingClientRect(), file = mk('input', { type: 'file', accept: 'audio/*,.mp3,.flac,.wav,.ogg,.opus,.m4a', multiple: true, hidden: true });
    file.onchange = () => { startFiles([...file.files]); file.remove(); };
    document.body.append(file);
    openMenu([{ title: { icon: 'note', name: 'Musik-Jam', sub: 'Alle im Sprachraum hören dasselbe' } },
      { icon: 'folder', text: mine() && j.mode === 'files' ? 'Weitere Musikdateien …' : 'Musikdateien wählen …', act: () => file.click() },
      { icon: 'screen', text: 'Ton vom PC teilen (z. B. Musikprogramm) …', act: startSystem },
      mine() && 'sep', mine() && { icon: 'close', text: 'Jam beenden', danger: true, act: stop }].filter(Boolean), r.left - 120, r.top - 250);
  }
  function queuePop(anchor) {
    popover(anchor, 'jamQ', (p, close) => {
      p.append(mk('header', null, mk('b', { textContent: 'Warteschlange' }), mk('button', { className: 'btn', onclick: () => { close(); menu(anchor); } }, ico('plus'), 'Hinzufügen')),
        mk('div', { className: 'list' }, j.queue.map((t, i) => mk('div', { className: 'q' + (i === j.at ? ' on' : '') }, mk('button', { className: 'tx', onclick: () => { playAt(i); close(); } }, mk('b', { textContent: t.title }), t.artist && mk('span', { textContent: t.artist })),
          mk('button', { className: 'icon', title: 'Entfernen', onclick: () => { remove(i); close(); } }, ico('trash'))))));
    });
  }

  // ---- Anzeige in der Sprachbuehne ----
  function panel() { if (!j.el) j.el = mk('div', { id: 'sJam', hidden: true }); return j.el; }
  function paint() {
    const el = panel(), me = mine(), r = remote();
    if (!me && !r) { el.hidden = true; el.replaceChildren(); cancelAnimationFrame(j.raf); return; }
    const inf = me ? info() : r.jam.info || {}, by = me ? net.me.id : r.user;
    if (!me && !j.seen.has(inf)) j.seen.set(inf, Date.now());
    const b = (icon, title, act, cls) => mk('button', { className: 'jb ' + (cls || ''), title, onclick: act }, ico(icon));
    const slider = mk('input', { type: 'range', min: 0, max: 100, value: vol(), title: 'Lautstärke der Musik bei dir', oninput: () => setVol(+slider.value) });
    const bar = mk('div', { className: 'jProg' + (me && j.mode === 'files' ? ' seek' : ''), onclick: e => { if (me && j.mode === 'files' && j.player.duration) { const q = e.currentTarget.getBoundingClientRect(); j.player.currentTime = (e.clientX - q.left) / q.width * j.player.duration; } } }, mk('i'));
    el.hidden = false;
    el.className = inf.playing ? 'playing' : '';
    el.replaceChildren(mk('div', { className: 'jDisc' }, ico('note')), mk('canvas', { className: 'jEq', width: 220, height: 44 }),
      mk('div', { className: 'jTx' }, mk('b', { textContent: inf.title || 'Musik' }), mk('span', null, inf.artist ? inf.artist + ' · ' : '', mk('em', { textContent: me ? 'Du legst auf' : `${memberName(by)} legt auf`, style: nameStyle(by) }), inf.live ? mk('em', { className: 'live', textContent: 'LIVE' }) : null),
        inf.live ? null : mk('div', { className: 'jTime' }, mk('small', { className: 'pos', textContent: fmt(inf.pos) }), bar, mk('small', { textContent: fmt(inf.dur) }))),
      mk('div', { className: 'jCtl' }, me && j.mode === 'files' ? [b('prev', 'Vorheriges Lied', () => next(-1)), b(inf.playing ? 'pause' : 'play', inf.playing ? 'Pause' : 'Weiter', toggle, 'big'), b('next', 'Nächstes Lied', () => next(1)), b('list', `Warteschlange (${j.queue.length})`, e => queuePop(e.currentTarget))] : null,
        mk('label', { className: 'jVol' }, ico('sound'), slider), me && b('close', 'Jam beenden', stop, 'stop')));
    slider.addEventListener('keydown', e => e.stopPropagation());
    cancelAnimationFrame(j.raf);
    const cv = el.querySelector('canvas'), g = cv.getContext('2d'), an = me ? (j.mode === 'files' ? j.an : null) : r.jam.an, data = new Uint8Array(64), fill = bar.firstChild, posEl = el.querySelector('.pos');
    const draw = () => {
      if (!el.isConnected || el.hidden) return;
      j.raf = requestAnimationFrame(draw);
      g.clearRect(0, 0, 220, 44);
      if (an) an.getByteFrequencyData(data);
      for (let i = 0; i < 32; i++) { const v = an ? data[i + 1] / 255 : inf.playing ? .25 + .2 * Math.sin(performance.now() / 260 + i * .7) : .06, h = Math.max(2, v * 42); g.fillStyle = `hsl(${28 + i * 5} 95% ${52 + v * 18}%)`; g.fillRect(i * 6.9, 44 - h, 4.6, h); }
      if (!inf.live && inf.dur) { const pos = me ? j.player.currentTime : Math.min(inf.dur, (inf.pos || 0) + (inf.playing ? (Date.now() - j.seen.get(inf)) / 1000 : 0)); fill.style.width = Math.min(100, pos / inf.dur * 100) + '%'; if (posEl) posEl.textContent = fmt(pos); }
    };
    draw();
  }
  return { j, panel, paint, menu, startFiles, startSystem, stop, mine, remote };
})();
